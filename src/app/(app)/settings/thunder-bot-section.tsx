"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import type { BeforeInstallPromptEvent } from "@/components/mobile/pwa-register";
import { BOT_MANIFEST_HREF, THUNDER_MANIFEST_HREF } from "@/components/pwa-register";

type PwaAppConfig = {
  key: "thunder" | "bot";
  title: string;
  description: string;
  buttonLabel: string;
  manifestHref: string;
  expectedId: string;
  startPath: string;
  scope: string;
  swPath: string;
};

const THUNDER_APP: PwaAppConfig = {
  key: "thunder",
  title: "Thunder",
  description: "Complete campaign and influencer management platform",
  buttonLabel: "Install Thunder",
  manifestHref: THUNDER_MANIFEST_HREF,
  expectedId: "/",
  startPath: "/dashboard",
  scope: "/",
  swPath: "/sw.js",
};

const THUNDER_BOT_APP: PwaAppConfig = {
  key: "bot",
  title: "Thunder Bot",
  description: "Quick influencer and reel management through chat",
  buttonLabel: "Install Thunder Bot",
  manifestHref: BOT_MANIFEST_HREF,
  expectedId: "/mobile/bot",
  startPath: "/mobile/bot",
  scope: "/mobile/",
  swPath: "/mobile/sw.js",
};

type NavigatorWithInstall = Navigator & {
  install?: (installUrl?: string, manifestId?: string) => Promise<{ manifestId?: string } | void>;
  getInstalledRelatedApps?: () => Promise<Array<{ id?: string; url?: string }>>;
  standalone?: boolean;
};

const emptySubscribe = () => () => {};

function getStandaloneSnapshot() {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    Boolean((window.navigator as NavigatorWithInstall).standalone)
  );
}

function getIosSnapshot() {
  if (typeof window === "undefined") return false;
  const ua = window.navigator.userAgent || "";
  return /iPad|iPhone|iPod/.test(ua) && !(window as Window & { MSStream?: unknown }).MSStream;
}

function subscribeStandalone(cb: () => void) {
  if (typeof window === "undefined") return () => {};
  const mq = window.matchMedia("(display-mode: standalone)");
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}

async function ensureServiceWorker(app: PwaAppConfig): Promise<boolean> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return false;
  const existing = await navigator.serviceWorker.getRegistration(app.scope);
  if (existing) return true;
  try {
    const registered = await navigator.serviceWorker.register(app.swPath, { scope: app.scope });
    return Boolean(registered);
  } catch {
    return false;
  }
}

async function verifyAppManifestEligibility(app: PwaAppConfig): Promise<boolean> {
  if (typeof window === "undefined" || !window.isSecureContext) return false;
  try {
    const res = await fetch(app.manifestHref, { cache: "no-store" });
    if (!res.ok) return false;
    const manifest = (await res.json()) as {
      id?: string;
      name?: string;
      start_url?: string;
      scope?: string;
      display?: string;
      icons?: Array<{ src?: string }>;
    };
    const hasIdentity =
      manifest.id === app.expectedId &&
      manifest.start_url === app.startPath &&
      manifest.name === app.title &&
      manifest.scope === app.scope;
    const hasIcons = Array.isArray(manifest.icons) && manifest.icons.length > 0;
    const hasSw = await ensureServiceWorker(app);
    return hasIdentity && hasIcons && manifest.display === "standalone" && hasSw;
  } catch {
    return false;
  }
}

