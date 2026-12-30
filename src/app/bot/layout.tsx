import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { MobilePwaRegister } from "@/components/mobile/pwa-register";

export const metadata: Metadata = {
  title: { default: "Thunder Bot", template: "%s · Thunder Bot" },
  description: "Thunder mobile workspace and Thunder Bot for creator operations.",
  manifest: "/mobile/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Thunder Bot",
  },
  icons: {
    icon: [
      { url: "/mobile/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/mobile/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/mobile/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  viewportFit: "cover",
  themeColor: "#FF7A1A",
  interactiveWidget: "resizes-content",
};

export default function BotLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-[100dvh] w-full overflow-x-hidden bg-[#F7F8FA] font-sans text-[#1C2430] antialiased">
      <MobilePwaRegister />
      {children}
    </div>
  );
}
