// hooks/useCrashCandles.ts
"use client";

import { useEffect, useRef, useState, useCallback, useMemo } from "react";
import { Candle, EnginePhase, startCandlesEngine } from "@/lib/candles-engine";
import { EngineParams } from "@/lib/derive-params";
import { onTickFromHook } from "@/components/canvas-candles";

const MAX_CANDLES = 1000;

export function useCrashCandles(
  seed: string,
  gameId: string,
  params: EngineParams
) {
  const [completed, setCompleted] = useState<Candle[]>([]);
  const [phase, setPhase] = useState<EnginePhase>("running");
  const liveRef = useRef<Candle | null>(null);

  const pendingRef = useRef<Candle[]>([]);
  const rafIdRef = useRef<number | null>(null);
  const stopRef = useRef<(() => void) | null>(null);
  const runIdRef = useRef(0);                // NEW: identifies the active run

  // Stable params hash so the effect doesn't churn
  const paramHash = useMemo(() => JSON.stringify(params), [params]);

  const scheduleFlush = useCallback(() => {
    if (rafIdRef.current != null) return;
    
    const currentRun = runIdRef.current;
    rafIdRef.current = requestAnimationFrame(function flush() {
      // Guard against stale RAF callbacks
      if (runIdRef.current !== currentRun) {
        console.log("🚫 Ignoring stale RAF flush from run", currentRun, "current is", runIdRef.current);
        return;
      }
      
      rafIdRef.current = null;
      if (pendingRef.current.length) {
        console.log("🔄 Flushing", pendingRef.current.length, "pending completed candles");
        setCompleted((prev) => {
          const next = prev.concat(pendingRef.current);
          pendingRef.current = [];
          const result = next.length > MAX_CANDLES ? next.slice(-MAX_CANDLES) : next;
          if (result.length !== prev.length) {
            console.log("📈 Updated completed candles state, total:", result.length);
          }
          return result;
        });
      }
    });
  }, []);

  useEffect(() => {
    console.log("🚀 useCrashCandles effect starting", { seed, gameId, params });
    
    // Clean up any previous run (StrictMode mounts twice)
    stopRef.current?.();
    if (rafIdRef.current != null) {
      console.log("🧹 Cleaning up previous RAF");
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }

    // Start a new run
    runIdRef.current += 1;
    const myRun = runIdRef.current;
    console.log("🆔 Starting run ID:", myRun);

    pendingRef.current = [];
    liveRef.current = null;
    setPhase("running");

    const ctl = startCandlesEngine(seed, gameId, params, {
      onTick(price) {
        if (runIdRef.current !== myRun) return; // Guard against stale callbacks
        
        // Bridge to canvas smoothing system
        onTickFromHook(price);
        
        // Create or update live candle (no React state update)
        let live = liveRef.current;
        if (!live) {
          // Start new live candle with current price as open
          liveRef.current = {
            date: new Date().toISOString(),
            openClose: [price, price],
            high: price,
            low: price,
          };
          console.log("🕯️ Started new live candle at price:", price.toFixed(4));
        } else {
          // Update existing live candle - this is the key fix!
          live.openClose[1] = price; // Update close price
          live.high = Math.max(live.high, price);
          live.low = Math.min(live.low, price);
          // console.log("📈 Live candle updated:", { high: live.high.toFixed(4), low: live.low.toFixed(4), close: price.toFixed(4) });
        }
      },
      onCandle(completedCandle) {
        if (runIdRef.current !== myRun) {
          console.log("🚫 Ignoring stale candle from run", myRun, "current is", runIdRef.current);
          return;
        }
        console.log("📊 Hook received completed candle:", completedCandle);
        
        // Push completed candle to pending (for React state)
        pendingRef.current.push(completedCandle);
        scheduleFlush();
        
        // CRITICAL: Start next live candle with the close price of completed candle
        const nextOpen = completedCandle.openClose[1];
        liveRef.current = {
          date: new Date().toISOString(),
          openClose: [nextOpen, nextOpen],
          high: nextOpen,
          low: nextOpen,
        };
        console.log("🆕 New live candle started with open:", nextOpen.toFixed(4));
      },
      onPhase(p) {
        if (runIdRef.current !== myRun) return;
        console.log("🎭 Phase change:", p);
        setPhase(p);
        
        // Handle restart after rug
        if (p === "running" && phase === "resetting") {
          console.log("🔄 Restarting game after rug");
          // Clear state for new round
          setCompleted([]);
          liveRef.current = null;
          pendingRef.current = [];
          
          // Start new engine with new derived params
          setTimeout(() => {
            // This would normally increment gameId or change seed for variety
            console.log("🎮 Would start new game with different parameters");
          }, 100);
        }
      },
      onRug(tick) {
        if (runIdRef.current !== myRun) return;
        console.log("💥 Rug detected at tick:", tick);
      }
    });

    stopRef.current = () => {
      ctl.stop();
    };

    return () => {
      console.log("🧹 useCrashCandles cleanup for run", myRun);
      // Stop this run and make its callbacks no-ops
      if (runIdRef.current === myRun) {
        runIdRef.current += 1; // invalidate
      }
      ctl.stop();
      if (rafIdRef.current != null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      pendingRef.current = [];
      liveRef.current = null;
    };
  }, [seed, gameId, paramHash, scheduleFlush]);

  return { 
    completed, 
    live: liveRef.current, 
    phase 
  };
}
