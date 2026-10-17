/**
 * Nigerian Draft, as pure rules. No clocks, no sockets, no money.
 *
 * The board is 10×10. Play is on the dark squares, with the bottom-right
 * corner dark so the long diagonal sits on each player's right. Each side
 * has 20 men. White moves first.
 *
 * A man steps one square diagonally forward. A king flies any number of empty
 * squares diagonally. A capture jumps an enemy onto an empty square beyond:
 * a man jumps the next square, a king may start and land any distance along
 * the line. Men capture forward and backward. Men may capture kings.
 *
 * A capture is compulsory, and the sequence has to be finished. If several
 * captures are open, any complete one may be chosen. The longest is not
 * required. A king must land where the capture continues when such a landing
 * exists after that jump. Captured pieces stay put until the sequence ends,
 * and the same piece is not jumped twice.
 *
 * A man becomes a king only when the move ends on the last rank. Landing
 * there and capturing onward leaves it a man. A side with no pieces, or no
 * legal move, loses. After 25 turns with only kings on the board and no
 * capture, the game is a draw.
 */

export const COLORS = ["white", "black"] as const;
export type Color = (typeof COLORS)[number];

export type Kind = "man" | "king";

export interface DraftPiece {
  color: Color;
  kind: Kind;
}

export type Phase = "playing" | "won" | "draw";
export type Reason = "none-left" | "blocked" | "kings";

export interface DraftState {
  board: (DraftPiece | null)[];
  turn: Color;
  phase: Phase;
  winner: Color | null;
  reason: Reason | null;
  quietKings: number;
}

export interface DraftMove {
  from: number;
  path: number[];
}

export type DraftEvent =
  | { type: "moved"; from: number; path: number[] }
  | { type: "won"; winner: Color }
  | { type: "draw"; reason: "kings" };

export interface DraftStep {
  state: DraftState;
  events: DraftEvent[];
}

export class DraftError extends Error {
  readonly code: "move" | "phase" | "state";

  constructor(code: "move" | "phase" | "state", message: string) {
    super(message);
    this.name = "DraftError";
    this.code = code;
  }
}

const DIRS: readonly (readonly [number, number])[] = [
  [1, 1],
  [-1, 1],
  [1, -1],
  [-1, -1],
];

const DRAW_AFTER = 25;

export function at(file: number, rank: number): number {
  if (file < 0 || file > 9 || rank < 0 || rank > 9) throw new DraftError("state", "That square is off the board.");
  return rank * 10 + file;
}

export function squareName(index: number): string {
  return `${"abcdefghij"[index % 10]}${Math.floor(index / 10) + 1}`;
}

export function opponent(color: Color): Color {
  return color === "white" ? "black" : "white";
}

export function playable(index: number): boolean {
  return index >= 0 && index < 100 && (index % 10 + Math.floor(index / 10)) % 2 === 1;
}

export function createGame(): DraftState {
  const board: (DraftPiece | null)[] = Array.from({ length: 100 }, () => null);
  for (let rank = 0; rank < 10; rank += 1) {
    for (let file = 0; file < 10; file += 1) {
      if ((file + rank) % 2 === 0) continue;
      if (rank <= 3) board[rank * 10 + file] = { color: "white", kind: "man" };
      else if (rank >= 6) board[rank * 10 + file] = { color: "black", kind: "man" };
    }
  }
  return { board, turn: "white", phase: "playing", winner: null, reason: null, quietKings: 0 };
}

export function loadState(input: {
  turn: Color;
  men?: Partial<Record<Color, readonly number[]>>;
  kings?: Partial<Record<Color, readonly number[]>>;
  quietKings?: number;
}): DraftState {
  const board: (DraftPiece | null)[] = Array.from({ length: 100 }, () => null);
  place(board, input.men?.white, "white", "man");
  place(board, input.men?.black, "black", "man");
  place(board, input.kings?.white, "white", "king");
  place(board, input.kings?.black, "black", "king");
  return {
    board,
    turn: input.turn,
    phase: "playing",
    winner: null,
    reason: null,
    quietKings: input.quietKings ?? 0,
  };
}

export function legalMoves(state: DraftState): DraftMove[] {
  if (state.phase !== "playing") return [];
  const captures = allCaptures(state.board, state.turn);
  if (captures.length > 0) return captures;
  return allQuiets(state.board, state.turn);
}

