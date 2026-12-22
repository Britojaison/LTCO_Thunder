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
    <div data-gsap-enter className="mb-6">
      <h1
        suppressHydrationWarning
        style={{
          fontFamily: "var(--font-manrope), Manrope, sans-serif",
          fontSize: "32px",
          fontWeight: 300,
          lineHeight: "48px",
          color: "#fff",
        }}
      >
        {heading}
      </h1>
    </div>
  );
}
