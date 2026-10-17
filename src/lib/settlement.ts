export type SeatResult = "win" | "loss" | "draw";

/** One human seat at a finished funds table. `completed` is false while a bot is still covering that seat. */
export interface FundsSeat {
  userId: string;
  result: SeatResult;
  completed: boolean;
}

export interface SettlementLine {
  userId: string;
  result: SeatResult;
  completed: boolean;
  payoutPc: number;
  returnedPc: number;
  savedPc: number;
  lostPc: number;
  notice: string;
}

/**
 * Money result for one funds table.
 * `livePc` is the opponent stake a disconnected winner is allowed to collect from.
 * `retainedPc` stays 0. The winner's own stake is part of `payoutPc`, not a platform skim.
 * `feePc` is 5% of the live opponent amount only. Weekly prizes use the fee.
 */
export interface FundsSettlement {
  poolPc: number;
  livePc: number;
  feePc: number;
  payoutPc: number;
  retainedPc: number;
  savedPc: number;
  lostPc: number;
  lines: SettlementLine[];
}

/**
 * Server-side funds payout. The client never supplies these amounts.
 *
 * A player who finished the match and wins is paid every opponent stake, minus 5% of that opponent money, plus their own stake.
 * A player who was still disconnected at the end and wins collects only the live
 * half of each opponent who finished, plus the full stake of each opponent who
 * was also disconnected. Their own stake is added back into that payout. The fee
 * is 5% of the opponent amount only. Opponents who finished get the other half back.
 * A disconnected loser loses the whole stake.
 * A draw returns every stake.
 */
export function settleFundsTable(stakePc: number, seats: readonly FundsSeat[]): FundsSettlement {
  if (!Number.isInteger(stakePc) || stakePc <= 0) throw new Error("That stake cannot be settled.");
  if (seats.length < 2) throw new Error("A funds table needs opponents.");
  const wins = seats.filter((seat) => seat.result === "win");
  const draws = seats.filter((seat) => seat.result === "draw");
  if (draws.length > 0 && draws.length !== seats.length) throw new Error("A draw needs every player to draw.");
  if (draws.length === 0 && wins.length !== 1) throw new Error("A match has one winner.");

  const poolPc = stakePc * seats.length;
  if (draws.length > 0) return refundAll(stakePc, poolPc, seats, "The match was a draw. Your stake is back in your wallet.");

  const winner = wins[0];
  if (!winner) throw new Error("A match has one winner.");
  if (winner.completed) return connectedWin(stakePc, poolPc, seats, winner.userId);
  return disconnectedWin(stakePc, poolPc, seats, winner.userId);
}

function refundAll(stakePc: number, poolPc: number, seats: readonly FundsSeat[], notice: string): FundsSettlement {
  const lines = seats.map((seat) => line(seat, { payoutPc: 0, returnedPc: stakePc, savedPc: stakePc, lostPc: 0, notice }));
  return pack(poolPc, 0, 0, 0, 0, lines);
}

function connectedWin(stakePc: number, poolPc: number, seats: readonly FundsSeat[], winnerId: string): FundsSettlement {
  const collectedPc = poolPc - stakePc;
  const feePc = feeOn(collectedPc);
  const payoutPc = collectedPc - feePc + stakePc;
  const lines = seats.map((seat) => {
    if (seat.userId === winnerId) {
      return line(seat, {
        payoutPc,
        returnedPc: 0,
        savedPc: 0,
        lostPc: 0,
        notice: `You won ${payoutPc} PC after fee.`,
      });
    }
    if (!seat.completed) {
      return line(seat, {
        payoutPc: 0,
        returnedPc: 0,
        savedPc: 0,
        lostPc: stakePc,
        notice: "You disconnected. Your bot lost. Full stake lost.",
      });
    }
    return line(seat, {
      payoutPc: 0,
      returnedPc: 0,
      savedPc: 0,
      lostPc: stakePc,
      notice: "You lost. Your stake stays in the pot.",
    });
  });
  return pack(poolPc, collectedPc, feePc, payoutPc, 0, lines);
}

function disconnectedWin(stakePc: number, poolPc: number, seats: readonly FundsSeat[], winnerId: string): FundsSettlement {
  const half = Math.floor(stakePc / 2);
  let livePc = 0;
  const opponents = new Map<string, SettlementLine>();
  for (const seat of seats) {
    if (seat.userId === winnerId) continue;
    if (seat.completed) {
      livePc += stakePc - half;
      opponents.set(
        seat.userId,
        line(seat, {
          payoutPc: 0,
          returnedPc: half,
          savedPc: half,
          lostPc: stakePc - half,
          notice: `You lost, but completed the match. 50% of your stake (${half} PC) was returned.`,
        }),
      );
    } else {
      livePc += stakePc;
      opponents.set(
        seat.userId,
        line(seat, {
          payoutPc: 0,
          returnedPc: 0,
          savedPc: 0,
          lostPc: stakePc,
          notice: "You disconnected. Your bot lost. Full stake lost.",
        }),
      );
    }
  }
  const feePc = feeOn(livePc);
  const payoutPc = livePc - feePc + stakePc;
  const lines = seats.map((seat) => {
    if (seat.userId !== winnerId) {
      const opponent = opponents.get(seat.userId);
      if (!opponent) throw new Error("A seat was left out of settlement.");
      return opponent;
    }
    return line(seat, {
      payoutPc,
      returnedPc: 0,
      savedPc: 0,
      lostPc: 0,
      notice: `Your bot won, but disconnected players only collect half exposure. You received ${payoutPc} PC.`,
    });
  });
  return pack(poolPc, livePc, feePc, payoutPc, 0, lines);
}

function feeOn(amount: number): number {
  return Math.floor(amount * 0.05);
}

/**
 * Split the 5% fee on the winner's collected amount (opponent money only).
 * Referral and incentive shares floor. Any remainder stays in the platform net.
 * A small collected amount can floor the referral share to 0. That is expected.
 */
export function splitPlatformFee(collectedPc: number): {
  feePc: number;
  referralPc: number;
  incentivePc: number;
  platformNetPc: number;
} {
  const feePc = Math.floor(collectedPc * 0.05);
  const referralPc = Math.floor(collectedPc * 0.005);
  const incentivePc = Math.floor(collectedPc * 0.01);
  return { feePc, referralPc, incentivePc, platformNetPc: feePc - referralPc - incentivePc };
}

function line(
  seat: FundsSeat,
  money: Pick<SettlementLine, "payoutPc" | "returnedPc" | "savedPc" | "lostPc" | "notice">,
): SettlementLine {
  return { userId: seat.userId, result: seat.result, completed: seat.completed, ...money };
}

function pack(
  poolPc: number,
  livePc: number,
  feePc: number,
  payoutPc: number,
  retainedPc: number,
  lines: SettlementLine[],
): FundsSettlement {
  return {
    poolPc,
    livePc,
    feePc,
    payoutPc,
    retainedPc,
    savedPc: lines.reduce((sum, item) => sum + item.savedPc, 0),
    lostPc: lines.reduce((sum, item) => sum + item.lostPc, 0),
    lines,
  };
}