function PwaInstallCard({ app }: { app: PwaAppConfig }) {
  const isStandalone = useSyncExternalStore(subscribeStandalone, getStandaloneSnapshot, () => false);
  const isIos = useSyncExternalStore(emptySubscribe, getIosSnapshot, () => false);

  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [hasWebInstallApi, setHasWebInstallApi] = useState(false);
  const [manifestEligible, setManifestEligible] = useState(false);
  const [appInstalledEvent, setAppInstalledEvent] = useState(false);
  const [relatedInstalled, setRelatedInstalled] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const nav = navigator as NavigatorWithInstall;
    const readyEventName =
      app.key === "bot" ? "thunder:bot-install-ready" : "thunder:install-ready";

    const readGlobalPrompt = () =>
      app.key === "bot" ? window.__thunderBotInstallPrompt : window.__thunderInstallPrompt;
    const clearGlobalPrompt = () => {
      if (app.key === "bot") {
        window.__thunderBotInstallPrompt = null;
      } else {
        window.__thunderInstallPrompt = null;
      }
    };

    queueMicrotask(() => {
      setHasWebInstallApi(typeof nav.install === "function");
      const existingPrompt = readGlobalPrompt();
      if (existingPrompt) setDeferredPrompt(existingPrompt);
    });

    let cancelled = false;
    void verifyAppManifestEligibility(app).then((ok) => {
      if (!cancelled) setManifestEligible(ok);
    });

    const onBeforeInstall = (e: Event) => {
      const currentHref = document
        .querySelector<HTMLLinkElement>('link[rel="manifest"]')
        ?.getAttribute("href");
      if (currentHref !== app.manifestHref) return;
      e.preventDefault();
      const bip = e as BeforeInstallPromptEvent;
      if (app.key === "bot") {
        window.__thunderBotInstallPrompt = bip;
      } else {
        window.__thunderInstallPrompt = bip;
      }
      setDeferredPrompt(bip);
      setStatusNote(null);
    };

    const onReady = () => {
      const prompt = readGlobalPrompt();
      if (prompt) {
        setDeferredPrompt(prompt);
        setStatusNote(null);
      }
    };

    const onInstalled = () => {
      const currentHref = document
        .querySelector<HTMLLinkElement>('link[rel="manifest"]')
        ?.getAttribute("href");
      if (currentHref === app.manifestHref) {
        setAppInstalledEvent(true);
        clearGlobalPrompt();
        setDeferredPrompt(null);
        setStatusNote(null);
      }
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener(readyEventName, onReady);
    window.addEventListener("appinstalled", onInstalled);

    if (typeof nav.getInstalledRelatedApps === "function") {
      nav
        .getInstalledRelatedApps()
        .then((apps) => {
          if (cancelled) return;
          const match = apps.some((a) => {
            if (app.key === "bot") {
              return (
                a.id === app.expectedId ||
                a.url?.includes(app.manifestHref) ||
                a.url?.includes(app.startPath)
              );
            }
            return (
              a.id === app.expectedId ||
              a.url?.endsWith(app.manifestHref) ||
              a.url === `${window.location.origin}/`
            );
          });
          if (match) setRelatedInstalled(true);
        })
        .catch(() => undefined);
    }

    return () => {
      cancelled = true;
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener(readyEventName, onReady);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, [app]);

  const inAppStandalone =
    isStandalone &&
    typeof window !== "undefined" &&
    (app.key === "bot"
      ? window.location.pathname.startsWith("/mobile")
      : !window.location.pathname.startsWith("/mobile"));

  const isInstalled = inAppStandalone || appInstalledEvent || relatedInstalled;
  const canInstallDirectly =
    !isInstalled && manifestEligible && (hasWebInstallApi || Boolean(deferredPrompt));

  const handleInstallClick = async () => {
    setStatusNote(null);
    setInstalling(true);
    try {
      const nav = navigator as NavigatorWithInstall;
      const eligible = await verifyAppManifestEligibility(app);
      if (!eligible) {
        setManifestEligible(false);
        setStatusNote("PWA installation is unavailable in this environment.");
        return;
      }

      const installUrl = new URL(app.startPath, window.location.origin).href;
      const manifestId = new URL(app.expectedId, window.location.origin).href;

      if (typeof nav.install === "function") {
        try {
          await nav.install(installUrl, manifestId);
          setAppInstalledEvent(true);
          return;
        } catch (err) {
          if (err instanceof DOMException && err.name === "AbortError") {
            setStatusNote("Installation cancelled.");
            return;
          }
          if (err instanceof TypeError) {
            try {
              await nav.install(installUrl);
              setAppInstalledEvent(true);
              return;
            } catch (err2) {
              if (err2 instanceof DOMException && err2.name === "AbortError") {
                setStatusNote("Installation cancelled.");
                return;
              }
            }
          }
        }
      }

      // Only use beforeinstallprompt if the active page manifest matches this exact app.
      const activeHref = document
        .querySelector<HTMLLinkElement>('link[rel="manifest"]')
        ?.getAttribute("href");
      const promptEvent =
        deferredPrompt ??
        (app.key === "bot" ? window.__thunderBotInstallPrompt : window.__thunderInstallPrompt);

      if (promptEvent && activeHref === app.manifestHref) {
        await promptEvent.prompt();
        const choice = await promptEvent.userChoice;
        if (choice.outcome === "accepted") {
          if (app.key === "bot") {
            window.__thunderBotInstallPrompt = null;
          } else {
            window.__thunderInstallPrompt = null;
          }
          setDeferredPrompt(null);
          setAppInstalledEvent(true);
        } else {
          setStatusNote("Installation cancelled.");
        }
        return;
      }

      setStatusNote("Direct installation is unavailable in this browser.");
    } finally {
      setInstalling(false);
    }
  };

  const unavailableMessage = isIos
    ? app.key === "bot"
      ? "Open /mobile/bot in Safari and tap Share → Add to Home Screen."
      : "Use Share → Add to Home Screen in Safari to install."
    : app.key === "bot"
      ? "Open /mobile/bot in this browser to install Thunder Bot."
      : "Direct installation is unavailable in this browser.";

  return (
    <section className="rounded-[16px] border border-[#E5E7EB] bg-[#FFFFFF] p-6 shadow-none">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3.5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/mobile/icon-192.png"
            alt={app.title}
            className="h-12 w-12 shrink-0 rounded-xl border border-[#E5E7EB]"
          />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold text-[#1C1917]">{app.title}</h2>
              {isInstalled && (
                <span className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium leading-none text-emerald-700">
                  Installed
                </span>
              )}
            </div>
            <p className="mt-1 text-sm text-[#78716C]">{app.description}</p>
            {!isInstalled && !canInstallDirectly && (
              <p className="mt-1 text-xs text-[#78716C]">{unavailableMessage}</p>
            )}
            {statusNote && canInstallDirectly && (
              <p className="mt-1 text-xs text-[#78716C]">{statusNote}</p>
            )}
          </div>
        </div>

        {canInstallDirectly && (
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={installing}
              onClick={handleInstallClick}
              className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-[12px] bg-[#FB923C] px-4 text-sm font-medium text-white transition hover:bg-[#F97316] active:scale-[0.99] disabled:opacity-60"
            >
              <svg
                className="h-4 w-4 shrink-0"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="7 10 12 15 17 10" />
                <line x1="12" y1="15" x2="12" y2="3" />
              </svg>
              <span>{installing ? "Installing..." : app.buttonLabel}</span>
            </button>
          </div>
        )}
      </div>
    </section>
  );
}

export function ThunderBotSection() {
  return (
    <div className="space-y-4">
      <PwaInstallCard app={THUNDER_APP} />
      <PwaInstallCard app={THUNDER_BOT_APP} />
    </div>
  );
}
