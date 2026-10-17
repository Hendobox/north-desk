/**
 * Standard chess, as pure rules. No clocks, no sockets, no money.
 *
 * White moves first. Pawns promote, capture en passant, and the king castles
 * on either wing when the path is empty and unattacked. A move that leaves
 * your own king in check is illegal. No legal move while in check is
 * checkmate. No legal move otherwise is stalemate.
 *
 * The game also ends in a draw on the fifty-move rule, threefold repetition,
 * or when only the kings remain with at most one minor, or two bishops that
 * stand on the same colour. Draws are automatic so a bot game cannot run on.
 */

export const COLORS = ["white", "black"] as const;
export type Color = (typeof COLORS)[number];

export const PROMOTIONS = ["queen", "rook", "bishop", "knight"] as const;
export type Promotion = (typeof PROMOTIONS)[number];

export type Kind = "king" | "queen" | "rook" | "bishop" | "knight" | "pawn";

export interface Piece {
  color: Color;
  kind: Kind;
}

export interface CastlingRights {
  whiteKing: boolean;
  whiteQueen: boolean;
  blackKing: boolean;
  blackQueen: boolean;
}

export type Phase = "playing" | "won" | "draw";
export type DrawReason = "stalemate" | "fifty-move" | "repetition" | "insufficient";

export interface ChessState {
  board: (Piece | null)[];
  turn: Color;
  castling: CastlingRights;
  enPassant: number | null;
  halfmove: number;
  fullmove: number;
  phase: Phase;
  winner: Color | null;
  reason: "checkmate" | DrawReason | null;
  history: string[];
}

export interface ChessMove {
  from: number;
  to: number;
  promotion?: Promotion;
}

export type ChessEvent =
  | { type: "moved"; from: number; to: number; promotion?: Promotion }
  | { type: "won"; winner: Color }
  | { type: "draw"; reason: DrawReason };

export interface ChessStep {
  state: ChessState;
  events: ChessEvent[];
}

export class ChessError extends Error {
  readonly code: "move" | "phase" | "state";

  constructor(code: "move" | "phase" | "state", message: string) {
    super(message);
    this.name = "ChessError";
    this.code = code;
  }
}

const KNIGHTS: readonly (readonly [number, number])[] = [
  [1, 2],
  [2, 1],
  [-1, 2],
  [-2, 1],
  [1, -2],
  [2, -1],
  [-1, -2],
  [-2, -1],
];

const RAYS: readonly (readonly [number, number, readonly Kind[]])[] = [
  [1, 0, ["rook", "queen"]],
  [-1, 0, ["rook", "queen"]],
  [0, 1, ["rook", "queen"]],
  [0, -1, ["rook", "queen"]],
  [1, 1, ["bishop", "queen"]],
  [1, -1, ["bishop", "queen"]],
  [-1, 1, ["bishop", "queen"]],
  [-1, -1, ["bishop", "queen"]],
];

export function at(file: string, rank: number): number {
  const fileIndex = "abcdefgh".indexOf(file);
  if (fileIndex < 0 || rank < 1 || rank > 8) throw new ChessError("state", "That square is off the board.");
  return (rank - 1) * 8 + fileIndex;
}

export function squareName(index: number): string {
  return `${"abcdefgh"[index % 8]}${Math.floor(index / 8) + 1}`;
}

export function opponent(color: Color): Color {
  return color === "white" ? "black" : "white";
}

export function createGame(): ChessState {
  const board: (Piece | null)[] = Array.from({ length: 64 }, () => null);
  const back: Kind[] = ["rook", "knight", "bishop", "queen", "king", "bishop", "knight", "rook"];
  back.forEach((kind, file) => {
    board[file] = { color: "white", kind };
    board[56 + file] = { color: "black", kind };
    board[8 + file] = { color: "white", kind: "pawn" };
    board[48 + file] = { color: "black", kind: "pawn" };
  });
  return finish(fresh(board, "white", fullRights(), null, 0, 1));
}

export function loadState(input: {
  board: readonly (Piece | null)[];
  turn: Color;
  castling?: CastlingRights;
  enPassant?: number | null;
  halfmove?: number;
  fullmove?: number;
}): ChessState {
  if (input.board.length !== 64) throw new ChessError("state", "A chessboard has 64 squares.");
  const board = input.board.map((piece) => (piece ? { ...piece } : null));
  if (findKing(board, "white") === null || findKing(board, "black") === null) {
    throw new ChessError("state", "Both kings have to be on the board.");
  }
  return finish(
    fresh(board, input.turn, input.castling ?? noRights(), input.enPassant ?? null, input.halfmove ?? 0, input.fullmove ?? 1),
  );
}

