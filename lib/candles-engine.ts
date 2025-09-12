// lib/candles-engine.ts
import seedrandom from "seedrandom";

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
  STARTING_PRICE = 1.0
) {
  if (version === "v3" && randFn() < GOD_CANDLE_CHANCE && price <= 100 * STARTING_PRICE) {
    return price * GOD_CANDLE_MOVE;
  }

  let change = 0;
  if (randFn() < BIG_MOVE_CHANCE) {
    const moveSize = BIG_MOVE_MIN + randFn() * (BIG_MOVE_MAX - BIG_MOVE_MIN);
    change = randFn() > 0.5 ? moveSize : -moveSize;
  } else {
    const drift = DRIFT_MIN + randFn() * (DRIFT_MAX - DRIFT_MIN);
    // v1 vs v3 volatility difference preserved
    const volatility = version === "v1"
      ? 0.005 * Math.sqrt(price)
      : 0.005 * Math.min(10, Math.sqrt(price));
    change = drift + volatility * (2 * randFn() - 1);
  }

  const next = price * (1 + change);
  return next < 0 ? 0 : next;
}

export interface EngineParams {
  DRIFT_MIN: number;
  DRIFT_MAX: number;
  BIG_MOVE_CHANCE: number;
  BIG_MOVE_MIN: number;
  BIG_MOVE_MAX: number;
  GOD_CANDLE_CHANCE: number;
  GOD_CANDLE_MOVE: number;
  RUG_PROB: number;           // per-tick probability
  STARTING_PRICE: number;
  MAX_TICKS: number;
  VERSION?: "v1" | "v3";
  TICK_MS?: number;           // simulation cadence
  CANDLE_SIZE?: number;       // ticks per candle
  MIN_TICKS_BEFORE_RUG?: number; // prevent instant rugs
  RUG_AT_END?: boolean;       // force rug at end for demo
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
  const p = { MIN_TICKS_BEFORE_RUG: 50, TICK_MS: 90, CANDLE_SIZE: 10, VERSION: "v3" as const, RUG_AT_END: false, ...params };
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
  let phase: EnginePhase = "running";

  let lastTime = performance.now();
  let accumulator = 0;
  let rafId: number;
  let isRunning = true;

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
        }, 2000);
      }, 3000);
      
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

    // Price step
    price = driftPrice(
      price,
      p.DRIFT_MIN, p.DRIFT_MAX,
      p.BIG_MOVE_CHANCE, p.BIG_MOVE_MIN, p.BIG_MOVE_MAX,
      rng, p.VERSION!, p.GOD_CANDLE_CHANCE, p.GOD_CANDLE_MOVE, p.STARTING_PRICE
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
      console.log("🕯️ Emitting candle at tick", tick, "price", price.toFixed(4));
      cbs.onCandle(candle);
      // reset for next candle
      o = price; h = price; l = price; candleTick = 0;
    }
  }

  function rafLoop(currentTime: number) {
    if (!isRunning) {
      console.log("🛑 RAF loop stopped");
      return;
    }

    const deltaTime = currentTime - lastTime;
    lastTime = currentTime;
    accumulator += deltaTime;

    let ticksProcessed = 0;
    // Process fixed timesteps
    while (accumulator >= p.TICK_MS!) {
      processTick();
      accumulator -= p.TICK_MS!;
      ticksProcessed++;
      if (!isRunning) break;
    }

    if (ticksProcessed > 0) {
      console.log("⏱️ Processed", ticksProcessed, "ticks, current tick:", tick);
    }

    if (isRunning) {
      rafId = requestAnimationFrame(rafLoop);
    }
  }

  // Start the RAF loop
  console.log("🎮 Starting candles engine with params:", p);
  rafId = requestAnimationFrame(rafLoop);

  function stop() { 
    isRunning = false;
    if (rafId) {
      cancelAnimationFrame(rafId);
    }
  }
  return { stop };
}
