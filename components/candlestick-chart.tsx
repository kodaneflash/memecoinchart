"use client";

import React, { useMemo, useState, useCallback } from "react";
import { ChartContainer } from "@/components/ui/chart";
import { useCrashCandles } from "@/hooks/useCrashCandles";
import { CanvasCandles } from "@/components/canvas-candles";
import { RoundOverlay } from "@/components/round-overlay";

function CandlestickChart() {
  // Drive rounds from parent with roundId state
  const baseSeed = "mvp-seed-0001";
  const [roundId, setRoundId] = useState(1);
  
  // Generate unique gameId for each round - hook will derive params internally
  const gameId = useMemo(() => `${Date.now()}-${roundId}`, [roundId]);
  
  const { completed, live, phase } = useCrashCandles(baseSeed, gameId);
  
  // Restart handler for overlay
  const startNextRound = useCallback(() => {
    setRoundId(r => r + 1); // triggers new gameId → new params → fresh run
  }, []);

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
            padding={{ l: 48, r: 280, t: 16, b: 24 }} // Desktop with right panel space
            mobilePadding={{ l: 16, r: 16, t: 16, b: 24 }} // Mobile-optimized padding
            colors={{
              up: "rgb(4,201,80)",    // Green-500 as requested
              down: "#ff4757",        // Bright red (rugs.fun style)  
              grid: "#4a5568",        // Darker grid for better contrast
              text: "#718096"         // Muted text
            }}
            showPriceLine={true}
            priceLabelFormatter={(v) => v.toFixed(3) + "x"}
            candleWidth={10}
            gridLines={8}
          />
          
          {/* Post-rug countdown overlay */}
          <RoundOverlay
            phase={phase}
            onStartNextRound={startNextRound}
            showAfterRugMs={2000}   // show rug splash for 2s first
            countdownSeconds={6}    // then 6s countdown
          />
          
          {/* Right panel placeholder for leaderboard (hidden on mobile) */}
          <div className="leaderboard hidden md:block absolute top-0 right-0 w-[260px] h-full bg-background/50 backdrop-blur-sm border-l border-border/50 p-4">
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