export function inCheck(state: ChessState, color: Color): boolean {
  const king = findKing(state.board, color);
  return king !== null && isAttacked(state.board, king, opponent(color));
}

export function squareAttacked(state: ChessState, square: number, by: Color): boolean {
  return isAttacked(state.board, square, by);
}

export function legalMoves(state: ChessState): ChessMove[] {
  if (state.phase !== "playing") return [];
  return generateLegal(state);
}

export function move(state: ChessState, action: ChessMove): ChessStep {
  if (state.phase !== "playing") throw new ChessError("phase", "This game is already over.");
  const piece = state.board[action.from];
  if (!piece || piece.color !== state.turn) throw new ChessError("move", "That piece cannot move now.");
  const chosen = generateLegal(state).find((candidate) => sameMove(candidate, action));
  if (!chosen) throw new ChessError("move", "That move is not legal.");
  const played = apply(state, chosen);
  played.history = [...state.history, positionKey(played)];
  const next = finish(played);
  const events: ChessEvent[] = [
    chosen.promotion
      ? { type: "moved", from: chosen.from, to: chosen.to, promotion: chosen.promotion }
      : { type: "moved", from: chosen.from, to: chosen.to },
  ];
  if (next.phase === "won" && next.winner) events.push({ type: "won", winner: next.winner });
  if (next.phase === "draw" && next.reason && next.reason !== "checkmate") {
    events.push({ type: "draw", reason: next.reason });
  }
  return { state: next, events };
}

export function applyDelta(state: ChessState, events: readonly ChessEvent[]): ChessState {
  const acted = events.find((event) => event.type === "moved");
  if (!acted || acted.type !== "moved") throw new ChessError("state", "A change needs the move that was played.");
  return move(state, { from: acted.from, to: acted.to, promotion: acted.promotion }).state;
}

function fresh(
  board: (Piece | null)[],
  turn: Color,
  castling: CastlingRights,
  enPassant: number | null,
  halfmove: number,
  fullmove: number,
): ChessState {
  const state: ChessState = {
    board,
    turn,
    castling,
    enPassant,
    halfmove,
    fullmove,
    phase: "playing",
    winner: null,
    reason: null,
    history: [],
  };
  state.history = [positionKey(state)];
  return state;
}

function finish(state: ChessState): ChessState {
  const playable = generateLegal(state);
  if (playable.length === 0) {
    const king = findKing(state.board, state.turn);
    const checked = king !== null && isAttacked(state.board, king, opponent(state.turn));
    return checked
      ? { ...state, phase: "won", winner: opponent(state.turn), reason: "checkmate" }
      : { ...state, phase: "draw", winner: null, reason: "stalemate" };
  }
  if (state.halfmove >= 100) return { ...state, phase: "draw", winner: null, reason: "fifty-move" };
  const seen = state.history.filter((item) => item === positionKey(state)).length;
  if (seen >= 3) return { ...state, phase: "draw", winner: null, reason: "repetition" };
  if (insufficient(state.board)) return { ...state, phase: "draw", winner: null, reason: "insufficient" };
  return state;
}

function generateLegal(state: ChessState): ChessMove[] {
  return pseudo(state).filter((candidate) => !leavesKing(state, candidate));
}

function leavesKing(state: ChessState, candidate: ChessMove): boolean {
  const next = apply(state, candidate);
  const king = findKing(next.board, state.turn);
  return king === null || isAttacked(next.board, king, opponent(state.turn));
}

function pseudo(state: ChessState): ChessMove[] {
  const moves: ChessMove[] = [];
  for (let from = 0; from < 64; from += 1) {
    const piece = state.board[from];
    if (!piece || piece.color !== state.turn) continue;
    if (piece.kind === "pawn") pawnMoves(state, from, moves);
    else if (piece.kind === "knight") leapMoves(state, from, KNIGHTS, moves);
    else if (piece.kind === "king") kingMoves(state, from, moves);
    else slideMoves(state, from, piece.kind, moves);
  }
  return moves;
}

function pawnMoves(state: ChessState, from: number, moves: ChessMove[]) {
  const forward = state.turn === "white" ? 1 : -1;
  const file = from % 8;
  const rank = Math.floor(from / 8);
  const start = state.turn === "white" ? 1 : 6;
  const last = state.turn === "white" ? 7 : 0;
  const oneRank = rank + forward;
  if (oneRank < 0 || oneRank > 7) return;
  const one = oneRank * 8 + file;
  if (!state.board[one]) {
    pushPawn(moves, from, one, oneRank === last);
    if (rank === start) {
      const two = (rank + forward * 2) * 8 + file;
      if (!state.board[two]) moves.push({ from, to: two });
    }
  }
  for (const df of [-1, 1]) {
    const targetFile = file + df;
    if (targetFile < 0 || targetFile > 7) continue;
    const to = oneRank * 8 + targetFile;
    const occupant = state.board[to];
    if (occupant && occupant.color !== state.turn && occupant.kind !== "king") pushPawn(moves, from, to, oneRank === last);
    if (state.enPassant === to) pushPawn(moves, from, to, false);
  }
}

