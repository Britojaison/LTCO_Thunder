"use client";

import { useEffect, useState } from "react";
import type { BeforeInstallPromptEvent } from "@/components/mobile/pwa-register";

export const THUNDER_MANIFEST_HREF = "/manifest.webmanifest";
export const BOT_MANIFEST_HREF = "/mobile/manifest.webmanifest";

export function getActiveManifestPath(): string | null {
  if (typeof window === "undefined") return null;
  const raw = document
    .querySelector<HTMLLinkElement>('link[rel="manifest"]')
    ?.getAttribute("href");
  if (!raw) return null;
  try {
    return new URL(raw, window.location.origin).pathname;
  } catch {
    return null;
  }
}

declare global {
  interface Window {
    __thunderBipCaptureBound?: boolean;
    __thunderInstallPrompt?: BeforeInstallPromptEvent | null;
    __thunderBotInstallPrompt?: BeforeInstallPromptEvent | null;
  }
}

export function PwaRegister() {
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const syncStatus = () => setOffline(!navigator.onLine);
    syncStatus();
    window.addEventListener("online", syncStatus);
    window.addEventListener("offline", syncStatus);

    const onBeforeInstall = (e: Event) => {
      const path = getActiveManifestPath();
      if (path === BOT_MANIFEST_HREF) {
        e.preventDefault();
        window.__thunderBotInstallPrompt = e as BeforeInstallPromptEvent;
        window.dispatchEvent(new CustomEvent("thunder:bot-install-ready"));
      } else if (path === THUNDER_MANIFEST_HREF) {
        e.preventDefault();
        window.__thunderInstallPrompt = e as BeforeInstallPromptEvent;
        window.dispatchEvent(new CustomEvent("thunder:install-ready"));
      }
    };

    const onInstalled = () => {
      const path = getActiveManifestPath();
      if (path === BOT_MANIFEST_HREF) {
        window.__thunderBotInstallPrompt = null;
      } else if (path === THUNDER_MANIFEST_HREF) {
        window.__thunderInstallPrompt = null;
      }
    };

    const shouldBindPromptListeners = !window.__thunderBipCaptureBound;
    if (shouldBindPromptListeners) {
      window.__thunderBipCaptureBound = true;
      window.addEventListener("beforeinstallprompt", onBeforeInstall);
      window.addEventListener("appinstalled", onInstalled);
    }

    if (
      "serviceWorker" in navigator &&
      !window.location.pathname.startsWith("/mobile")
    ) {
      navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => undefined);
      navigator.serviceWorker.register("/mobile/sw.js", { scope: "/mobile/" }).catch(() => undefined);
    }

    return () => {
      window.removeEventListener("online", syncStatus);
      window.removeEventListener("offline", syncStatus);
      if (shouldBindPromptListeners) {
        window.removeEventListener("beforeinstallprompt", onBeforeInstall);
        window.removeEventListener("appinstalled", onInstalled);
        window.__thunderBipCaptureBound = false;
      }
    };
  }, []);

  if (!offline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-x-4 top-[max(12px,env(safe-area-inset-top))] z-[1200] mx-auto flex max-w-md items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50/95 px-4 py-2.5 text-xs font-medium text-amber-900 shadow-lg backdrop-blur-md"
    >
      <span>You are offline. Some live workspace actions are unavailable.</span>
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="shrink-0 rounded-lg bg-amber-600 px-2.5 py-1 text-[11px] font-semibold text-white"
      >
        Retry
      </button>
    </div>
  );
}
