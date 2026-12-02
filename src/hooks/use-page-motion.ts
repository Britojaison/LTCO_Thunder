"use client";

import { useEffect, type RefObject } from "react";
import { gsap } from "gsap";

export function usePageMotion(scopeRef: RefObject<HTMLElement | null>, ready = true) {
  useEffect(() => {
    if (!ready || !scopeRef.current) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const ctx = gsap.context(() => {
      const headers = gsap.utils.toArray<HTMLElement>('[data-animate="header"]');
      const cards = gsap.utils.toArray<HTMLElement>('[data-animate="card"]');
      const rows = gsap.utils.toArray<HTMLElement>('[data-animate="row"]');

      if (headers.length) {
        gsap.fromTo(
          headers,
          { opacity: 0, y: 12 },
          {
            opacity: 1,
            y: 0,
            duration: 0.45,
            ease: "power2.out",
            stagger: 0.06,
            clearProps: "opacity,transform",
          },
        );
      }

      if (cards.length) {
        gsap.fromTo(
          cards,
          { opacity: 0, y: 14 },
          {
            opacity: 1,
            y: 0,
            duration: 0.5,
            ease: "power2.out",
            delay: 0.05,
            stagger: 0.06,
            clearProps: "opacity,transform",
          },
        );
      }

      if (rows.length) {
        gsap.fromTo(
          rows,
          { opacity: 0, y: 10 },
          {
            opacity: 1,
            y: 0,
            duration: 0.38,
            ease: "power2.out",
            delay: 0.1,
            stagger: { amount: Math.min(0.45, Math.max(0, rows.length - 1) * 0.03) },
            clearProps: "opacity,transform",
          },
        );
      }
    }, scopeRef);

    return () => ctx.revert();
  }, [ready, scopeRef]);
}
