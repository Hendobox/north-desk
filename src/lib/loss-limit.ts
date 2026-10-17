/**
 * Account tier is manual. New signups stay at tier 1 (profiles.bot_tier default).
 * An admin sets the tier in SQL. public.log_bot_tier_change records who, when, the old tier, and the new tier.
 *
 * Automated promotion is not built. This is where public.promote_bot_tier would be called
 * after a settled funds match. Proposed thresholds, to approve after launch data:
 * settled funds matches only, and disconnect_review blocks a promotion.
 * 1 → 2: 20 matches and 7 days. 2 → 3: 60 matches and 30 days.
 * 3 → 4: 150 matches and 90 days. 4 → 5: 400 matches and 180 days.
 *
 * Keep these caps equal to public.tier_loss_cap in supabase/migrations/0005_loss_limit_and_disconnect_lock.sql.
 * The daily deposit allowance uses the same numbers, via public.tier_deposit_cap.
 * Deposits already made are counted from midnight WAT.
 */
export const TIER_LOSS_CAP = {
  1: 200,
  2: 500,
  3: 2_000,
  4: 10_000,
  5: 50_000,
} as const;

const STEPS = [100, 200, 500, 2_000, 10_000, 50_000] as const;

export function tierLossCap(tier: number): number {
  if (tier === 1 || tier === 2 || tier === 3 || tier === 4 || tier === 5) return TIER_LOSS_CAP[tier];
  return TIER_LOSS_CAP[1];
}

/** Choices a player may save. Every step is at or under the tier cap. */
export function lossLimitChoices(cap: number): number[] {
  const steps = STEPS.filter((step) => step <= cap);
  return steps.length > 0 ? [...steps] : [cap];
}
