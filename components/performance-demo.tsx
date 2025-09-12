"use client";

import React, { useState, useEffect, useRef } from "react";
import { CanvasCandles } from "./canvas-candles";
import { CanvasCandlesWorker } from "./canvas-candles-worker";
import { useCrashCandles } from "@/hooks/useCrashCandles";
import { Button } from "./ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "./ui/card";

const DEMO_PARAMS = {
  DRIFT_MIN: 0.0005,
  DRIFT_MAX: 0.0020,
  BIG_MOVE_CHANCE: 0.035,
  BIG_MOVE_MIN: 0.02,
  BIG_MOVE_MAX: 0.06,
  GOD_CANDLE_CHANCE: 0.00001,
  GOD_CANDLE_MOVE: 10.0,
  RUG_PROB: 0.0012,
  STARTING_PRICE: 1.0,
  MAX_TICKS: 10000,
  TICK_MS: 16, // ~60fps for stress test
  CANDLE_SIZE: 5,
};

export function PerformanceDemo() {
  const [useWorker, setUseWorker] = useState(false);
  const [isRunning, setIsRunning] = useState(false);
  const [seed, setSeed] = useState("demo");
  const [gameId, setGameId] = useState("1");
  const fpsRef = useRef<HTMLSpanElement>(null);
  const frameCountRef = useRef(0);
  const lastTimeRef = useRef(performance.now());

  const { completed, live } = useCrashCandles(
    isRunning ? seed : "stopped",
    gameId,
    isRunning ? DEMO_PARAMS : { ...DEMO_PARAMS, MAX_TICKS: 0 }
  );
  
  // Combine completed and live candles for the demo
  const candles = live ? [...completed, live] : completed;

  // FPS counter
  useEffect(() => {
    let animationId: number;
    
    function updateFPS() {
      frameCountRef.current++;
      const now = performance.now();
      const delta = now - lastTimeRef.current;
      
      if (delta >= 1000) { // Update every second
        const fps = Math.round((frameCountRef.current * 1000) / delta);
        if (fpsRef.current) {
          fpsRef.current.textContent = `${fps} FPS`;
        }
        frameCountRef.current = 0;
        lastTimeRef.current = now;
      }
      
      animationId = requestAnimationFrame(updateFPS);
    }
    
    if (isRunning) {
      animationId = requestAnimationFrame(updateFPS);
    }
    
    return () => {
      if (animationId) {
        cancelAnimationFrame(animationId);
      }
    };
  }, [isRunning]);

  const toggleDemo = () => {
    if (isRunning) {
      setIsRunning(false);
    } else {
      setGameId(Date.now().toString());
      frameCountRef.current = 0;
      lastTimeRef.current = performance.now();
      setIsRunning(true);
    }
  };

  const resetDemo = () => {
    setIsRunning(false);
    setSeed(Date.now().toString());
    setGameId("1");
  };

  // Removed CanvasComponent variable - now using conditional rendering

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>High-Performance Canvas Demo</CardTitle>
          <CardDescription>
            Test the optimized canvas rendering with rugs.fun-style performance
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex gap-2">
              <Button onClick={toggleDemo} variant={isRunning ? "destructive" : "default"}>
                {isRunning ? "Stop Demo" : "Start Demo"}
              </Button>
              <Button onClick={resetDemo} variant="outline" disabled={isRunning}>
                Reset
              </Button>
              <Button 
                onClick={() => setUseWorker(!useWorker)} 
                variant="outline"
                disabled={isRunning}
              >
                {useWorker ? "Use Main Thread" : "Use Web Worker"}
              </Button>
            </div>
            
            <div className="flex items-center gap-4 text-sm">
              <span className="text-muted-foreground">
                Candles: <strong>{candles.length}</strong>
              </span>
              <span className="text-muted-foreground">
                Mode: <strong>{useWorker ? "Worker + OffscreenCanvas" : "Main Thread"}</strong>
              </span>
              <span 
                ref={fpsRef} 
                className={`font-mono font-bold ${
                  isRunning ? "text-green-500" : "text-muted-foreground"
                }`}
              >
                0 FPS
              </span>
            </div>
          </div>

          <div className="h-96 border rounded-lg bg-background">
            {useWorker ? (
              <CanvasCandlesWorker
                candles={candles}
                className="w-full h-full"
                showPriceLine={true}
                candleWidth={6}
                gridLines={8}
              />
            ) : (
              <CanvasCandles
                completed={completed}
                live={live}
                className="w-full h-full"
                showPriceLine={true}
                candleWidth={6}
                gridLines={8}
              />
            )}
          </div>

          <div className="text-xs text-muted-foreground space-y-1">
            <p><strong>Performance Features:</strong></p>
            <ul className="list-disc list-inside space-y-1 ml-4">
              <li>RequestAnimationFrame-based engine timing (no setInterval)</li>
              <li>Batched React updates (max 60fps state changes)</li>
              <li>DPR scaling only on resize</li>
              <li>Lazy Y-domain computation (every 20 candles)</li>
              <li>Incremental drawing (only clear new candle strips)</li>
              <li>Cached theme colors and text measurements</li>
              <li>Windowed rendering (only visible candles)</li>
              <li>Offscreen grid layer</li>
              <li>Optional Web Worker + OffscreenCanvas</li>
            </ul>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