export function move(state: DraftState, action: DraftMove): DraftStep {
  if (state.phase !== "playing") throw new DraftError("phase", "This game is already over.");
  const piece = state.board[action.from];
  if (!piece || piece.color !== state.turn) throw new DraftError("move", "That piece cannot move now.");
  const chosen = legalMoves(state).find((candidate) => sameMove(candidate, action));
  if (!chosen) throw new DraftError("move", "That move is not legal.");
  const next = finish(state, chosen);
  const events: DraftEvent[] = [{ type: "moved", from: chosen.from, path: [...chosen.path] }];
  if (next.phase === "won" && next.winner) events.push({ type: "won", winner: next.winner });
  if (next.phase === "draw") events.push({ type: "draw", reason: "kings" });
  return { state: next, events };
}

export function applyDelta(state: DraftState, events: readonly DraftEvent[]): DraftState {
  const acted = events.find((event) => event.type === "moved");
  if (!acted || acted.type !== "moved") throw new DraftError("state", "A change needs the move that was played.");
  return move(state, { from: acted.from, path: acted.path }).state;
}

function finish(state: DraftState, action: DraftMove): DraftState {
  const foe = opponent(state.turn);
  const before = count(state.board, foe);
  const played = apply(state, action);
  const captured = before - count(played.board, foe);
  played.quietKings = captured === 0 && !hasMan(played.board) ? state.quietKings + 1 : 0;
  if (count(played.board, foe) === 0) return ended(played, "won", state.turn, "none-left");
  if (legalMoves(played).length === 0) return ended(played, "won", state.turn, "blocked");
  if (played.quietKings >= DRAW_AFTER) return ended(played, "draw", null, "kings");
  return played;
}

function apply(state: DraftState, action: DraftMove): DraftState {
  const board = state.board.map((piece) => (piece ? { ...piece } : null));
  const piece = board[action.from];
  if (!piece) throw new DraftError("move", "That piece cannot move now.");
  board[action.from] = null;
  let cursor = action.from;
  const taken: number[] = [];
  for (const landing of action.path) {
    const victim = between(board, cursor, landing);
    if (victim !== null) taken.push(victim);
    cursor = landing;
  }
  for (const square of taken) board[square] = null;
  const last = action.path[action.path.length - 1];
  if (last === undefined) throw new DraftError("move", "That move is not legal.");
  const kind = piece.kind === "man" && Math.floor(last / 10) === promotionRank(piece.color) ? "king" : piece.kind;
  board[last] = { color: piece.color, kind };
  return {
    board,
    turn: opponent(state.turn),
    phase: "playing",
    winner: null,
    reason: null,
    quietKings: state.quietKings,
  };
}

function allCaptures(board: readonly (DraftPiece | null)[], color: Color): DraftMove[] {
  const moves: DraftMove[] = [];
  for (let square = 0; square < 100; square += 1) {
    const piece = board[square];
    if (!piece || piece.color !== color) continue;
    const lifted = board.slice();
    lifted[square] = null;
    moves.push(...sequences(lifted, square, square, color, piece.kind, new Set(), []));
  }
  return moves;
}

function sequences(
  board: readonly (DraftPiece | null)[],
  start: number,
  cursor: number,
  color: Color,
  kind: Kind,
  captured: ReadonlySet<number>,
  path: number[],
): DraftMove[] {
  const jumps = jumpLandings(board, cursor, color, kind, captured);
  if (jumps.length === 0) return path.length === 0 ? [] : [{ from: start, path }];
  const moves: DraftMove[] = [];
  for (const jump of jumps) {
    const next = new Set(captured);
    next.add(jump.victim);
    moves.push(...sequences(board, start, jump.landing, color, kind, next, [...path, jump.landing]));
  }
  return moves;
}

function jumpLandings(
  board: readonly (DraftPiece | null)[],
  from: number,
  color: Color,
  kind: Kind,
  captured: ReadonlySet<number>,
): { landing: number; victim: number }[] {
  const jumps = geometricJumps(board, from, color, kind, captured);
  if (kind === "man") return jumps;
  const kept: { landing: number; victim: number }[] = [];
  const victims = [...new Set(jumps.map((jump) => jump.victim))];
  for (const victim of victims) {
    const landings = jumps.filter((jump) => jump.victim === victim);
    const marked = new Set(captured);
    marked.add(victim);
    const continuing = landings.filter((jump) => geometricJumps(board, jump.landing, color, kind, marked).length > 0);
    kept.push(...(continuing.length > 0 ? continuing : landings));
  }
  return kept;
}

