"use client";

import {
  createContext,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { usePageMotion } from "@/hooks/use-page-motion";
import { useStageProgress } from "@/hooks/use-stage-progress";
import { RouteOverlayLoader } from "./route-overlay-loader";
import type { ThunderLoaderProps } from "./thunder-loader";

type StageContextValue = {
  advanceTo: (nextValue: number, nextStage?: string) => void;
  beginPending: () => void;
  endPending: () => void;
};

const StageProgressContext = createContext<StageContextValue | null>(null);

export function StageCheckpoint({ value, label }: { value: number; label?: string }) {
  const ctx = useContext(StageProgressContext);
  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active) ctx?.advanceTo(value, label);
    });
    return () => {
      active = false;
    };
  }, [ctx, value, label]);
  return null;
}

export function StagePending({ value, label }: { value: number; label?: string }) {
  const ctx = useContext(StageProgressContext);
  useEffect(() => {
    if (!ctx) return;
    let active = true;
    ctx.beginPending();
    queueMicrotask(() => {
      if (active) ctx.advanceTo(value, label);
    });
    return () => {
      active = false;
      ctx.endPending();
    };
  }, [ctx, value, label]);
  return null;
}

type LoadingBoundaryProps = Pick<ThunderLoaderProps, "className" | "message" | "variant"> & {
  children: ReactNode;
  hideContentWhileLoading?: boolean;
};

export function ThunderLoadingBoundary({
  children,
  message,
  variant,
  hideContentWhileLoading = false,
}: LoadingBoundaryProps) {
  const { progress, stage, advanceTo, complete } = useStageProgress(15);
  const [ready, setReady] = useState(false);
  const [overlayVisible, setOverlayVisible] = useState(true);
  const [pendingCount, setPendingCount] = useState(0);
  const [outerResolved, setOuterResolved] = useState(false);
  const scopeRef = useRef<HTMLDivElement | null>(null);
  const completedRef = useRef(false);

  usePageMotion(scopeRef, ready);

  const beginPending = useCallback(() => {
    setPendingCount((c) => c + 1);
  }, []);

  const endPending = useCallback(() => {
    setPendingCount((c) => Math.max(0, c - 1));
  }, []);

  const stageContext = useMemo(
    () => ({ advanceTo, beginPending, endPending }),
    [advanceTo, beginPending, endPending],
  );

  const markReady = useCallback((node: HTMLSpanElement | null) => {
    if (!node) return;
    setOuterResolved(true);
  }, []);

  useEffect(() => {
    if (!outerResolved || pendingCount > 0 || completedRef.current) return;
    completedRef.current = true;
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      complete();
      setReady(true);
      setOverlayVisible(false);
    });
    return () => {
      cancelled = true;
    };
  }, [outerResolved, pendingCount, complete]);

  const activeMessage = progress === 15 && message ? message : stage;

  return (
    <StageProgressContext.Provider value={stageContext}>
      <div ref={scopeRef} className="relative flex min-w-0 flex-1 flex-col">
        <RouteOverlayLoader
          isVisible={overlayVisible}
          variant={variant === "fullscreen" ? "fullscreen" : "inline"}
          opaqueInline={hideContentWhileLoading}
          progress={progress}
          stage={activeMessage}
        />
        <div className={hideContentWhileLoading && overlayVisible ? "pointer-events-none invisible h-0 overflow-hidden" : undefined}>
          <Suspense fallback={null}>
            {children}
            <span hidden ref={markReady} />
          </Suspense>
        </div>
      </div>
    </StageProgressContext.Provider>
  );
}
