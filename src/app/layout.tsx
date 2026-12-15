import { Suspense } from "react";
import type { Metadata } from "next";
import { Bebas_Neue, Manrope, Space_Grotesk } from "next/font/google";
import { MotionShell } from "@/components/motion-shell";
import { NavigationLoader } from "@/components/navigation-loader";
import "./globals.css";

const spaceGrotesk = Space_Grotesk({
  subsets: ["latin"],
  variable: "--font-space-grotesk",
});

const bebasNeue = Bebas_Neue({
  weight: "400",
  subsets: ["latin"],
  variable: "--font-bebas-neue",
});

const manrope = Manrope({
  weight: ["300", "400", "500"],
  subsets: ["latin"],
  variable: "--font-manrope",
});

export const metadata: Metadata = {
  title: { default: "Thunder", template: "%s · Thunder" },
  description: "Influencer management for agencies",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${spaceGrotesk.variable} ${bebasNeue.variable} ${manrope.variable} h-full overflow-x-clip antialiased`}>
      <body className="min-h-full flex flex-col overflow-x-clip font-sans text-zinc-100 antialiased">
        <Suspense fallback={null}>
          <NavigationLoader />
        </Suspense>
        <MotionShell>{children}</MotionShell>
      </body>
    </html>
  );
}
