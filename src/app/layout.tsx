import { Suspense } from "react";
import type { Metadata } from "next";
import { DM_Sans } from "next/font/google";
import { MotionShell } from "@/components/motion-shell";
import { NavigationLoader } from "@/components/navigation-loader";
import "./globals.css";

const dmSans = DM_Sans({
  subsets: ["latin"],
  weight: ["200", "300", "400", "500", "600", "700"],
  variable: "--font-dm-sans",
});

export const metadata: Metadata = {
  title: { default: "Thunder", template: "%s · Thunder" },
  description: "Influencer management for agencies",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${dmSans.variable} h-full overflow-x-clip antialiased`}>
      <body className="min-h-full flex flex-col overflow-x-clip font-sans text-[#18181B] antialiased">
        <Suspense fallback={null}>
          <NavigationLoader />
        </Suspense>
        <MotionShell>{children}</MotionShell>
      </body>
    </html>
  );
}
