"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import type { BeforeInstallPromptEvent } from "@/components/mobile/pwa-register";

const BOT_MANIFEST_HREF = "/mobile/manifest.webmanifest";

const emptySubscribe = () => () => {};

function getStandaloneSnapshot() {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone)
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

type InstallStatus = "installed" | "ready" | "default";

export function ThunderBotSection() {
  const isStandalone = useSyncExternalStore(subscribeStandalone, getStandaloneSnapshot, () => false);
  const isIos = useSyncExternalStore(emptySubscribe, getIosSnapshot, () => false);

  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [appInstalledEvent, setAppInstalledEvent] = useState(false);
  const [relatedInstalled, setRelatedInstalled] = useState(false);
  const [showInstructions, setShowInstructions] = useState(false);
  const [manifestVerified, setManifestVerified] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;

    // Ensure the active document manifest points to Thunder Bot (/bot) while on Settings,
    // so native install prompts never install the main Thunder dashboard instead.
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
    queueMicrotask(() => setManifestVerified(true));

    const onBeforeInstall = (e: Event) => {
      const currentHref = document.querySelector<HTMLLinkElement>('link[rel="manifest"]')?.getAttribute("href");
      if (currentHref !== BOT_MANIFEST_HREF) return;
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const onInstalled = () => {
      const currentHref = document.querySelector<HTMLLinkElement>('link[rel="manifest"]')?.getAttribute("href");
      if (currentHref === BOT_MANIFEST_HREF) {
        setAppInstalledEvent(true);
      }
      setDeferredPrompt(null);
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onInstalled);

    let cancelled = false;
    const nav = navigator as Navigator & {
      getInstalledRelatedApps?: () => Promise<Array<{ id?: string; url?: string }>>;
    };
    if (typeof nav.getInstalledRelatedApps === "function") {
      nav
        .getInstalledRelatedApps()
        .then((apps) => {
          if (cancelled) return;
          const match = apps.some(
            (a) =>
              a.id === "/bot" ||
              a.url?.includes(BOT_MANIFEST_HREF) ||
              a.url?.endsWith("/bot"),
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

  const canPromptInstall = Boolean(deferredPrompt) && manifestVerified;
  const isInstalled = isStandalone || appInstalledEvent || relatedInstalled;

  const status: InstallStatus = isInstalled
    ? "installed"
    : canPromptInstall
      ? "ready"
      : "default";

  const statusBadge =
    status === "installed"
      ? {
          label: "Installed",
          cls: "border-emerald-200 bg-emerald-50 text-emerald-700",
        }
      : status === "ready"
        ? {
            label: "Ready to install",
            cls: "border-orange-200 bg-[#FFF7ED] text-[#C2410C]",
          }
        : {
            label: "Install Thunder Bot",
            cls: "border-[#E5E7EB] bg-[#F8FAFC] text-[#475569]",
          };

  const handleInstallClick = async () => {
    const activeHref = document.querySelector<HTMLLinkElement>('link[rel="manifest"]')?.getAttribute("href");
    if (deferredPrompt && activeHref === BOT_MANIFEST_HREF) {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === "accepted") {
        setDeferredPrompt(null);
      }
      return;
    }
    setShowInstructions((v) => !v);
  };

  return (
    <section className="rounded-[16px] border border-[#E5E7EB] bg-[#FFFFFF] p-6 shadow-none">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3.5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/mobile/icon-192.png"
            alt="Thunder Bot"
            className="h-12 w-12 shrink-0 rounded-xl border border-[#E5E7EB]"
          />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold text-[#1C1917]">Thunder Bot</h2>
              <span
                className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-medium leading-none ${statusBadge.cls}`}
              >
                {statusBadge.label}
              </span>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-[#78716C]">
              Install Thunder Bot as a standalone app to add influencers, attach Reels, and check campaigns directly via <code className="rounded bg-[#F4F4F5] px-1 py-0.5 text-[11px] text-[#18181B]">/bot</code>.
            </p>
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleInstallClick}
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
            <span>Install Thunder Bot</span>
          </button>
        </div>
      </div>

      {showInstructions && (
        <div className="mt-4 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-4 text-xs text-[#475569]">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="font-semibold text-[#1C1917]">
              {isIos ? "Install on iOS (Safari)" : "Browser installation instructions"}
            </span>
            <button
              type="button"
              onClick={() => setShowInstructions(false)}
              className="text-[11px] font-medium text-[#64748B] hover:text-[#1C1917]"
            >
              Dismiss
            </button>
          </div>
          {isIos ? (
            <ol className="list-decimal space-y-1.5 pl-4">
              <li>Open <code className="text-[#18181B]">/bot</code> in Safari on your iPhone or iPad.</li>
              <li>Tap the <strong>Share</strong> icon in Safari&apos;s toolbar.</li>
              <li>Scroll down, tap <strong>Add to Home Screen</strong>, then tap <strong>Add</strong>.</li>
            </ol>
          ) : (
            <ol className="list-decimal space-y-1.5 pl-4">
              <li>Open your browser menu (<strong>⋮</strong> in Chrome or Edge) or look for the install icon in the address bar.</li>
              <li>Choose <strong>Install Thunder Bot</strong> or <strong>Add to Home screen</strong>.</li>
              <li>If your browser does not support installing from this page, visit <code className="text-[#18181B]">/bot</code> directly and install from there.</li>
            </ol>
          )}
        </div>
      )}
    </section>
  );
}
