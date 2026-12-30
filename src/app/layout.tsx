import { Suspense } from "react";
import type { Metadata, Viewport } from "next";
import { DM_Sans } from "next/font/google";
import Script from "next/script";
import { MotionShell } from "@/components/motion-shell";
import { NavigationLoader } from "@/components/navigation-loader";
import { PwaRegister } from "@/components/pwa-register";
import "./globals.css";

const EARLY_BIP_CAPTURE_SCRIPT = `(function(){
  if (window.__thunderBipCaptureBound) return;
  window.__thunderBipCaptureBound = true;
  function getManifestPath() {
    var link = document.querySelector('link[rel="manifest"]');
    var raw = link && link.getAttribute("href");
    if (!raw) return null;
    try { return new URL(raw, window.location.origin).pathname; } catch (_) { return null; }
  }
  window.addEventListener("beforeinstallprompt", function(e) {
    var p = getManifestPath();
    if (p === "/mobile/manifest.webmanifest") {
      e.preventDefault();
      window.__thunderBotInstallPrompt = e;
      window.dispatchEvent(new CustomEvent("thunder:bot-install-ready"));
    } else if (p === "/manifest.webmanifest") {
      e.preventDefault();
      window.__thunderInstallPrompt = e;
      window.dispatchEvent(new CustomEvent("thunder:install-ready"));
    }
  });
  window.addEventListener("appinstalled", function() {
    var p = getManifestPath();
    if (p === "/mobile/manifest.webmanifest") {
      window.__thunderBotInstallPrompt = null;
    } else if (p === "/manifest.webmanifest") {
      window.__thunderInstallPrompt = null;
    }
  });
})();`;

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
        <Script id="thunder-early-bip-capture" strategy="beforeInteractive">
          {EARLY_BIP_CAPTURE_SCRIPT}
        </Script>
        <Suspense fallback={null}>
          <PwaRegister />
          <NavigationLoader />
        </Suspense>
        <MotionShell>{children}</MotionShell>
      </body>
    </html>
  );
}
