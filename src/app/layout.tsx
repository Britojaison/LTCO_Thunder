import { Suspense } from "react";
import type { Metadata } from "next";
import { Space_Grotesk } from "next/font/google";
import localFont from "next/font/local";
import { MotionShell } from "@/components/motion-shell";
import { NavigationLoader } from "@/components/navigation-loader";
import "./globals.css";

const spaceGrotesk = Space_Grotesk({
  subsets: ["latin"],
  variable: "--font-space-grotesk",
});

const oswald = localFont({
  src: "../../public/fonts/Oswald/Oswald-VariableFont_wght.ttf",
  weight: "200 700",
  variable: "--font-oswald",
  display: "swap",
});

export const metadata: Metadata = {
  title: { default: "Thunder", template: "%s · Thunder" },
  description: "Influencer management for agencies",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${spaceGrotesk.variable} ${oswald.variable} h-full overflow-x-clip antialiased`}>
      <body className="min-h-full flex flex-col overflow-x-clip font-sans text-zinc-100 antialiased">
        <Suspense fallback={null}>
          <NavigationLoader />
        </Suspense>
        <MotionShell>{children}</MotionShell>
      </body>
    </html>
  );
}
