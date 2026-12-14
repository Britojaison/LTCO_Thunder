"use client";

import { useState, useTransition } from "react";
import { ThunderLoader } from "@/components/ui/thunder-loader";
import { updateProductAction } from "../../deal-actions";

/** Inline product editor for the campaign table: type, then press Enter or click away to save. */
export function ProductCell({ dealId, value, listId }: { dealId: string; value: string | null; listId: string }) {
  const [v, setV] = useState(value ?? "");
  const [state, setState] = useState<"idle" | "saved" | "error">("idle");
  const [err, setErr] = useState<string>();
  const [pending, start] = useTransition();
  const save = () => {
    if ((value ?? "") === v.trim()) return;
    start(async () => {
      const r = await updateProductAction(dealId, v);
      if (r.error) { setState("error"); setErr(r.error); } else { setState("saved"); setTimeout(() => setState("idle"), 1200); }
    });
  };
  return (
    <span className="block">
      <input type="text" value={v} list={listId} placeholder="Add product" aria-label="Product"
        onChange={(e) => { setV(e.target.value); setState("idle"); }}
        onBlur={save} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
        style={{ backgroundColor: state === "error" ? "rgba(239, 68, 68, 0.14)" : "#1c1b22", color: "#ffffff", colorScheme: "dark" }}
        className={`w-36 rounded-lg border px-2.5 py-1.5 text-xs text-white placeholder:text-zinc-400 outline-none transition focus:border-[#FA7929] ${
          state === "error"
            ? "border-red-400/70"
            : "border-white/15 hover:border-white/25"
        }`} />
      {pending && <ThunderLoader variant="inline" logoSize={16} showProgress={false} showText={false} message="Saving product" className="ml-1" />}
      {state === "saved" && <span className="ml-1.5 text-[10px] text-emerald-400">saved</span>}
      {state === "error" && <span className="mt-0.5 block text-[10px] text-red-400">{err}</span>}
    </span>
  );
}
