import {
  FINISH,
  currentSeat,
  isSafeSquare,
  legalMoves,
  locate,
  type LudoMove,
  type LudoState,
} from "../src/games/ludo/engine.ts";
export type Skill = 1 | 2 | 3 | 4 | 5;
export type BotTier = 1 | 2 | 3 | 4 | 5;

const RANGE: Record<BotTier, readonly [Skill, Skill]> = {
  1: [1, 1],
  2: [1, 2],
  3: [1, 3],
  4: [2, 4],
  5: [2, 5],
};

export function asBotTier(value: unknown): BotTier {
  if (value === 1 || value === 2 || value === 3 || value === 4 || value === 5) return value;
  return 1;
}

/** A fresh level inside the account's range. Called on every bot move, not once per match. */
export function drawSkill(tier: BotTier, random: () => number): Skill {
  const [min, max] = RANGE[asBotTier(tier)];
  const span = max - min + 1;
  const index = Math.min(span - 1, Math.max(0, Math.floor(unit(random) * span)));
  const skill = (min + index) as Skill;
  if (skill === 1 || skill === 2 || skill === 3 || skill === 4 || skill === 5) return skill;
  return min;
}

/**
 * Picks a legal token. Equals are shuffled by `random`, so the same board does not always play the same token.
 * 1 random. 2 capture, else random. 3 finish, else capture, else random.
 * 4 finish, else capture, else the furthest step. 5 like 4, but a safe step beats a further unsafe one.
 */
export function chooseToken(state: LudoState, skill: Skill, random: () => number): number {
  const moves = legalMoves(state);
  const seat = currentSeat(state);
  const first = moves[0];
  if (!first) throw new Error("The bot has no legal token.");
  let pool: readonly LudoMove[] = moves;
  if (skill >= 3) pool = prefer(pool, (move) => move.to === FINISH);
  if (skill >= 2) pool = prefer(pool, (move) => captures(state, seat, move.to));
  if (skill >= 5) pool = prefer(pool, (move) => landsSafe(seat, move.to));
  if (skill >= 4) pool = furthest(pool);
  return pick(pool, random);
}

function prefer(moves: readonly LudoMove[], wanted: (move: LudoMove) => boolean): readonly LudoMove[] {
  const chosen = moves.filter(wanted);
  return chosen.length > 0 ? chosen : moves;
}

function furthest(moves: readonly LudoMove[]): readonly LudoMove[] {
  const best = Math.max(...moves.map((move) => move.to));
  return moves.filter((move) => move.to === best);
}

function captures(state: LudoState, seat: ReturnType<typeof currentSeat>, to: number): boolean {
  const spot = locate(seat, to);
  if (spot.where !== "track" || spot.index === null || isSafeSquare(spot.index)) return false;
  return state.players.some(
    (player) =>
      player.seat !== seat &&
      player.tokens.some((token) => {
        const place = locate(player.seat, token.progress);
        return place.where === "track" && place.index === spot.index;
      }),
  );
}

function landsSafe(seat: ReturnType<typeof currentSeat>, to: number): boolean {
  const spot = locate(seat, to);
  if (spot.where === "home" || spot.where === "finished") return true;
  return spot.where === "track" && spot.index !== null && isSafeSquare(spot.index);
}

function pick(moves: readonly LudoMove[], random: () => number): number {
  const index = Math.min(moves.length - 1, Math.max(0, Math.floor(unit(random) * moves.length)));
  return moves[index]?.token ?? 0;
}

function unit(random: () => number): number {
  const sample = random();
  if (sample >= 0 && sample < 1) return sample;
  return 0;
}
