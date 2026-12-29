import { describe, expect, it, vi } from "vitest";
import { parseUploadedBytes } from "@/lib/import/parser";
import { mappingRecordFromSuggestions, suggestColumnMappings } from "@/lib/import/mapper";
import { analyzeImportDataset } from "@/lib/import/pipeline";
import { apiErrorResponse } from "@/lib/import/api-response";

describe("Test 03 (Spelling Mistakes) resilient parsing & mapping", () => {
  it("parses 03_spelling_mistakes.csv without crashing and allows unresolved columns to reach Review & Map without AI", () => {
    const csv = [
      "Influencr Nmae,Instagrm Handl,Followrs,Engagemnt %,Emial Adress,Phnoe No,Infuencer Fee,Cllient Pric,Paymnt Statuz,Inovice Lnk,Xyzzy Unknown",
      "Aarav Sharma,@aarav_sharma,120000,4.5%,aarav@example.com,+91 98765 43210,15000,25000,Paid,https://inv.example/1,alpha",
      "Meera Nair,https://instagram.com/meera_nair,85K,3.8%,meera@example.com,+91 91234 56789,12000,20000,Pending,,beta",
    ].join("\n");

    const bytes = new TextEncoder().encode(csv);
    const parsed = parseUploadedBytes("03_spelling_mistakes.csv", bytes);

    expect(parsed.fileType).toBe("csv");
    expect(parsed.headers).toHaveLength(11);
    expect(parsed.rows).toHaveLength(2);

    const suggestions = suggestColumnMappings(parsed.headers, parsed.rows);
    expect(suggestions).toHaveLength(11);
    expect(suggestions.find((s) => s.sourceColumn === "Xyzzy Unknown")?.targetField).toBeNull();

    const mapping = mappingRecordFromSuggestions(suggestions);
    // Even with unresolved/misspelled columns, analyzeImportDataset runs cleanly without throwing
    const analysis = analyzeImportDataset(parsed.rows, mapping, [], {});
    expect(analysis.rows).toHaveLength(2);
    expect(analysis.rows[0].raw["Influencr Nmae"]).toBe("Aarav Sharma");
  });

  it("handles null/undefined row cells and non-string headers in suggestColumnMappings without throwing", () => {
    const suggestions = suggestColumnMappings(
      ["Influencr Nmae", "", "Unknown Header ???"],
      [{ "Influencr Nmae": "Aarav" }],
    );
    expect(suggestions).toHaveLength(3);
    expect(suggestions[1].targetField).toBeNull();
    expect(suggestions[2].targetField).toBeNull();
  });

  it("logs unhandled errors in apiErrorResponse and returns an actionable message", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = apiErrorResponse(new TypeError("Cannot read properties of undefined (reading 'trim')"));
    expect(res.status).toBe(500);
    const body = (await res.json()) as { error: string; code?: string };
    expect(body.error).not.toBe("Unexpected error processing import request.");
    expect(body.error).toContain("Cannot read properties of undefined");
    expect(body.code).toBe("internal_error");
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });
});
