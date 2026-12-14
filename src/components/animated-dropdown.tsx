"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { gsap } from "gsap";
import { useGSAP } from "@gsap/react";

gsap.registerPlugin(useGSAP);

export function AnimatedDropdown({ label, children, ariaLabel }: { label: string; children: ReactNode; ariaLabel: string }) {
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const hasMounted = useRef(false);
  const reducedMotion = useRef(false);
  const [open, setOpen] = useState(false);

  useGSAP(() => {
    const media = gsap.matchMedia();
    media.add("(prefers-reduced-motion: reduce)", () => { reducedMotion.current = true; });
    media.add("(prefers-reduced-motion: no-preference)", () => { reducedMotion.current = false; });
    if (menu.current) {
      gsap.set(menu.current, { autoAlpha: 0, y: 6, scale: 0.97, transformOrigin: "top right" });
      const items = menu.current.querySelectorAll<HTMLElement>("[data-menu-item]");
      if (items.length) {
        gsap.set(items, { autoAlpha: 0, y: 6 });
      }
    }
    return () => media.revert();
  }, { scope: root });

  useGSAP(() => {
    const panel = menu.current;
    if (!panel) return;
    if (!hasMounted.current) {
      hasMounted.current = true;
      return;
    }
    const items = panel.querySelectorAll<HTMLElement>("[data-menu-item]");
    const itemList = Array.from(items);
    gsap.killTweensOf([panel, ...itemList]);

    if (open) {
      gsap.set([panel, ...itemList], { visibility: "visible" });
      const duration = reducedMotion.current ? 0 : 0.24;
      const timeline = gsap.timeline({ defaults: { overwrite: "auto" } });
      timeline.to(panel, { autoAlpha: 1, y: 0, scale: 1, duration, ease: "power3.out" }, 0);
      if (items.length) {
        timeline.to(items, {
          autoAlpha: 1, y: 0, duration: reducedMotion.current ? 0 : 0.2,
          stagger: reducedMotion.current ? 0 : 0.035, ease: "power3.out",
        }, 0.025);
      }
    } else {
      if (reducedMotion.current) {
        gsap.set([panel, ...itemList], { autoAlpha: 0, y: 6, scale: 0.97 });
        return;
      }
      const timeline = gsap.timeline({ defaults: { overwrite: "auto" } });
      if (items.length) {
        timeline.to(items, {
          autoAlpha: 0, y: 6, duration: 0.12,
          stagger: { each: 0.015, from: "end" }, ease: "power2.in",
        }, 0);
      }
      timeline.to(panel, { autoAlpha: 0, y: 6, scale: 0.97, duration: 0.16, ease: "power2.in" }, 0);
    }
  }, { scope: root, dependencies: [open] });

  const toggle = () => setOpen((prev) => !prev);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (root.current && !root.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        trigger.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div ref={root} className="relative">
      <button ref={trigger} type="button" aria-haspopup="menu" aria-expanded={open} onClick={toggle}
        className="flex cursor-pointer items-center gap-2 rounded-full border border-white/15 bg-white/[0.07] px-3.5 py-2 text-xs font-normal text-zinc-100 shadow-[0_4px_14px_rgba(0,0,0,0.25),inset_0_1px_0_rgba(255,255,255,0.12)] backdrop-blur-md transition hover:border-[#FA7929]/50 hover:bg-white/[0.12] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FA7929]/30">
        {label}<svg className={`h-3.5 w-3.5 transition-transform duration-150 ${open ? "rotate-180" : ""}`} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="m3.5 6 4.5 4 4.5-4" /></svg>
      </button>
      <div ref={menu} role="menu" aria-label={ariaLabel} aria-hidden={!open}
        className={`absolute right-0 top-[calc(100%+8px)] z-30 min-w-44 overflow-visible rounded-2xl border border-white/15 bg-[#16151c]/95 p-1.5 text-zinc-200 shadow-[0_14px_36px_rgba(0,0,0,0.5)] backdrop-blur-xl ${open ? "" : "pointer-events-none"}`}
        style={{ visibility: "hidden", opacity: 0, transform: "translateY(6px) scale(.97)", transformOrigin: "top right", willChange: "transform, opacity" }}
        onClick={(event) => {
          if ((event.target as HTMLElement).closest("[data-menu-item]")) {
            setOpen(false);
          }
        }}>
        {children}
      </div>
    </div>
  );
}
