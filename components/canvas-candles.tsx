"use client";

import React, { useEffect, useRef, useCallback } from "react";

// Module-scope variables for smooth live-candle close + micro-oscillation (visual only)
let liveCloseTarget = 0;
let liveCloseFiltered = 0;
let wiggle = 0;

// Smooth + wiggle config
const EMA_ALPHA = 0.33;  // 0.25–0.45 good
const WIGGLE_DECAY = 0.85;       // AR(1) mean reversion
const WIGGLE_NOISE = 0.003;      // ~0.3% of price

export function onTickFromHook(price: number) {
  liveCloseTarget = price; // bridge from hook's onTick
}

function getVisualClose(): number {
  if (!liveCloseFiltered) liveCloseFiltered = liveCloseTarget || 0;
  // EMA toward true close
  liveCloseFiltered += EMA_ALPHA * (liveCloseTarget - liveCloseFiltered);
  // Mean-reverting wiggle (visual only)
  wiggle = WIGGLE_DECAY * wiggle + (Math.random() * 2 - 1) * WIGGLE_NOISE;
  return liveCloseFiltered * (1 + wiggle);
}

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
  mobilePadding?: { l:number; r:number; t:number; b:number };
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
  padding = { l: 48, r: 280, t: 16, b: 24 }, // Inset chart with right panel 
  mobilePadding = { l: 16, r: 16, t: 16, b: 24 }, // Mobile-optimized padding
  candleWidth = 8,
  gridLines = 8,
  showPriceLine = true,
  priceLabelFormatter = (v)=> v.toFixed(3) + "x",
  colors = {
    up: "#00ff88",    // Bright neon green (rugs.fun style)
    down: "#ff4757",  // Bright red (rugs.fun style)  
    grid: "#4a5568",  // Darker grid for better contrast
    text: "#718096"   // Muted text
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

  // Get responsive padding based on screen size
  const getCurrentPadding = useCallback(() => {
    if (typeof window === 'undefined') return padding;
    return window.innerWidth <= 768 ? mobilePadding : padding;
  }, [padding, mobilePadding]);

  // Canvas sizing utility with proper DPR scaling
  const sizeCanvas = useCallback((cvs: HTMLCanvasElement, w: number, h: number) => {
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    cvs.style.width = `${w}px`;
    cvs.style.height = `${h}px`;
    cvs.width = Math.round(w * dpr);
    cvs.height = Math.round(h * dpr);
    const ctx = cvs.getContext("2d")!;
    // Set transform once per resize for crisp rendering
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // Configure text rendering for crisp display
    ctx.textBaseline = "middle";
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
    const completedCount = completed.length;
    
    // Freeze Y-scale during rounds: recompute only every 10 completed candles (never on intra-tick)
    if (completedCount === 0 || completedCount % 10 === 0 || current.lastUpdate === 0) {
      let min = Infinity, max = -Infinity;
      
      // Use last 60 completed candles for stable scaling (exclude live candle from scaling)
      const recentCandles = completed.slice(-60);
      for (const c of recentCandles) {
        min = Math.min(min, c.low, c.openClose[0], c.openClose[1]);
        max = Math.max(max, c.high, c.openClose[0], c.openClose[1]);
      }
      
      // If we have data, apply stable padding
      if (recentCandles.length > 0) {
        const range = max - min;
        const pad = Math.max(range * 0.15, 0.1); // Generous padding
        const newMin = Math.max(0, min - pad);
        const newMax = max + pad;
        
        yDomainRef.current = { min: newMin, max: newMax, lastUpdate: completedCount };
        return { min: newMin, max: newMax };
      }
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
    const currentPadding = getCurrentPadding();
    const plotW = W - currentPadding.l - currentPadding.r;
    const plotH = H - currentPadding.t - currentPadding.b;
    const theme = resolveThemeColors();
    
    // Clear grid canvas
    gridCtx.clearRect(0, 0, W, H);
    
    // Draw grid lines with better dashed pattern
    gridCtx.strokeStyle = theme.grid;
    gridCtx.globalAlpha = 0.25; // Slightly more subtle
    gridCtx.lineWidth = 1;
    gridCtx.setLineDash([4, 4]); // Classic dashed pattern
    
    for (let i = 0; i <= gridLines; i++) {
      const y = currentPadding.t + (plotH * i) / gridLines;
      gridCtx.beginPath();
      gridCtx.moveTo(currentPadding.l, y);
      gridCtx.lineTo(W - currentPadding.r, y);
      gridCtx.stroke();
      
      // Y-axis labels - positioned on the right side (hide on mobile if no right padding)
      if (currentPadding.r > 50) { // Only show labels if there's enough right padding
        const val = max - (max - min) * (i / gridLines);
        gridCtx.setLineDash([]);
        gridCtx.font = "11px DynaPuff, cursive, sans-serif";
        gridCtx.fillStyle = theme.text;
        gridCtx.globalAlpha = 0.8;
        gridCtx.textAlign = "left";
        gridCtx.fillText(val.toFixed(3) + yLabel, W - currentPadding.r + 8, y + 3);
        gridCtx.setLineDash([4, 4]);
        gridCtx.globalAlpha = 0.25;
      }
    }
    
    gridCtx.setLineDash([]);
    gridCtx.globalAlpha = 1;
  }, [computeYDomain, getCurrentPadding, gridLines, yLabel, resolveThemeColors]);

  const drawOverlay = useCallback((lastClose: number, prevClose: number, yFor: (v: number) => number) => {
    const overlayCanvas = overlayRef.current;
    if (!overlayCanvas) return;
    
    const ctx = overlayCanvas.getContext("2d")!;
    const W = overlayCanvas.clientWidth;
    const H = overlayCanvas.clientHeight;
    const currentPadding = getCurrentPadding();
    const plotH = H - currentPadding.t - currentPadding.b;
    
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
    ctx.moveTo(currentPadding.l, y);
    ctx.lineTo(W - currentPadding.r, y);
    ctx.stroke();
    ctx.restore();
    
    // Price pill - show on desktop (right side) or mobile (left side)
    const label = priceLabelFormatter(lastClose);
    ctx.font = "bold 12px DynaPuff, cursive, sans-serif";
    const textW = Math.ceil(ctx.measureText(label).width);
    const boxW = textW + 16;
    const boxH = 20;
    
    // Position: right side on desktop, left side on mobile
    const isMobile = currentPadding.r <= 50;
    const boxX = Math.round(isMobile 
      ? currentPadding.l + 4 // Left side on mobile
      : W - currentPadding.r - boxW - 4); // Right side on desktop
    const boxY = Math.round(Math.max(currentPadding.t, Math.min(y - boxH/2, currentPadding.t + plotH - boxH)));
    
    // Rounded rect with crisp shadow
    const r = 6;
    ctx.save();
    
    // Shadow with proper DPR scaling (avoid double glow)
    ctx.shadowColor = "rgba(0,0,0,0.25)";
    ctx.shadowBlur = 6; // After DPR scaling
    ctx.shadowOffsetX = 0;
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
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
    
    // Label text at integer pixels for crisp rendering
    ctx.fillStyle = "#ffffff";
    ctx.globalAlpha = 1;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, Math.round(boxX + boxW / 2), Math.round(boxY + boxH / 2));
    ctx.restore();
    
    prevPriceYRef.current = y;
  }, [resolveThemeColors, getCurrentPadding, priceLabelFormatter]);

  const drawRugOverlay = useCallback((ctx: CanvasRenderingContext2D, W: number, H: number) => {
    // Semi-transparent dark overlay with rugs.fun styling
    ctx.save();
    ctx.fillStyle = "rgba(0, 0, 0, 0.9)";
    ctx.fillRect(0, 0, W, H);
    
    const currentPadding = getCurrentPadding();
    const centerX = (W - currentPadding.r) / 2; // Center in chart area
    const centerY = H / 2;
    
    // Background text (like rugs.fun watermark)
    ctx.fillStyle = "rgba(139, 69, 19, 0.1)"; // Dark brown with low opacity
    ctx.font = "bold 120px DynaPuff, cursive, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("Rugged", centerX, centerY);
    
    // Main rug message with rugs.fun style
    ctx.fillStyle = "#ef4444";
    ctx.font = "bold 32px DynaPuff, cursive, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("💥 Rugged!", centerX, centerY - 40);
    
    // Subtitle matching rugs.fun
    ctx.font = "18px DynaPuff, cursive, sans-serif";
    ctx.fillStyle = "#ffffff";
    ctx.fillText("Thanks for playing 😹👊", centerX, centerY + 10);
    
    // Small text for phase indication
    if (phase === "resetting") {
      ctx.font = "14px DynaPuff, cursive, sans-serif";
      ctx.fillStyle = "#cccccc";
      ctx.fillText("Starting new round...", centerX, centerY + 40);
    }
    
    ctx.restore();
  }, [getCurrentPadding, phase]);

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
    const currentPadding = getCurrentPadding();
    const plotW = W - currentPadding.l - currentPadding.r;
    const plotH = H - currentPadding.t - currentPadding.b;
    const theme = resolveThemeColors();
    
    // Calculate visible candles (windowing)
    const maxBars = Math.floor(plotW / (candleWidth + 2));
    const start = Math.max(0, all.length - maxBars);
    const view = all.slice(start);
    
    const xFor = (i: number) => currentPadding.l + i * Math.max(1, candleWidth + 2);
    const yFor = (v: number) => currentPadding.t + (1 - (v - min) / (max - min)) * plotH;
    
    // Improved incremental drawing: detect if we only need to redraw live candle
    const completedCount = completed.length;
    const hasNewCompleted = completedCount > lastCandleCountRef.current;
    const hasLiveCandle = !!live;
    
    if (!hasNewCompleted && hasLiveCandle && lastCandleCountRef.current > 0) {
      // Only redraw the live candle strip (incremental update)
      const liveIndex = Math.max(0, completed.length);
      const viewIndex = liveIndex - start;
      
      // Only proceed if live candle is in visible range
      if (viewIndex >= 0 && viewIndex < view.length) {
        const x = xFor(viewIndex) + Math.floor(candleWidth * 0.05);
        const bodyW = Math.max(3, Math.floor(candleWidth * 0.9));
        
        // Clear right strip for live candle (narrow and efficient)
        const stripW = Math.ceil(candleWidth + 10);
        const clearX = Math.max(0, x - 4);
        const clearW = Math.min(plotW - clearX, stripW + 6);
        ctx.clearRect(clearX, currentPadding.t, clearW, plotH);
        
        // Redraw grid in cleared area
        if (offscreenGridRef.current) {
          ctx.drawImage(
            offscreenGridRef.current, 
            clearX, currentPadding.t, clearW, plotH, 
            clearX, currentPadding.t, clearW, plotH
          );
        }
        
        // Draw live candle with enhanced styling (use damped version + visual close)
        const c = dampedLive!;
        const o = c.openClose[0];
        const cl = getVisualClose() || c.openClose[1]; // Use visual close with wiggle
        const yO = yFor(o), yC = yFor(cl);
        const yH = yFor(c.high), yL = yFor(c.low);
        
        const upCandle = cl >= o;
        const candleColor = upCandle ? theme.up : theme.down;
        
        ctx.lineWidth = 3; // Match rugs.fun style
        ctx.lineCap = "round";
        ctx.strokeStyle = candleColor;
        ctx.fillStyle = candleColor;
        ctx.globalAlpha = 1; // Full opacity
        
        // Wick with crisp positioning
        ctx.beginPath();
        const cx = Math.round(x + bodyW / 2);
        ctx.moveTo(cx, Math.round(yH));
        ctx.lineTo(cx, Math.round(yL));
        ctx.stroke();
        
        // Body with rounded corners (rugs.fun style)
        const top = Math.round(Math.min(yO, yC));
        const h = Math.max(2, Math.round(Math.abs(yO - yC))); // Minimum height
        
        // Draw rounded rectangle for body
        const r = 1; // Small radius for subtle rounding
        ctx.beginPath();
        ctx.moveTo(x + r, top);
        ctx.arcTo(x + bodyW, top, x + bodyW, top + h, r);
        ctx.arcTo(x + bodyW, top + h, x, top + h, r);
        ctx.arcTo(x, top + h, x, top, r);
        ctx.arcTo(x, top, x + bodyW, top, r);
        ctx.closePath();
        ctx.fill();
      }
      
    } else {
      // Full redraw (new completed candles or first draw)
      ctx.clearRect(0, 0, W, H);
      
      // Draw grid from offscreen canvas
      createOffscreenGrid(W, H, ctx);
      if (offscreenGridRef.current) {
        ctx.drawImage(offscreenGridRef.current, 0, 0);
      }
      
      // Set candle drawing context once with rugs.fun styling
      ctx.lineWidth = 3; // Thicker wicks like rugs.fun
      ctx.lineCap = "round";
      ctx.globalAlpha = 1; // Full opacity for crisp appearance
      
      // Draw all candles with rugs.fun styling
      view.forEach((c, i) => {
        const x = xFor(i) + Math.floor(candleWidth * 0.05);
        const bodyW = Math.max(3, Math.floor(candleWidth * 0.9)); // Wider bodies like rugs.fun
        
        const o = c.openClose[0], cl = c.openClose[1];
        const yO = yFor(o), yC = yFor(cl);
        const yH = yFor(c.high), yL = yFor(c.low);
        
        const upCandle = cl >= o;
        const candleColor = upCandle ? theme.up : theme.down;
        
        ctx.strokeStyle = candleColor;
        ctx.fillStyle = candleColor;
        
        // Wick with crisp positioning
        ctx.beginPath();
        const cx = Math.round(x + bodyW / 2);
        ctx.moveTo(cx, Math.round(yH));
        ctx.lineTo(cx, Math.round(yL));
        ctx.stroke();
        
        // Body with rounded corners (rugs.fun style)
        const top = Math.round(Math.min(yO, yC));
        const h = Math.max(2, Math.round(Math.abs(yO - yC))); // Minimum height
        
        // Draw rounded rectangle for body
        const r = 1; // Small radius for subtle rounding
        ctx.beginPath();
        ctx.moveTo(x + r, top);
        ctx.arcTo(x + bodyW, top, x + bodyW, top + h, r);
        ctx.arcTo(x + bodyW, top + h, x, top + h, r);
        ctx.arcTo(x, top + h, x, top, r);
        ctx.arcTo(x, top, x + bodyW, top, r);
        ctx.closePath();
        ctx.fill();
      });
      
      ctx.globalAlpha = 1; // Reset alpha after drawing candles
      lastCandleCountRef.current = completedCount;
    }
    
    // Draw overlay on separate canvas
    if (showPriceLine && all.length) {
      const last = all[all.length - 1];
      const prev = all[all.length - 2] ?? last;
      // Use visual close for live candle in overlay
      const lastClose = live && all[all.length - 1] === dampedLive 
        ? getVisualClose() || last.openClose[1]
        : last.openClose[1];
      const prevClose = prev.openClose[1];
      
      drawOverlay(lastClose, prevClose, yFor);
    }
    
    // Rug overlay (drawn on base canvas for full coverage)
    if (phase === "rug" || phase === "resetting") {
      drawRugOverlay(ctx, W, H);
    }
  }, [completed, live, phase, computeYDomain, getCurrentPadding, candleWidth, resolveThemeColors, createOffscreenGrid, showPriceLine, drawOverlay, drawRugOverlay, applyVisualDamping]);

  // DPR scaling on resize and orientation change
  useEffect(() => {
    const wrap = wrapRef.current!;
    const baseCanvas = baseRef.current!;
    const overlayCanvas = overlayRef.current!;
    
    const handleResize = () => {
      const w = wrap.clientWidth;
      const h = wrap.clientHeight;
      
      console.log("📐 Resizing canvas to", w, "x", h, "DPR:", window.devicePixelRatio);
      
      // Size both canvases with proper DPR scaling
      sizeCanvas(baseCanvas, w, h);
      sizeCanvas(overlayCanvas, w, h);
      
      // Invalidate caches on resize
      themeColorsRef.current = null;
      yDomainRef.current = { min: 0, max: 1, lastUpdate: 0 };
      lastCandleCountRef.current = 0;
      
      // Redraw after a short delay to ensure proper sizing
      setTimeout(() => drawBase(), 0);
    };
    
    // Handle orientation changes specifically
    const handleOrientationChange = () => {
      // Small delay to let the browser finish orientation change
      setTimeout(handleResize, 100);
    };
    
    const ro = new ResizeObserver(handleResize);
    ro.observe(wrap);
    
    // Listen for orientation changes
    window.addEventListener('orientationchange', handleOrientationChange);
    window.addEventListener('resize', handleResize);
    
    // Initial setup
    handleResize();
    
    return () => {
      ro.disconnect();
      window.removeEventListener('orientationchange', handleOrientationChange);
      window.removeEventListener('resize', handleResize);
    };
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
    <div
      ref={wrapRef}
      className={`chart-wrap ${className || ''}`}
      style={{
        position: "relative",
        width: "100%",
        height: "100%",
        // fallback for mobile pages that don't give the div a height:
        minHeight: 280
      }}
    >
      <canvas ref={baseRef} style={{ position: "absolute", inset: 0, display: "block" }} />
      <canvas ref={overlayRef} style={{ position: "absolute", inset: 0, display: "block", pointerEvents: "none" }} />
    </div>
  );
}