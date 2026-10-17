import { legalMoves, move, opponent, squareAttacked, type ChessMove, type ChessState } from "../src/games/chess/engine.ts";
import type { Skill } from "./bot.ts";

/**
 * Picks a legal chess move. Equals are broken by `random`.
 * 1 random. 2 capture, else random. 3 check, else capture, else random.
 * 4 mate, else check, else the richest capture, else random.
 * 5 mate, else a check that does not hang the piece, else a safe capture, else any safe step.
 */
export function chooseMove(state: ChessState, skill: Skill, random: () => number): ChessMove {
  const moves = legalMoves(state);
  const first = moves[0];
  if (!first) throw new Error("The bot has no legal move.");
  if (skill === 1) return pick(moves, random);

  const captures = moves.filter((candidate) => isCapture(state, candidate));
  if (skill === 2) return pick(captures.length > 0 ? captures : moves, random);

  const checks = moves.filter((candidate) => givesCheck(state, candidate));
  const mates = checks.filter((candidate) => isMate(state, candidate));
  if (skill === 3) return pick(checks.length > 0 ? checks : captures.length > 0 ? captures : moves, random);
  if (skill === 4) {
    if (mates.length > 0) return pick(mates, random);
    if (checks.length > 0) return pick(checks, random);
    if (captures.length > 0) return richest(state, captures, random);
    return pick(moves, random);
  }

  if (mates.length > 0) return pick(mates, random);
  const safeChecks = checks.filter((candidate) => !hangs(state, candidate));
  if (safeChecks.length > 0) return pick(safeChecks, random);
  const safeCaptures = captures.filter((candidate) => !hangs(state, candidate));
  if (safeCaptures.length > 0) return richest(state, safeCaptures, random);
  const safe = moves.filter((candidate) => !hangs(state, candidate));
  if (safe.length > 0) return pick(safe, random);
  if (captures.length > 0) return richest(state, captures, random);
  return pick(moves, random);
}

function isCapture(state: ChessState, candidate: ChessMove): boolean {
  if (state.board[candidate.to]) return true;
  const piece = state.board[candidate.from];
  return piece?.kind === "pawn" && candidate.to === state.enPassant && candidate.from % 8 !== candidate.to % 8;
}

function givesCheck(state: ChessState, candidate: ChessMove): boolean {
  const next = move(state, candidate).state;
  return next.phase === "won" || next.phase === "playing" && next.turn === opponent(state.turn) && attackedKing(next);
}

function attackedKing(state: ChessState): boolean {
  const king = state.board.findIndex((piece) => piece?.color === state.turn && piece.kind === "king");
  return king >= 0 && squareAttacked(state, king, opponent(state.turn));
}

function isMate(state: ChessState, candidate: ChessMove): boolean {
  return move(state, candidate).state.phase === "won";
}

function hangs(state: ChessState, candidate: ChessMove): boolean {
  const next = move(state, candidate).state;
  const piece = next.board[candidate.to];
  if (!piece || piece.kind === "king") return false;
  return squareAttacked(next, candidate.to, opponent(piece.color));
}

function richest(state: ChessState, captures: readonly ChessMove[], random: () => number): ChessMove {
  const scored = captures.map((candidate) => ({ candidate, value: valueOf(state, candidate) }));
  const best = Math.max(...scored.map((item) => item.value));
  return pick(
    scored.filter((item) => item.value === best).map((item) => item.candidate),
    random,
  );
}

function valueOf(state: ChessState, candidate: ChessMove): number {
  const values: Record<string, number> = { pawn: 1, knight: 3, bishop: 3, rook: 5, queen: 9, king: 0 };
  const victim = state.board[candidate.to];
  if (victim) return values[victim.kind] ?? 0;
  return 1;
}

function pick(moves: readonly ChessMove[], random: () => number): ChessMove {
  const index = Math.min(moves.length - 1, Math.max(0, Math.floor(random() * moves.length)));
  return moves[index] ?? moves[0];
}
