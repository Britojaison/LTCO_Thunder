"use client";

import { usePathname, useRouter } from "next/navigation";

const TOP_LEVEL_TABS = new Set([
  "/dashboard",
  "/campaigns",
  "/influencers",
  "/reels",
]);

export function MobileBackButton() {
  const pathname = usePathname();
  const router = useRouter();

  const isTopLevel = !pathname || TOP_LEVEL_TABS.has(pathname);
  if (isTopLevel) return null;

  return (
    <button
      type="button"
      onClick={() => {
        if (window.history.length > 1) {
          router.back();
        } else {
          router.push("/dashboard");
        }
      }}
      aria-label="Go back"
      className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-[#18181B] transition hover:bg-[#F4F4F5] active:scale-95"
    >
      <svg
        className="h-5 w-5"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="m15 18-6-6 6-6" />
      </svg>
    </button>
  );
}
