/**
 * Shipping mode.
 * FUN_MODE_ONLY hides purchases, withdrawals, staked tables, spectator bets, and weekly prizes.
 * FEATURE_REAL_MONEY is the provider branch. It stays off until a provider is named.
 * Money functions read app_config.fun_mode_only. If this file and the database disagree, the database wins.
 */
export const FUN_MODE_ONLY = true;
export const FEATURE_REAL_MONEY = false;

export function assertShippingMode(funOnly: boolean = FUN_MODE_ONLY, realMoney: boolean = FEATURE_REAL_MONEY): void {
  if (funOnly && realMoney) {
    throw new Error("FUN_MODE_ONLY and FEATURE_REAL_MONEY cannot both be on.");
  }
}

assertShippingMode();
