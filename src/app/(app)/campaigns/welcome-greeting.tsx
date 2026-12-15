"use client";

import { useSyncExternalStore } from "react";
import { getTimeOfDayGreetingParts } from "@/lib/greeting";

const emptySubscribe = () => () => {};

export function WelcomeGreeting({
  displayName,
  initialHeading,
  initialEmoji,
}: {
  displayName: string;
  initialHeading: string;
  initialEmoji: string;
}) {
  const snapshot = useSyncExternalStore(
    emptySubscribe,
    () => {
      const { text, emoji } = getTimeOfDayGreetingParts(new Date().getHours());
      return `${text}, ${displayName}|${emoji}`;
    },
    () => `${initialHeading}|${initialEmoji}`,
  );
  const [heading, emoji] = snapshot.split("|");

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
        <span>{heading}</span>
        <span
          aria-hidden="true"
          className="ml-2 inline-block align-baseline text-[26px] leading-none"
        >
          {emoji}
        </span>
      </h1>
    </div>
  );
}
