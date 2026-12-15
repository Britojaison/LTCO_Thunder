import type { ComponentProps, ReactNode } from "react";

const inputBase =
  "min-w-0 w-full rounded-xl border border-white/15 bg-white/[0.06] px-3 text-sm text-zinc-100 shadow-inner placeholder:text-zinc-400 outline-none backdrop-blur-sm transition focus:border-[#FA7929] focus:ring-2 focus:ring-[#FA7929]/25 disabled:bg-white/[0.03]";
export const inputCls = `${inputBase} py-2`;
export const compactInputCls = `${inputBase} h-9 py-1.5`;
export const filterSelectCls =
  "h-10 min-w-0 w-full rounded-xl border border-white/15 bg-[#16151c] px-3.5 text-sm text-zinc-100 outline-none transition-all hover:border-white/25 focus:border-[#FA7929] focus:ring-2 focus:ring-[#FA7929]/25";
export const pillControlCls =
  "h-9 appearance-none rounded-full border border-white/15 bg-white/[0.07] px-4 text-xs sm:text-sm font-normal text-zinc-100 shadow-[0_4px_14px_rgba(0,0,0,0.25),inset_0_1px_0_rgba(255,255,255,0.12)] backdrop-blur-md transition hover:border-white/25 hover:bg-white/[0.12]";
export const pillSelectCls =
  `${pillControlCls} cursor-pointer pr-8 outline-none focus:border-[#FA7929] [&>option]:bg-[#16151c] [&>option]:text-zinc-100`;
export const btnPrimary =
  "inline-flex h-[42px] items-center justify-center rounded-[15px] bg-[radial-gradient(142.61%_59.77%_at_50%_50%,#FC7312_0%,#F1A522_100%)] px-5 text-sm font-normal text-white shadow-[0_6px_16px_rgba(252,115,18,0.26),inset_0_1px_0_rgba(255,255,255,0.4)] transition hover:brightness-105 hover:shadow-[0_8px_20px_rgba(252,115,18,0.34),inset_0_1px_0_rgba(255,255,255,0.45)] disabled:opacity-50";
export const btnSecondary =
  "inline-flex h-[42px] items-center justify-center rounded-[15px] border border-white/15 bg-white/[0.07] px-5 text-sm font-normal text-zinc-100 shadow-[0_4px_14px_rgba(0,0,0,0.25),inset_0_1px_0_rgba(255,255,255,0.14)] backdrop-blur-md transition hover:bg-white/[0.13] disabled:opacity-50";
export const btnDanger =
  "inline-flex items-center justify-center rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-sm font-medium text-red-300 hover:bg-red-500/20 disabled:opacity-50";

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block min-w-0">
      <span className="text-xs font-medium text-zinc-300">{label}</span>
      <div className="mt-1">{children}</div>
      {hint && <span className="mt-1 block text-xs text-zinc-400">{hint}</span>}
    </label>
  );
}

export function Card({ title, actions, children, className = "" }: { title?: string; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`glass-card p-5 ${className}`}>
      {(title || actions) && (
        <div className="mb-3 flex items-center justify-between gap-2">
          {title && <h2 className="text-sm font-semibold text-zinc-100">{title}</h2>}
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

export function Badge({ children, tone = "zinc" }: { children: ReactNode; tone?: "zinc" | "red" | "green" | "amber" | "blue" }) {
  const tones = {
    zinc: "bg-white/10 text-zinc-200",
    red: "bg-red-500/15 text-red-300",
    green: "border border-[#34D399]/30 bg-[#34D399]/15 text-[#34D399]",
    amber: "bg-amber-500/15 text-amber-300",
    blue: "border border-sky-500/25 bg-sky-500/15 text-sky-300",
  };
  return <span className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs ${tones[tone]}`}>{children}</span>;
}

export function Input(props: ComponentProps<"input">) {
  return <input {...props} className={`${inputCls} ${props.className ?? ""}`} />;
}

export function Checkbox({
  className = "",
  tone = "orange",
  ...props
}: Omit<ComponentProps<"input">, "type"> & { tone?: "orange" | "emerald" }) {
  const checkedCls =
    tone === "emerald"
      ? "peer-checked:border-emerald-500/45 peer-checked:bg-emerald-500/20 peer-checked:text-emerald-300"
      : "peer-checked:border-[#FA7929] peer-checked:bg-[#FA7929] peer-checked:text-white peer-checked:shadow-[0_0_10px_rgba(250,121,41,0.35)]";

  return (
    <span className={`relative inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center ${className}`}>
      <input
        type="checkbox"
        {...props}
        className="peer absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
      />
      <span
        aria-hidden="true"
        className={`flex h-[18px] w-[18px] items-center justify-center rounded-[5px] border border-white/25 bg-white/[0.06] text-transparent transition peer-hover:border-[#FA7929]/75 peer-hover:bg-white/[0.1] peer-focus-visible:ring-2 peer-focus-visible:ring-[#FA7929]/50 peer-disabled:opacity-75 peer-disabled:peer-hover:border-white/25 ${checkedCls}`}
      >
        <svg viewBox="0 0 12 12" fill="none" className="h-3 w-3">
          <path d="M2.5 6.2 4.8 8.5 9.5 3.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
    </span>
  );
}

export function FitScore({ score }: { score: number | string | null }) {
  if (score === null || score === undefined) return <span className="text-xs text-zinc-500">–</span>;
  const n = Number(score);
  const tone =
    n >= 70
      ? "border border-emerald-500/25 bg-emerald-500/15 text-emerald-300"
      : n >= 45
        ? "border border-amber-500/25 bg-amber-500/15 text-amber-300"
        : "border border-white/15 bg-white/10 text-zinc-200";
  return <span className={`inline-flex w-10 items-center justify-center rounded-full py-0.5 text-xs font-medium tabular-nums ${tone}`}>{n}</span>;
}
