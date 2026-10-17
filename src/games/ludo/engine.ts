/**
 * Arenathron Ludo, as pure rules. No dice randomness, no sockets, no money.
 *
 * Seats sit clockwise: pink, cyan, lime, gold. Two-player games use an
 * opposite pair (pink with lime, or cyan with gold). Each seat has four tokens.
 *
 * A token in the yard comes out only on a 6, and lands on its own start square.
 * The shared ring has 52 squares. Progress 0 is that start. Progress 51 is the
 * square immediately before the start, where the token turns into its home lane
 * instead of lapping. The home lane is five squares (progress 52 through 56).
 * Progress 57 is the center. A roll that would pass the center is illegal.
 *
 * Starts (0, 13, 26, 39) and the star on each side (8, 21, 34, 47) are safe:
 * landing there captures nobody. Landing on any other occupied square sends
 * every opponent token on it back to the yard. Own tokens may stack. There is
 * no blockade. A capture does not grant another roll.
 *
 * A 6 grants another roll. The third 6 in a row is forfeited: no token moves,
 * and the turn passes. A 6 that no token can use also passes the turn.
 * The first seat to bring all four tokens to the center wins, and the game stops.
 */

export const SEATS = ["pink", "cyan", "lime", "gold"] as const;
export type Seat = (typeof SEATS)[number];

export const TOKENS_PER_PLAYER = 4;
export const TRACK_SQUARES = 52;
export const HOME_SQUARES = 5;
export const YARD = -1;
export const FINISH = 57;

export const START_SQUARE: Record<Seat, number> = {
  pink: 0,
  cyan: 13,
  lime: 26,
  gold: 39,
};

export const SAFE_SQUARES = [0, 8, 13, 21, 26, 34, 39, 47] as const;

const SAFE = new Set<number>(SAFE_SQUARES);
const OPPOSITE: Record<Seat, Seat> = {
  pink: "lime",
  cyan: "gold",
  lime: "pink",
  gold: "cyan",
};

export type Dice = 1 | 2 | 3 | 4 | 5 | 6;
export type Phase = "awaiting-roll" | "awaiting-move" | "won";

export interface LudoToken {
  progress: number;
}

export interface LudoPlayer {
  seat: Seat;
  tokens: readonly LudoToken[];
}

export interface LudoState {
  players: readonly LudoPlayer[];
  turn: number;
  phase: Phase;
  dice: Dice | null;
  sixes: 0 | 1 | 2;
  winner: Seat | null;
}

export interface LudoMove {
  token: number;
  from: number;
  to: number;
}

export type LudoEvent =
  | { type: "rolled"; seat: Seat; dice: Dice }
  | { type: "forfeited"; seat: Seat }
  | { type: "entered"; seat: Seat; token: number }
  | { type: "moved"; seat: Seat; token: number; from: number; to: number }
  | { type: "captured"; seat: Seat; token: number; by: Seat }
  | { type: "finished-token"; seat: Seat; token: number }
  | { type: "extra-turn"; seat: Seat }
  | { type: "no-move"; seat: Seat }
  | { type: "passed"; seat: Seat }
  | { type: "won"; seat: Seat };

export interface LudoStep {
  state: LudoState;
  events: LudoEvent[];
}

export type LudoErrorCode = "seats" | "dice" | "phase" | "move" | "state";

export class LudoError extends Error {
  readonly code: LudoErrorCode;

  constructor(code: LudoErrorCode, message: string) {
    super(message);
    this.name = "LudoError";
    this.code = code;
  }
}

export interface TokenLocation {
  where: "yard" | "track" | "home" | "finished";
  index: number | null;
}

export function locate(seat: Seat, progress: number): TokenLocation {
  if (progress === YARD) return { where: "yard", index: null };
  if (progress === FINISH) return { where: "finished", index: null };
  if (progress > TRACK_SQUARES - 1) return { where: "home", index: progress - TRACK_SQUARES };
  return { where: "track", index: (START_SQUARE[seat] + progress) % TRACK_SQUARES };
}

export function isSafeSquare(index: number): boolean {
  return SAFE.has(index);
}

export function createGame(seats: readonly Seat[]): LudoState {
  const ordered = seatOrder(seats);
  return {
    players: ordered.map((seat) => ({
      seat,
      tokens: Array.from({ length: TOKENS_PER_PLAYER }, () => ({ progress: YARD })),
    })),
    turn: 0,
    phase: "awaiting-roll",
    dice: null,
    sixes: 0,
    winner: null,
  };
}

