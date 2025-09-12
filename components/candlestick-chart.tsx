"use client";

import React, { useMemo } from "react";
import { ChartContainer } from "@/components/ui/chart";
import { useCrashCandles } from "@/hooks/useCrashCandles";
import { CanvasCandles } from "@/components/canvas-candles";

function CandlestickChart() {
  // Seed + params: change to whatever you like; same tuple → same candles
  const seed = "mvp-seed-0001";
  const gameId = "demo-1";

  const params = useMemo(() => ({
    DRIFT_MIN: 0.0005,
    DRIFT_MAX: 0.0020,
    BIG_MOVE_CHANCE: 0.035,
    BIG_MOVE_MIN: 0.02,
    BIG_MOVE_MAX: 0.06,
    GOD_CANDLE_CHANCE: 0.00001,
    GOD_CANDLE_MOVE: 10.0,
    RUG_PROB: 0.0012,
    MIN_TICKS_BEFORE_RUG: 150, // About 15 seconds at 90ms ticks
    STARTING_PRICE: 1.0,
    MAX_TICKS: 3000, // Shorter rounds for demo
    VERSION: "v3" as const,
    TICK_MS: 90,     // Slower pacing
    CANDLE_SIZE: 10, // More ticks per candle
  }), []);

  const { completed, live, phase } = useCrashCandles(seed, gameId, params);

  return (
    <div className="w-full">
      <ChartContainer
        // your borders/shadows/tokens still apply here
        config={{}} 
        className="aspect-auto h-110 w-full [&_.recharts-rectangle.recharts-tooltip-cursor]:fill-zinc-950/5 dark:[&_.recharts-rectangle.recharts-tooltip-cursor]:fill-zinc-950/25 [&_.recharts-cartesian-grid_line[stroke='#ccc']]:stroke-border/64 [&_.recharts-cartesian-axis-line]:stroke-border/64 [&_.recharts-cartesian-axis-tick_text]:fill-muted-foreground/72 dark:[&_.recharts-cartesian-axis-tick_text]:fill-muted-foreground/64"
      >
        <div className="h-full w-full relative">
          <CanvasCandles
            completed={completed}
            live={live}
            phase={phase}
            className="h-[420px] w-full"
            colors={{
              up: "#22c55e",    // Bright green
              down: "#ef4444",  // Bright red  
              grid: "#6b7280",  // Muted gray
              text: "#6b7280"   // Muted gray
            }}
            showPriceLine={true}
            priceLabelFormatter={(v) => v.toFixed(3) + "x"}
            candleWidth={10}
            gridLines={8}
          />
          
          {/* Right panel placeholder for leaderboard */}
          <div className="absolute top-0 right-0 w-[260px] h-full bg-background/50 backdrop-blur-sm border-l border-border/50 p-4">
            <div className="text-sm font-medium text-muted-foreground mb-4">
              Leaderboard
            </div>
            <div className="space-y-2 text-xs text-muted-foreground">
              <div>🏆 Top players will appear here</div>
              <div>📊 Live stats coming soon</div>
            </div>
          </div>
        </div>
      </ChartContainer>
    </div>
  );
}

export { CandlestickChart };
