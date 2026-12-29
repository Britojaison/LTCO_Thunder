import { describe, expect, it } from "vitest";
import { UNIFIED_DESTINATION_FIELDS, UNIFIED_DESTINATION_MAP, isValidDestinationKey } from "@/lib/import/destination-registry";
import { autoCorrectRowData, validateCellAgainstDestination } from "@/lib/import/cell-validator";
import { detectDuplicateColumns } from "@/lib/import/duplicate-columns";
import { CUSTOM_FIELD_TARGET, findMappingConflicts, mappingRecordFromSuggestions, suggestColumnMappings } from "@/lib/import/mapper";
import { analyzeImportDataset } from "@/lib/import/pipeline";
import { normalizeFormats, normalizeManagerContact, validateLocationText } from "@/lib/import/cleaner";
import { computeRowFinancials } from "@/lib/import/financial-calc";

describe("Unified 52-Target Import Mapping & Validation Engine", () => {
  it("exposes all 52 built-in/campaign targets + 1 dynamic custom target (53 total) with full metadata", () => {
    expect(UNIFIED_DESTINATION_FIELDS).toHaveLength(52);
    expect(isValidDestinationKey("name")).toBe(true);
    expect(isValidDestinationKey("creator_name")).toBe(true);
    expect(isValidDestinationKey("__deal_payout__")).toBe(true);
    expect(isValidDestinationKey("__deal_email_status__")).toBe(true);
    expect(CUSTOM_FIELD_TARGET).toBe("__custom__");

    for (const field of UNIFIED_DESTINATION_FIELDS) {
      expect(field.key).toBeTruthy();
      expect(field.label).toBeTruthy();
      expect(field.description).toBeTruthy();
      expect(["influencer", "campaign"]).toContain(field.scope);
      expect(["required", "optional", "conditional"]).toContain(field.requiredness);
      expect(field.normalizationRule).toBeTruthy();
      expect(field.validationRule).toBeTruthy();
      expect(field.crossColumnDependencies).toBeTruthy();
    }
  });

  it("validates location text, format aliases, manager contact, boolean false, and YouTube-only creators", () => {
    expect(validateLocationText("Bengaluru", "City")).toEqual({ value: "Bengaluru" });
    expect(validateLocationText("12345", "City").error).toMatch(/numeric-only/i);
    expect(validateLocationText("https://maps.google.com", "State").error).toMatch(/URL/i);
    expect(validateLocationText("user@example.com", "Country").error).toMatch(/email/i);

    expect(normalizeFormats("Reels, Stories, Post, Collaboration")).toEqual({
      values: ["reel", "story", "carousel", "collab"],
      warning: undefined,
    });
    expect(normalizeFormats("Reel, Podcast").warning).toMatch(/Unrecognized format/i);

    expect(normalizeManagerContact("mgr@agency.test")).toEqual({ value: "mgr@agency.test" });
    expect(normalizeManagerContact("+91 98765 43210")).toEqual({ value: "+919876543210" });
    expect(normalizeManagerContact("not-a-contact").error).toMatch(/valid email address or phone number/i);

    const csv = [
      "Influencer Name,YouTube Channel URL,Subscriber Count,City,Manager Contact,Open to Barter,GST Registered,Reel Pricing,Formats",
      "Tech Channel,https://youtube.com/@techchannel,0,Chennai,mgr@agency.test,No,false,0,Reels",
      "Bad Row,https://youtube.com/@badrow,5000,99999,bad_contact,Maybe,No,1000,Stories",
    ].join("\n");

    const lines = csv.split("\n");
    const headers = lines[0].split(",");
    const rows = lines.slice(1).map((line) => {
      const vals = line.split(",");
      return Object.fromEntries(headers.map((h, i) => [h, vals[i] ?? ""]));
    });

    const suggestions = suggestColumnMappings(headers, rows);
    const mapping = mappingRecordFromSuggestions(suggestions);
    const analysis = analyzeImportDataset(rows, mapping, [], {});

    // Row 1: YouTube-only creator without Instagram fields, 0 subscribers, 0 pricing, false booleans
    expect(analysis.rows[0].classification).toBe("new");
    expect(analysis.rows[0].normalized.youtube_subscribers).toBe(0);
    expect(analysis.rows[0].normalized.rate_reel).toBe(0);
    expect(analysis.rows[0].normalized.open_to_barter).toBe(false);
    expect(analysis.rows[0].normalized.gst_registered).toBe(false);
    expect(analysis.rows[0].normalized.formats).toEqual(["reel"]);

    // Row 2: numeric city + invalid manager contact -> invalid, unsupported boolean -> warning
    expect(analysis.rows[1].classification).toBe("invalid");
    expect(analysis.rows[1].errors.some((e) => /City/i.test(e))).toBe(true);
    expect(analysis.rows[1].errors.some((e) => /Manager contact/i.test(e))).toBe(true);
    expect(analysis.rows[1].warnings.some((w) => /Invalid yes\/no value/i.test(w))).toBe(true);
  });

  it("reports originalProfit, expectedProfit, and profitDifference on financial mismatch without overwriting", () => {
    const fin = computeRowFinancials({
      "Cost to Influencer": "8000",
      "Cost to Client": "10000",
      Profit: "5000",
    });

    expect(fin.status).toBe("inconsistent");
    expect(fin.inconsistent).toBe(true);
    expect(fin.profit).toBe(5000);
    expect(fin.originalProfit).toBe(5000);
    expect(fin.expectedProfit).toBe(2000);
    expect(fin.profitDifference).toBe(3000);
    expect(fin.warnings[0]).toContain("Financial mismatch detected");
  });

  it("auto-corrects recoverable values deterministically and flags unrecoverable values for manual correction", () => {
    const mapping = {
      "Influencer Name": "name" as const,
      "Instagram Profile URL": "instagram_profile_url" as const,
      Followers: "followers" as const,
      "Cost to Influencer": "__deal_payout__" as const,
      "Cost to Client": "__deal_client_price__" as const,
      Profit: "__deal_profit__" as const,
    };

    const recoverable = autoCorrectRowData(
      {
        "Influencer Name": "  Aarav Mehta  ",
        "Instagram Profile URL": "  https://instagram.com/aarav.eats?igsh=xyz  ",
        Followers: " 85K ",
        "Cost to Influencer": "₹15,000",
        "Cost to Client": "25K",
        Profit: "",
      },
      mapping,
    );

    expect(recoverable.fullyResolved).toBe(true);
    expect(recoverable.remainingErrors).toHaveLength(0);
    expect(recoverable.correctedRaw["Influencer Name"]).toBe("Aarav Mehta");
    expect(recoverable.correctedRaw["Instagram Profile URL"]).toBe("https://www.instagram.com/aarav.eats/");
    expect(recoverable.correctedRaw["Followers"]).toBe("85000");
    expect(recoverable.correctedRaw["Cost to Influencer"]).toBe("15000");
    expect(recoverable.correctedRaw["Cost to Client"]).toBe("25000");
    expect(recoverable.correctedRaw["Profit"]).toBe("10000");

    const unrecoverable = autoCorrectRowData(
      {
        "Influencer Name": "",
        "Instagram Profile URL": "https://instagram.com/bad",
        Followers: "many",
        "Cost to Influencer": "10000",
        "Cost to Client": "20000",
        Profit: "10000",
      },
      mapping,
    );

    expect(unrecoverable.fullyResolved).toBe(false);
    expect(unrecoverable.correctedRaw["Influencer Name"]).toBe("");
    expect(unrecoverable.correctedRaw["Followers"]).toBe("many");
    expect(unrecoverable.remainingErrors.length).toBeGreaterThanOrEqual(2);
  });

  it("supports optional Creator Name alongside Influencer Name without duplicate conflicts and preserves it on import", async () => {
    const creatorField = UNIFIED_DESTINATION_MAP.get("creator_name");
    expect(creatorField).toMatchObject({
      key: "creator_name",
      label: "Creator Name",
      dataType: "text",
      requiredness: "optional",
    });

    // Both Influencer Name and Creator Name in the same sheet map independently with no conflicts
    const suggestions = suggestColumnMappings(
      ["Influencer Name", "Creator Name", "Instagram Profile URL"],
      [
        {
          "Influencer Name": "Dindigul Talks",
          "Creator Name": "Karthik",
          "Instagram Profile URL": "https://www.instagram.com/dindigul_talks/",
        },
      ],
    );
    const mapping = mappingRecordFromSuggestions(suggestions);
    expect(mapping["Influencer Name"]).toBe("name");
    expect(mapping["Creator Name"]).toBe("creator_name");
    expect(findMappingConflicts(mapping)).toHaveLength(0);

    // Null/empty/missing values produce no warnings or errors; valid non-empty is preserved in custom_fields
    expect(validateCellAgainstDestination("", "creator_name")).toBeNull();
    expect(validateCellAgainstDestination("   ", "creator_name")).toBeNull();
    expect(validateCellAgainstDestination("Karthik", "creator_name")).toBeNull();
    expect(validateCellAgainstDestination("https://instagram.com/karthik", "creator_name")?.severity).toBe("error");
    expect(validateCellAgainstDestination("12345", "creator_name")?.severity).toBe("warning");

    const analysis = analyzeImportDataset(
      [
        {
          "Influencer Name": "Dindigul Talks",
          "Creator Name": "Karthik",
          "Instagram Profile URL": "https://www.instagram.com/dindigul_talks/",
        },
        {
          "Influencer Name": "Mowfica Sherif",
          "Creator Name": "",
          "Instagram Profile URL": "https://www.instagram.com/voice_of_mowfi/",
        },
        {
          "Influencer Name": "Bad Creator",
          "Creator Name": "https://instagram.com/not-a-name",
          "Instagram Profile URL": "https://www.instagram.com/bad_creator/",
        },
      ],
      mapping,
      [],
      {},
    );

    expect(analysis.rows[0].classification).toBe("new");
    expect(analysis.rows[0].errors).toHaveLength(0);
    expect(analysis.rows[0].warnings).toHaveLength(0);
    expect(analysis.rows[0].normalized.name).toBe("Dindigul Talks");
    expect(analysis.rows[0].normalized.custom_fields.creator_name).toBe("Karthik");

    // Empty Creator Name produces no warnings or errors
    expect(analysis.rows[1].classification).toBe("new");
    expect(analysis.rows[1].errors).toHaveLength(0);
    expect(analysis.rows[1].warnings).toHaveLength(0);
    expect(analysis.rows[1].normalized.custom_fields.creator_name).toBeUndefined();

    // Invalid URL in Creator Name is flagged as an error
    expect(analysis.rows[2].classification).toBe("invalid");
    expect(analysis.rows[2].errors.some((e) => e.includes("Creator name"))).toBe(true);
  });

  it("detects duplicate Profile Link and Profile Link 2 columns, compares normalized URLs, and prevents duplicate mapping", () => {
    const rows = [
      {
        "Influencer Name": "Dindigul Talks",
        "Profile Link": "https://www.instagram.com/dindigul_talks/?igsh=abc",
        "Profile Link 2": "http://instagram.com/dindigul_talks",
      },
      {
        "Influencer Name": "Mowfica Sherif",
        "Profile Link": "https://www.instagram.com/voice_of_mowfi/",
        "Profile Link 2": "https://www.instagram.com/other_handle/",
      },
    ];
    const headers = ["Influencer Name", "Profile Link", "Profile Link 2"];

    const pairs = detectDuplicateColumns(headers, rows);
    expect(pairs).toHaveLength(1);
    expect(pairs[0]).toMatchObject({
      primaryColumn: "Profile Link",
      duplicateColumn: "Profile Link 2",
      kind: "conflicting",
      identicalRowCount: 1,
    });
    expect(pairs[0].conflictingRows).toHaveLength(1);
    expect(pairs[0].conflictingRows[0].rowNumber).toBe(2);

    const suggestions = suggestColumnMappings(headers, rows);
    const primarySug = suggestions.find((s) => s.sourceColumn === "Profile Link");
    const dupSug = suggestions.find((s) => s.sourceColumn === "Profile Link 2");

    expect(primarySug?.targetField).toBe("instagram_profile_url");
    expect(dupSug?.targetField).toBeNull();
    expect(dupSug?.isDuplicateColumn).toBe(true);
    expect(dupSug?.duplicateOfColumn).toBe("Profile Link");
    expect(dupSug?.needsReview).toBe(true);
    expect(findMappingConflicts(mappingRecordFromSuggestions(suggestions))).toHaveLength(0);
  });
});
