// public/canvas-worker.js
// Web Worker for offscreen canvas rendering

let canvas = null;
let ctx = null;
let candles = [];
let config = {};
let animationId = null;
let themeColors = null;
let yDomain = { min: 0, max: 1, lastUpdate: 0 };
let textCache = { label: "", width: 0 };

// Listen for messages from main thread
self.addEventListener('message', (e) => {
  const { type, data } = e.data;
  
  switch (type) {
    case 'init':
      canvas = data.canvas;
      ctx = canvas.getContext('2d');
      config = data.config;
      break;
      
    case 'updateCandles':
      candles = data.candles;
      if (ctx) {
        draw();
      }
      break;
      
    case 'updateConfig':
      config = { ...config, ...data.config };
      themeColors = null; // Invalidate cache
      break;
      
    case 'resize':
      if (canvas && ctx) {
        const { width, height, dpr } = data;
        canvas.width = width;
        canvas.height = height;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        yDomain = { min: 0, max: 1, lastUpdate: 0 }; // Reset Y domain
        draw();
      }
      break;
      
    case 'stop':
      if (animationId) {
        cancelAnimationFrame(animationId);
        animationId = null;
      }
      break;
  }
});

function resolveThemeColors() {
  if (themeColors) return themeColors;
  
  // In worker, we can't access document.documentElement
  // So we'll use the colors passed from main thread or defaults
  themeColors = {
    up: config.resolvedColors?.up || "#10b981",
    down: config.resolvedColors?.down || "#ef4444", 
    grid: config.resolvedColors?.grid || "#6b7280",
    text: config.resolvedColors?.text || "#6b7280",
  };
  
  return themeColors;
}

function measureLabel(label) {
  if (label !== textCache.label) {
    textCache.label = label;
    textCache.width = Math.ceil(ctx.measureText(label).width);
  }
  return textCache.width;
}

function computeYDomain() {
  if (!candles.length) return { min: 0, max: 1 };
  
  const candleCount = candles.length;
  
  // Recompute Y domain every 20 candles or first time
  if (candleCount - yDomain.lastUpdate >= 20 || yDomain.lastUpdate === 0) {
    let min = Infinity, max = -Infinity;
    for (const c of candles) {
      min = Math.min(min, c.low, c.openClose[0], c.openClose[1]);
      max = Math.max(max, c.high, c.openClose[0], c.openClose[1]);
    }
    
    // Add padding
    const pad = (max - min) * 0.1 || 0.1;
    min -= pad;
    max += pad;
    
    yDomain = { min, max, lastUpdate: candleCount };
    return { min, max };
  }
  
  return { min: yDomain.min, max: yDomain.max };
}

function draw() {
  if (!ctx || !canvas || !candles.length) return;
  
  const W = canvas.width / (config.dpr || 1);
  const H = canvas.height / (config.dpr || 1);
  const padding = config.padding || { l: 40, r: 60, t: 12, b: 18 };
  const candleWidth = config.candleWidth || 8;
  const gridLines = config.gridLines || 6;
  
  // Clear canvas
  ctx.clearRect(0, 0, W, H);
  
  const { min, max } = computeYDomain();
  const plotW = W - padding.l - padding.r;
  const plotH = H - padding.t - padding.b;
  const theme = resolveThemeColors();
  
  // Calculate visible candles (windowing)
  const maxBars = Math.floor(plotW / (candleWidth + 2));
  const start = Math.max(0, candles.length - maxBars);
  const view = candles.slice(start);
  
  const xFor = (i) => padding.l + i * Math.max(1, candleWidth + 2);
  const yFor = (v) => padding.t + (1 - (v - min) / (max - min)) * plotH;
  
  // Draw grid
  ctx.strokeStyle = theme.grid;
  ctx.globalAlpha = 0.3;
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 4]);
  
  for (let i = 0; i <= gridLines; i++) {
    const y = padding.t + (plotH * i) / gridLines;
    ctx.beginPath();
    ctx.moveTo(padding.l, y);
    ctx.lineTo(W - padding.r, y);
    ctx.stroke();
    
    // Y-axis labels
    const val = max - (max - min) * (i / gridLines);
    ctx.setLineDash([]);
    ctx.font = "12px ui-sans-serif, system-ui, -apple-system";
    ctx.fillStyle = theme.text;
    ctx.globalAlpha = 0.7;
    ctx.textAlign = "left";
    ctx.fillText(val.toFixed(3) + (config.yLabel || "x"), W - padding.r + 4, y + 4);
    ctx.setLineDash([4, 4]);
    ctx.globalAlpha = 0.3;
  }
  
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;
  ctx.lineWidth = 1;
  ctx.lineCap = "round";
  
  // Draw candles
  view.forEach((c, i) => {
    const x = xFor(i) + Math.floor((candleWidth) * 0.15);
    const bodyW = Math.max(1, Math.floor(candleWidth * 0.7));
    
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
  
  // Current price overlay
  if (config.showPriceLine && candles.length) {
    const last = candles[candles.length - 1];
    const prev = candles[candles.length - 2] || last;
    const lastClose = last.openClose[1];
    const prevClose = prev.openClose[1];
    const y = yFor(lastClose);
    
    // Choose color by direction
    const upMove = lastClose >= prevClose;
    const pillCol = upMove ? theme.up : theme.down;
    
    // Dashed line across plot area
    ctx.save();
    ctx.setLineDash([6, 4]);
    ctx.lineWidth = 1;
    ctx.strokeStyle = theme.grid;
    ctx.globalAlpha = 0.6;
    ctx.beginPath();
    ctx.moveTo(padding.l, y);
    ctx.lineTo(W - padding.r, y);
    ctx.stroke();
    ctx.restore();
    
    // Label pill on right edge
    const formatter = config.priceLabelFormatter || ((v) => v.toFixed(3) + "x");
    const label = formatter(lastClose);
    ctx.font = "12px ui-sans-serif, system-ui, -apple-system";
    const padX = 8;
    const textW = measureLabel(label);
    const boxW = textW + padX * 2;
    const boxH = 20;
    
    // Keep pill inside plot area
    const boxX = W - padding.r - boxW;
    const boxY = Math.max(padding.t, Math.min(y - boxH/2, padding.t + plotH - boxH));
    
    // Rounded rect with shadow
    const r = 6;
    ctx.save();
    
    // Shadow
    ctx.shadowColor = "rgba(0,0,0,0.2)";
    ctx.shadowBlur = 4;
    ctx.shadowOffsetY = 2;
    
    ctx.fillStyle = pillCol;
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
  }
}
