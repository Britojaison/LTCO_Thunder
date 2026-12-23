"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useOptimistic, useRef, useState, useTransition } from "react";
import { MAX_PIPELINE_BOARDS, type DealRow, type Stage } from "@/lib/services/deals";
import { createStageAction, deleteStageAction, moveDealAction } from "../../deal-actions";
import { btnPrimary, compactInputCls } from "@/components/ui";

type DragPayload = { kind: "deal"; dealId: string };

type BoardProps = {
  campaignId: string;
  stages: Stage[];
  deals: DealRow[];
  avatarUrls: Record<string, string>;
};

const initialsFor = (name?: string | null) =>
  (name || "?").trim().split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join("") || "?";

function CreatorAvatar({ name, src }: { name: string; src?: string }) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const showImage = Boolean(src && failedSrc !== src);

  return (
    <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[#E4E4E7] bg-[#F4F4F5] text-[10px] font-medium text-[#18181B]">
      {showImage ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt={name}
          draggable={false}
          referrerPolicy="no-referrer"
          onError={() => setFailedSrc(src ?? null)}
          className="h-full w-full object-cover"
        />
      ) : (
        initialsFor(name)
      )}
    </span>
  );
}

export function Board({ campaignId, stages, deals, avatarUrls }: BoardProps) {
  const router = useRouter();
  const [optimisticDeals, applyMoveDeal] = useOptimistic(
    deals,
    (state, m: { dealId: string; stageId: string }) =>
      state.map((d) => (d.id === m.dealId ? { ...d, stage_id: m.stageId } : d)),
  );
  const [optimisticStages, applyStageAction] = useOptimistic(
    stages,
    (state, action: { type: "delete"; stageId: string }) => state.filter((s) => s.id !== action.stageId),
  );

  const [error, setError] = useState<string>();
  const [draggingKey, setDraggingKey] = useState<string>();
  const [overStageId, setOverStageId] = useState<string>();
  const [creatingAfterId, setCreatingAfterId] = useState<string | null>(null);
  const [newBoardName, setNewBoardName] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const [mutatingStage, startStageTransition] = useTransition();
  const dragRef = useRef<DragPayload | null>(null);

  const moveDeal = (dealId: string, stageId: string) => {
    const deal = optimisticDeals.find((d) => d.id === dealId);
    if (!deal || deal.stage_id === stageId) return;
    setError(undefined);
    startTransition(async () => {
      applyMoveDeal({ dealId, stageId });
      const res = await moveDealAction(dealId, stageId);
      if (res.error) setError(res.error);
    });
  };

  const handleDropOnStage = (e: React.DragEvent<HTMLElement>, stageId: string) => {
    e.preventDefault();
    setOverStageId(undefined);
    let payload = dragRef.current;
    if (!payload) {
      try {
        const raw = e.dataTransfer.getData("text/plain");
        if (raw) payload = JSON.parse(raw) as DragPayload;
      } catch {
        payload = null;
      }
    }
    dragRef.current = null;
    setDraggingKey(undefined);
    if (payload?.kind === "deal") {
      moveDeal(payload.dealId, stageId);
    }
  };

  const handleCreateBoard = (e: React.FormEvent) => {
    e.preventDefault();
    if (optimisticStages.length >= MAX_PIPELINE_BOARDS) {
      setError(`Maximum ${MAX_PIPELINE_BOARDS} boards allowed. Delete a board first.`);
      setCreatingAfterId(null);
      return;
    }
    const name = newBoardName.trim();
    if (!name) return;
    setError(undefined);
    const afterId = creatingAfterId && creatingAfterId !== "__end__" ? creatingAfterId : undefined;
    startStageTransition(async () => {
      const res = await createStageAction(name, afterId);
      if (res.error) {
        setError(res.error);
      } else {
        setCreatingAfterId(null);
        setNewBoardName("");
        router.refresh();
      }
    });
  };

  const handleDeleteBoard = (stageId: string) => {
    if (optimisticStages.length <= 1) {
      setError("Keep at least one board in the pipeline.");
      return;
    }
    setError(undefined);
    setConfirmDeleteId(null);
    startStageTransition(async () => {
      applyStageAction({ type: "delete", stageId });
      const res = await deleteStageAction(stageId);
      if (res.error) {
        setError(res.error);
      } else {
        router.refresh();
      }
    });
  };

  return (
    <div className="space-y-3.5">
      {error && (
        <p className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-sm text-[#DC2626]">
          {error}
        </p>
      )}

      {/* 4-column board grid */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        {optimisticStages.map((s) => {
          const cards = optimisticDeals.filter((d) => d.stage_id === s.id);
          const isOver = overStageId === s.id;
          const isConfirmingDelete = confirmDeleteId === s.id;
          const atBoardLimit = optimisticStages.length >= MAX_PIPELINE_BOARDS;

          return (
            <Fragment key={s.id}>
              <section
                onDragOver={(e) => {
                  e.preventDefault();
                  if (overStageId !== s.id) setOverStageId(s.id);
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                    setOverStageId((curr) => (curr === s.id ? undefined : curr));
                  }
                }}
                onDrop={(e) => handleDropOnStage(e, s.id)}
                className={`glass-card flex flex-col rounded-[20px] p-3.5 transition-colors ${
                  isOver ? "border-[#FA7929]/80 bg-[#FA7929]/[0.09] ring-1 ring-[#FA7929]/40" : ""
                }`}
              >
                <header className="flex items-center justify-between gap-2">
                  <h3 className="min-w-0 truncate text-sm font-medium text-[#18181B]" title={s.name}>
                    {s.name}
                  </h3>

                  {isConfirmingDelete ? (
                    <div className="flex shrink-0 items-center gap-1.5 text-xs">
                      <button
                        type="button"
                        disabled={mutatingStage}
                        onClick={() => handleDeleteBoard(s.id)}
                        className="rounded-md bg-red-500/20 px-2 py-0.5 font-medium text-[#DC2626] transition hover:bg-red-500/30"
                      >
                        Delete
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="rounded-md px-1.5 py-0.5 text-[#71717A] transition hover:text-[#18181B]"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <div className="flex shrink-0 items-center gap-1">
                      {!atBoardLimit && (
                        <button
                          type="button"
                          title={`Create board after ${s.name}`}
                          aria-label={`Create board after ${s.name}`}
                          onClick={() => {
                            setConfirmDeleteId(null);
                            setCreatingAfterId(s.id);
                            setNewBoardName("");
                          }}
                          className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[#3F3F46] transition hover:bg-[#F4F4F5] hover:text-[#18181B]"
                        >
                          <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" className="h-3.5 w-3.5">
                            <path d="M8 3.25v9.5M3.25 8h9.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                          </svg>
                        </button>
                      )}
                      <button
                        type="button"
                        title={`Delete ${s.name} board`}
                        aria-label={`Delete ${s.name} board`}
                        onClick={() => {
                          setCreatingAfterId(null);
                          if (cards.length > 0) {
                            setConfirmDeleteId(s.id);
                          } else {
                            handleDeleteBoard(s.id);
                          }
                        }}
                        className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[#3F3F46] transition hover:bg-red-500/15 hover:text-[#DC2626]"
                      >
                        <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" className="h-3.5 w-3.5">
                          <path
                            d="M2.5 4.25h11M6 4.25V3a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v1.25M12.25 4.25l-.6 8.1a1.25 1.25 0 0 1-1.246 1.15H5.596a1.25 1.25 0 0 1-1.246-1.15l-.6-8.1"
                            stroke="currentColor"
                            strokeWidth="1.35"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                      </button>
                    </div>
                  )}
                </header>

                <div className="pipeline-scroll mt-2.5 flex max-h-[240px] flex-col gap-1 overflow-y-auto pr-1 md:h-[196px] md:max-h-[196px]">
                  {cards.map((d) => {
                    const key = `deal:${d.id}`;
                    const avatarSrc = d.influencer?.id ? avatarUrls[d.influencer.id] : undefined;
                    return (
                      <article
                        key={d.id}
                        draggable
                        onDragStart={(e) => {
                          const payload: DragPayload = { kind: "deal", dealId: d.id };
                          dragRef.current = payload;
                          e.dataTransfer.setData("text/plain", JSON.stringify(payload));
                          e.dataTransfer.effectAllowed = "move";
                          setDraggingKey(key);
                        }}
                        onDragEnd={() => {
                          dragRef.current = null;
                          setDraggingKey(undefined);
                        }}
                        className={`group flex min-h-[36px] shrink-0 min-w-0 cursor-grab items-center gap-2.5 rounded-xl px-1.5 py-0.5 transition hover:bg-[#F8F9FB] active:cursor-grabbing md:h-[36px] ${
                          draggingKey === key ? "opacity-40" : ""
                        }`}
                      >
                        <CreatorAvatar name={d.influencer?.name ?? "–"} src={avatarSrc} />
                        <div className="min-w-0 flex-1">
                          <Link
                            href={`/campaigns/${campaignId}/deals/${d.id}`}
                            draggable={false}
                            title={d.influencer?.name}
                            className="block truncate text-[13px] font-normal leading-4 text-[#18181B] transition hover:text-[#FA7929]"
                          >
                            {d.influencer?.name ?? "–"}
                          </Link>
                          <p className="truncate text-[11px] leading-[14px] text-[#71717A]" title={`@${d.influencer?.handle}`}>
                            @{d.influencer?.handle ?? "–"}
                          </p>
                          <label className="mt-1 block md:hidden">
                            <span className="sr-only">Move to board</span>
                            <select
                              value={d.stage_id ?? ""}
                              onChange={(e) => moveDeal(d.id, e.target.value)}
                              className="w-full rounded-md border border-[#E4E4E7] bg-[#FFFFFF] px-1.5 py-1 text-xs text-[#18181B]"
                            >
                              {optimisticStages.map((st) => (
                                <option key={st.id} value={st.id}>
                                  {st.name}
                                </option>
                              ))}
                            </select>
                          </label>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>

              {creatingAfterId === s.id && (
                <form
                  onSubmit={handleCreateBoard}
                  className="glass-card flex flex-col justify-between rounded-[20px] border-[#FA7929]/50 p-3.5 md:h-[260px]"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium text-[#18181B]">New board</span>
                      <button
                        type="button"
                        aria-label="Cancel new board"
                        onClick={() => {
                          setCreatingAfterId(null);
                          setNewBoardName("");
                        }}
                        className="text-xs text-[#71717A] hover:text-[#18181B]"
                      >
                        Cancel
                      </button>
                    </div>
                    <input
                      autoFocus
                      required
                      maxLength={50}
                      value={newBoardName}
                      onChange={(e) => setNewBoardName(e.target.value)}
                      placeholder="Board name (e.g. Samples sent)"
                      className={`${compactInputCls} mt-4 w-full`}
                    />
                  </div>
                  <button type="submit" disabled={mutatingStage || !newBoardName.trim()} className={`${btnPrimary} h-9 w-full`}>
                    {mutatingStage ? "Creating..." : "Create board"}
                  </button>
                </form>
              )}
            </Fragment>
          );
        })}
      </div>
    </div>
  );
}
