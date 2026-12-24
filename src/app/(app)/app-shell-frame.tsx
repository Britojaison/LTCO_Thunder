"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";

const contentWidth = "mx-auto w-full max-w-[1664px] px-4 md:px-[34px]";

export function AppShellFrame({
  header,
  children,
}: {
  header: ReactNode;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const isDashboard = pathname === "/dashboard" || pathname?.startsWith("/dashboard/");

  return (
    <>
      {isDashboard && (
        <div
          aria-hidden="true"
          className="dashboard-hero-mesh pointer-events-none absolute inset-x-0 top-0 z-0 h-[620px]"
        >
          <div className="dashboard-hero-dots absolute inset-0" />
        </div>
      )}
      <div
        data-persistent-app-shell="true"
        className={`app-topbar sticky top-0 z-[1000] pt-6 ${contentWidth}`}
      >
        {header}
      </div>
      <div
        id="dashboard-greeting-slot"
        className={isDashboard ? `relative z-20 mt-6 pb-4 sm:mt-8 ${contentWidth}` : "hidden"}
      />
      <main
        className={`app-main relative z-10 flex flex-1 flex-col overflow-x-clip bg-transparent pb-10 ${
          isDashboard ? "mt-4 pt-0" : "pt-6"
        } ${contentWidth}`}
      >
        {children}
      </main>
    </>
  );
}
