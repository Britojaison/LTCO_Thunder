export type LoginGreetingState = "first_time" | "returning_long_gap" | "returning_recent";

export interface LoginGreeting {
  state: LoginGreetingState;
  displayName: string;
  eyebrow: string;
  heading: string;
  emoji: string;
  previousLoginAt: string | null;
}

const LONG_GAP_DAYS = 14;
const MS_PER_DAY = 86_400_000;

export function resolveGreetingName(name: string | null | undefined, email: string | null | undefined): string {
  const trimmedName = name?.trim();
  if (trimmedName) return trimmedName;

  const trimmedEmail = email?.trim();
  if (trimmedEmail) {
    const prefix = trimmedEmail.split("@")[0]?.trim();
    if (prefix) return prefix;
  }

  return "there";
}

export function getTimeOfDayGreetingParts(hour: number): { text: string; emoji: string } {
  if (hour >= 5 && hour < 12) return { text: "Good morning", emoji: "☀️" };
  if (hour >= 12 && hour < 17) return { text: "Good afternoon", emoji: "🌤️" };
  if (hour >= 17 && hour < 21) return { text: "Good evening", emoji: "🌆" };
  return { text: "Good evening", emoji: "🌙" };
}

export function getTimeOfDayGreeting(hour: number): string {
  return getTimeOfDayGreetingParts(hour).text;
}

export function buildLoginGreeting(input: {
  name?: string | null;
  email?: string | null;
  previousLoginAt: string | null;
  loginCount: number;
  now?: Date;
}): LoginGreeting {
  const displayName = resolveGreetingName(input.name, input.email);
  const now = input.now ?? new Date();
  const { text: timeGreeting, emoji } = getTimeOfDayGreetingParts(now.getHours());
  const heading = `${timeGreeting}, ${displayName}`;
  const prevMs = input.previousLoginAt ? Date.parse(input.previousLoginAt) : Number.NaN;

  if (!input.previousLoginAt || !Number.isFinite(prevMs) || input.loginCount === 1) {
    return {
      state: "first_time",
      displayName,
      eyebrow: "Ready to conquer your project",
      heading,
      emoji,
      previousLoginAt: null,
    };
  }

  const daysSince = (now.getTime() - prevMs) / MS_PER_DAY;

  if (daysSince > LONG_GAP_DAYS) {
    return {
      state: "returning_long_gap",
      displayName,
      eyebrow: "Great to see you again",
      heading,
      emoji,
      previousLoginAt: input.previousLoginAt,
    };
  }

  return {
    state: "returning_recent",
    displayName,
    eyebrow: "Ready to conquer your project",
    heading,
    emoji,
    previousLoginAt: input.previousLoginAt,
  };
}