function pushPawn(moves: ChessMove[], from: number, to: number, promote: boolean) {
  if (!promote) {
    moves.push({ from, to });
    return;
  }
  for (const promotion of PROMOTIONS) moves.push({ from, to, promotion });
}

function leapMoves(state: ChessState, from: number, jumps: readonly (readonly [number, number])[], moves: ChessMove[]) {
  const file = from % 8;
  const rank = Math.floor(from / 8);
  for (const [df, dr] of jumps) {
    const targetFile = file + df;
    const targetRank = rank + dr;
    if (targetFile < 0 || targetFile > 7 || targetRank < 0 || targetRank > 7) continue;
    const to = targetRank * 8 + targetFile;
    const occupant = state.board[to];
    if (occupant && (occupant.color === state.turn || occupant.kind === "king")) continue;
    moves.push({ from, to });
  }
}

function slideMoves(state: ChessState, from: number, kind: Kind, moves: ChessMove[]) {
  for (const [df, dr, kinds] of RAYS) {
    if (!kinds.includes(kind)) continue;
    let file = from % 8;
    let rank = Math.floor(from / 8);
    for (;;) {
      file += df;
      rank += dr;
      if (file < 0 || file > 7 || rank < 0 || rank > 7) break;
      const to = rank * 8 + file;
      const occupant = state.board[to];
      if (!occupant) {
        moves.push({ from, to });
        continue;
      }
      if (occupant.color !== state.turn && occupant.kind !== "king") moves.push({ from, to });
      break;
    }
  }
}

function kingMoves(state: ChessState, from: number, moves: ChessMove[]) {
  leapMoves(state, from, around(), moves);
  const rank = state.turn === "white" ? 0 : 7;
  const home = rank * 8 + 4;
  if (from !== home) return;
  const rights = state.castling;
  const kingSide = state.turn === "white" ? rights.whiteKing : rights.blackKing;
  const queenSide = state.turn === "white" ? rights.whiteQueen : rights.blackQueen;
  const enemy = opponent(state.turn);
  if (isAttacked(state.board, home, enemy)) return;
  if (kingSide && empty(state, home + 1) && empty(state, home + 2) && !isAttacked(state.board, home + 1, enemy)) {
    moves.push({ from, to: home + 2 });
  }
  if (
    queenSide &&
    empty(state, home - 1) &&
    empty(state, home - 2) &&
    empty(state, home - 3) &&
    !isAttacked(state.board, home - 1, enemy)
  ) {
    moves.push({ from, to: home - 2 });
  }
}

function around(): readonly (readonly [number, number])[] {
  return [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ];
}

function empty(state: ChessState, index: number): boolean {
  return state.board[index] === null;
}

function apply(state: ChessState, action: ChessMove): ChessState {
  const board = state.board.map((piece) => (piece ? { ...piece } : null));
  const piece = board[action.from];
  if (!piece) throw new ChessError("move", "That square is empty.");
  const captured = board[action.to];
  const file = action.from % 8;
  const rank = Math.floor(action.from / 8);
  const toRank = Math.floor(action.to / 8);
  const isPawn = piece.kind === "pawn";
  const enPassantCapture = isPawn && action.to === state.enPassant && file !== action.to % 8;
  board[action.to] = action.promotion ? { color: piece.color, kind: action.promotion } : piece;
  board[action.from] = null;
  if (enPassantCapture) board[action.to + (piece.color === "white" ? -8 : 8)] = null;
  if (piece.kind === "king" && Math.abs((action.to % 8) - file) === 2) {
    const rookFrom = action.to > action.from ? action.from + 3 : action.from - 4;
    const rookTo = action.to > action.from ? action.to - 1 : action.to + 1;
    board[rookTo] = board[rookFrom];
    board[rookFrom] = null;
  }
  const castling = { ...state.castling };
  clearRights(castling, piece, action.from, action.to, captured);
  let enPassant: number | null = null;
  if (isPawn && Math.abs(toRank - rank) === 2) enPassant = action.from + (piece.color === "white" ? 8 : -8);
  const halfmove = isPawn || captured || enPassantCapture ? 0 : state.halfmove + 1;
  return {
    board,
    turn: opponent(piece.color),
    castling,
    enPassant,
    halfmove,
    fullmove: piece.color === "black" ? state.fullmove + 1 : state.fullmove,
    phase: "playing",
    winner: null,
    reason: null,
    history: state.history,
  };
}

