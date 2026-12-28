import { describe, expect, it } from "vitest";
import { computeRowFinancials, parseFinancialCell } from "@/lib/import/financial-calc";

describe("parseFinancialCell", () => {
  it("treats zero as a valid numeric amount", () => {
    expect(parseFinancialCell("0", "INR")).toEqual({ amount: 0, currency: "INR" });
    expect(parseFinancialCell("₹0")).toEqual({ amount: 0, currency: "INR" });
  });

  it("treats empty cells and placeholders as null", () => {
    expect(parseFinancialCell("", "INR")).toEqual({ amount: null, currency: null });
    expect(parseFinancialCell("   ")).toEqual({ amount: null, currency: null });
    expect(parseFinancialCell("-")).toEqual({ amount: null, currency: null });
    expect(parseFinancialCell("N/A")).toEqual({ amount: null, currency: null });
  });

  it("normalizes Indian and international currencies, abbreviations, and negatives", () => {
    expect(parseFinancialCell("₹15,000")).toEqual({ amount: 15000, currency: "INR" });
    expect(parseFinancialCell("Rs. 1.5L")).toEqual({ amount: 150000, currency: "INR" });
    expect(parseFinancialCell("$2.5K")).toEqual({ amount: 2500, currency: "USD" });
    expect(parseFinancialCell("-₹5,000")).toEqual({ amount: -5000, currency: "INR" });
    expect(parseFinancialCell("(₹3,200)")).toEqual({ amount: -3200, currency: "INR" });
  });
});

describe("computeRowFinancials", () => {
  it("derives Profit = Cost to Client - Cost to Influencer", () => {
    const res = computeRowFinancials({
      "Cost to Client": "₹50,000",
      Cost: "₹35,000",
    });
    expect(res.costToClient).toBe(50000);
    expect(res.costToInfluencer).toBe(35000);
    expect(res.profit).toBe(15000);
    expect(res.derivedField).toBe("profit");
    expect(res.status).toBe("auto_calculated");
    expect(res.isLoss).toBe(false);
    expect(res.inconsistent).toBe(false);
  });

  it("derives Cost to Influencer = Cost to Client - Profit", () => {
    const res = computeRowFinancials({
      "Cost to Client": "40000",
      Profit: "12000",
    });
    expect(res.costToInfluencer).toBe(28000);
    expect(res.derivedField).toBe("costToInfluencer");
    expect(res.status).toBe("auto_calculated");
  });

  it("derives Cost to Client = Cost to Influencer + Profit", () => {
    const res = computeRowFinancials({
      Cost: "20000",
      Profit: "5000",
    });
    expect(res.costToClient).toBe(25000);
    expect(res.derivedField).toBe("costToClient");
    expect(res.status).toBe("auto_calculated");
  });

  it("treats zero as a valid value for derivation", () => {
    const barter = computeRowFinancials({
      "Cost to Client": "10000",
      Cost: "0",
    });
    expect(barter.profit).toBe(10000);
    expect(barter.derivedField).toBe("profit");
    expect(barter.status).toBe("auto_calculated");

    const zeroClient = computeRowFinancials({
      "Cost to Client": "0",
      Cost: "5000",
    });
    expect(zeroClient.profit).toBe(-5000);
    expect(zeroClient.isLoss).toBe(true);
    expect(zeroClient.derivedField).toBe("profit");
  });

  it("allows negative profit and flags it as a loss", () => {
    const res = computeRowFinancials({
      "Cost to Client": "₹10,000",
      Cost: "₹14,000",
    });
    expect(res.profit).toBe(-4000);
    expect(res.isLoss).toBe(true);
    expect(res.status).toBe("auto_calculated");
    expect(res.errors).toHaveLength(0);
  });

  it("does not derive when fewer than two valid values exist", () => {
    const oneVal = computeRowFinancials({ Cost: "15000", Profit: "" });
    expect(oneVal.costToClient).toBeNull();
    expect(oneVal.profit).toBeNull();
    expect(oneVal.derivedField).toBeNull();
    expect(oneVal.status).toBe("incomplete");

    const zeroVals = computeRowFinancials({ Name: "Creator" });
    expect(zeroVals.status).toBe("incomplete");
    expect(zeroVals.derivedField).toBeNull();
  });

  it("flags inconsistent 3-value rows without overwriting original spreadsheet values", () => {
    const res = computeRowFinancials({
      "Cost to Client": "50000",
      Cost: "30000",
      Profit: "10000",
    });
    expect(res.inconsistent).toBe(true);
    expect(res.status).toBe("inconsistent");
    expect(res.costToClient).toBe(50000);
    expect(res.costToInfluencer).toBe(30000);
    expect(res.profit).toBe(10000);
    expect(res.warnings[0]).toMatch(/Financial mismatch/i);
  });

  it("validates consistent 3-value rows cleanly", () => {
    const res = computeRowFinancials({
      "Cost to Client": "50000",
      Cost: "30000",
      Profit: "20000",
    });
    expect(res.inconsistent).toBe(false);
    expect(res.status).toBe("complete");
    expect(res.derivedField).toBeNull();
    expect(res.warnings).toHaveLength(0);
  });

  it("rejects negative Cost to Influencer or Cost to Client", () => {
    const res = computeRowFinancials({
      "Cost to Client": "-1000",
      Cost: "500",
    });
    expect(res.status).toBe("invalid");
    expect(res.errors.length).toBeGreaterThan(0);
  });
});
