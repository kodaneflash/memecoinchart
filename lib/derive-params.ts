// lib/derive-params.ts
import seedrandom from "seedrandom";

export type EngineParams = {
  DRIFT_MIN: number; 
  DRIFT_MAX: number;
  BIG_MOVE_CHANCE: number; 
  BIG_MOVE_MIN: number; 
  BIG_MOVE_MAX: number;
  RUG_PROB: number; 
  CANDLE_SIZE: number; 
  VERSION: "v3";
  GOD_CANDLE_CHANCE: number; 
  GOD_CANDLE_MOVE: number;
  STARTING_PRICE: number; 
  MIN_TICKS_BEFORE_RUG: number; 
  MAX_TICKS: number;
  SIM_DT_MS: number;              // <- fixed sim step
  VIS_TICK_MS_BASE: number;       // <- visual pacing baseline
  RUG_AT_END?: boolean;           // <- force rug at end for demo
};

/**
 * Derives deterministic per-game parameters from seed and gameId
 * Each round feels different but remains provably fair
 */
export function deriveParams(serverSeed: string, gameId: string): EngineParams {
  const rng = seedrandom(`${serverSeed}-${gameId}:params`);
  const pick = (a: number, b: number) => a + rng() * (b - a);

  return {
    DRIFT_MIN:           pick(-0.0020, -0.0005),
    DRIFT_MAX:           pick( 0.0100,  0.0300),
    BIG_MOVE_CHANCE:     pick(0.15, 0.25),
    BIG_MOVE_MIN:        pick(0.015, 0.025),
    BIG_MOVE_MAX:        pick(0.040, 0.070),
    RUG_PROB:            pick(0.003, 0.008),
    CANDLE_SIZE: Math.floor(pick(8, 12)), // More frames per candle = slower growth
    VERSION: "v3",
    GOD_CANDLE_CHANCE: 0.00001,
    GOD_CANDLE_MOVE:   10,
    STARTING_PRICE:    1.0,
    MIN_TICKS_BEFORE_RUG: 120,
    MAX_TICKS: 4000,

    // Decouple physics from visuals:
    SIM_DT_MS: 60,             // deterministic "physics" step
    VIS_TICK_MS_BASE: Math.round(pick(120, 200)), // visual tempo baseline (slower)
    RUG_AT_END: true,          // force rug at end for demo
  };
}
