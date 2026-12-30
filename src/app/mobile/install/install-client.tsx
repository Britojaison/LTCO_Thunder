"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import type { BeforeInstallPromptEvent } from "@/components/mobile/pwa-register";
import { BOT_MANIFEST_HREF, getActiveManifestPath } from "@/components/pwa-register";

type BrowserFamily =
  | "ios-safari"
  | "android-chromium"
  | "desktop-chromium"
  | "firefox"
  | "safari-macos"
  | "other";

type NavigatorWithInstall = Navigator & {
  install?: (installUrl?: string, manifestId?: string) => Promise<{ manifestId?: string } | void>;
  getInstalledRelatedApps?: () => Promise<Array<{ id?: string; url?: string }>>;
  standalone?: boolean;
};

type ManifestMeta = {
  id: string;
  startUrl: string;
};

const emptySubscribe = () => () => {};

function subscribeStandalone(cb: () => void) {
  if (typeof window === "undefined") return () => {};
  const mq = window.matchMedia("(display-mode: standalone)");
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}

function getStandaloneSnapshot() {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    Boolean((window.navigator as NavigatorWithInstall).standalone)
  );
}

function getSecureContextSnapshot() {
  if (typeof window === "undefined") return true;
  return window.isSecureContext;
}

function getBrowserFamilySnapshot(): BrowserFamily {
  if (typeof window === "undefined") return "other";
  const ua = window.navigator.userAgent || "";
  const isIos = /iPad|iPhone|iPod/.test(ua) && !(window as Window & { MSStream?: unknown }).MSStream;
  if (isIos) return "ios-safari";
  if (/Firefox\//i.test(ua)) return "firefox";
  if (/Android/i.test(ua) && /(Chrome|Edg|Brave|OPR|SamsungBrowser)\//i.test(ua)) {
    return "android-chromium";
  }
  if (/(Chrome|Edg|Brave|OPR)\//i.test(ua) && !/Android/i.test(ua)) {
    return "desktop-chromium";
  }
  if (/Safari\//i.test(ua) && !/(Chrome|Edg|Brave|OPR|Android)\//i.test(ua)) {
    return "safari-macos";
  }
  return "other";
}

function getFallbackMessage(browser: BrowserFamily, isSecureContext: boolean): string {
  if (!isSecureContext) {
    return "Installation requires HTTPS or localhost.";
  }
  switch (browser) {
    case "ios-safari":
      return "In Safari, tap Share and choose Add to Home Screen.";
    case "firefox":
      return "Firefox does not support direct app installation. Open this page in Chrome or Edge.";
    case "safari-macos":
      return "In Safari, choose File > Add to Dock to install Thunder Bot.";
    case "android-chromium":
      return "Tap the browser menu and select Install app.";
    case "desktop-chromium":
      return "Use the install icon in your browser address bar, or open the browser menu to install.";
    default:
      return "Direct installation is not supported in this browser.";
  }
}

export function ThunderBotInstallClient() {
  const isStandalone = useSyncExternalStore(subscribeStandalone, getStandaloneSnapshot, () => false);
  const isSecureContext = useSyncExternalStore(emptySubscribe, getSecureContextSnapshot, () => true);
  const browser = useSyncExternalStore<BrowserFamily>(
    emptySubscribe,
    getBrowserFamilySnapshot,
    () => "other",
  );

  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [hasWebInstallApi, setHasWebInstallApi] = useState(false);
  const [manifestMeta, setManifestMeta] = useState<ManifestMeta>({
    id: "/mobile/bot",
    startUrl: "/mobile/bot",
  });
  const [installCheckDone, setInstallCheckDone] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [installed, setInstalled] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [closeBlocked, setCloseBlocked] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const nav = navigator as NavigatorWithInstall;
    queueMicrotask(() => {
      setHasWebInstallApi(typeof nav.install === "function");
      if (window.__thunderBotInstallPrompt) {
        setDeferredPrompt(window.__thunderBotInstallPrompt);
      }
    });

    // Ensure /mobile/sw.js is registered on this dedicated install route.
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/mobile/sw.js", { scope: "/mobile/" })
        .catch(() => undefined);
    }

    let cancelled = false;
    const readyTimer = window.setTimeout(() => {
      if (!cancelled) setInstallCheckDone(true);
    }, 900);

    fetch(new URL(BOT_MANIFEST_HREF, window.location.origin).href, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { id?: string; start_url?: string } | null) => {
        if (cancelled || !data) return;
        setManifestMeta({
          id: data.id || "/mobile/bot",
          startUrl: data.start_url || "/mobile/bot",
        });
      })
      .catch(() => undefined);

    const onBeforeInstall = (e: Event) => {
      const activePath = getActiveManifestPath();
      if (activePath !== BOT_MANIFEST_HREF) return;
      e.preventDefault();
      const bip = e as BeforeInstallPromptEvent;
      window.__thunderBotInstallPrompt = bip;
      setDeferredPrompt(bip);
      setStatusMessage(null);
    };

    const onReady = () => {
      if (window.__thunderBotInstallPrompt) {
        setDeferredPrompt(window.__thunderBotInstallPrompt);
        setStatusMessage(null);
      }
    };

    const onAppInstalled = () => {
      window.__thunderBotInstallPrompt = null;
      setDeferredPrompt(null);
      setInstalled(true);
      setStatusMessage(null);
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("thunder:bot-install-ready", onReady);
    window.addEventListener("appinstalled", onAppInstalled);

    if (typeof nav.getInstalledRelatedApps === "function") {
      nav
        .getInstalledRelatedApps()
        .then((apps) => {
          if (cancelled) return;
          const match = apps.some(
            (a) =>
              a.id === "/bot" ||
              a.id === "/mobile/bot" ||
              a.url?.includes(BOT_MANIFEST_HREF) ||
              a.url?.includes("/bot"),
          );
          if (match) setInstalled(true);
        })
        .catch(() => undefined);
    }

    return () => {
      cancelled = true;
      window.clearTimeout(readyTimer);
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("thunder:bot-install-ready", onReady);
      window.removeEventListener("appinstalled", onAppInstalled);
    };
  }, []);

  const isAlreadyInstalled = isStandalone || installed;
  const canPromptInstall = isSecureContext && (hasWebInstallApi || Boolean(deferredPrompt));

  async function handleInstall() {
    if (installing || isAlreadyInstalled) return;
    setStatusMessage(null);
    setInstalling(true);

    try {
      const nav = navigator as NavigatorWithInstall;
      if ("serviceWorker" in navigator) {
        await navigator.serviceWorker
          .register("/mobile/sw.js", { scope: "/mobile/" })
          .catch(() => undefined);
      }
      const installUrl = new URL(manifestMeta.startUrl, window.location.origin).href;
      const manifestId = new URL(manifestMeta.id, window.location.origin).href;

      if (typeof nav.install === "function") {
        try {
          await nav.install(installUrl, manifestId);
          setInstalled(true);
          return;
        } catch (err) {
          if (err instanceof DOMException && err.name === "AbortError") {
            setStatusMessage("Installation cancelled.");
            return;
          }
          if (err instanceof TypeError) {
            try {
              await nav.install(installUrl);
              setInstalled(true);
              return;
            } catch (err2) {
              if (err2 instanceof DOMException && err2.name === "AbortError") {
                setStatusMessage("Installation cancelled.");
                return;
              }
            }
          }
        }
      }

      const promptEvent = deferredPrompt ?? window.__thunderBotInstallPrompt;
      if (promptEvent) {
        await promptEvent.prompt();
        const choice = await promptEvent.userChoice;
        if (choice.outcome === "accepted") {
          window.__thunderBotInstallPrompt = null;
          setDeferredPrompt(null);
          setInstalled(true);
        } else {
          setStatusMessage("Installation cancelled.");
        }
        return;
      }

      setStatusMessage(getFallbackMessage(browser, isSecureContext));
    } finally {
      setInstalling(false);
    }
  }

  function handleCloseWindow() {
    window.close();
    // Browsers block window.close() if not opened via script; show a brief hint if still open.
    setTimeout(() => {
      if (!window.closed) {
        setCloseBlocked(true);
      }
    }, 150);
  }

  return (
    <main className="flex min-h-[100dvh] w-full items-center justify-center bg-white px-6 py-12 text-[#1C1917]">
      <div className="flex w-full max-w-xs flex-col items-center text-center">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/mobile/icon-192.png"
          alt="Thunder Bot"
          width={80}
          height={80}
          className="h-20 w-20 rounded-2xl border border-[#E5E7EB]"
        />

        <h1 className="mt-5 text-xl font-semibold tracking-tight text-[#1C1917]">
          Thunder Bot
        </h1>

        {isAlreadyInstalled ? (
          <div className="mt-6 flex w-full flex-col items-center gap-4">
            <p
              role="status"
              className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800"
            >
              Thunder Bot is installed.
            </p>
            <button
              type="button"
              onClick={handleCloseWindow}
              className="inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center rounded-[12px] border border-[#E5E7EB] bg-white px-5 text-sm font-medium text-[#1C1917] transition hover:bg-[#F9FAFB]"
            >
              Close Window
            </button>
            {closeBlocked && (
              <p className="text-xs text-[#78716C]">You can now close this tab.</p>
            )}
          </div>
        ) : (
          <div className="mt-6 flex w-full flex-col items-center gap-3">
            <button
              type="button"
              disabled={installing}
              onClick={handleInstall}
              className="inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center rounded-[12px] bg-[#FB923C] px-5 text-sm font-semibold text-white transition hover:bg-[#F97316] active:scale-[0.99] disabled:opacity-60"
            >
              {installing ? "Installing..." : "Install Thunder Bot"}
            </button>

            {(statusMessage || (installCheckDone && !canPromptInstall)) && (
              <p className="text-xs leading-relaxed text-[#78716C]">
                {statusMessage ?? getFallbackMessage(browser, isSecureContext)}
              </p>
            )}
          </div>
        )}
      </div>
    </main>
  );
}
