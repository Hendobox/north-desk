/**
 * Weekly incentive. X is 10% of the platform fees collected that week.
 * Half of that prize goes to the global weekly leader.
 * The other half is split evenly across the four game leaderboards.
 * A slice with no ranked player stays with the platform.
 * Keep WEEKLY_PRIZE_SHARE equal to allocate_weekly_prizes' default.
 * The Monday 00:00 WAT job pays these prizes in play coins. Fiat waits for a provider.
 */
export const WEEKLY_PRIZE_SHARE = 0.1;
export const PRIZE_GAME_COUNT = 4;

export interface WeeklyPrizeSplit {
  prizePc: number;
  globalPc: number;
  perGamePc: number;
  keptPc: number;
}

export function splitWeeklyPrize(feePc: number, share = WEEKLY_PRIZE_SHARE, gameCount = PRIZE_GAME_COUNT): WeeklyPrizeSplit {
  const prizePc = Math.max(0, Math.round(feePc * share));
  const globalPc = Math.floor(prizePc / 2);
  const perGamePc = Math.floor((prizePc - globalPc) / gameCount);
  const keptPc = prizePc - globalPc - perGamePc * gameCount;
  return { prizePc, globalPc, perGamePc, keptPc };
}
