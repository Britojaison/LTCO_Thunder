import { Suspense } from "react";
import { ThunderLoadingBoundary } from "@/components/ui/thunder-loading-boundary";
import { requireWorkspace } from "@/lib/auth";
import { loadCalendarData } from "@/lib/services/calendar";
import { CalendarWorkspace } from "./calendar-workspace";

export const metadata = { title: "Calendar" };

type CalendarSearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function CalendarPage({ searchParams }: { searchParams: CalendarSearchParams }) {
  return (
    <section className="space-y-5">
      <ThunderLoadingBoundary message="Loading calendar...">
        <Suspense fallback={<CalendarSkeleton />}>
          <CalendarContent searchParams={searchParams} />
        </Suspense>
      </ThunderLoadingBoundary>
    </section>
  );
}

async function CalendarContent({
  searchParams,
}: {
  searchParams: CalendarSearchParams;
}) {
  const [sp, { db, user, workspace }] = await Promise.all([
    searchParams,
    requireWorkspace(),
  ]);
  const month = typeof sp.month === "string" ? sp.month : undefined;
  const data = await loadCalendarData(db, workspace.id, user.id, month);
  return <CalendarWorkspace initialData={data} />;
}

function CalendarSkeleton() {
  return (
    <div className="space-y-5 animate-pulse" aria-busy="true" aria-label="Loading calendar">
      <div className="flex items-center justify-between">
        <div className="h-9 w-40 rounded-lg bg-white/80" />
        <div className="flex gap-2.5">
          <div className="h-10 w-32 rounded-[12px] bg-white/80" />
          <div className="h-10 w-32 rounded-[12px] bg-white/80" />
        </div>
      </div>
      <div className="h-16 rounded-[16px] border border-[#DCE5EF] bg-white/90" />
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="h-[560px] rounded-[16px] border border-[#DCE5EF] bg-white/90" />
        <div className="h-[560px] rounded-[16px] border border-[#DCE5EF] bg-white/90" />
      </div>
    </div>
  );
}
