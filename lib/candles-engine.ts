// lib/candles-engine.ts
import seedrandom from "seedrandom";
import { EngineParams } from "./derive-params";

/**
 * Per-candle pace plan (seeded) - creates deterministic timing variations
 */
function makePacePlan(seed: string, gameId: string, k: number, n: number) {
  const rng = seedrandom(`${seed}-${gameId}-pace-${k}`);
  const total = 1600 + rng() * 1600;     // 1.6s–3.2s per candle
  const w = Array.from({length: n}, () => Math.exp(2.2 * (rng() - 0.5)));
  const sum = w.reduce((a, b) => a + b, 0);
  const gaps = w.map(v => v / sum * total)
                .map(g => Math.min(Math.max(g, 45), 480)); // clamps
  // renorm to keep total close
  const s2 = gaps.reduce((a, b) => a + b, 0), scale = total / s2;
  return gaps.map(g => g * scale);
}

/**
 * Per-candle micro momentum (seeded) - creates intra-candle "tug-of-war"
 */
function makeMicroMod(seed: string, gameId: string, k: number) {
  const rng = seedrandom(`${seed}-${gameId}-micro-${k}`);
  let m = (rng() * 2 - 1) * 0.25;          // initial momentum [-0.25, 0.25]
  return () => {
    // AR(1): persistent sign with noise -> runs & pullbacks
    m = 0.86 * m + (rng() * 2 - 1) * 0.28;
    return Math.max(-0.9, Math.min(0.9, m)); // clamp
  };
}

/** Copied & minimally adapted from the verify page */
export function driftPrice(
  price: number,
  DRIFT_MIN: number,
  DRIFT_MAX: number,
  BIG_MOVE_CHANCE: number,
  BIG_MOVE_MIN: number,
  BIG_MOVE_MAX: number,
  randFn: () => number,
  version: "v1" | "v3" = "v3",
  GOD_CANDLE_CHANCE = 0.00001,
  GOD_CANDLE_MOVE = 10.0,
  STARTING_PRICE = 1.0,
  microMod?: () => number
) {
  if (version === "v3" && randFn() < GOD_CANDLE_CHANCE && price <= 100 * STARTING_PRICE) {
    return price * GOD_CANDLE_MOVE;
  }

  let change = 0;
  if (randFn() < BIG_MOVE_CHANCE) {
    const moveSize = BIG_MOVE_MIN + randFn() * (BIG_MOVE_MAX - BIG_MOVE_MIN);
    change = randFn() > 0.5 ? moveSize : -moveSize;
  } else {
    // More balanced drift calculation
    const baseDrift = DRIFT_MIN + randFn() * (DRIFT_MAX - DRIFT_MIN);
    
    // Add mean-reversion tendency (pulls toward starting price) - stronger upward bias
    const meanReversion = (STARTING_PRICE - price) * 0.0015;
    
    // Base volatility calculation
    const baseVol = version === "v1" 
      ? 0.005 * Math.sqrt(price)
      : 0.005 * Math.min(10, Math.sqrt(price));
    
    // Inject micro momentum (per candle) to create tug-of-war dynamics
    const micro = microMod?.() ?? 0;        // -0.9..0.9
    const epsilon = baseVol * ((2 * randFn() - 1) + 0.9 * micro); // steer noise a bit
    
    change = baseDrift + meanReversion + epsilon;
  }

  const next = price * (1 + change);
  return next < 0 ? 0 : next;
}

export type EnginePhase = "running" | "rug" | "resetting";

export interface EngineCallbacks {
  onTick?: (price: number) => void;        // intra-candle updates
  onCandle: (candle: Candle) => void;      // closed candle
  onPhase?: (phase: EnginePhase) => void;  // rug/reset signals
  onRug?: (tick: number) => void;          // legacy rug callback (deprecated)
}

export type Candle = {
  date: string;               // ISO timestamp per candle (works with your component)
  openClose: [number, number];
  high: number;
  low: number;
};

export type EngineControl = { stop: () => void };

/**
 * Deterministic simulator that emits OHLC candles compatible with your component.
 * Authority: client-side only (for MVP visuals). With identical seed+gameId+params
 * you get identical candles every run.
 */
