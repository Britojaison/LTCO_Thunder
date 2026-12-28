"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import type { NavbarWarningItem } from "@/lib/warnings";

const AUTO_CLOSE_MS = 7000;

export function NavbarWarningsClient({
  warnings,
  sessionKey,
}: {
  warnings: NavbarWarningItem[];
  sessionKey: string;
}) {
  const pathname = usePathname();
  const isDashboard = pathname === "/dashboard" || pathname?.startsWith("/dashboard/");
  const prefersReducedMotion = useReducedMotion();

  const [open, setOpen] = useState(false);
  const [autoCloseActive, setAutoCloseActive] = useState(false);
  const [paused, setPaused] = useState(false);
  const [remainingMs, setRemainingMs] = useState(AUTO_CLOSE_MS);

  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const hoverCloseTimer = useRef<number | null>(null);

  const clearHoverCloseTimer = () => {
    if (hoverCloseTimer.current !== null) {
      window.clearTimeout(hoverCloseTimer.current);
      hoverCloseTimer.current = null;
    }
  };

  useEffect(() => () => clearHoverCloseTimer(), []);

  const count = warnings.length;

  // Auto-open once per login session when unresolved warnings exist
  useEffect(() => {
    if (count === 0) return;
    let timer: number | undefined;
    try {
      const storageKey = `thunder:warnings-seen:${sessionKey}`;
      if (!window.sessionStorage.getItem(storageKey)) {
        window.sessionStorage.setItem(storageKey, "1");
        timer = window.setTimeout(() => {
          setRemainingMs(AUTO_CLOSE_MS);
          setAutoCloseActive(true);
          setOpen(true);
        }, 0);
      }
    } catch {
      // Ignore storage access errors in restricted browsers
    }
    return () => {
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [count, sessionKey]);

  // 7-second countdown timer (pauses on hover or interaction)
  useEffect(() => {
    if (!open || !autoCloseActive || paused) return;

    const interval = window.setInterval(() => {
      setRemainingMs((prev) => {
        if (prev <= 50) {
          window.clearInterval(interval);
          setOpen(false);
          setAutoCloseActive(false);
          return 0;
        }
        return prev - 50;
      });
    }, 50);

    return () => window.clearInterval(interval);
  }, [open, autoCloseActive, paused]);

  // Close on outside click or Escape
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
        setAutoCloseActive(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        setAutoCloseActive(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const handleToggle = () => {
    if (open) {
      setOpen(false);
      setAutoCloseActive(false);
    } else {
      setAutoCloseActive(false);
      setPaused(false);
      setRemainingMs(AUTO_CLOSE_MS);
      setOpen(true);
    }
  };

  const handleMouseEnter = () => {
    clearHoverCloseTimer();
    setPaused(true);
    if (!open) {
      setAutoCloseActive(false);
      setRemainingMs(AUTO_CLOSE_MS);
      setOpen(true);
    }
  };

  const handleMouseLeave = () => {
    setPaused(false);
    clearHoverCloseTimer();
    hoverCloseTimer.current = window.setTimeout(() => {
      setOpen(false);
      setAutoCloseActive(false);
    }, 150);
  };

  const progressPct = Math.max(0, Math.min(100, (remainingMs / AUTO_CLOSE_MS) * 100));

  return (
    <div
      ref={rootRef}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      className="relative"
    >
      <motion.button
        ref={triggerRef}
        type="button"
        aria-label={
          count > 0
            ? `Actionable warnings (${count} unresolved)`
            : "Actionable warnings"
        }
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={handleToggle}
        whileHover={prefersReducedMotion ? undefined : { scale: 1.05 }}
        whileTap={prefersReducedMotion ? undefined : { scale: 0.94 }}
        transition={{ duration: 0.14 }}
        style={{
          color: "#1C1917",
          border: "1px solid rgba(255, 255, 255, 0.65)",
          boxShadow: "inset 0 1px 1px rgba(255, 255, 255, 0.85)",
        }}
        className={`relative flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors duration-200 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FF7A1A] ${
          isDashboard
            ? open
              ? "bg-white/35 backdrop-blur-[20px]"
              : "bg-white/20 backdrop-blur-[20px] hover:bg-white/30"
            : open
              ? "bg-[#FFE8D5]"
              : "bg-white/65 backdrop-blur-[20px] hover:bg-white/90"
        }`}
      >
        {/* Lucide TriangleAlert */}
        <svg
          className="h-[18px] w-[18px]"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3" />
          <path d="M12 9v4" />
          <path d="M12 17h.01" />
        </svg>

        {count > 0 && (
          <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#FF7A1A] px-1 text-[10px] font-bold leading-none tabular-nums text-white">
            {count > 99 ? "99+" : count}
          </span>
        )}
      </motion.button>

      <AnimatePresence>
        {open && (
          <motion.div
            role="dialog"
            aria-label="Workspace warnings"
            onMouseEnter={() => setPaused(true)}
            onMouseLeave={() => setPaused(false)}
            onFocusCapture={() => setPaused(true)}
            onBlurCapture={() => setPaused(false)}
            initial={
              prefersReducedMotion
                ? { opacity: 1 }
                : { opacity: 0, y: -8, scale: 0.96 }
            }
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, y: -6, scale: 0.97 }
            }
            transition={
              prefersReducedMotion
                ? { duration: 0 }
                : { type: "spring", stiffness: 420, damping: 30, mass: 0.8 }
            }
            style={{
              background: "rgba(255, 255, 255, 0.78)",
              backdropFilter: "blur(28px) saturate(180%)",
              WebkitBackdropFilter: "blur(28px) saturate(180%)",
              border: "1px solid rgba(255, 255, 255, 0.75)",
              boxShadow:
                "inset 0 1px 0 rgba(255, 255, 255, 0.92), 0 18px 48px rgba(15, 23, 42, 0.12), 0 4px 14px rgba(15, 23, 42, 0.06)",
            }}
            className="absolute right-0 top-full z-50 mt-2.5 w-[min(360px,calc(100vw-32px))] origin-top-right overflow-hidden rounded-[24px] p-4 text-[#1C1917]"
          >
            {/* Header */}
            <div className="flex items-center justify-between gap-2 pb-2.5">
              <div className="flex items-center gap-2">
                <span className="text-[13.5px] font-semibold text-[#1C1917]">
                  Needs your attention
                </span>
                {count > 0 && (
                  <span className="rounded-full bg-white/70 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-[#1C1917]">
                    {count}
                  </span>
                )}
              </div>

              <button
                type="button"
                aria-label="Dismiss warnings popup"
                onClick={() => {
                  setOpen(false);
                  setAutoCloseActive(false);
                }}
                className="flex h-6 w-6 items-center justify-center rounded-full text-[#52525B] transition-colors hover:bg-white/70 hover:text-[#1C1917]"
              >
                <svg
                  className="h-3.5 w-3.5"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M18 6 6 18" />
                  <path d="m6 6 12 12" />
                </svg>
              </button>
            </div>

            {/* Warnings List */}
            {count === 0 ? (
              <div className="flex items-center gap-2 rounded-[14px] border border-white/60 bg-white/55 px-3.5 py-3 text-xs text-[#52525B]">
                <svg
                  className="h-4 w-4 shrink-0 text-[#15803D]"
                  viewBox="0 0 20 20"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="m5 10.5 3.2 3.2L15 7" />
                </svg>
                <span>You&apos;re all caught up. No unresolved warnings.</span>
              </div>
            ) : (
              <ul className="space-y-2">
                {warnings.map((item) => {
                  const isRed = item.severity === "red";
                  return (
                    <li key={item.key}>
                      <Link
                        href={item.href}
                        onClick={() => {
                          setOpen(false);
                          setAutoCloseActive(false);
                        }}
                        className="group flex items-center justify-between gap-3 rounded-[14px] border border-white/60 bg-white/55 px-3.5 py-2.5 transition-colors hover:bg-white/85"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span
                            aria-hidden="true"
                            className={`h-2 w-2 shrink-0 rounded-full ${
                              isRed ? "bg-[#DC2626]" : "bg-[#FF7A1A]"
                            }`}
                          />
                          <span className="truncate text-xs font-medium text-[#1C1917]">
                            {item.label}
                          </span>
                        </div>

                        <div className="flex shrink-0 items-center gap-2">
                          <span
                            className={`text-xs font-bold tabular-nums ${
                              isRed ? "text-[#DC2626]" : "text-[#1C1917]"
                            }`}
                          >
                            {item.value}
                          </span>
                          <span
                            aria-hidden="true"
                            className="text-xs text-[#78716C] transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-[#1C1917]"
                          >
                            →
                          </span>
                        </div>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}

            {/* 7-second animated countdown progress bar (when auto-opened) */}
            {autoCloseActive && (
              <div
                aria-hidden="true"
                className="mt-3 h-[2px] w-full overflow-hidden rounded-full bg-black/5"
              >
                <div
                  style={{ width: `${progressPct}%` }}
                  className="h-full rounded-full bg-[#FB923C] transition-[width] duration-75 ease-linear"
                />
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