function clearRights(rights: CastlingRights, piece: Piece, from: number, to: number, captured: Piece | null) {
  if (piece.kind === "king" && piece.color === "white") {
    rights.whiteKing = false;
    rights.whiteQueen = false;
  }
  if (piece.kind === "king" && piece.color === "black") {
    rights.blackKing = false;
    rights.blackQueen = false;
  }
  if (from === 0 || to === 0) rights.whiteQueen = false;
  if (from === 7 || to === 7) rights.whiteKing = false;
  if (from === 56 || to === 56) rights.blackQueen = false;
  if (from === 63 || to === 63) rights.blackKing = false;
  if (captured?.kind === "rook") {
    if (to === 0) rights.whiteQueen = false;
    if (to === 7) rights.whiteKing = false;
    if (to === 56) rights.blackQueen = false;
    if (to === 63) rights.blackKing = false;
  }
}

function isAttacked(board: readonly (Piece | null)[], target: number, by: Color): boolean {
  const file = target % 8;
  const rank = Math.floor(target / 8);
  const pawnRank = by === "white" ? rank - 1 : rank + 1;
  if (pawnRank >= 0 && pawnRank <= 7) {
    for (const df of [-1, 1]) {
      const pawnFile = file + df;
      if (pawnFile < 0 || pawnFile > 7) continue;
      const pawn = board[pawnRank * 8 + pawnFile];
      if (pawn?.color === by && pawn.kind === "pawn") return true;
    }
  }
  for (const [df, dr] of KNIGHTS) {
    const knight = occupant(board, file + df, rank + dr);
    if (knight?.color === by && knight.kind === "knight") return true;
  }
  for (let df = -1; df <= 1; df += 1) {
    for (let dr = -1; dr <= 1; dr += 1) {
      if (df === 0 && dr === 0) continue;
      const king = occupant(board, file + df, rank + dr);
      if (king?.color === by && king.kind === "king") return true;
    }
  }
  for (const [df, dr, kinds] of RAYS) {
    let nextFile = file + df;
    let nextRank = rank + dr;
    while (nextFile >= 0 && nextFile <= 7 && nextRank >= 0 && nextRank <= 7) {
      const piece = board[nextRank * 8 + nextFile];
      if (piece) {
        if (piece.color === by && kinds.includes(piece.kind)) return true;
        break;
      }
      nextFile += df;
      nextRank += dr;
    }
  }
  return false;
}

function occupant(board: readonly (Piece | null)[], file: number, rank: number): Piece | null {
  if (file < 0 || file > 7 || rank < 0 || rank > 7) return null;
  return board[rank * 8 + file] ?? null;
}

function findKing(board: readonly (Piece | null)[], color: Color): number | null {
  const index = board.findIndex((piece) => piece?.color === color && piece.kind === "king");
  return index < 0 ? null : index;
}

function insufficient(board: readonly (Piece | null)[]): boolean {
  const minors: { kind: Kind; square: number }[] = [];
  for (let index = 0; index < board.length; index += 1) {
    const piece = board[index];
    if (!piece || piece.kind === "king") continue;
    if (piece.kind === "pawn" || piece.kind === "rook" || piece.kind === "queen") return false;
    minors.push({ kind: piece.kind, square: index });
  }
  if (minors.length <= 1) return true;
  if (minors.length === 2 && minors.every((piece) => piece.kind === "bishop")) {
    const shade = (square: number) => (square % 8 + Math.floor(square / 8)) % 2;
    return shade(minors[0].square) === shade(minors[1].square);
  }
  return false;
}

function positionKey(state: ChessState): string {
  const cells = state.board.map((piece) => (piece ? `${piece.color[0]}${piece.kind[0]}` : ".")).join("");
  const rights = state.castling;
  const castle = `${rights.whiteKing ? "K" : ""}${rights.whiteQueen ? "Q" : ""}${rights.blackKing ? "k" : ""}${rights.blackQueen ? "q" : ""}`;
  return `${cells} ${state.turn} ${castle || "-"} ${state.enPassant ?? "-"}`;
}

function sameMove(left: ChessMove, right: ChessMove): boolean {
  return left.from === right.from && left.to === right.to && left.promotion === right.promotion;
}

function fullRights(): CastlingRights {
  return { whiteKing: true, whiteQueen: true, blackKing: true, blackQueen: true };
}

function noRights(): CastlingRights {
  return { whiteKing: false, whiteQueen: false, blackKing: false, blackQueen: false };
}
