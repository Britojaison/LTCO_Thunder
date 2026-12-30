import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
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

export default function SettingsLayout({ children }: { children: ReactNode }) {
  return children;
}