export function loadState(input: LudoState): LudoState {
  const state = clone(input);
  if (state.players.length !== 2 && state.players.length !== 4) {
    throw new LudoError("state", "A Ludo game has two or four players.");
  }
  const expected = seatOrder(state.players.map((player) => player.seat));
  if (state.players.some((player, index) => player.seat !== expected[index])) {
    throw new LudoError("state", "Seats must sit in clockwise order.");
  }
  if (!Number.isInteger(state.turn) || state.turn < 0 || state.turn >= state.players.length) {
    throw new LudoError("state", "The turn pointer is off the table.");
  }
  if (state.sixes !== 0 && state.sixes !== 1 && state.sixes !== 2) {
    throw new LudoError("state", "The six-streak must be 0, 1, or 2.");
  }
  for (const player of state.players) {
    if (player.tokens.length !== TOKENS_PER_PLAYER) {
      throw new LudoError("state", "Each seat has four tokens.");
    }
    for (const token of player.tokens) {
      if (!Number.isInteger(token.progress) || token.progress < YARD || token.progress > FINISH) {
        throw new LudoError("state", "A token is off the board.");
      }
    }
  }
  if (state.phase === "won") {
    if (state.dice !== null || state.winner === null) {
      throw new LudoError("state", "A finished game has a winner and no pending roll.");
    }
    const winner = state.players.find((player) => player.seat === state.winner);
    if (!winner || winner.tokens.some((token) => token.progress !== FINISH)) {
      throw new LudoError("state", "The winner still has a token outside the center.");
    }
    return state;
  }
  if (state.winner !== null) {
    throw new LudoError("state", "A winner is set before the game is over.");
  }
  if (state.phase === "awaiting-roll") {
    if (state.dice !== null) throw new LudoError("state", "A new turn cannot keep a die.");
    return state;
  }
  if (state.phase !== "awaiting-move" || !isDice(state.dice) || (state.dice === 6 && state.sixes === 2)) {
    throw new LudoError("state", "The pending roll is not playable.");
  }
  if (legalMoves(state).length === 0) {
    throw new LudoError("state", "The pending roll has no legal token.");
  }
  return state;
}

export function currentSeat(state: LudoState): Seat {
  const player = state.players[state.turn];
  if (!player) throw new LudoError("state", "The turn pointer is off the table.");
  return player.seat;
}

export function legalMoves(state: LudoState): LudoMove[] {
  if (state.phase !== "awaiting-move" || !isDice(state.dice)) return [];
  const dice = state.dice;
  const player = state.players[state.turn];
  if (!player) return [];
  const moves: LudoMove[] = [];
  player.tokens.forEach((token, tokenIndex) => {
    if (!canTravel(token.progress, dice)) return;
    moves.push({ token: tokenIndex, from: token.progress, to: land(token.progress, dice) });
  });
  return moves;
}

export function roll(state: LudoState, dice: number): LudoStep {
  if (state.phase === "won") throw new LudoError("phase", "This game is already over.");
  if (state.phase !== "awaiting-roll") throw new LudoError("phase", "Move a token before rolling again.");
  if (!isDice(dice)) throw new LudoError("dice", "The die shows 1 through 6.");
  const seat = currentSeat(state);
  if (dice === 6 && state.sixes === 2) {
    return {
      state: passTurn(state),
      events: [
        { type: "rolled", seat, dice },
        { type: "forfeited", seat },
        { type: "passed", seat },
      ],
    };
  }
  const pending = clone(state);
  pending.dice = dice;
  pending.phase = "awaiting-move";
  if (legalMoves(pending).length === 0) {
    return {
      state: passTurn(pending),
      events: [
        { type: "rolled", seat, dice },
        { type: "no-move", seat },
        { type: "passed", seat },
      ],
    };
  }
  return { state: pending, events: [{ type: "rolled", seat, dice }] };
}

/** Rebuilds the next board from one delta. A roll and the token choice arrive as separate changes. */
export function applyDelta(state: LudoState, events: readonly LudoEvent[]): LudoState {
  const rolled = events.find((event) => event.type === "rolled");
  const acted = events.find((event) => event.type === "entered" || event.type === "moved");
  if (rolled && rolled.type === "rolled") {
    const stepped = roll(state, rolled.dice);
    if (!acted || (acted.type !== "entered" && acted.type !== "moved")) return stepped.state;
    return move(stepped.state, acted.token).state;
  }
  if (!acted || (acted.type !== "entered" && acted.type !== "moved")) {
    throw new LudoError("state", "A change needs the roll or the token that moved.");
  }
  return move(state, acted.token).state;
}