function geometricJumps(
  board: readonly (DraftPiece | null)[],
  from: number,
  color: Color,
  kind: Kind,
  captured: ReadonlySet<number>,
): { landing: number; victim: number }[] {
  if (kind === "man") {
    const jumps: { landing: number; victim: number }[] = [];
    for (const [fileStep, rankStep] of DIRS) {
      const victim = step(from, fileStep, rankStep);
      const landing = victim === null ? null : step(victim, fileStep, rankStep);
      if (victim === null || landing === null || board[landing]) continue;
      const piece = board[victim];
      if (!piece || piece.color === color || captured.has(victim)) continue;
      jumps.push({ landing, victim });
    }
    return jumps;
  }

  const jumps: { landing: number; victim: number }[] = [];
  for (const [fileStep, rankStep] of DIRS) {
    let cursor = step(from, fileStep, rankStep);
    while (cursor !== null && !board[cursor]) cursor = step(cursor, fileStep, rankStep);
    if (cursor === null) continue;
    const victim = cursor;
    const piece = board[victim];
    if (!piece || piece.color === color || captured.has(victim)) continue;
    let landing = step(victim, fileStep, rankStep);
    while (landing !== null && !board[landing]) {
      jumps.push({ landing, victim });
      landing = step(landing, fileStep, rankStep);
    }
  }
  return jumps;
}

function allQuiets(board: readonly (DraftPiece | null)[], color: Color): DraftMove[] {
  const moves: DraftMove[] = [];
  for (let square = 0; square < 100; square += 1) {
    const piece = board[square];
    if (!piece || piece.color !== color) continue;
    for (const [fileStep, rankStep] of DIRS) {
      if (piece.kind === "man" && ((color === "white" && rankStep < 0) || (color === "black" && rankStep > 0))) continue;
      let landing = step(square, fileStep, rankStep);
      while (landing !== null && !board[landing]) {
        moves.push({ from: square, path: [landing] });
        if (piece.kind === "man") break;
        landing = step(landing, fileStep, rankStep);
      }
    }
  }
  return moves;
}

function between(board: readonly (DraftPiece | null)[], from: number, to: number): number | null {
  const fileStep = Math.sign((to % 10) - (from % 10));
  const rankStep = Math.sign(Math.floor(to / 10) - Math.floor(from / 10));
  const distance = Math.abs((to % 10) - (from % 10));
  if (fileStep === 0 || rankStep === 0 || distance !== Math.abs(Math.floor(to / 10) - Math.floor(from / 10))) {
    throw new DraftError("move", "That move is not legal.");
  }
  let victim: number | null = null;
  let cursor = step(from, fileStep, rankStep);
  while (cursor !== null && cursor !== to) {
    if (board[cursor]) {
      if (victim !== null) throw new DraftError("move", "That move is not legal.");
      victim = cursor;
    }
    cursor = step(cursor, fileStep, rankStep);
  }
  if (cursor !== to) throw new DraftError("move", "That move is not legal.");
  return victim;
}

function ended(state: DraftState, phase: "won" | "draw", winner: Color | null, reason: Reason): DraftState {
  return { ...state, phase, winner, reason };
}

function place(board: (DraftPiece | null)[], squares: readonly number[] | undefined, color: Color, kind: Kind) {
  for (const square of squares ?? []) {
    if (!playable(square) || board[square]) throw new DraftError("state", "That piece is not on a free dark square.");
    board[square] = { color, kind };
  }
}

function count(board: readonly (DraftPiece | null)[], color: Color): number {
  return board.filter((piece) => piece?.color === color).length;
}

function hasMan(board: readonly (DraftPiece | null)[]): boolean {
  return board.some((piece) => piece?.kind === "man");
}

function promotionRank(color: Color): number {
  return color === "white" ? 9 : 0;
}

function step(square: number, fileStep: number, rankStep: number): number | null {
  const file = (square % 10) + fileStep;
  const rank = Math.floor(square / 10) + rankStep;
  if (file < 0 || file > 9 || rank < 0 || rank > 9) return null;
  return rank * 10 + file;
}

function sameMove(left: DraftMove, right: DraftMove): boolean {
  return left.from === right.from && left.path.length === right.path.length && left.path.every((square, index) => square === right.path[index]);
}
