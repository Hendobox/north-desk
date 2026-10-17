/**
 * Spectator pool. Keep this equal to public.settle_spectator_pot.
 * Winners split the pot after a 5% fee, in proportion to their stakes.
 * Rounding leftover goes to the larger stake, then the earlier id.
 * A pot with no winning stake is the platform fee. A refund returns every stake.
 */

export interface SpectatorStake {
  id: string;
  userId: string;
  backedUserId: string;
  stakePc: number;
}

export interface SpectatorLine {
  id: string;
  userId: string;
  status: "won" | "lost" | "refunded";
  payoutPc: number;
}

export function settleSpectatorPot(
  bets: readonly SpectatorStake[],
  outcome: { refund: true } | { refund: false; winnerId: string },
): { feePc: number; lines: SpectatorLine[] } {
  if (bets.length === 0) return { feePc: 0, lines: [] };
  if (outcome.refund) {
    return {
      feePc: 0,
      lines: bets.map((bet) => ({ id: bet.id, userId: bet.userId, status: "refunded", payoutPc: bet.stakePc })),
    };
  }
  const potPc = bets.reduce((sum, bet) => sum + bet.stakePc, 0);
  const winners = bets.filter((bet) => bet.backedUserId === outcome.winnerId);
  const winningPc = winners.reduce((sum, bet) => sum + bet.stakePc, 0);
  if (winningPc === 0) {
    return {
      feePc: potPc,
      lines: bets.map((bet) => ({ id: bet.id, userId: bet.userId, status: "lost", payoutPc: 0 })),
    };
  }
  const feePc = Math.round(potPc * 0.05);
  const distributable = potPc - feePc;
  const ordered = [...winners].sort((a, b) => b.stakePc - a.stakePc || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const shares = new Map<string, number>();
  let allocated = 0;
  for (const bet of ordered) {
    const share = Math.floor((bet.stakePc * distributable) / winningPc);
    shares.set(bet.id, share);
    allocated += share;
  }
  let remainder = distributable - allocated;
  for (const bet of ordered) {
    if (remainder === 0) break;
    shares.set(bet.id, (shares.get(bet.id) ?? 0) + 1);
    remainder -= 1;
  }
  return {
    feePc,
    lines: bets.map((bet) => {
      const share = shares.get(bet.id);
      if (share === undefined) return { id: bet.id, userId: bet.userId, status: "lost", payoutPc: 0 };
      return { id: bet.id, userId: bet.userId, status: "won", payoutPc: share };
    }),
  };
}
