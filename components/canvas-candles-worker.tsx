"use client";

import React, { useEffect, useRef, useCallback } from "react";

export type Candle = {
  date: string;                 // ISO
  openClose: [number, number];  // [o, c]
  high: number;
  low: number;
};

type Props = {
  candles: Candle[];
  className?: string;           // reuse your container classes
  yLabel?: string;              // "x"
  padding?: { l:number; r:number; t:number; b:number };
  candleWidth?: number;         // px at CSS scale
  gridLines?: number;           // horizontal lines
  showPriceLine?: boolean;
  priceLabelFormatter?: (v:number)=>string;
  colors?: {
    up: string;                 // e.g. "var(--color-emerald-500)"
    down: string;               // e.g. "var(--color-rose-500)"
    grid: string;               // e.g. "var(--muted-foreground)"
    text: string;
    bg?: string;
  };
};

// Feature detection for OffscreenCanvas and Worker support
const supportsOffscreenCanvas = typeof OffscreenCanvas !== 'undefined';
const supportsWorker = typeof Worker !== 'undefined';

export function CanvasCandlesWorker({
  candles,
  className,
  yLabel = "x",
  padding = { l: 40, r: 60, t: 12, b: 18 },
  candleWidth = 8,
  gridLines = 6,
  showPriceLine = true,
  priceLabelFormatter = (v)=> v.toFixed(3) + "x",
  colors = {
    up: "var(--color-emerald-500)",
    down: "var(--color-rose-500)",
    grid: "var(--muted-foreground)",
    text: "var(--muted-foreground)"
  },
}: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const workerRef = useRef<Worker | null>(null);
  const offscreenCanvasRef = useRef<OffscreenCanvas | null>(null);
  
  const resolveThemeColors = useCallback(() => {
    const cs = getComputedStyle(document.documentElement);
    return {
      up: cs.getPropertyValue("--color-emerald-500").trim() || "#10b981",
      down: cs.getPropertyValue("--color-rose-500").trim() || "#ef4444",
      grid: cs.getPropertyValue("--muted-foreground").trim() || "#6b7280",
      text: cs.getPropertyValue("--muted-foreground").trim() || "#6b7280",
    };
  }, []);

  const initWorker = useCallback(() => {
    if (!supportsOffscreenCanvas || !supportsWorker) return false;
    
    try {
      const canvas = canvasRef.current;
      if (!canvas) return false;
      
      // Create offscreen canvas
      const offscreen = canvas.transferControlToOffscreen();
      offscreenCanvasRef.current = offscreen;
      
      // Create worker
      const worker = new Worker('/canvas-worker.js');
      workerRef.current = worker;
      
      // Initialize worker with canvas and config
      const config = {
        padding,
        candleWidth,
        gridLines,
        showPriceLine,
        yLabel,
        priceLabelFormatter: priceLabelFormatter.toString(), // Can't pass functions to worker
        resolvedColors: resolveThemeColors(),
        dpr: Math.max(1, window.devicePixelRatio || 1),
      };
      
      worker.postMessage({
        type: 'init',
        data: { canvas: offscreen, config }
      }, [offscreen]);
      
      return true;
    } catch (error) {
      console.warn('Failed to initialize OffscreenCanvas worker:', error);
      return false;
    }
  }, [padding, candleWidth, gridLines, showPriceLine, yLabel, priceLabelFormatter, resolveThemeColors]);

  // Setup canvas and worker
  useEffect(() => {
    const wrap = wrapRef.current!;
    const canvas = canvasRef.current!;
    
    const handleResize = () => {
      const dpr = Math.max(1, window.devicePixelRatio || 1);
      const w = wrap.clientWidth;
      const h = wrap.clientHeight;
      
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      
      const width = Math.round(w * dpr);
      const height = Math.round(h * dpr);
      
      if (workerRef.current) {
        // Notify worker of resize
        workerRef.current.postMessage({
          type: 'resize',
          data: { width, height, dpr }
        });
      } else {
        // Fallback: regular canvas setup
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        }
      }
    };
    
    // Try to initialize worker, fallback to regular canvas
    const workerInitialized = initWorker();
    
    if (!workerInitialized) {
      console.log('Using fallback canvas rendering (no OffscreenCanvas/Worker support)');
      // Could import and use the regular CanvasCandles component here
      // For now, we'll just show a message
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#666';
        ctx.font = '16px system-ui';
        ctx.textAlign = 'center';
        ctx.fillText('Worker not supported, using fallback', canvas.width / 2, canvas.height / 2);
      }
    }
    
    const ro = new ResizeObserver(handleResize);
    ro.observe(wrap);
    handleResize();
    
    return () => {
      ro.disconnect();
      if (workerRef.current) {
        workerRef.current.postMessage({ type: 'stop' });
        workerRef.current.terminate();
        workerRef.current = null;
      }
    };
  }, [initWorker]);

  // Update worker with new candles
  useEffect(() => {
    if (workerRef.current && candles.length > 0) {
      workerRef.current.postMessage({
        type: 'updateCandles',
        data: { candles }
      });
    }
  }, [candles]);

  // Update worker config when props change
  useEffect(() => {
    if (workerRef.current) {
      workerRef.current.postMessage({
        type: 'updateConfig',
        data: {
          config: {
            padding,
            candleWidth,
            gridLines,
            showPriceLine,
            yLabel,
            resolvedColors: resolveThemeColors(),
          }
        }
      });
    }
  }, [padding, candleWidth, gridLines, showPriceLine, yLabel, resolveThemeColors]);

  return (
    <div ref={wrapRef} className={className} style={{ position: "relative", width: "100%", height: "100%" }}>
      <canvas ref={canvasRef} style={{ display: "block" }} />
      {!supportsOffscreenCanvas && (
        <div style={{ 
          position: 'absolute', 
          top: 0, 
          left: 0, 
          right: 0, 
          bottom: 0, 
          display: 'flex', 
          alignItems: 'center', 
          justifyContent: 'center',
          background: 'rgba(0,0,0,0.1)',
          color: '#666',
          fontSize: '14px'
        }}>
          OffscreenCanvas not supported - using fallback
        </div>
      )}
    </div>
  );
}
