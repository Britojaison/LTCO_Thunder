import { describe, expect, it } from "vitest";
import { parseCsvText } from "@/lib/import/parser";
import { mappingRecordFromSuggestions, suggestColumnMappings } from "@/lib/import/mapper";
import { analyzeImportDataset } from "@/lib/import/pipeline";

describe("Test 08 (Invalid Data) strict row & cell validation", () => {
  it("flags all eight corrupted cell scenarios with row, column, original value, and reason without silent coercion", () => {
    const csv = [
      "Name,Instagram Profile URL,Followers,Engagement Rate,Email,Cost to Influencer,Cost to Client,Profit,Payment Status,Invoice Link",
      // 1. Invalid Instagram profile URL (domain-like string must NOT become @google.com)
      "Row 1 Bad IG,google.com,50000,4.2%,r1@example.com,10000,20000,10000,Paid,https://inv.example/1",
      // 2. Negative follower count
      "Row 2 Neg Followers,https://instagram.com/row2_ok,-5000,4.2%,r2@example.com,10000,20000,10000,Paid,https://inv.example/2",
      // 3. Non-numeric follower count
      "Row 3 Text Followers,https://instagram.com/row3_ok,not_a_number,4.2%,r3@example.com,10000,20000,10000,Paid,https://inv.example/3",
      // 4. Negative campaign cost
      "Row 4 Neg Cost,https://instagram.com/row4_ok,50000,4.2%,r4@example.com,-1000,20000,21000,Paid,https://inv.example/4",
      // 5. Invalid non-numeric campaign cost
      "Row 5 Bad Cost,https://instagram.com/row5_ok,50000,4.2%,r5@example.com,invalid_cost,20000,10000,Paid,https://inv.example/5",
      // 6. Unsupported payment status
      "Row 6 Bad Pay,https://instagram.com/row6_ok,50000,4.2%,r6@example.com,10000,20000,10000,Bounced,https://inv.example/6",
      // 7. Invoice Received with invalid invoice URL
      "Row 7 Bad Inv,https://instagram.com/row7_ok,50000,4.2%,r7@example.com,10000,20000,10000,Invoice Received,not-a-valid-url",
      // 8. Inconsistent financial calculation + invalid email
      "Row 8 Mismatch,https://instagram.com/row8_ok,0,4.2%,bad-email,10000,30000,5000,Paid,https://inv.example/8",
    ].join("\n");

    const parsed = parseCsvText(csv);
    const suggestions = suggestColumnMappings(parsed.headers, parsed.rows);
    const mapping = mappingRecordFromSuggestions(suggestions);
    const analysis = analyzeImportDataset(parsed.rows, mapping, [], {});

    expect(analysis.rows).toHaveLength(8);

    // 1. Invalid Instagram profile URL -> invalid, original value preserved
    expect(analysis.rows[0].classification).toBe("invalid");
    expect(analysis.rows[0].normalized.handle).toBeNull();
    expect(analysis.rows[0].raw["Instagram Profile URL"]).toBe("google.com");
    expect(analysis.rows[0].cellIssues?.some((c) => c.column === "Instagram Profile URL" && c.value === "google.com" && c.severity === "error")).toBe(true);

    // 2. Negative followers -> invalid, not coerced to 0
    expect(analysis.rows[1].classification).toBe("invalid");
    expect(analysis.rows[1].normalized.followers).toBeNull();
    expect(analysis.rows[1].raw["Followers"]).toBe("-5000");
    expect(analysis.rows[1].cellIssues?.some((c) => c.column === "Followers" && c.value === "-5000" && c.severity === "error")).toBe(true);

    // 3. Non-numeric followers -> invalid, not coerced to 0
    expect(analysis.rows[2].classification).toBe("invalid");
    expect(analysis.rows[2].normalized.followers).toBeNull();
    expect(analysis.rows[2].raw["Followers"]).toBe("not_a_number");
    expect(analysis.rows[2].cellIssues?.some((c) => c.column === "Followers" && c.value === "not_a_number" && c.severity === "error")).toBe(true);

    // 4. Negative campaign cost -> invalid, original preserved
    expect(analysis.rows[3].classification).toBe("invalid");
    expect(analysis.rows[3].raw["Cost to Influencer"]).toBe("-1000");
    expect(analysis.rows[3].cellIssues?.some((c) => c.column === "Cost to Influencer" && c.value === "-1000" && c.severity === "error")).toBe(true);

    // 5. Non-numeric campaign cost -> invalid, original preserved
    expect(analysis.rows[4].classification).toBe("invalid");
    expect(analysis.rows[4].raw["Cost to Influencer"]).toBe("invalid_cost");
    expect(analysis.rows[4].cellIssues?.some((c) => c.column === "Cost to Influencer" && c.value === "invalid_cost" && c.severity === "error")).toBe(true);

    // 6. Unsupported payment status -> requires_review with cellIssue
    expect(analysis.rows[5].classification).toBe("requires_review");
    expect(analysis.rows[5].raw["Payment Status"]).toBe("Bounced");
    expect(analysis.rows[5].cellIssues?.some((c) => c.column === "Payment Status" && c.value === "Bounced" && c.severity === "warning")).toBe(true);

    // 7. Invoice Received + invalid URL -> invalid with cellIssue
    expect(analysis.rows[6].classification).toBe("invalid");
    expect(analysis.rows[6].raw["Invoice Link"]).toBe("not-a-valid-url");
    expect(analysis.rows[6].cellIssues?.some((c) => c.column === "Invoice Link" && c.value === "not-a-valid-url" && c.severity === "error")).toBe(true);

    // 8. Inconsistent financial calculation + invalid email + valid zero followers preserved
    expect(analysis.rows[7].classification).toBe("invalid");
    expect(analysis.rows[7].normalized.followers).toBe(0);
    expect(analysis.rows[7].financial?.inconsistent).toBe(true);
    expect(analysis.rows[7].raw["Email"]).toBe("bad-email");
    expect(analysis.rows[7].cellIssues?.some((c) => c.column === "Email" && c.value === "bad-email" && c.severity === "error")).toBe(true);
    expect(analysis.rows[7].cellIssues?.some((c) => c.column === "Profit" && c.severity === "warning")).toBe(true);
  });
});
