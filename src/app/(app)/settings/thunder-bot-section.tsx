"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import type { BeforeInstallPromptEvent } from "@/components/mobile/pwa-register";
import {
  BOT_MANIFEST_HREF,
  THUNDER_MANIFEST_HREF,
  getActiveManifestPath,
} from "@/components/pwa-register";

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
  buttonLabel: "Download Thunder",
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
  buttonLabel: "Download Thunder Bot",
  manifestHref: BOT_MANIFEST_HREF,
  expectedId: "/mobile/bot",
  startPath: "/mobile/bot",
  scope: "/mobile/",
  swPath: "/mobile/sw.js",
};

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

type EligibilityResult = {
  ok: boolean;
  reason: string | null;
};

const emptySubscribe = () => () => {};

function getStandaloneSnapshot() {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    Boolean((window.navigator as NavigatorWithInstall).standalone)
  );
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

function getSecureContextSnapshot() {
  if (typeof window === "undefined") return true;
  return window.isSecureContext;
}

function subscribeStandalone(cb: () => void) {
  if (typeof window === "undefined") return () => {};
  const mq = window.matchMedia("(display-mode: standalone)");
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}

async function ensureServiceWorker(app: PwaAppConfig): Promise<EligibilityResult> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
    return { ok: false, reason: "Service workers are not supported in this browser." };
  }
  const expectedScopeUrl = new URL(app.scope, window.location.origin).href;
  const expectedSwUrl = new URL(app.swPath, window.location.origin).href;

  try {
    // Use getRegistrations() for exact scope matching; getRegistration("/mobile/") can return "/" SW.
    const registrations = await navigator.serviceWorker.getRegistrations();
    const exactMatch = registrations.find((reg) => {
      const worker = reg.active ?? reg.waiting ?? reg.installing;
      const scopeMatches = reg.scope === expectedScopeUrl;
      const scriptMatches = !worker?.scriptURL || worker.scriptURL === expectedSwUrl;
      return scopeMatches && scriptMatches;
    });
    if (exactMatch) return { ok: true, reason: null };

    const registered = await navigator.serviceWorker.register(app.swPath, { scope: app.scope });
    if (registered && registered.scope === expectedScopeUrl) {
      return { ok: true, reason: null };
    }
    return {
      ok: false,
      reason: `Service worker ${app.swPath} did not register with required scope ${app.scope}.`,
    };
  } catch {
    return {
      ok: false,
      reason: `Service worker ${app.swPath} failed to register for scope ${app.scope}.`,
    };
  }
}

async function verifyAppManifestEligibility(app: PwaAppConfig): Promise<EligibilityResult> {
  if (typeof window === "undefined") return { ok: false, reason: null };
  if (!window.isSecureContext) {
    return {
      ok: false,
      reason: "Direct installation requires HTTPS or localhost.",
    };
  }

  try {
    const manifestUrl = new URL(app.manifestHref, window.location.origin).href;
    const res = await fetch(manifestUrl, { cache: "no-store" });
    if (!res.ok) {
      return {
        ok: false,
        reason: `Manifest ${app.manifestHref} could not be loaded (HTTP ${res.status}).`,
      };
    }
    const manifest = (await res.json()) as {
      id?: string;
      name?: string;
      start_url?: string;
      scope?: string;
      display?: string;
      icons?: Array<{ src?: string; sizes?: string; type?: string }>;
    };

    if (
      manifest.id !== app.expectedId ||
      manifest.start_url !== app.startPath ||
      manifest.name !== app.title ||
      manifest.scope !== app.scope ||
      manifest.display !== "standalone"
    ) {
      return {
        ok: false,
        reason: `Manifest metadata mismatch in ${app.manifestHref}.`,
      };
    }

    const icons = Array.isArray(manifest.icons) ? manifest.icons : [];
    const has192 = icons.some((i) => i.sizes === "192x192" && Boolean(i.src));
    const has512 = icons.some((i) => i.sizes === "512x512" && Boolean(i.src));
    if (!has192 || !has512) {
      return {
        ok: false,
        reason: `Manifest ${app.manifestHref} is missing required 192x192 or 512x512 icons.`,
      };
    }

    return await ensureServiceWorker(app);
  } catch {
    return {
      ok: false,
      reason: `Failed to validate manifest ${app.manifestHref}.`,
    };
  }
}

