"use client";

import { useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { getTimeOfDayGreeting } from "@/lib/greeting";

const emptySubscribe = () => () => {};

function formatLocalDate(d: Date): string {
  return d.toLocaleDateString(undefined, {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

export function DashboardGreeting({
  firstName,
  initialGreeting,
  initialDate,
}: {
  firstName: string;
  initialGreeting: string;
  initialDate: string;
}) {
  const snapshot = useSyncExternalStore(
    emptySubscribe,
    () => {
      const now = new Date();
      return `${getTimeOfDayGreeting(now.getHours())}, ${firstName}||${formatLocalDate(now)}`;
    },
    () => `${initialGreeting}||${initialDate}`,
  );

  const [heading, dateLabel] = snapshot.split("||");

  const slot = useSyncExternalStore(
    emptySubscribe,
    () => document.getElementById("dashboard-greeting-slot"),
    () => null,
  );

  const content = (
    <header className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <h1
          suppressHydrationWarning
          style={{ color: "var(--dashboard-hero-fg, #FFFFFF)" }}
          className="text-[28px] font-bold leading-tight tracking-[-0.02em] sm:text-[32px]"
        >
          {heading}
        </h1>
        <p
          suppressHydrationWarning
          style={{ color: "var(--dashboard-hero-muted, rgba(255, 255, 255, 0.86))" }}
          className="mt-1 text-sm font-normal"
        >
          {dateLabel}
        </p>
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-2.5">
        <Link
          href="/influencers/new"
          style={{
            color: "#1C1917",
            backgroundColor: "rgba(255, 255, 255, 0.35)",
            border: "1px solid rgba(255, 255, 255, 0.65)",
          }}
          className="inline-flex h-10 items-center justify-center rounded-[12px] px-4 text-sm font-semibold backdrop-blur-md transition hover:bg-white/55"
        >
          Add influencer
        </Link>
        <Link
          href="/campaigns/new"
          className="inline-flex h-10 items-center justify-center gap-1.5 rounded-[12px] bg-[#FFFFFF] px-4 text-sm font-semibold text-[#C2410C] shadow-[0_4px_14px_rgba(28,36,48,0.12)] transition hover:bg-[#FFF8F2]"
        >
          <svg className="h-4 w-4" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="M8 3.25v9.5M3.25 8h9.5" />
          </svg>
          <span>New campaign</span>
        </Link>
      </div>
    </header>
  );

  return slot ? createPortal(content, slot) : content;
}
