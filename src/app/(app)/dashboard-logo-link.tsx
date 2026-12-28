"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import logoV2 from "../../../public/logov2.png";

export function DashboardLogoLink() {
  const pathname = usePathname();
  const isDashboard = pathname === "/dashboard" || pathname?.startsWith("/dashboard/");

  return (
    <Link
      href="/dashboard"
      className="relative z-10 order-1 flex shrink-0 items-center rounded-full transition-opacity focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#FF7A1A] lg:order-none lg:justify-self-start"
    >
      <Image
        src={logoV2}
        alt="Thunder"
        sizes="140px"
        priority
        className={`h-7 w-auto object-contain sm:h-8 ${isDashboard ? "brightness-0 invert" : ""}`}
      />
    </Link>
  );
}
