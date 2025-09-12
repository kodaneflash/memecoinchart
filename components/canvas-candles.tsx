"use client";

import React, { useEffect, useRef, useCallback } from "react";

export type Candle = {
  date: string;                 // ISO
  openClose: [number, number];  // [o, c]
  high: number;
  low: number;
};

type Props = {
  completed: Candle[];          // Fixed/completed candles
  live?: Candle | null;         // Current growing candle
  phase?: "running" | "rug" | "resetting";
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

export function CanvasCandles({
  completed,
  live,
  phase = "running",
  className,
  yLabel = "x",
  padding = { l: 48, r: 280, t: 16, b: 24 }, // Inset chart with right panel space
  candleWidth = 8,
  gridLines = 8,
  showPriceLine = true,
  priceLabelFormatter = (v)=> v.toFixed(3) + "x",
  colors = {
    up: "#22c55e",    // Bright green
    down: "#ef4444",  // Bright red  
    grid: "#6b7280",  // Muted gray
    text: "#6b7280"   // Muted gray
  },
}: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const baseRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const offscreenGridRef = useRef<HTMLCanvasElement | null>(null);
  const lastCandleCountRef = useRef(0);
  const yDomainRef = useRef<{ min: number; max: number; lastUpdate: number }>({ min: 0, max: 1, lastUpdate: 0 });
  const prevPriceYRef = useRef<number | null>(null);
  
  // Cached theme colors
  const themeColorsRef = useRef<{
    up: string;
    down: string;
    grid: string;
    text: string;
  } | null>(null);

  // Cached text measurements
  const textCacheRef = useRef<{ label: string; width: number }>({ label: "", width: 0 });

  // Canvas sizing utility
  const sizeCanvas = useCallback((cvs: HTMLCanvasElement, w: number, h: number) => {
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    cvs.style.width = `${w}px`;
    cvs.style.height = `${h}px`;
    cvs.width = Math.round(w * dpr);
    cvs.height = Math.round(h * dpr);
    const ctx = cvs.getContext("2d")!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return ctx;
  }, []);

  const resolveThemeColors = useCallback(() => {
    if (themeColorsRef.current) return themeColorsRef.current;
    
    // Use bright colors directly for better visibility
    const resolved = {
      up: colors.up || "#22c55e",     // Bright green
      down: colors.down || "#ef4444", // Bright red
      grid: colors.grid || "#6b7280", // Muted gray
      text: colors.text || "#6b7280", // Muted gray
    };
    
    themeColorsRef.current = resolved;
    return resolved;
  }, [colors]);

  const measureLabel = useCallback((ctx: CanvasRenderingContext2D, label: string) => {
    if (label !== textCacheRef.current.label) {
      textCacheRef.current.label = label;
      textCacheRef.current.width = Math.ceil(ctx.measureText(label).width);
    }
    return textCacheRef.current.width;
  }, []);

  const computeYDomain = useCallback((candlesForScaling?: Candle[]) => {
    // Use provided candles or default to original data
    const all = candlesForScaling || (live ? [...completed, live] : completed);
    if (!all.length) return { min: 0.8, max: 1.2 }; // Better default range
    
    const current = yDomainRef.current;
    const candleCount = all.length;
    
    // Recompute Y domain every 12 candles or first time (more responsive)
    if (candleCount - current.lastUpdate >= 12 || current.lastUpdate === 0) {
      let min = Infinity, max = -Infinity;
      
      // Only use recent candles for scaling to keep chart readable
      const recentCandles = all.slice(-60); // Last 60 candles for scaling
      for (const c of recentCandles) {
        min = Math.min(min, c.low, c.openClose[0], c.openClose[1]);
        max = Math.max(max, c.high, c.openClose[0], c.openClose[1]);
      }
      
      // Add padding - more generous for better visibility
      const range = max - min;
      const pad = Math.max(range * 0.15, 0.05); // At least 15% padding
      min = Math.max(0, min - pad); // Don't go below 0
      max = max + pad;
      
      yDomainRef.current = { min, max, lastUpdate: candleCount };
      return { min, max };
    }
    
    return { min: current.min, max: current.max };
  }, [completed, live]);

  const createOffscreenGrid = useCallback((W: number, H: number, ctx: CanvasRenderingContext2D) => {
    if (!offscreenGridRef.current) {
      offscreenGridRef.current = document.createElement('canvas');
    }
    
    const gridCanvas = offscreenGridRef.current;
    const gridCtx = gridCanvas.getContext('2d')!;
    
    // Match main canvas size
    gridCanvas.width = W;
    gridCanvas.height = H;
    
    const { min, max } = computeYDomain();
    const plotW = W - padding.l - padding.r;
    const plotH = H - padding.t - padding.b;
    const theme = resolveThemeColors();
    
    // Clear grid canvas
    gridCtx.clearRect(0, 0, W, H);
    
    // Draw grid lines with better dashed pattern
    gridCtx.strokeStyle = theme.grid;
    gridCtx.globalAlpha = 0.25; // Slightly more subtle
    gridCtx.lineWidth = 1;
    gridCtx.setLineDash([4, 4]); // Classic dashed pattern
    
    for (let i = 0; i <= gridLines; i++) {
      const y = padding.t + (plotH * i) / gridLines;
      gridCtx.beginPath();
      gridCtx.moveTo(padding.l, y);
      gridCtx.lineTo(W - padding.r, y);
      gridCtx.stroke();
      
      // Y-axis labels - positioned on the right side
      const val = max - (max - min) * (i / gridLines);
      gridCtx.setLineDash([]);
      gridCtx.font = "11px ui-monospace, SFMono-Regular, 'SF Mono', Consolas, monospace";
      gridCtx.fillStyle = theme.text;
      gridCtx.globalAlpha = 0.8;
      gridCtx.textAlign = "left";
      gridCtx.fillText(val.toFixed(3) + yLabel, W - padding.r + 8, y + 3);
      gridCtx.setLineDash([4, 4]);
      gridCtx.globalAlpha = 0.25;
    }
    
    gridCtx.setLineDash([]);
    gridCtx.globalAlpha = 1;
  }, [computeYDomain, padding, gridLines, yLabel, resolveThemeColors]);

  const drawOverlay = useCallback((lastClose: number, prevClose: number, yFor: (v: number) => number) => {
    const overlayCanvas = overlayRef.current;
    if (!overlayCanvas) return;
    
    const ctx = overlayCanvas.getContext("2d")!;
    const W = overlayCanvas.clientWidth;
    const H = overlayCanvas.clientHeight;
    const plotH = H - padding.t - padding.b;
    
    // Always full clear on overlay
    ctx.clearRect(0, 0, W, H);
    
    const theme = resolveThemeColors();
    const y = yFor(lastClose);
    const upMove = lastClose >= prevClose;
    const lineCol = upMove ? theme.up : theme.down;
    
    // Dashed line
    ctx.save();
    ctx.setLineDash([6, 4]);
    ctx.lineWidth = 1;
    ctx.strokeStyle = lineCol;
    ctx.globalAlpha = 0.6;
    ctx.beginPath();
    ctx.moveTo(padding.l, y);
    ctx.lineTo(W - padding.r, y);
    ctx.stroke();
    ctx.restore();
    
    // Price pill
    const label = priceLabelFormatter(lastClose);
    ctx.font = "bold 12px ui-monospace, SFMono-Regular, 'SF Mono', Consolas, monospace";
    const textW = Math.ceil(ctx.measureText(label).width);
    const boxW = textW + 16;
    const boxH = 20;
    const boxX = W - padding.r - boxW - 4;
    const boxY = Math.max(padding.t, Math.min(y - boxH/2, padding.t + plotH - boxH));
    
    // Rounded rect with shadow
    const r = 6;
    ctx.save();
    
    // Shadow
    ctx.shadowColor = "rgba(0,0,0,0.2)";
    ctx.shadowBlur = 4;
    ctx.shadowOffsetY = 2;
    
    ctx.fillStyle = lineCol;
    ctx.globalAlpha = 0.95;
    ctx.beginPath();
    ctx.moveTo(boxX + r, boxY);
    ctx.arcTo(boxX + boxW, boxY, boxX + boxW, boxY + boxH, r);
    ctx.arcTo(boxX + boxW, boxY + boxH, boxX, boxY + boxH, r);
    ctx.arcTo(boxX, boxY + boxH, boxX, boxY, r);
    ctx.arcTo(boxX, boxY, boxX + boxW, boxY, r);
    ctx.closePath();
    ctx.fill();
    
    // Reset shadow for text
    ctx.shadowColor = "transparent";
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    
    // Label text
    ctx.fillStyle = "#fff";
    ctx.globalAlpha = 1;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, boxX + boxW / 2, boxY + boxH / 2);
    ctx.restore();
    
    prevPriceYRef.current = y;
  }, [resolveThemeColors, padding, priceLabelFormatter]);

  const drawRugOverlay = useCallback((ctx: CanvasRenderingContext2D, W: number, H: number) => {
    // Semi-transparent dark overlay
    ctx.save();
    ctx.fillStyle = "rgba(0, 0, 0, 0.85)";
    ctx.fillRect(0, 0, W, H);
    
    const centerX = (W - padding.r) / 2; // Center in chart area
    const centerY = H / 2;
    
    // Main rug message
    ctx.fillStyle = "#ef4444";
    ctx.font = "bold 36px ui-sans-serif, system-ui, -apple-system";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("💥 RUGGED!", centerX, centerY - 30);
    
    // Subtitle
    ctx.font = "20px ui-sans-serif, system-ui, -apple-system";
    ctx.fillStyle = "#ffffff";
    ctx.fillText("Thanks for playing 😹👊", centerX, centerY + 20);
    
    // Small text
    ctx.font = "14px ui-sans-serif, system-ui, -apple-system";
    ctx.fillStyle = "#cccccc";
    ctx.fillText("Starting new round...", centerX, centerY + 50);
    
    ctx.restore();
  }, [padding]);

  // Visual damping helper - reduces early pump appearance
  const applyVisualDamping = useCallback((candle: Candle, index: number, totalCandles: number) => {
    // Apply damping to first ~15 candles (150 ticks / 10 ticks per candle)
    const dampingCandles = 15;
    if (index >= dampingCandles) return candle;
    
    const dampingFactor = 0.75 + (index / dampingCandles) * 0.25; // 0.75 -> 1.0
    const startingPrice = 1.0; // Assuming starting price is 1.0
    
    // Create damped version (visual only)
    return {
      ...candle,
      openClose: [
        startingPrice + (candle.openClose[0] - startingPrice) * dampingFactor,
        startingPrice + (candle.openClose[1] - startingPrice) * dampingFactor,
      ] as [number, number],
      high: startingPrice + (candle.high - startingPrice) * dampingFactor,
      low: startingPrice + (candle.low - startingPrice) * dampingFactor,
    };
  }, []);

  const drawBase = useCallback(() => {
    const baseCanvas = baseRef.current;
    if (!baseCanvas) {
      console.log("🚫 No base canvas ref");
      return;
    }
    
    const ctx = baseCanvas.getContext("2d")!;
    const W = baseCanvas.clientWidth;
    const H = baseCanvas.clientHeight;
    
    // Apply visual damping to early candles
    const dampedCompleted = completed.map((candle, index) => 
      applyVisualDamping(candle, index, completed.length)
    );
    const dampedLive = live ? applyVisualDamping(live, completed.length, completed.length + 1) : null;
    const all = dampedLive ? [...dampedCompleted, dampedLive] : dampedCompleted;
    
    console.log("🎨 Drawing canvas", W, "x", H, "with", completed.length, "completed +", live ? "1 live" : "0 live");
    
    if (!all.length) {
      console.log("🚫 No candles to draw");
      ctx.clearRect(0, 0, W, H);
      return;
    }
    
    const { min, max } = computeYDomain(all); // Use damped candles for scaling
    const plotW = W - padding.l - padding.r;
    const plotH = H - padding.t - padding.b;
    const theme = resolveThemeColors();
    
    // Calculate visible candles (windowing)
    const maxBars = Math.floor(plotW / (candleWidth + 2));
    const start = Math.max(0, all.length - maxBars);
    const view = all.slice(start);
    
    const xFor = (i: number) => padding.l + i * Math.max(1, candleWidth + 2);
    const yFor = (v: number) => padding.t + (1 - (v - min) / (max - min)) * plotH;
    
    // Incremental drawing: detect if we only need to redraw live candle
    const completedCount = completed.length;
    const hasNewCompleted = completedCount > lastCandleCountRef.current;
    const hasLiveCandle = !!live;
    
    if (!hasNewCompleted && hasLiveCandle && lastCandleCountRef.current > 0) {
      // Only redraw the live candle strip (incremental update)
      const liveIndex = Math.max(0, completed.length);
      const x = xFor(liveIndex - start) + Math.floor(candleWidth * 0.1);
      const bodyW = Math.max(2, Math.floor(candleWidth * 0.8));
      
      // Clear live candle area only
      const clearX = x - 4;
      const clearW = bodyW + 16;
      ctx.clearRect(clearX, padding.t, clearW, plotH);
      
      // Redraw grid in cleared area
      if (offscreenGridRef.current) {
        ctx.drawImage(offscreenGridRef.current, clearX, padding.t, clearW, plotH, clearX, padding.t, clearW, plotH);
      }
      
      // Draw live candle with enhanced styling (use damped version)
      const c = dampedLive!;
      const o = c.openClose[0], cl = c.openClose[1];
      const yO = yFor(o), yC = yFor(cl);
      const yH = yFor(c.high), yL = yFor(c.low);
      
      const upCandle = cl >= o;
      const candleColor = upCandle ? theme.up : theme.down;
      
      ctx.lineWidth = 2;
      ctx.lineCap = "round";
      ctx.strokeStyle = candleColor;
      ctx.fillStyle = candleColor;
      ctx.globalAlpha = 0.9;
      
      // Wick
      ctx.beginPath();
      const cx = x + Math.floor(bodyW / 2);
      ctx.moveTo(cx, yH);
      ctx.lineTo(cx, yL);
      ctx.stroke();
      
      // Body
      const top = Math.min(yO, yC);
      const h = Math.max(1, Math.abs(yO - yC));
      ctx.fillRect(x, top, bodyW, h);
      
      ctx.globalAlpha = 1; // Reset alpha
      
    } else {
      // Full redraw (new completed candles or first draw)
      ctx.clearRect(0, 0, W, H);
      
      // Draw grid from offscreen canvas
      createOffscreenGrid(W, H, ctx);
      if (offscreenGridRef.current) {
        ctx.drawImage(offscreenGridRef.current, 0, 0);
      }
      
      // Set candle drawing context once with enhanced styling
      ctx.lineWidth = 2; // Thicker wicks
      ctx.lineCap = "round";
      ctx.globalAlpha = 0.9;
      
      // Draw all candles
      view.forEach((c, i) => {
        const x = xFor(i) + Math.floor(candleWidth * 0.1);
        const bodyW = Math.max(2, Math.floor(candleWidth * 0.8)); // Wider bodies
        
        const o = c.openClose[0], cl = c.openClose[1];
        const yO = yFor(o), yC = yFor(cl);
        const yH = yFor(c.high), yL = yFor(c.low);
        
        const upCandle = cl >= o;
        const candleColor = upCandle ? theme.up : theme.down;
        
        ctx.strokeStyle = candleColor;
        ctx.fillStyle = candleColor;
        
        // Wick
        ctx.beginPath();
        const cx = x + Math.floor(bodyW / 2);
        ctx.moveTo(cx, yH);
        ctx.lineTo(cx, yL);
        ctx.stroke();
        
        // Body
        const top = Math.min(yO, yC);
        const h = Math.max(1, Math.abs(yO - yC));
        ctx.fillRect(x, top, bodyW, h);
      });
      
      ctx.globalAlpha = 1; // Reset alpha after drawing candles
      lastCandleCountRef.current = completedCount;
    }
    
    // Draw overlay on separate canvas
    if (showPriceLine && all.length) {
      const last = all[all.length - 1];
      const prev = all[all.length - 2] ?? last;
      const lastClose = last.openClose[1];
      const prevClose = prev.openClose[1];
      
      drawOverlay(lastClose, prevClose, yFor);
    }
    
    // Rug overlay (drawn on base canvas for full coverage)
    if (phase === "rug" || phase === "resetting") {
      drawRugOverlay(ctx, W, H);
    }
  }, [completed, live, phase, computeYDomain, padding, candleWidth, resolveThemeColors, createOffscreenGrid, showPriceLine, drawOverlay, drawRugOverlay, applyVisualDamping]);

  // DPR scaling on resize only
  useEffect(() => {
    const wrap = wrapRef.current!;
    const baseCanvas = baseRef.current!;
    const overlayCanvas = overlayRef.current!;
    
    const handleResize = () => {
      const w = wrap.clientWidth;
      const h = wrap.clientHeight;
      
      // Size both canvases
      sizeCanvas(baseCanvas, w, h);
      sizeCanvas(overlayCanvas, w, h);
      
      // Invalidate caches on resize
      themeColorsRef.current = null;
      yDomainRef.current = { min: 0, max: 1, lastUpdate: 0 };
      lastCandleCountRef.current = 0;
      
      drawBase();
    };
    
    const ro = new ResizeObserver(handleResize);
    ro.observe(wrap);
    
    // Initial setup
    handleResize();
    
    return () => ro.disconnect();
  }, [sizeCanvas, drawBase]);

  // Redraw when candles change
  useEffect(() => {
    console.log("🎨 Canvas received update - completed:", completed.length, "live:", !!live, "phase:", phase);
    drawBase();
  }, [completed, live, phase, drawBase]);
  
  // Optimized real-time animation loop for live candle updates
  useEffect(() => {
    if (!live || phase !== "running") return;
    
    let rafId: number;
    let lastDrawTime = 0;
    const targetFPS = 30; // Limit to 30fps for better performance
    const frameInterval = 1000 / targetFPS;
    
    const animate = (currentTime: number) => {
      if (currentTime - lastDrawTime >= frameInterval) {
        drawBase();
        lastDrawTime = currentTime;
      }
      rafId = requestAnimationFrame(animate);
    };
    
    rafId = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(rafId);
  }, [live, phase, drawBase]);

  return (
    <div ref={wrapRef} className={className} style={{ position: "relative", width: "100%", height: "100%" }}>
      <canvas ref={baseRef} style={{ display: "block", position: "absolute", inset: 0 }} />
      <canvas ref={overlayRef} style={{ display: "block", position: "absolute", inset: 0, pointerEvents: "none" }} />
    </div>
  );
}