function getBrowserLimitationMessage(
  app: PwaAppConfig,
  browser: BrowserFamily,
  activeManifestMatches: boolean,
): string {
  if (app.key === "bot" && !activeManifestMatches) {
    return `Direct installation unavailable: this browser does not expose navigator.install, and ${app.manifestHref} is not the active manifest on this page.`;
  }

  switch (browser) {
    case "ios-safari":
      return "Direct installation unavailable: iOS Safari does not support navigator.install or beforeinstallprompt.";
    case "firefox":
      return "Direct installation unavailable: Firefox does not support navigator.install or beforeinstallprompt.";
    case "safari-macos":
      return "Direct installation unavailable: macOS Safari does not support navigator.install or beforeinstallprompt.";
    default:
      return `Direct installation unavailable: browser does not expose navigator.install and has not fired beforeinstallprompt for ${app.manifestHref}.`;
  }
}

function PwaInstallCard({ app }: { app: PwaAppConfig }) {
  const isStandalone = useSyncExternalStore(subscribeStandalone, getStandaloneSnapshot, () => false);
  const browser = useSyncExternalStore<BrowserFamily>(
    emptySubscribe,
    getBrowserFamilySnapshot,
    () => "other",
  );
  const isSecureContext = useSyncExternalStore(emptySubscribe, getSecureContextSnapshot, () => true);

  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [hasWebInstallApi, setHasWebInstallApi] = useState(false);
  const [eligibility, setEligibility] = useState<EligibilityResult>({ ok: false, reason: null });
  const [eligibilityChecked, setEligibilityChecked] = useState(false);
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
    void verifyAppManifestEligibility(app).then((result) => {
      if (!cancelled) {
        setEligibility(result);
        setEligibilityChecked(true);
      }
    });

    const onBeforeInstall = (e: Event) => {
      const activePath = getActiveManifestPath();
      if (activePath !== app.manifestHref) return;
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
      const activePath = getActiveManifestPath();
      if (activePath === app.manifestHref) {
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
  const activeManifestMatches =
    typeof window !== "undefined" && getActiveManifestPath() === app.manifestHref;
  const canInstallDirectly =
    !isInstalled &&
    eligibility.ok &&
    (hasWebInstallApi || (Boolean(deferredPrompt) && activeManifestMatches));

  const handleInstallClick = async () => {
    setStatusNote(null);
    setInstalling(true);
    try {
      const nav = navigator as NavigatorWithInstall;
      const result = await verifyAppManifestEligibility(app);
      if (!result.ok) {
        setEligibility(result);
        setStatusNote(result.reason ?? "PWA installation is unavailable in this environment.");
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
      const activePath = getActiveManifestPath();
      const promptEvent =
        deferredPrompt ??
        (app.key === "bot" ? window.__thunderBotInstallPrompt : window.__thunderInstallPrompt);

      if (promptEvent && activePath === app.manifestHref) {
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

      setStatusNote(getBrowserLimitationMessage(app, browser, activePath === app.manifestHref));
    } finally {
      setInstalling(false);
    }
  };

  const unavailableMessage = !isSecureContext
    ? "Direct installation requires HTTPS or localhost."
    : eligibilityChecked && !eligibility.ok
      ? eligibility.reason
      : eligibilityChecked
        ? getBrowserLimitationMessage(app, browser, activeManifestMatches)
        : null;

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
            {!isInstalled && !canInstallDirectly && unavailableMessage && (
              <p className="mt-1 text-xs text-[#78716C]">{unavailableMessage}</p>
            )}
            {statusNote && (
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

const PRODUCTION_BOT_URL = "https://thunder-ochre.vercel.app/mobile/bot";

function getBotHref(): string {
  if (typeof window !== "undefined") {
    const host = window.location.hostname;
    if (host === "localhost" || host === "127.0.0.1") {
      return "/mobile/bot";
    }
  }
  return PRODUCTION_BOT_URL;
}

function ThunderBotInstallCard() {
  const href = useSyncExternalStore(emptySubscribe, getBotHref, () => "/mobile/bot");

  return (
    <section className="rounded-[16px] border border-[#E5E7EB] bg-[#FFFFFF] p-6 shadow-none">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3.5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/mobile/icon-192.png"
            alt={THUNDER_BOT_APP.title}
            className="h-12 w-12 shrink-0 rounded-xl border border-[#E5E7EB]"
          />
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-[#1C1917]">{THUNDER_BOT_APP.title}</h2>
            <p className="mt-1 text-sm text-[#78716C]">{THUNDER_BOT_APP.description}</p>
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <a
            href={href}
            className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-[12px] bg-[#FB923C] px-4 text-sm font-medium text-white transition hover:bg-[#F97316] active:scale-[0.99]"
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
            <span>Download Bot</span>
          </a>
        </div>
      </div>
    </section>
  );
}

export function ThunderBotSection() {
  return (
    <div className="space-y-4">
      <PwaInstallCard app={THUNDER_APP} />
      <ThunderBotInstallCard />
    </div>
  );
}
