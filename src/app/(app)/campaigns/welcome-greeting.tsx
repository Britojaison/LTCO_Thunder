"use client";

import { useSyncExternalStore } from "react";
import { getTimeOfDayGreeting } from "@/lib/greeting";

const emptySubscribe = () => () => {};

export function WelcomeGreeting({
  displayName,
  initialHeading,
}: {
  displayName: string;
  initialHeading: string;
}) {
  const heading = useSyncExternalStore(
    emptySubscribe,
    () => `${getTimeOfDayGreeting(new Date().getHours())}, ${displayName}`,
    () => initialHeading,
  );

  return (
    <div data-gsap-enter className="mb-3">
      <h1
        suppressHydrationWarning
        style={{
          fontFamily: "var(--font-dm-sans), ui-sans-serif, system-ui, sans-serif",
          fontSize: "32px",
          fontWeight: 700,
          lineHeight: "48px",
          color: "var(--text-primary, #18181B)",
        }}
      >
        {heading}
      </h1>
    </div>
  );
}
