import { describe, expect, it } from "vitest";
import { parseCsvText } from "@/lib/import/parser";
import {
  CAMPAIGN_FINANCIAL_TARGETS,
  findMappingConflicts,
  mappingRecordFromSuggestions,
  suggestColumnMappings,
} from "@/lib/import/mapper";
import { analyzeImportDataset } from "@/lib/import/pipeline";
import { computeRowFinancials } from "@/lib/import/financial-calc";
import {
  extractEmailStatusRaw,
  normalizeEmailStatus,
} from "@/lib/import/email-status";
import {
  extractPaymentStatusRaw,
  normalizePaymentStatus,
  validatePaymentAndInvoice,
} from "@/lib/import/payment-status";

describe("End-to-end financial column mapping & Smart Financial Calculation", () => {
  it("maps Cost, Cost to Client, and Profit deterministically and calculates missing values end-to-end", () => {
    const csv = [
      "Name,Instagram,Cost,Cost to Client,Profit",
      "Creator One,@creator_one,₹35000,₹50000,",
      "Creator Two,@creator_two,,40000,12000",
      "Creator Three,@creator_three,20000,,5000",
      "Creator Four,@creator_four,0,10000,",
      "Creator Five,@creator_five,14000,10000,",
      "Creator Six,@creator_six,30000,50000,10000",
    ].join("\n");

    const parsed = parseCsvText(csv);
    expect(parsed.headers).toEqual(["Name", "Instagram", "Cost", "Cost to Client", "Profit"]);

    // Even if stale customSynonyms mapped "cost" -> "rate_reel", recognized financial headers must win
    const suggestions = suggestColumnMappings(parsed.headers, parsed.rows, {
      cost: "rate_reel",
    });
    const mapping = mappingRecordFromSuggestions(suggestions);

    expect(mapping["Name"]).toBe("name");
    expect(mapping["Instagram"]).toBe("handle");
    expect(mapping["Cost"]).toBe("__deal_payout__");
    expect(mapping["Cost to Client"]).toBe("__deal_client_price__");
    expect(mapping["Profit"]).toBe("__deal_profit__");
    expect(findMappingConflicts(mapping)).toEqual([]);

    // None of the recognized financial columns should require review or be marked skipped
    for (const col of ["Cost", "Cost to Client", "Profit"]) {
      const s = suggestions.find((x) => x.sourceColumn === col);
      expect(s?.needsReview).toBe(false);
      expect(s?.isSkipped).toBeUndefined();
    }

    const analysis = analyzeImportDataset(parsed.rows, mapping, [], {
      defaultCurrency: "INR",
    });

    expect(analysis.rows).toHaveLength(6);

    // Campaign cost must NEVER leak into permanent influencer rate_reel
    for (const row of analysis.rows) {
      expect(row.normalized.rate_reel).toBeNull();
    }

    // Row 1: derives Profit = 50000 - 35000 = 15000
    expect(analysis.rows[0].financial?.costToClient).toBe(50000);
    expect(analysis.rows[0].financial?.costToInfluencer).toBe(35000);
    expect(analysis.rows[0].financial?.profit).toBe(15000);
    expect(analysis.rows[0].financial?.derivedField).toBe("profit");
    expect(analysis.rows[0].financial?.status).toBe("auto_calculated");

    // Row 2: derives Cost to Influencer = 40000 - 12000 = 28000
    expect(analysis.rows[1].financial?.costToInfluencer).toBe(28000);
    expect(analysis.rows[1].financial?.derivedField).toBe("costToInfluencer");
    expect(analysis.rows[1].financial?.status).toBe("auto_calculated");

    // Row 3: derives Cost to Client = 20000 + 5000 = 25000
    expect(analysis.rows[2].financial?.costToClient).toBe(25000);
    expect(analysis.rows[2].financial?.derivedField).toBe("costToClient");
    expect(analysis.rows[2].financial?.status).toBe("auto_calculated");

    // Row 4: 0 Cost to Influencer treated as valid -> Profit = 10000
    expect(analysis.rows[3].financial?.costToInfluencer).toBe(0);
    expect(analysis.rows[3].financial?.profit).toBe(10000);
    expect(analysis.rows[3].financial?.status).toBe("auto_calculated");

    // Row 5: negative profit flagged as loss (-4000)
    expect(analysis.rows[4].financial?.profit).toBe(-4000);
    expect(analysis.rows[4].financial?.isLoss).toBe(true);
    expect(analysis.rows[4].financial?.status).toBe("auto_calculated");

    // Row 6: inconsistent 3 values flagged without overwriting original values
    expect(analysis.rows[5].financial?.inconsistent).toBe(true);
    expect(analysis.rows[5].financial?.status).toBe("inconsistent");
    expect(analysis.rows[5].financial?.costToClient).toBe(50000);
    expect(analysis.rows[5].financial?.costToInfluencer).toBe(30000);
    expect(analysis.rows[5].financial?.profit).toBe(10000);
    expect(analysis.rows[5].warnings.some((w) => /Financial mismatch/i.test(w))).toBe(true);

    // Server execution path uses the exact same mapping + computeRowFinancials before saving deals
    const serverRow2 = computeRowFinancials(analysis.rows[1].raw, mapping, "INR");
    expect(serverRow2.costToClient).toBe(40000);
    expect(serverRow2.costToInfluencer).toBe(28000);
  });

  it("maps Payment Status deterministically, keeps Invoice Link / Invoice Status / Email Status distinct, and flags unsupported values", () => {
    const csv = [
      "Name,Instagram,Payment Status,Invoice Status,Invoice Link,Email Status",
      "Creator A,@creator_a,Paid,Invoice Received,https://inv.example/1,Sent",
      "Creator B,@creator_b,Partly Paid,Pending,https://inv.example/2,Not Sent",
      "Creator C,@creator_c,Pending,Sent,,Pending",
      "Creator D,@creator_d,Invoice Received,Invoice Received,https://inv.example/4,Sent",
      "Creator E,@creator_e,Custom Unknown,Pending,https://inv.example/5,Bounced",
    ].join("\n");

    const parsed = parseCsvText(csv);
    const suggestions = suggestColumnMappings(parsed.headers, parsed.rows);
    const mapping = mappingRecordFromSuggestions(suggestions);

    expect(mapping["Payment Status"]).toBe("__deal_payment_status__");
    expect(mapping["Invoice Status"]).toBeNull();
    expect(mapping["Invoice Link"]).toBe("__deal_invoice_url__");
    expect(mapping["Email Status"]).toBe("__deal_email_status__");
    expect(findMappingConflicts(mapping)).toEqual([]);

    const paySug = suggestions.find((s) => s.sourceColumn === "Payment Status");
    expect(paySug?.needsReview).toBe(false);
    expect(paySug?.isSkipped).toBeUndefined();

    const invLinkSug = suggestions.find((s) => s.sourceColumn === "Invoice Link");
    expect(invLinkSug?.needsReview).toBe(false);
    expect(invLinkSug?.isSkipped).toBeUndefined();

    const emailStatusSug = suggestions.find((s) => s.sourceColumn === "Email Status");
    expect(emailStatusSug?.needsReview).toBe(false);
    expect(emailStatusSug?.isSkipped).toBeUndefined();

    const invStatusSug = suggestions.find((x) => x.sourceColumn === "Invoice Status");
    expect(invStatusSug?.isSkipped).toBe(true);
    expect(invStatusSug?.needsReview).toBe(false);

    // POC must map to Campaign Point of Contact (__deal_poc__), never Influencer Manager (manager_name)
    const pocSugs = suggestColumnMappings(
      ["Name", "Instagram", "POC"],
      [{ Name: "Creator", Instagram: "@creator", POC: "Ibrahim" }],
    );
    const pocMap = mappingRecordFromSuggestions(pocSugs);
    expect(pocMap["POC"]).toBe("__deal_poc__");
    expect(pocMap["POC"]).not.toBe("manager_name");

    // Learned workspace mappings are validated against sample values before auto-applying
    const invalidLearnedSugs = suggestColumnMappings(
      ["Name", "Custom Ref"],
      [{ Name: "Creator", "Custom Ref": "not-an-email" }],
      { "Custom Ref": "email" },
    );
    expect(invalidLearnedSugs[1].targetField).toBeNull();
    expect(invalidLearnedSugs[1].needsReview).toBe(true);

    const analysis = analyzeImportDataset(parsed.rows, mapping, []);
    expect(analysis.rows).toHaveLength(5);

    // Row 1: Paid -> paid (no warning)
    expect(normalizePaymentStatus(extractPaymentStatusRaw(analysis.rows[0].raw, mapping)).status).toBe("paid");
    expect(analysis.rows[0].warnings).toHaveLength(0);

    // Row 2: Partly Paid -> partly_paid (no warning)
    expect(normalizePaymentStatus(extractPaymentStatusRaw(analysis.rows[1].raw, mapping)).status).toBe("partly_paid");
    expect(analysis.rows[1].warnings).toHaveLength(0);

    // Row 3: Pending -> pending (no warning)
    expect(normalizePaymentStatus(extractPaymentStatusRaw(analysis.rows[2].raw, mapping)).status).toBe("pending");
    expect(analysis.rows[2].warnings).toHaveLength(0);

    // Row 4: Invoice Received in Payment Status -> recognized status, normalized to pending (never paid), no review warning
    const invRec = normalizePaymentStatus(extractPaymentStatusRaw(analysis.rows[3].raw, mapping));
    expect(invRec.status).toBe("pending");
    expect(invRec.isSupported).toBe(true);
    expect(invRec.invoiceReceived).toBe(true);
    expect(analysis.rows[3].classification).toBe("new");
    expect(analysis.rows[3].warnings).toHaveLength(0);

    // Row 5: Unsupported payment status -> defaulted to pending and flagged for manual review
    const unknown = normalizePaymentStatus(extractPaymentStatusRaw(analysis.rows[4].raw, mapping));
    expect(unknown.status).toBe("pending");
    expect(unknown.isSupported).toBe(false);
    expect(analysis.rows[4].classification).toBe("requires_review");
    expect(analysis.rows[4].warnings.some((w) => /Unsupported payment status/i.test(w))).toBe(true);
  });

  it("enforces cross-column validation between Payment Status and Invoice Link per row", () => {
    const csv = [
      "Name,Instagram,Payment Status,Invoice Link",
      "Row 1 Valid Inv,@r1,Invoice Received,https://drive.google.com/inv1",
      "Row 2 Missing Inv,@r2,Invoice Received,",
      "Row 3 Invalid Inv,@r3,Invoice Received,not-a-valid-url",
      "Row 4 Pending Empty,@r4,Pending,",
      "Row 5 Pending Placeholder,@r5,Pending,N/A",
      "Row 6 Pending Invalid,@r6,Pending,draft-pending",
      "Row 7 Pending With Link,@r7,Pending,https://drive.google.com/inv7",
    ].join("\n");

    const parsed = parseCsvText(csv);
    const suggestions = suggestColumnMappings(parsed.headers, parsed.rows);
    const mapping = mappingRecordFromSuggestions(suggestions);
    const analysis = analyzeImportDataset(parsed.rows, mapping, []);

    expect(analysis.rows).toHaveLength(7);

    // Row 1: Invoice Received + valid URL -> no invoice error or warning
    expect(analysis.rows[0].errors).toHaveLength(0);
    expect(validatePaymentAndInvoice(analysis.rows[0].raw, mapping).invoiceUrl).toBe(
      "https://drive.google.com/inv1",
    );

    // Row 2: Invoice Received + empty link -> recognized status, Invoice Link is optional, no warnings
    expect(analysis.rows[1].classification).toBe("new");
    expect(analysis.rows[1].errors).toHaveLength(0);
    expect(analysis.rows[1].warnings).toHaveLength(0);

    // Row 3: Invoice Received + invalid link -> validation error, original value preserved
    expect(analysis.rows[2].classification).toBe("invalid");
    expect(
      analysis.rows[2].errors.some((e) => /not a valid web link/i.test(e)),
    ).toBe(true);
    expect(analysis.rows[2].raw["Invoice Link"]).toBe("not-a-valid-url");

    // Row 4, 5: Pending + empty / placeholder -> NO error or warning
    expect(analysis.rows[3].warnings).toHaveLength(0);
    expect(analysis.rows[4].warnings).toHaveLength(0);
    expect(analysis.rows[4].errors).toHaveLength(0);

    // Row 6: Pending + invalid non-empty link -> validation error
    expect(analysis.rows[5].classification).toBe("invalid");
    expect(validatePaymentAndInvoice(analysis.rows[5].raw, mapping).invoiceUrl).toBeNull();

    // Row 7: Pending + valid URL -> Invoice Link is optional and valid, NO warning
    expect(analysis.rows[6].classification).toBe("new");
    expect(analysis.rows[6].warnings).toHaveLength(0);
    expect(analysis.rows[6].errors).toHaveLength(0);
  });

  it("maps Email Status synonyms deterministically, normalizes Sent/Not Sent/Unknown, and never leaks into email or payment_status", () => {
    expect(
      CAMPAIGN_FINANCIAL_TARGETS.some((t) => t.key === "__deal_email_status__" && t.label === "Email Status"),
    ).toBe(true);

    for (const header of ["Email Status", "Mail Status", "Mail Sent", "Email Sent"]) {
      const csv = [
        `Name,Instagram,${header}`,
        "Creator A,@creator_a,Sent",
        "Creator B,@creator_b,Not Sent",
        "Creator C,@creator_c,",
        "Creator D,@creator_d,Bounced",
      ].join("\n");

      const parsed = parseCsvText(csv);
      const suggestions = suggestColumnMappings(parsed.headers, parsed.rows);
      const mapping = mappingRecordFromSuggestions(suggestions);

      expect(mapping[header]).toBe("__deal_email_status__");
      expect(mapping[header]).not.toBe("email");
      expect(mapping[header]).not.toBe("__deal_payment_status__");
      expect(mapping[header]).not.toBe("__custom__");

      const sug = suggestions.find((s) => s.sourceColumn === header);
      expect(sug?.needsReview).toBe(false);
      expect(sug?.isSkipped).toBeUndefined();

      const analysis = analyzeImportDataset(parsed.rows, mapping, [], {});
      expect(analysis.rows).toHaveLength(4);

      expect(analysis.rows[0].normalized.email).toBeNull();
      expect(normalizeEmailStatus(extractEmailStatusRaw(analysis.rows[0].raw, mapping)).status).toBe("sent");
      expect(analysis.rows[0].warnings).toHaveLength(0);

      expect(normalizeEmailStatus(extractEmailStatusRaw(analysis.rows[1].raw, mapping)).status).toBe("not_sent");
      expect(analysis.rows[1].warnings).toHaveLength(0);

      expect(normalizeEmailStatus(extractEmailStatusRaw(analysis.rows[2].raw, mapping)).status).toBe("unknown");
      expect(analysis.rows[2].warnings).toHaveLength(0);

      const unsupported = normalizeEmailStatus(extractEmailStatusRaw(analysis.rows[3].raw, mapping));
      expect(unsupported.status).toBe("unknown");
      expect(unsupported.isSupported).toBe(false);
      expect(analysis.rows[3].classification).toBe("requires_review");
      expect(analysis.rows[3].warnings.some((w) => /Unsupported Email Status/i.test(w))).toBe(true);
    }
  });
});
