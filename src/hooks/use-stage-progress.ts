"use client";

import { useCallback, useState } from "react";

export function useStageProgress(initial = 15) {
  const [progress, setProgress] = useState(initial);
  const [stage, setStage] = useState("Initializing...");

  const advanceTo = useCallback((nextValue: number, nextStage?: string) => {
    setProgress((prev) => Math.max(prev, Math.min(100, Math.round(nextValue))));
    if (nextStage) {
      setStage(nextStage);
    }
  }, []);

  const complete = useCallback(() => {
    setProgress(100);
    setStage("Ready");
  }, []);

  return { progress, stage, advanceTo, complete };
}
