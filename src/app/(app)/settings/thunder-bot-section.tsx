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

type BrowserFamily = "ios-safari" | "android-chromium" | "desktop-chromium" | "firefox" | "safari-macos" | "other";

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

async function ensureServiceWorker(app: PwaAppConfig): Promise<boolean> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return false;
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
    if (exactMatch) return true;

    const registered = await navigator.serviceWorker.register(app.swPath, { scope: app.scope });
    return Boolean(registered) && registered.scope === expectedScopeUrl;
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

function getFallbackGuidance(app: PwaAppConfig, browser: BrowserFamily, isBotActiveMismatch: boolean) {
  if (isBotActiveMismatch && (browser === "desktop-chromium" || browser === "android-chromium")) {
    return {
      heading: `Install ${app.title} from ${app.startPath}`,
      steps: [
        `Click "Open ${app.title}" below to load ${app.startPath} with its dedicated manifest.`,
        browser === "android-chromium"
          ? `Once on ${app.startPath}, tap the browser menu (⋮) → Install app or Add to Home screen.`
          : `Once on ${app.startPath}, click the install icon in the address bar or open the browser menu (⋮) → Install ${app.title}.`,
      ],
    };
  }

  switch (browser) {
    case "ios-safari":
      return {
        heading: "Install on iOS (Safari)",
        steps: [
          app.key === "bot"
            ? `Open ${app.startPath} in Safari on your iPhone or iPad.`
            : "Stay on this page or open /dashboard in Safari on your iPhone or iPad.",
          "Tap the Share icon in Safari's toolbar.",
          "Scroll down, tap Add to Home Screen, then tap Add.",
        ],
      };
    case "android-chromium":
      return {
        heading: "Install on Android (Chrome / Edge)",
        steps: [
          `Open ${app.startPath} in Chrome or Edge.`,
          "Tap the browser menu (⋮) in the top-right corner.",
          `Choose Install app or Add to Home screen, then confirm ${app.title}.`,
        ],
      };
    case "desktop-chromium":
      return {
        heading: "Install in Chrome / Edge",
        steps: [
          app.key === "bot"
            ? `Open ${app.startPath} so the browser loads the Thunder Bot manifest.`
            : "Look for the install icon in the right side of the address bar.",
          `Or open the browser menu (⋮) → Save and share / Apps → Install ${app.title}.`,
          "If the option is missing, verify the app is not already installed in your browser's Apps list.",
        ],
      };
    case "safari-macos":
      return {
        heading: "Install in Safari (macOS)",
        steps: [
          app.key === "bot"
            ? `Open ${app.startPath} in Safari.`
            : "Open /dashboard in Safari.",
          "In the menu bar, choose File → Add to Dock…",
          `Confirm the name "${app.title}" and click Add.`,
        ],
      };
    case "firefox":
      return {
        heading: "Firefox does not support desktop PWA installation",
        steps: [
          `For native app installation, open ${app.startPath} in Chrome, Edge, or Safari (macOS/iOS).`,
          "On Firefox for Android, open the menu (⋮) → Install or Add to Home screen.",
        ],
      };
    default:
      return {
        heading: `Install ${app.title}`,
        steps: [
          `Open ${app.startPath} in a supported browser (Chrome, Edge, or Safari).`,
          "Use the browser's Install app or Add to Home Screen option.",
        ],
      };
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
  const [manifestEligible, setManifestEligible] = useState(false);
  const [eligibilityChecked, setEligibilityChecked] = useState(false);
  const [appInstalledEvent, setAppInstalledEvent] = useState(false);
  const [relatedInstalled, setRelatedInstalled] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [showInstructions, setShowInstructions] = useState(false);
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
      if (!cancelled) {
        setManifestEligible(ok);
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
        setShowInstructions(false);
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
  const isBotActiveMismatch = app.key === "bot" && !activeManifestMatches;
  const canInstallDirectly =
    !isInstalled && manifestEligible && (hasWebInstallApi || (Boolean(deferredPrompt) && activeManifestMatches));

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

      setStatusNote("Direct installation is unavailable in this browser.");
      setShowInstructions(true);
    } finally {
      setInstalling(false);
    }
  };

  const guidance = getFallbackGuidance(app, browser, isBotActiveMismatch);

  const unavailableMessage = !isSecureContext
    ? "Installation requires HTTPS or localhost."
    : eligibilityChecked && !manifestEligible
      ? `Service worker or manifest check failed for ${app.title}.`
      : browser === "ios-safari"
        ? app.key === "bot"
          ? "Open /mobile/bot in Safari and tap Share → Add to Home Screen."
          : "Use Share → Add to Home Screen in Safari to install."
        : isBotActiveMismatch
          ? "Thunder Bot uses its own manifest at /mobile/bot. Open it there to install."
          : browser === "firefox"
            ? "Desktop Firefox does not provide a native PWA install prompt."
            : "Native install prompt is unavailable right now. Use your browser menu or follow the guide.";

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
            {statusNote && (
              <p className="mt-1 text-xs text-[#78716C]">{statusNote}</p>
            )}
          </div>
        </div>

        {!isInstalled && (
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {canInstallDirectly ? (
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
            ) : (
              <>
                {app.key === "bot" && (
                  <a
                    href={app.startPath}
                    className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-[12px] bg-[#FB923C] px-4 text-sm font-medium text-white transition hover:bg-[#F97316] active:scale-[0.99]"
                  >
                    <span>Open {app.title}</span>
                  </a>
                )}
                <button
                  type="button"
                  aria-expanded={showInstructions}
                  onClick={() => setShowInstructions((prev) => !prev)}
                  className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-[12px] border border-[#E5E7EB] bg-white px-4 text-sm font-medium text-[#1C1917] transition hover:bg-[#F9FAFB] active:scale-[0.99]"
                >
                  <span>{showInstructions ? "Hide guide" : "How to install"}</span>
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {!isInstalled && !canInstallDirectly && showInstructions && (
        <div className="mt-4 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-4 text-xs text-[#475569]">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="font-semibold text-[#1C1917]">{guidance.heading}</span>
            <button
              type="button"
              onClick={() => setShowInstructions(false)}
              className="cursor-pointer text-[11px] font-medium text-[#64748B] hover:text-[#1C1917]"
            >
              Dismiss
            </button>
          </div>
          <ol className="list-decimal space-y-1.5 pl-4">
            {guidance.steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </div>
      )}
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
