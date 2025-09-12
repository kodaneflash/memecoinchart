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
    // More balanced drift - better upward bias for longer games
    DRIFT_MIN:           pick(-0.0030,  0.0010), // Reduced downward bias
    DRIFT_MAX:           pick( 0.0020,  0.0080), // Better upward potential
    BIG_MOVE_CHANCE:     pick(0.08, 0.15),      // Reduced big move frequency
    BIG_MOVE_MIN:        pick(0.010, 0.020),    // Smaller big moves
    BIG_MOVE_MAX:        pick(0.025, 0.045),    // Less extreme pumps
    RUG_PROB:            pick(0.0025, 0.0045), // Balanced rug probability for 15-20 second games
    CANDLE_SIZE: Math.floor(pick(18, 34)), // More ticks per candle for longer duration
    VERSION: "v3",
    GOD_CANDLE_CHANCE: 0.00001,
    GOD_CANDLE_MOVE:   10,
    STARTING_PRICE:    1.0,
    MIN_TICKS_BEFORE_RUG: 180,  // Minimum 6-8 candles (180 ticks / ~15 ticks per candle)
    MAX_TICKS: 600,              // Maximum ~20 seconds of gameplay

    // Decouple physics from visuals:
    SIM_DT_MS: 60,             // deterministic "physics" step (unchanged math)
    VIS_TICK_MS_BASE: Math.round(pick(180, 300)), // visual tempo baseline (much slower)
    RUG_AT_END: true,          // force rug at end for demo
  };
}