export function startCandlesEngine(
  serverSeed: string,
  gameId: string,
  params: EngineParams,
  callbacks: EngineCallbacks | ((c: Candle) => void),
  onRug?: (tick: number) => void
): EngineControl {
  const p = { RUG_AT_END: false, ...params };
  const rng = seedrandom(`${serverSeed}-${gameId}`);
  let price = p.STARTING_PRICE;
  let tick = 0;

  // Normalize callbacks (support legacy function signature)
  const cbs: EngineCallbacks = typeof callbacks === 'function' 
    ? { onCandle: callbacks, onRug } 
    : { ...callbacks, onRug: callbacks.onRug || onRug };

  // candle accumulators
  let o = price, h = price, l = price;
  let candleTick = 0;
  let candleIndex = 0;
  let phase: EnginePhase = "running";

  let isRunning = true;
  let simAccumulator = 0;
  let lastSimTime = performance.now();
  let visTimer: NodeJS.Timeout | null = null;
  
  // Per-candle deterministic pacing and micro momentum
  let currentPacePlan: number[] = [];
  let paceIndex = 0;
  let currentMicroMod: (() => number) | undefined = undefined;
  
  function initializeNewCandle() {
    // Generate pace plan for this candle
    currentPacePlan = makePacePlan(serverSeed, gameId, candleIndex, p.CANDLE_SIZE!);
    paceIndex = 0;
    
    // Generate micro momentum modulator for this candle
    currentMicroMod = makeMicroMod(serverSeed, gameId, candleIndex);
    
    console.log(`🎲 New candle ${candleIndex} pace plan:`, currentPacePlan.map(t => Math.round(t)).join(",") + "ms");
  }

  function processTick() {
    // Check for forced rug at end (demo mode)
    if (p.RUG_AT_END && tick >= p.MAX_TICKS) {
      console.log("🎬 Forcing rug at end for demo");
      phase = "rug";
      cbs.onPhase?.(phase);
      
      // Close current candle at pre-rug price if in progress
      if (candleTick > 0) {
        const candle: Candle = {
          date: new Date().toISOString(),
          openClose: [o, price],
          high: Math.max(h, price),
          low: Math.min(l, price),
        };
        cbs.onCandle(candle);
      }
      
      // Create dramatic crash candle - long red with multiple ticks
      const rugPrice = Math.max(price * 0.005, 0.0001); // 99.5% crash
      let crashPrice = price;
      
      // Emit several crash ticks for dramatic effect
      for (let i = 0; i < 8; i++) {
        crashPrice = crashPrice * 0.7; // Each tick drops 30%
        if (crashPrice < rugPrice) crashPrice = rugPrice;
        cbs.onTick?.(crashPrice);
      }
      
      // Final rug candle
      const rugCandle: Candle = {
        date: new Date().toISOString(),
        openClose: [price, rugPrice],
        high: price,
        low: rugPrice,
      };
      cbs.onCandle(rugCandle);
      cbs.onRug?.(tick);
      
      // Show rug overlay, then reset after delay
      setTimeout(() => {
        phase = "resetting";
        cbs.onPhase?.(phase);
        
        // Reset after showing message
        setTimeout(() => {
          // This would trigger a new game in practice
          console.log("🔄 Game reset - would start new round");
          // Signal that we're ready to restart
          phase = "running";
          cbs.onPhase?.(phase);
        }, 1200);
      }, 2000);
      
      return stop();
    }

    if (tick >= p.MAX_TICKS) {
      console.log("🛑 Engine stopped: reached MAX_TICKS", p.MAX_TICKS);
      return stop();
    }

    // Random rug check BEFORE progressing price (matches verify loop structure)
    const canRug = tick >= p.MIN_TICKS_BEFORE_RUG!;
    if (canRug && rng() < p.RUG_PROB) {
      console.log("💥 Random RUG at tick", tick, "price", price);
      phase = "rug";
      cbs.onPhase?.(phase);
      
      // Close current candle at pre-rug price
      if (candleTick > 0) {
        const candle: Candle = {
          date: new Date().toISOString(),
          openClose: [o, price],
          high: Math.max(h, price),
          low: Math.min(l, price),
        };
        cbs.onCandle(candle);
      }
      
      // Create dramatic crash candle
      const rugPrice = Math.max(price * 0.01, 0.0001); // 99% crash
      let crashPrice = price;
      
      // Emit crash ticks for live animation
      for (let i = 0; i < 6; i++) {
        crashPrice = crashPrice * 0.75;
        if (crashPrice < rugPrice) crashPrice = rugPrice;
        cbs.onTick?.(crashPrice);
      }
      
      // Final rug candle
      const rugCandle: Candle = {
        date: new Date().toISOString(),
        openClose: [price, rugPrice],
        high: price,
        low: rugPrice,
      };
      cbs.onCandle(rugCandle);
      cbs.onRug?.(tick);
      
      return stop();
    }

    // Price step with micro momentum
    price = driftPrice(
      price,
      p.DRIFT_MIN, p.DRIFT_MAX,
      p.BIG_MOVE_CHANCE, p.BIG_MOVE_MIN, p.BIG_MOVE_MAX,
      rng, p.VERSION!, p.GOD_CANDLE_CHANCE, p.GOD_CANDLE_MOVE, p.STARTING_PRICE,
      currentMicroMod
    );

    // Emit tick for live candle updates
    cbs.onTick?.(price);

    // Update candle accumulators
    h = Math.max(h, price);
    l = Math.min(l, price);
    candleTick++;
    tick++;

    // Emit candle every CANDLE_SIZE ticks
    if (candleTick >= p.CANDLE_SIZE!) {
      const candle: Candle = {
        date: new Date().toISOString(), // keeps your X axis working
        openClose: [o, price] as [number, number],
        high: h,
        low: l,
      };
      console.log("🕯️ Emitting candle", candleIndex, "at tick", tick, "price", price.toFixed(4));
      cbs.onCandle(candle);
      // reset for next candle
      o = price; h = price; l = price; candleTick = 0;
      candleIndex++;
      initializeNewCandle();
    }
  }

  function scheduleNextVisualTick() {
    if (!isRunning) return;
    
    // Use deterministic pace plan if available, otherwise fallback to original timing
    let delayMs: number;
    
    if (currentPacePlan.length > 0 && paceIndex < currentPacePlan.length) {
      // Use seeded pace plan timing
      delayMs = Math.max(20, Math.round(currentPacePlan[paceIndex]));
      paceIndex++;
    } else {
      // Fallback to original tempo system (for edge cases)
      const t = performance.now() * 0.001;
      const tempoFactor = 0.8 + 0.4 * (0.5 + 0.5 * Math.sin(t * 0.35));
      const mean = p.VIS_TICK_MS_BASE * tempoFactor;
      const lambda = 1 / mean;
      delayMs = Math.max(20, Math.round(-Math.log(1 - Math.random()) / lambda));
    }
    
    visTimer = setTimeout(emitOneVisualTick, delayMs);
  }

  function emitOneVisualTick() {
    if (!isRunning) return;
    
    // Advance simulation by fixed steps (deterministic)
    const currentTime = performance.now();
    const deltaTime = currentTime - lastSimTime;
    lastSimTime = currentTime;
    simAccumulator += deltaTime;
    
    // Process 1-2 simulation steps per visual tick
    let stepsThisTick = 0;
    while (simAccumulator >= p.SIM_DT_MS && stepsThisTick < 3) {
      processTick();
      simAccumulator -= p.SIM_DT_MS;
      stepsThisTick++;
      if (!isRunning) break;
    }
    
    // Emit visual tick
    if (stepsThisTick > 0) {
      cbs.onTick?.(price);
    }
    
    if (isRunning) {
      scheduleNextVisualTick();
    }
  }

  // Start the visual tick system
  console.log("🎮 Starting candles engine with params:", p);
  
  // Initialize first candle
  initializeNewCandle();
  
  scheduleNextVisualTick();

  function stop() { 
    isRunning = false;
    if (visTimer) {
      clearTimeout(visTimer);
      visTimer = null;
    }
  }
  return { stop };
}
