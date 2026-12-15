import { describe, expect, it } from "vitest";
import { buildLoginGreeting, getTimeOfDayGreeting, getTimeOfDayGreetingParts, resolveGreetingName } from "@/lib/greeting";

describe("getTimeOfDayGreeting", () => {
  it("maps hours to morning, afternoon, evening, and night emojis", () => {
    expect(getTimeOfDayGreeting(5)).toBe("Good morning");
    expect(getTimeOfDayGreeting(11)).toBe("Good morning");
    expect(getTimeOfDayGreeting(12)).toBe("Good afternoon");
    expect(getTimeOfDayGreeting(16)).toBe("Good afternoon");
    expect(getTimeOfDayGreeting(17)).toBe("Good evening");
    expect(getTimeOfDayGreeting(20)).toBe("Good evening");
    expect(getTimeOfDayGreeting(21)).toBe("Good evening");
    expect(getTimeOfDayGreeting(4)).toBe("Good evening");

    expect(getTimeOfDayGreetingParts(8)).toEqual({ text: "Good morning", emoji: "☀️" });
    expect(getTimeOfDayGreetingParts(14)).toEqual({ text: "Good afternoon", emoji: "🌤️" });
    expect(getTimeOfDayGreetingParts(18)).toEqual({ text: "Good evening", emoji: "🌆" });
    expect(getTimeOfDayGreetingParts(23)).toEqual({ text: "Good evening", emoji: "🌙" });
    expect(getTimeOfDayGreetingParts(2)).toEqual({ text: "Good evening", emoji: "🌙" });
  });
});

describe("resolveGreetingName", () => {
  it("prefers full name when available", () => {
    expect(resolveGreetingName("Brito Jaison", "brito.jaison@example.com")).toBe("Brito Jaison");
  });

  it("falls back to email prefix when name is blank or missing", () => {
    expect(resolveGreetingName("   ", "brito.jaison@example.com")).toBe("brito.jaison");
    expect(resolveGreetingName(null, "alex@thunder.io")).toBe("alex");
  });

  it("never returns undefined or empty string", () => {
    expect(resolveGreetingName(null, "")).toBe("there");
  });
});

describe("buildLoginGreeting", () => {
  const morning = new Date(2026, 11, 15, 9, 30, 0);
  const afternoon = new Date(2026, 11, 15, 14, 15, 0);
  const evening = new Date(2026, 11, 15, 19, 0, 0);

  it("returns first-time eyebrow with time-of-day heading when previousLoginAt is null or loginCount is 1", () => {
    const g1 = buildLoginGreeting({
      name: "Brito",
      email: "brito@thunder.io",
      previousLoginAt: null,
      loginCount: 1,
      now: morning,
    });
    expect(g1.state).toBe("first_time");
    expect(g1.eyebrow).toBe("Ready to conquer your project");
    expect(g1.heading).toBe("Good morning, Brito");
    expect(g1.previousLoginAt).toBeNull();
  });

  it("returns long-gap eyebrow with time-of-day heading when previousLoginAt is more than 14 days ago", () => {
    const g2 = buildLoginGreeting({
      name: null,
      email: "brito.jaison@thunder.io",
      previousLoginAt: "2026-11-25T10:00:00Z",
      loginCount: 4,
      now: afternoon,
    });
    expect(g2.state).toBe("returning_long_gap");
    expect(g2.eyebrow).toBe("Great to see you again");
    expect(g2.heading).toBe("Good afternoon, brito.jaison");
    expect(g2.previousLoginAt).toBe("2026-11-25T10:00:00Z");
  });

  it("returns regular returning eyebrow with time-of-day heading when previousLoginAt is within 14 days", () => {
    const g3 = buildLoginGreeting({
      name: "Asha",
      email: "asha@thunder.io",
      previousLoginAt: "2026-12-10T10:00:00Z",
      loginCount: 7,
      now: evening,
    });
    expect(g3.state).toBe("returning_recent");
    expect(g3.eyebrow).toBe("Ready to conquer your project");
    expect(g3.heading).toBe("Good evening, Asha");
    expect(g3.previousLoginAt).toBe("2026-12-10T10:00:00Z");
  });
});
