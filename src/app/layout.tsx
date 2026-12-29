import { Suspense } from "react";
import type { Metadata, Viewport } from "next";
import { DM_Sans } from "next/font/google";
import { MotionShell } from "@/components/motion-shell";
import { NavigationLoader } from "@/components/navigation-loader";
import { PwaRegister } from "@/components/pwa-register";
import "./globals.css";

const dmSans = DM_Sans({
  subsets: ["latin"],
  weight: ["200", "300", "400", "500", "600", "700"],
  variable: "--font-dm-sans",
});

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#FA7929",
};

export const metadata: Metadata = {
  title: { default: "Thunder", template: "%s · Thunder" },
  description: "Influencer management for agencies",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Thunder",
  },
  icons: {
    icon: [
      { url: "/mobile/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/mobile/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: "/mobile/apple-touch-icon.png",
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${dmSans.variable} h-full overflow-x-clip antialiased`}>
      <body className="min-h-full flex flex-col overflow-x-clip font-sans text-[#18181B] antialiased">
        <Suspense fallback={null}>
          <PwaRegister />
          <NavigationLoader />
        </Suspense>
        <MotionShell>{children}</MotionShell>
      </body>
    </html>
  );
}
