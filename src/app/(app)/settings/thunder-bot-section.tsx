"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import type { BeforeInstallPromptEvent } from "@/components/mobile/pwa-register";

const BOT_MANIFEST_HREF = "/mobile/manifest.webmanifest";
const BOT_START_PATH = "/bot";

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

async function verifyBotManifestEligibility(): Promise<boolean> {
  if (typeof window === "undefined" || !window.isSecureContext) return false;
  try {
    const res = await fetch(BOT_MANIFEST_HREF, { cache: "no-store" });
    if (!res.ok) return false;
    const manifest = (await res.json()) as {
      id?: string;
      start_url?: string;
      scope?: string;
      display?: string;
      icons?: Array<{ src?: string }>;
    };
    const hasBotIdentity = manifest.id === BOT_START_PATH && manifest.start_url === BOT_START_PATH;
    const hasIcons = Array.isArray(manifest.icons) && manifest.icons.length > 0;
    const hasSw =
      "serviceWorker" in navigator &&
      Boolean(await navigator.serviceWorker.getRegistration("/"));
    return hasBotIdentity && hasIcons && manifest.display === "standalone" && hasSw;
  } catch {
    return false;
  }
}

export function ThunderBotSection() {
  const isStandalone = useSyncExternalStore(subscribeStandalone, getStandaloneSnapshot, () => false);
  const isIos = useSyncExternalStore(emptySubscribe, getIosSnapshot, () => false);

  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [appInstalledEvent, setAppInstalledEvent] = useState(false);
  const [relatedInstalled, setRelatedInstalled] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [unavailableMsg, setUnavailableMsg] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;

    // Ensure the active document manifest points to Thunder Bot (/bot) while on Settings,
    // so beforeinstallprompt never installs the main Thunder dashboard instead.
    const existingLink = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
    const previousHref = existingLink?.getAttribute("href") ?? null;
    let createdLink: HTMLLinkElement | null = null;

    if (existingLink) {
      if (previousHref !== BOT_MANIFEST_HREF) {
        existingLink.setAttribute("href", BOT_MANIFEST_HREF);
      }
    } else {
      createdLink = document.createElement("link");
      createdLink.rel = "manifest";
      createdLink.href = BOT_MANIFEST_HREF;
      document.head.appendChild(createdLink);
    }

    const onBeforeInstall = (e: Event) => {
      const currentHref = document.querySelector<HTMLLinkElement>('link[rel="manifest"]')?.getAttribute("href");
      if (currentHref !== BOT_MANIFEST_HREF) return;
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
      setUnavailableMsg(null);
    };

    const onInstalled = () => {
      const currentHref = document.querySelector<HTMLLinkElement>('link[rel="manifest"]')?.getAttribute("href");
      if (currentHref === BOT_MANIFEST_HREF) {
        setAppInstalledEvent(true);
      }
      setDeferredPrompt(null);
      setUnavailableMsg(null);
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onInstalled);

    let cancelled = false;
    const nav = navigator as NavigatorWithInstall;
    if (typeof nav.getInstalledRelatedApps === "function") {
      nav
        .getInstalledRelatedApps()
        .then((apps) => {
          if (cancelled) return;
          const match = apps.some(
            (a) =>
              a.id === BOT_START_PATH ||
              a.url?.includes(BOT_MANIFEST_HREF) ||
              a.url?.endsWith(BOT_START_PATH),
          );
          if (match) setRelatedInstalled(true);
        })
        .catch(() => undefined);
    }

    return () => {
      cancelled = true;
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onInstalled);
      if (createdLink && createdLink.parentNode) {
        createdLink.parentNode.removeChild(createdLink);
      } else if (existingLink && previousHref && previousHref !== BOT_MANIFEST_HREF) {
        existingLink.setAttribute("href", previousHref);
      }
    };
  }, []);

  const isInstalled = isStandalone || appInstalledEvent || relatedInstalled;

  const handleInstallClick = async () => {
    setUnavailableMsg(null);
    setInstalling(true);
    try {
      const nav = navigator as NavigatorWithInstall;
      const eligible = await verifyBotManifestEligibility();
      const botUrl = new URL(BOT_START_PATH, window.location.origin).href;

      // 1. Prefer Web Install API (navigator.install) targeting Thunder Bot (/bot)
      if (eligible && typeof nav.install === "function") {
        try {
          await nav.install(botUrl, botUrl);
          setAppInstalledEvent(true);
          return;
        } catch (err) {
          if (err instanceof DOMException && err.name === "AbortError") {
            return;
          }
          // Fall through to beforeinstallprompt if Web Install API fails/unsupported
        }
      }

      // 2. Use beforeinstallprompt only if it belongs to the Thunder Bot manifest
      const activeHref = document
        .querySelector<HTMLLinkElement>('link[rel="manifest"]')
        ?.getAttribute("href");
      if (eligible && deferredPrompt && activeHref === BOT_MANIFEST_HREF) {
        await deferredPrompt.prompt();
        const choice = await deferredPrompt.userChoice;
        if (choice.outcome === "accepted") {
          setDeferredPrompt(null);
          setAppInstalledEvent(true);
        }
        return;
      }

      // 3. Unsupported browser or prompt unavailable
      setUnavailableMsg(
        isIos
          ? "Use Share → Add to Home Screen in Safari to install."
          : "Native install prompt is unavailable in this browser.",
      );
    } finally {
      setInstalling(false);
    }
  };

  return (
    <section className="rounded-[16px] border border-[#E5E7EB] bg-[#FFFFFF] p-6 shadow-none">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3.5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/mobile/icon-192.png"
            alt="Thunder Bot"
            className="h-12 w-12 shrink-0 rounded-xl border border-[#E5E7EB]"
          />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold text-[#1C1917]">Thunder Bot</h2>
              {isInstalled && (
                <span className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium leading-none text-emerald-700">
                  Installed
                </span>
              )}
            </div>
            {unavailableMsg && (
              <p className="mt-1 text-xs text-[#78716C]">{unavailableMsg}</p>
            )}
          </div>
        </div>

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
            <span>{installing ? "Installing..." : "Install Thunder Bot"}</span>
          </button>
        </div>
      </div>
    </section>
  );
}
