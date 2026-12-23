import type { ComponentProps, ReactNode } from "react";

const inputBase =
  "min-w-0 w-full rounded-[12px] border border-[#DCE5EF] bg-[#FFFFFF] px-3 text-sm text-[#1C2430] shadow-xs placeholder:text-[#71717A] outline-none transition focus:border-[#FF7A1A] focus:ring-2 focus:ring-[#FF7A1A]/20 disabled:bg-[#F8F9FB] disabled:text-[#526174]";
export const inputCls = `${inputBase} py-2`;
export const compactInputCls = `${inputBase} h-9 py-1.5`;
export const filterSelectCls =
  "h-10 min-w-0 w-full rounded-[12px] border border-[#DCE5EF] bg-[#FFFFFF] px-3.5 text-sm text-[#1C2430] outline-none transition-all hover:border-[#C5D2E0] focus:border-[#FF7A1A] focus:ring-2 focus:ring-[#FF7A1A]/20";
export const pillControlCls =
  "h-9 appearance-none rounded-full border border-[#DCE5EF] bg-[#FFFFFF] px-4 text-xs sm:text-sm font-normal text-[#1C2430] shadow-xs transition hover:border-[#C5D2E0] hover:bg-[#F8F9FB]";
export const pillSelectCls =
  `${pillControlCls} cursor-pointer pr-8 outline-none focus:border-[#FF7A1A] [&>option]:bg-white [&>option]:text-[#1C2430]`;
export const btnPrimary =
  "inline-flex h-[42px] items-center justify-center rounded-[12px] bg-gradient-to-b from-[#FF952E] to-[#FF7A1A] px-5 text-sm font-medium text-white shadow-[0_2px_8px_rgba(255,122,26,0.28)] transition hover:from-[#FF7A1A] hover:to-[#F06B0C] disabled:opacity-50";
export const btnSecondary =
  "inline-flex h-[42px] items-center justify-center rounded-[12px] border border-[#DCE5EF] bg-[#FFFFFF] px-5 text-sm font-medium text-[#1C2430] shadow-xs transition hover:bg-[#F8F9FB] disabled:opacity-50";
export const btnDanger =
  "inline-flex items-center justify-center rounded-[12px] border border-red-200 bg-red-50 px-4 py-2.5 text-sm font-medium text-[#DC2626] hover:bg-red-100 disabled:opacity-50";

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block min-w-0">
      <span className="text-xs font-medium text-[#1C2430]">{label}</span>
      <div className="mt-1">{children}</div>
      {hint && <span className="mt-1 block text-xs text-[#526174]">{hint}</span>}
    </label>
  );
}

export function Card({ title, actions, children, className = "" }: { title?: string; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`glass-card p-5 ${className}`}>
      {(title || actions) && (
        <div className="mb-3 flex items-center justify-between gap-2">
          {title && <h2 className="text-sm font-semibold text-[#1C2430]">{title}</h2>}
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

export function Badge({ children, tone = "zinc" }: { children: ReactNode; tone?: "zinc" | "red" | "green" | "amber" | "blue" }) {
  const tones = {
    zinc: "border border-[#DCE5EF] bg-[#F8F9FB] text-[#1C2430]",
    red: "border border-red-200 bg-red-50 text-[#DC2626]",
    green: "border border-emerald-200 bg-emerald-50 text-[#15803D]",
    amber: "border border-amber-200 bg-amber-50 text-[#A16207]",
    blue: "border border-sky-200 bg-sky-50 text-sky-700",
  };
  return <span className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${tones[tone]}`}>{children}</span>;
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
      ? "peer-checked:border-emerald-600 peer-checked:bg-emerald-600 peer-checked:text-white"
      : "peer-checked:border-[#FF7A1A] peer-checked:bg-[#FF7A1A] peer-checked:text-white";

  return (
    <span className={`relative inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center ${className}`}>
      <input
        type="checkbox"
        {...props}
        className="peer absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
      />
      <span
        aria-hidden="true"
        className={`flex h-[18px] w-[18px] items-center justify-center rounded-[5px] border border-zinc-300 bg-white text-transparent transition peer-hover:border-[#FF7A1A] peer-focus-visible:ring-2 peer-focus-visible:ring-[#FF7A1A]/40 peer-disabled:opacity-60 ${checkedCls}`}
      >
        <svg viewBox="0 0 12 12" fill="none" className="h-3 w-3">
          <path d="M2.5 6.2 4.8 8.5 9.5 3.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
    </span>
  );
}

export function FitScore({ score }: { score: number | string | null }) {
  if (score === null || score === undefined) return <span className="text-xs text-[#526174]">–</span>;
  const n = Number(score);
  const tone =
    n >= 70
      ? "border border-emerald-200 bg-emerald-50 text-[#15803D]"
      : n >= 45
        ? "border border-amber-200 bg-amber-50 text-[#A16207]"
        : "border border-[#DCE5EF] bg-[#F8F9FB] text-[#1C2430]";
  return <span className={`inline-flex w-10 items-center justify-center rounded-full py-0.5 text-xs font-medium tabular-nums ${tone}`}>{n}</span>;
}
