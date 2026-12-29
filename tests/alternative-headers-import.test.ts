import { describe, expect, it } from "vitest";
import { parseCsvText } from "@/lib/import/parser";
import {
  findMappingConflicts,
  mappingRecordFromSuggestions,
  suggestColumnMappings,
} from "@/lib/import/mapper";
import { analyzeImportDataset } from "@/lib/import/pipeline";
import { computeRowFinancials } from "@/lib/import/financial-calc";
import { validatePaymentAndInvoice } from "@/lib/import/payment-status";
import { extractEmailStatusRaw, normalizeEmailStatus } from "@/lib/import/email-status";

describe("Test 02 (Alternative Headers) deterministic synonym mapping", () => {
  const COST_TO_INFLUENCER_SYNONYMS = [
    "Influencer Fee",
    "Creator Fee",
    "Influencer Cost",
    "Creator Cost",
    "Influencer Payout",
    "Creator Payout",
    "Talent Fee",
    "  influencer_fee  ",
    "CREATOR-PAYOUT",
  ];

  const PAYMENT_STATUS_SYNONYMS = [
    "Invoice/Payment Status",
    "Payment/Invoice Status",
    "Payment Status",
    "Payout Status",
    "  invoice / payment_status ",
    "payment-invoice-status",
  ];

  it("maps all Cost to Influencer synonyms deterministically to __deal_payout__ (never rate_reel or __custom__)", () => {
    for (const header of COST_TO_INFLUENCER_SYNONYMS) {
      const csv = [
        `Creator Name,IG Handle,${header},Client Budget`,
        'Aarav,@aarav,"₹15,000","₹25,000"',
      ].join("\n");

      const parsed = parseCsvText(csv);
      const matchedHeader = parsed.headers[2];
      const suggestions = suggestColumnMappings(parsed.headers, parsed.rows);
      const mapping = mappingRecordFromSuggestions(suggestions);

      expect(mapping[matchedHeader]).toBe("__deal_payout__");
      expect(mapping[matchedHeader]).not.toBe("rate_reel");
      expect(mapping[matchedHeader]).not.toBe("__custom__");

      const sug = suggestions.find((s) => s.sourceColumn === matchedHeader);
      expect(sug?.needsReview).toBe(false);
      expect(sug?.matchKind).toBe("exact");

      const fin = computeRowFinancials(parsed.rows[0], mapping);
      expect(fin.costToInfluencer).toBe(15000);
      expect(fin.costToClient).toBe(25000);
      expect(fin.profit).toBe(10000);
    }
  });

  it("maps all Payment Status synonyms deterministically to __deal_payment_status__ (never __custom__)", () => {
    for (const header of PAYMENT_STATUS_SYNONYMS) {
      const csv = [
        `Creator Name,IG Handle,${header}`,
        "Meera,@meera,Paid",
      ].join("\n");

      const parsed = parseCsvText(csv);
      const matchedHeader = parsed.headers[2];
      const suggestions = suggestColumnMappings(parsed.headers, parsed.rows);
      const mapping = mappingRecordFromSuggestions(suggestions);

      expect(mapping[matchedHeader]).toBe("__deal_payment_status__");
      expect(mapping[matchedHeader]).not.toBe("__custom__");

      const sug = suggestions.find((s) => s.sourceColumn === matchedHeader);
      expect(sug?.needsReview).toBe(false);
      expect(sug?.matchKind).toBe("exact");
    }
  });

  it("validates sample values before accepting financial/payment mappings and blocks incorrect learned overrides", () => {
    // Non-numeric text under Talent Fee must be flagged for manual review
    const badFeeSugs = suggestColumnMappings(
      ["Creator Name", "Talent Fee"],
      [{ "Creator Name": "Neha", "Talent Fee": "Barter only" }],
    );
    const badFee = badFeeSugs.find((s) => s.sourceColumn === "Talent Fee");
    expect(badFee?.targetField).toBeNull();
    expect(badFee?.needsReview).toBe(true);

    // URL/email values under Invoice/Payment Status must be flagged for manual review
    const badPaySugs = suggestColumnMappings(
      ["Creator Name", "Invoice/Payment Status"],
      [{ "Creator Name": "Neha", "Invoice/Payment Status": "https://drive.google.com/inv1" }],
    );
    const badPay = badPaySugs.find((s) => s.sourceColumn === "Invoice/Payment Status");
    expect(badPay?.targetField).toBeNull();
    expect(badPay?.needsReview).toBe(true);

    // Prior learned overrides (e.g. rate_reel or __custom__) must not override built-in/campaign fields
    const overrideSugs = suggestColumnMappings(
      ["Name", "Email", "Influencer Fee", "Invoice/Payment Status"],
      [
        {
          Name: "Rohan",
          Email: "rohan@example.com",
          "Influencer Fee": "12000",
          "Invoice/Payment Status": "Pending",
        },
      ],
      {
        Email: "__custom__",
        "Influencer Fee": "rate_reel",
        "Invoice/Payment Status": "__custom__",
      },
    );
    const overrideMap = mappingRecordFromSuggestions(overrideSugs);
    expect(overrideMap["Email"]).toBe("email");
    expect(overrideMap["Influencer Fee"]).toBe("__deal_payout__");
    expect(overrideMap["Invoice/Payment Status"]).toBe("__deal_payment_status__");
  });

  it("processes a full 02_alternative_headers.csv dataset end-to-end deterministically", () => {
    const csv = [
      "Creator Name,IG Handle,Talent Fee,Client Budget,Invoice/Payment Status,Invoice Link,Mail Sent",
      "Ananya,@ananya_fit,18000,30000,Paid,https://inv.example/ananya,Sent",
      "Kabir,@kabir_tech,22000,35000,Pending,,Not Sent",
      "Diya,@diya_style,15000,,Invoice Received,https://inv.example/diya,",
    ].join("\n");

    const parsed = parseCsvText(csv);
    const suggestions = suggestColumnMappings(parsed.headers, parsed.rows);
    const mapping = mappingRecordFromSuggestions(suggestions);

    expect(mapping["Talent Fee"]).toBe("__deal_payout__");
    expect(mapping["Client Budget"]).toBe("__deal_client_price__");
    expect(mapping["Invoice/Payment Status"]).toBe("__deal_payment_status__");
    expect(mapping["Invoice Link"]).toBe("__deal_invoice_url__");
    expect(mapping["Mail Sent"]).toBe("__deal_email_status__");
    expect(findMappingConflicts(mapping)).toEqual([]);
    expect(suggestions.every((s) => !s.needsReview)).toBe(true);

    const analysis = analyzeImportDataset(parsed.rows, mapping, [], {});
    expect(analysis.rows).toHaveLength(3);

    // Row 1: Paid + valid invoice link + Sent + profit 12000
    expect(analysis.rows[0].financial?.costToInfluencer).toBe(18000);
    expect(analysis.rows[0].financial?.costToClient).toBe(30000);
    expect(analysis.rows[0].financial?.profit).toBe(12000);
    expect(validatePaymentAndInvoice(analysis.rows[0].raw, mapping).paymentStatus.status).toBe("paid");
    expect(normalizeEmailStatus(extractEmailStatusRaw(analysis.rows[0].raw, mapping)).status).toBe("sent");
    expect(analysis.rows[0].warnings).toHaveLength(0);

    // Row 2: Pending + empty invoice link + Not Sent
    expect(validatePaymentAndInvoice(analysis.rows[1].raw, mapping).paymentStatus.status).toBe("pending");
    expect(normalizeEmailStatus(extractEmailStatusRaw(analysis.rows[1].raw, mapping)).status).toBe("not_sent");
    expect(analysis.rows[1].warnings).toHaveLength(0);

    // Row 3: Invoice Received in Payment Status -> recognized status normalized to pending (never paid), no warning
    const row3Pay = validatePaymentAndInvoice(analysis.rows[2].raw, mapping);
    expect(row3Pay.paymentStatus.status).toBe("pending");
    expect(row3Pay.paymentStatus.isSupported).toBe(true);
    expect(row3Pay.paymentStatus.invoiceReceived).toBe(true);
    expect(analysis.rows[2].classification).toBe("new");
    expect(analysis.rows[2].warnings).toHaveLength(0);
    expect(normalizeEmailStatus(extractEmailStatusRaw(analysis.rows[2].raw, mapping)).status).toBe("unknown");
  });
});
