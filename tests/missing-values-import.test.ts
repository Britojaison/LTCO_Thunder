import { describe, expect, it } from "vitest";
import { parseCsvText } from "@/lib/import/parser";
import { mappingRecordFromSuggestions, suggestColumnMappings } from "@/lib/import/mapper";
import { validateMappedDatasetCells } from "@/lib/import/cell-validator";
import { analyzeImportDataset } from "@/lib/import/pipeline";
import { extractPaymentStatusRaw, normalizePaymentStatus } from "@/lib/import/payment-status";

describe("Test 05 (Missing Values) conditional requiredness & optional fields", () => {
  it("flags missing Influencer Name and missing Instagram URL in Step 2 & Step 3 while importing remaining valid rows with optional fields and auto-calculated financials", () => {
    const csv = [
      "Influencer Name,Instagram Profile URL,Followers,Email Address,City,Cost to Influencer,Cost to Client,Profit,Payment Status,Invoice Link",
      // Row 1: Missing Instagram Profile URL on Instagram import -> invalid
      "Missing IG Creator,,50000,a@example.com,Chennai,10000,15000,5000,Paid,https://inv.example/1",
      // Row 2: Blank Name even with valid Instagram URL -> invalid (never auto-generated)
      ",https://instagram.com/no_name_user,,,,,20000,5000,,",
      // Row 3: Valid Name + Instagram URL, optional Followers/Email/City/Invoice Link/Payment Status empty, Cost to Influencer auto-calculated
      "Valid Creator,https://instagram.com/valid_creator,,,,,20000,5000,,",
    ].join("\n");

    const parsed = parseCsvText(csv);
    const suggestions = suggestColumnMappings(parsed.headers, parsed.rows);
    const mapping = mappingRecordFromSuggestions(suggestions);

    // Step 2: Review & Map cell validation catches missing required values BEFORE preview
    const step2 = validateMappedDatasetCells(parsed.rows, mapping);
    expect(step2.issuesByColumn["Instagram Profile URL"].errorCount).toBe(1);
    expect(step2.issuesByColumn["Influencer Name"].errorCount).toBe(1);
    expect(step2.issuesByColumn["Invoice Link"]).toBeUndefined();
    expect(step2.issuesByColumn["Payment Status"]).toBeUndefined();
    expect(step2.issuesByColumn["Followers"]).toBeUndefined();

    // Step 3: Row validation
    const analysis = analyzeImportDataset(parsed.rows, mapping, [], {});
    expect(analysis.rows).toHaveLength(3);

    // Row 1: invalid due to missing Instagram Profile URL
    expect(analysis.rows[0].classification).toBe("invalid");
    expect(analysis.rows[0].errors.some((e) => /Instagram Profile URL or Instagram Username is required/i.test(e))).toBe(true);

    // Row 2: invalid due to empty Influencer Name (never auto-generated)
    expect(analysis.rows[1].classification).toBe("invalid");
    expect(analysis.rows[1].errors.some((e) => /Influencer Name is required/i.test(e))).toBe(true);

    // Row 3: valid, optional fields empty, missing Cost to Influencer auto-calculated (20000 - 5000 = 15000), Payment Status defaults to pending
    expect(analysis.rows[2].classification).toBe("new");
    expect(analysis.rows[2].errors).toHaveLength(0);
    expect(analysis.rows[2].normalized.name).toBe("Valid Creator");
    expect(analysis.rows[2].normalized.handle).toBe("valid_creator");
    expect(analysis.rows[2].financial?.derivedField).toBe("costToInfluencer");
    expect(analysis.rows[2].financial?.costToInfluencer).toBe(15000);
    expect(analysis.rows[2].financial?.status).toBe("auto_calculated");
    expect(normalizePaymentStatus(extractPaymentStatusRaw(analysis.rows[2].raw, mapping)).status).toBe("pending");
  });

  it("requires Reel Link when importing reels without username/profile columns", () => {
    const csv = [
      "Reel URL,Notes",
      "https://www.instagram.com/reel/ABC123/,ok",
      ",missing reel",
    ].join("\n");

    const parsed = parseCsvText(csv);
    const suggestions = suggestColumnMappings(parsed.headers, parsed.rows);
    const mapping = mappingRecordFromSuggestions(suggestions);

    const step2 = validateMappedDatasetCells(parsed.rows, mapping);
    expect(step2.issuesByColumn["Reel URL"].errorCount).toBe(1);

    const analysis = analyzeImportDataset(parsed.rows, mapping, [], {});
    expect(analysis.rows[0].errors).toHaveLength(0);
    expect(analysis.rows[1].classification).toBe("invalid");
    expect(analysis.rows[1].errors.some((e) => /Reel Link is required/i.test(e))).toBe(true);
  });
});
