"use client";

import { useEffect, useRef, useState } from "react";

type Props = {
  phase: "running" | "rug" | "resetting";
  showAfterRugMs?: number;     // how long to hold the rug splash before showing timer
  countdownSeconds?: number;   // length of the countdown
  onStartNextRound: () => void;
};

export function RoundOverlay({
  phase,
  showAfterRugMs = 2000,
  countdownSeconds = 6,
  onStartNextRound,
}: Props) {
  const [mode, setMode] = useState<"hidden" | "holding" | "countdown">("hidden");
  const [remaining, setRemaining] = useState<number>(countdownSeconds);
  const rafRef = useRef<number | null>(null);
  const t0Ref = useRef<number>(0);

  // Enter/exit overlay when phase changes
  useEffect(() => {
    if (phase === "rug") {
      setMode("holding");
      // after rug splash, show countdown
      const id = setTimeout(() => {
        setMode("countdown");
        t0Ref.current = performance.now();
        const totalMs = countdownSeconds * 1000;

        const tick = () => {
          const elapsed = performance.now() - t0Ref.current;
          const leftMs = Math.max(0, totalMs - elapsed);
          setRemaining(leftMs / 1000);
          if (leftMs > 0) {
            rafRef.current = requestAnimationFrame(tick);
          } else {
            // countdown finished → start next round
            setMode("hidden");
            onStartNextRound();
          }
        };
        tick();
      }, showAfterRugMs);

      return () => {
        clearTimeout(id);
        if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
      };
    } else {
      // running/resetting → ensure overlay hidden
      setMode("hidden");
      if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
    }
  }, [phase, showAfterRugMs, countdownSeconds, onStartNextRound]);

  if (mode === "hidden") return null;

  return (
    <div className="pointer-events-none absolute inset-0 grid place-items-center bg-black/40">
      {mode === "holding" && (
        <div className="text-center">
          <div className="text-4xl md:text-5xl font-bold text-white drop-shadow-[0_2px_0_rgba(0,0,0,0.7)]">
            💥 Rugged!
          </div>
          <div className="text-lg md:text-xl text-white/90 mt-2">
            Thanks for playing 😹👊
          </div>
        </div>
      )}

      {mode === "countdown" && (
        <div className="text-center">
          <div className="text-2xl md:text-3xl text-white/90 mb-4 font-medium">
            Next round in...
          </div>
          <div className="relative text-[64px] md:text-[96px] font-extrabold text-white
                          drop-shadow-[0_4px_0_rgba(0,0,0,0.65)]">
            {remaining.toFixed(2)}s
            {/* gold outline effect */}
            <span className="absolute inset-0 -z-10 text-transparent"
                  style={{textShadow: "0 0 0 rgba(234,179,8,0.9), 0 0 8px rgba(234,179,8,0.6), 0 2px 0 rgba(234,179,8,0.8)"}}>
              {remaining.toFixed(2)}s
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
