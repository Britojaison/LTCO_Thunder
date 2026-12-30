import type { DashboardScheduleItem } from "@/lib/services/dashboard";

export const SCHEDULE_KIND_META: Record<
  DashboardScheduleItem["kind"],
  { label: string; dot: string }
> = {
  launch: { label: "Launch", dot: "bg-[#16A34A]" },
  deadline: { label: "Deadline", dot: "bg-[#DC2626]" },
  review: { label: "Content review", dot: "bg-[#8B5CF6]" },
  payment: { label: "Payment", dot: "bg-[#D97706]" },
  task: { label: "Task", dot: "bg-[#2563EB]" },
  reminder: { label: "Reminder", dot: "bg-[#FB923C]" },
};

export function formatDateBlock(isoDate: string): { day: string; month: string } {
  const parts = isoDate.split("-");
  if (parts.length !== 3) return { day: isoDate, month: "" };
  const [y, m, d] = parts.map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (Number.isNaN(dt.getTime())) return { day: isoDate, month: "" };
  return {
    day: String(dt.getUTCDate()).padStart(2, "0"),
    month: dt.toLocaleDateString("en-US", { month: "short", timeZone: "UTC" }).toUpperCase(),
  };
}
