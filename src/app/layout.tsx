import type { Metadata } from "next";
import { MotionShell } from "@/components/motion-shell";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Thunder", template: "%s · Thunder" },
  description: "Influencer management for agencies",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full overflow-x-clip antialiased">
      <body className="min-h-full flex flex-col overflow-x-clip bg-[#ffffff] text-slate-900 antialiased">
        <MotionShell>{children}</MotionShell>
      </body>
    </html>
  );
}