export function move(state: LudoState, token: number): LudoStep {
  if (state.phase === "won") throw new LudoError("phase", "This game is already over.");
  if (state.phase !== "awaiting-move" || !isDice(state.dice)) {
    throw new LudoError("phase", "Roll before moving a token.");
  }
  const chosen = legalMoves(state).find((candidate) => candidate.token === token);
  if (!chosen) throw new LudoError("move", "That token cannot take this roll.");
  const dice = state.dice;
  const seat = currentSeat(state);
  const next = clone(state);
  const player = next.players[next.turn];
  if (!player) throw new LudoError("state", "The turn pointer is off the table.");
  const tokens = player.tokens.map((item, index) => (index === token ? { progress: chosen.to } : { progress: item.progress }));
  next.players = next.players.map((item, index) => (index === next.turn ? { seat: item.seat, tokens } : item));
  const events: LudoEvent[] = [];
  if (chosen.from === YARD) events.push({ type: "entered", seat, token });
  else events.push({ type: "moved", seat, token, from: chosen.from, to: chosen.to });
  events.push(...captures(next, seat, chosen.to));
  if (chosen.to === FINISH) events.push({ type: "finished-token", seat, token });
  if (tokens.every((item) => item.progress === FINISH)) {
    next.phase = "won";
    next.winner = seat;
    next.dice = null;
    events.push({ type: "won", seat });
    return { state: next, events };
  }
  if (dice === 6) {
    next.phase = "awaiting-roll";
    next.dice = null;
    next.sixes = (state.sixes + 1) as 1 | 2;
    events.push({ type: "extra-turn", seat });
    return { state: next, events };
  }
  events.push({ type: "passed", seat });
  return { state: passTurn(next), events };
}

function captures(state: LudoState, by: Seat, progress: number): LudoEvent[] {
  const spot = locate(by, progress);
  if (spot.where !== "track" || spot.index === null || SAFE.has(spot.index)) return [];
  const events: LudoEvent[] = [];
  state.players = state.players.map((player) => {
    if (player.seat === by) return player;
    const tokens = player.tokens.map((token, tokenIndex) => {
      const place = locate(player.seat, token.progress);
      if (place.where !== "track" || place.index !== spot.index) return token;
      events.push({ type: "captured", seat: player.seat, token: tokenIndex, by });
      return { progress: YARD };
    });
    return { seat: player.seat, tokens };
  });
  return events;
}

function passTurn(state: LudoState): LudoState {
  const next = clone(state);
  next.turn = (state.turn + 1) % state.players.length;
  next.phase = "awaiting-roll";
  next.dice = null;
  next.sixes = 0;
  return next;
}

function canTravel(progress: number, dice: Dice): boolean {
  if (progress === FINISH) return false;
  if (progress === YARD) return dice === 6;
  return progress + dice <= FINISH;
}

function land(progress: number, dice: Dice): number {
  return progress === YARD ? 0 : progress + dice;
}

function seatOrder(seats: readonly Seat[]): Seat[] {
  if (seats.length !== 2 && seats.length !== 4) {
    throw new LudoError("seats", "Ludo seats two opposite colours, or all four.");
  }
  const unique = new Set(seats);
  if (unique.size !== seats.length || seats.some((seat) => !isSeat(seat))) {
    throw new LudoError("seats", "Ludo seats two opposite colours, or all four.");
  }
  if (seats.length === 2 && OPPOSITE[seats[0]] !== seats[1]) {
    throw new LudoError("seats", "Two players sit on opposite colours.");
  }
  if (seats.length === 4 && SEATS.some((seat) => !unique.has(seat))) {
    throw new LudoError("seats", "Ludo seats two opposite colours, or all four.");
  }
  const startAt = SEATS.indexOf(seats[0]);
  const ordered: Seat[] = [];
  for (let step = 0; step < SEATS.length; step += 1) {
    const seat = SEATS[(startAt + step) % SEATS.length];
    if (seat && unique.has(seat)) ordered.push(seat);
  }
  return ordered;
}

function isSeat(value: string): value is Seat {
  return (SEATS as readonly string[]).includes(value);
}

function isDice(value: number | null): value is Dice {
  return value === 1 || value === 2 || value === 3 || value === 4 || value === 5 || value === 6;
}

function clone(state: LudoState): LudoState {
  return {
    players: state.players.map((player) => ({
      seat: player.seat,
      tokens: player.tokens.map((token) => ({ progress: token.progress })),
    })),
    turn: state.turn,
    phase: state.phase,
    dice: state.dice,
    sixes: state.sixes,
    winner: state.winner,
  };
}
