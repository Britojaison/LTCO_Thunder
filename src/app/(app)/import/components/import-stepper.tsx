"use client";

import { IconCheck } from "./import-icons";

export type WizardStep = 1 | 2 | 3 | 4;

const WIZARD_STEPS: { num: WizardStep; label: string; shortLabel: string }[] = [
  { num: 1, label: "Upload", shortLabel: "Upload" },
  { num: 2, label: "Map Columns", shortLabel: "Map" },
  { num: 3, label: "Review & Validate", shortLabel: "Review" },
  { num: 4, label: "Confirm & Import", shortLabel: "Confirm" },
];

export function ImportStepper({
  currentStep,
  isCompleted,
  skipMapStep,
  disabled,
  onSelectStep,
}: {
  currentStep: WizardStep;
  isCompleted: boolean;
  skipMapStep: boolean;
  disabled?: boolean;
  onSelectStep: (step: WizardStep) => void;
}) {
  return (
    <nav
      aria-label="Import progress"
      className="rounded-xl border border-[#27272A] bg-[#141418] px-4 py-3"
    >
      <ol className="flex items-center justify-between gap-2 overflow-x-auto">
        {WIZARD_STEPS.map((step, idx) => {
          const completed = isCompleted || currentStep > step.num;
          const active = !isCompleted && currentStep === step.num;
          const canJump =
            !disabled &&
            !isCompleted &&
            step.num < currentStep &&
            !(skipMapStep && step.num === 2);

          const badge = (
            <span
              className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold transition-colors duration-200 ${
                completed
                  ? "bg-[#22C55E]/15 text-[#22C55E] ring-1 ring-[#22C55E]/40"
                  : active
                    ? "bg-[#FF7A1A] text-[#0C0C0F]"
                    : "border border-[#27272A] bg-[#1C1C21] text-[#A1A1AA]"
              }`}
            >
              {completed ? <IconCheck className="h-3.5 w-3.5" /> : step.num}
            </span>
          );

          const inner = (
            <>
              {badge}
              <span
                className={`whitespace-nowrap text-[13px] transition-colors duration-200 ${
                  active
                    ? "font-semibold text-[#F4F4F5]"
                    : completed
                      ? "font-medium text-[#F4F4F5]"
                      : "font-normal text-[#A1A1AA]"
                }`}
              >
                <span className="hidden sm:inline">{step.label}</span>
                <span className="sm:hidden">{step.shortLabel}</span>
              </span>
            </>
          );

          return (
            <li key={step.num} className="flex flex-1 items-center last:flex-none">
              {canJump ? (
                <button
                  type="button"
                  onClick={() => onSelectStep(step.num)}
                  className="flex shrink-0 cursor-pointer items-center gap-2 rounded-lg px-2 py-1 text-left transition-colors duration-150 hover:bg-[#1C1C21] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF7A1A]"
                >
                  {inner}
                </button>
              ) : (
                <div
                  aria-current={active ? "step" : undefined}
                  className={`flex shrink-0 items-center gap-2 rounded-lg px-2 py-1 ${
                    active ? "bg-[#1C1C21]/90" : ""
                  }`}
                >
                  {inner}
                </div>
              )}
              {idx < WIZARD_STEPS.length - 1 && (
                <div
                  aria-hidden="true"
                  className={`mx-2 h-px min-w-4 flex-1 transition-colors duration-200 ${
                    completed ? "bg-[#22C55E]/50" : "bg-[#27272A]"
                  }`}
                />
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
