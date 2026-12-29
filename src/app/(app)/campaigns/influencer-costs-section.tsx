"use client";

import { useMemo, useState } from "react";
import { computeRowFinancials, type RowFinancialCalculation } from "@/lib/import/financial-calc";
import { Card, inputCls } from "@/components/ui";

export type CampaignCostDealItem = {
  id: string;
  client_price: number | null;
  payout: number | null;
  margin: number | null;
  influencer?: {
    id: string;
    name: string;
    handle: string;
  };
};

type DealCostDraft = {
  dealId: string;
  influencerName: string;
  handle: string;
  costToClient: string;
  costToInfluencer: string;
  profit: string;
};

function formatInr(n: number | null): string {
  if (n === null) return "—";
  const sign = n < 0 ? "-" : "";
  return `${sign}₹${Math.abs(n).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

function buildInitialDrafts(
  deals: CampaignCostDealItem[],
  restoredJson?: string,
): DealCostDraft[] {
  let restoredMap = new Map<
    string,
    { costToClient: string; costToInfluencer: string; profit: string }
  >();
  if (restoredJson) {
    try {
      const parsed = JSON.parse(restoredJson) as Array<{
        dealId?: string;
        costToClient?: string;
        costToInfluencer?: string;
        profit?: string;
      }>;
      if (Array.isArray(parsed)) {
        restoredMap = new Map(
          parsed
            .filter((r) => typeof r.dealId === "string")
            .map((r) => [
              r.dealId!,
              {
                costToClient: typeof r.costToClient === "string" ? r.costToClient : "",
                costToInfluencer:
                  typeof r.costToInfluencer === "string" ? r.costToInfluencer : "",
                profit: typeof r.profit === "string" ? r.profit : "",
              },
            ]),
        );
      }
    } catch {
      // Ignore malformed restore payload
    }
  }

  return deals.map((d) => {
    const restored = restoredMap.get(d.id);
    return {
      dealId: d.id,
      influencerName: d.influencer?.name || "Unnamed influencer",
      handle: d.influencer?.handle || "",
      costToClient:
        restored?.costToClient ??
        (d.client_price !== null && d.client_price !== undefined ? String(d.client_price) : ""),
      costToInfluencer:
        restored?.costToInfluencer ??
        (d.payout !== null && d.payout !== undefined ? String(d.payout) : ""),
      profit: restored?.profit ?? "",
    };
  });
}

export function InfluencerCostsSection({
  deals,
  restoredJson,
}: {
  deals: CampaignCostDealItem[];
  restoredJson?: string;
}) {
  const [drafts, setDrafts] = useState<DealCostDraft[]>(() =>
    buildInitialDrafts(deals, restoredJson),
  );

  const computed = useMemo(() => {
    return drafts.map((row) => {
      const calc: RowFinancialCalculation = computeRowFinancials({
        "Cost to Client": row.costToClient,
        "Cost to Influencer": row.costToInfluencer,
        Profit: row.profit,
      });
      const isCostAdded =
        calc.errors.length === 0 &&
        calc.costToClient !== null &&
        calc.costToInfluencer !== null;
      return { row, calc, isCostAdded };
    });
  }, [drafts]);

  const summary = useMemo(() => {
    let totalClient = 0;
    let totalInfluencer = 0;
    let hasClient = false;
    let hasInfluencer = false;
    let addedCount = 0;

    for (const { calc, isCostAdded } of computed) {
      if (isCostAdded) addedCount += 1;
      if (calc.costToClient !== null) {
        totalClient += calc.costToClient;
        hasClient = true;
      }
      if (calc.costToInfluencer !== null) {
        totalInfluencer += calc.costToInfluencer;
        hasInfluencer = true;
      }
    }

    const totalProfit =
      hasClient && hasInfluencer ? Math.round((totalClient - totalInfluencer) * 100) / 100 : null;

    return {
      addedCount,
      totalCount: computed.length,
      totalClient: hasClient ? Math.round(totalClient * 100) / 100 : null,
      totalInfluencer: hasInfluencer ? Math.round(totalInfluencer * 100) / 100 : null,
      totalProfit,
    };
  }, [computed]);

  const serializedPayload = useMemo(
    () =>
      JSON.stringify(
        drafts.map((d) => ({
          dealId: d.dealId,
          influencerName: d.influencerName,
          costToClient: d.costToClient,
          costToInfluencer: d.costToInfluencer,
          profit: d.profit,
        })),
      ),
    [drafts],
  );

  function updateField(
    dealId: string,
    field: "costToClient" | "costToInfluencer" | "profit",
    value: string,
  ) {
    setDrafts((prev) =>
      prev.map((d) => (d.dealId === dealId ? { ...d, [field]: value } : d)),
    );
  }

  return (
    <Card
      title="Influencer Costs"
      actions={
        computed.length > 0 ? (
          <span className="text-xs font-medium text-[#71717A]">
            {summary.addedCount} of {summary.totalCount} Cost Added
          </span>
        ) : undefined
      }
    >
      <input type="hidden" name="deal_costs_json" value={serializedPayload} />

      {computed.length === 0 ? (
        <p className="text-sm text-[#71717A]">
          No influencers are associated with this campaign yet.
        </p>
      ) : (
        <div className="space-y-4">
          <div className="space-y-3">
            {computed.map(({ row, calc, isCostAdded }) => {
              const clientDisplay =
                row.costToClient.trim() !== ""
                  ? row.costToClient
                  : calc.derivedField === "costToClient" && calc.costToClient !== null
                    ? String(calc.costToClient)
                    : "";
              const influencerDisplay =
                row.costToInfluencer.trim() !== ""
                  ? row.costToInfluencer
                  : calc.derivedField === "costToInfluencer" && calc.costToInfluencer !== null
                    ? String(calc.costToInfluencer)
                    : "";
              const profitDisplay =
                row.profit.trim() !== ""
                  ? row.profit
                  : calc.derivedField === "profit" && calc.profit !== null
                    ? String(calc.profit)
                    : "";

              return (
                <div
                  key={row.dealId}
                  className="rounded-xl border border-[#E5E7EB] bg-[#FAFAFA] p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-sm font-semibold text-[#18181B]">
                        {row.influencerName}
                      </span>
                      {row.handle && (
                        <span className="ml-2 font-mono text-xs text-[#71717A]">
                          @{row.handle}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {calc.status === "auto_calculated" && (
                        <span className="rounded-full bg-[#EFF6FF] px-2.5 py-0.5 text-[11px] font-medium text-[#2563EB]">
                          Auto-calculated
                        </span>
                      )}
                      {calc.isLoss && (
                        <span className="rounded-full bg-[#FEE2E2] px-2.5 py-0.5 text-[11px] font-medium text-[#DC2626]">
                          Loss
                        </span>
                      )}
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                          isCostAdded
                            ? "bg-[#DCFCE7] text-[#16A34A]"
                            : "bg-[#FEF3C7] text-[#D97706]"
                        }`}
                      >
                        {isCostAdded ? "Cost Added" : "Cost Pending"}
                      </span>
                    </div>
                  </div>

                  <div className="mt-3 grid gap-3 sm:grid-cols-3">
                    <label className="block space-y-1 text-xs">
                      <span className="font-medium text-[#52525B]">
                        Cost to Client
                        {calc.derivedField === "costToClient" && (
                          <span className="ml-1.5 text-[11px] font-normal text-[#2563EB]">
                            (Auto-calculated)
                          </span>
                        )}
                      </span>
                      <input
                        type="text"
                        inputMode="decimal"
                        placeholder="Empty"
                        value={clientDisplay}
                        onChange={(e) => updateField(row.dealId, "costToClient", e.target.value)}
                        className={inputCls}
                      />
                    </label>

                    <label className="block space-y-1 text-xs">
                      <span className="font-medium text-[#52525B]">
                        Cost to Influencer
                        {calc.derivedField === "costToInfluencer" && (
                          <span className="ml-1.5 text-[11px] font-normal text-[#2563EB]">
                            (Auto-calculated)
                          </span>
                        )}
                      </span>
                      <input
                        type="text"
                        inputMode="decimal"
                        placeholder="Empty"
                        value={influencerDisplay}
                        onChange={(e) =>
                          updateField(row.dealId, "costToInfluencer", e.target.value)
                        }
                        className={inputCls}
                      />
                    </label>

                    <label className="block space-y-1 text-xs">
                      <span className="font-medium text-[#52525B]">
                        Profit
                        {calc.derivedField === "profit" && (
                          <span className="ml-1.5 text-[11px] font-normal text-[#2563EB]">
                            (Auto-calculated)
                          </span>
                        )}
                      </span>
                      <input
                        type="text"
                        inputMode="decimal"
                        placeholder="Auto-calculated"
                        value={profitDisplay}
                        onChange={(e) => updateField(row.dealId, "profit", e.target.value)}
                        className={inputCls}
                      />
                    </label>
                  </div>

                  {calc.errors.length > 0 && (
                    <div className="mt-2 space-y-0.5 text-xs text-[#DC2626]" role="alert">
                      {calc.errors.map((err) => (
                        <p key={err}>{err}</p>
                      ))}
                    </div>
                  )}

                  {calc.warnings.length > 0 && (
                    <div className="mt-2 space-y-0.5 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2 text-xs text-[#B45309]">
                      {calc.warnings.map((w) => (
                        <p key={w}>{w}</p>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E5E7EB] bg-white px-4 py-3 text-xs">
            <span className="font-medium text-[#52525B]">Campaign Cost Summary</span>
            <div className="flex flex-wrap items-center gap-4 text-[#18181B]">
              <span>
                Client: <strong>{formatInr(summary.totalClient)}</strong>
              </span>
              <span>
                Influencer: <strong>{formatInr(summary.totalInfluencer)}</strong>
              </span>
              <span>
                Profit:{" "}
                <strong
                  className={
                    summary.totalProfit !== null && summary.totalProfit < 0
                      ? "text-[#DC2626]"
                      : undefined
                  }
                >
                  {formatInr(summary.totalProfit)}
                </strong>
              </span>
            </div>
          </div>
        </div>
      )}
    </Card>
  );
}
