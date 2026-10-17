import { legalMoves, move, type DraftMove, type DraftPiece, type DraftState } from "../src/games/draft/engine.ts";
import type { Skill } from "./bot.ts";

/**
 * Picks a legal Draft move. Equals are broken by `random`.
 * 1 random. 2 a king ahead of a man. 3 the capture that takes the most.
 * 4 a win, else a new king, else the richest capture.
 * 5 a win, else a capture that is not taken straight back, else a safe step.
 */
export function chooseMove(state: DraftState, skill: Skill, random: () => number): DraftMove {
  const moves = legalMoves(state);
  const first = moves[0];
  if (!first) throw new Error("The bot has no legal move.");
  if (skill === 1) return pick(moves, random);

  const kings = moves.filter((candidate) => victims(state, candidate).some((piece) => piece.kind === "king"));
  if (skill === 2) return pick(kings.length > 0 ? kings : moves, random);

  if (skill === 3) return pick(richest(state, moves), random);

  const wins = moves.filter((candidate) => move(state, candidate).state.phase === "won");
  const crowned = moves.filter((candidate) => promotes(state, candidate));
  if (skill === 4) {
    if (wins.length > 0) return pick(wins, random);
    if (crowned.length > 0) return pick(crowned, random);
    return pick(richest(state, moves), random);
  }

  if (wins.length > 0) return pick(wins, random);
  const safe = moves.filter((candidate) => !hangs(state, candidate));
  const safeCaptures = safe.filter((candidate) => victims(state, candidate).length > 0);
  if (safeCaptures.length > 0) return pick(richest(state, safeCaptures), random);
  if (safe.length > 0) return pick(safe, random);
  return pick(richest(state, moves), random);
}

function promotes(state: DraftState, candidate: DraftMove): boolean {
  const piece = state.board[candidate.from];
  if (piece?.kind !== "man") return false;
  const last = candidate.path[candidate.path.length - 1];
  if (last === undefined) return false;
  return move(state, candidate).state.board[last]?.kind === "king";
}

function hangs(state: DraftState, candidate: DraftMove): boolean {
  const next = move(state, candidate).state;
  if (next.phase !== "playing") return false;
  const landed = candidate.path[candidate.path.length - 1];
  return legalMoves(next).some((reply) => {
    const after = move(next, reply).state;
    return after.board[landed ?? -1]?.color !== state.turn;
  });
}

function richest(state: DraftState, pool: readonly DraftMove[]): DraftMove[] {
  const best = Math.max(...pool.map((candidate) => victims(state, candidate).length));
  return pool.filter((candidate) => victims(state, candidate).length === best);
}

function victims(state: DraftState, candidate: DraftMove): DraftPiece[] {
  const found: DraftPiece[] = [];
  let cursor = candidate.from;
  for (const landing of candidate.path) {
    const fileStep = Math.sign((landing % 10) - (cursor % 10));
    const rankStep = Math.sign(Math.floor(landing / 10) - Math.floor(cursor / 10));
    let square = cursor;
    while (square !== landing) {
      const file = (square % 10) + fileStep;
      const rank = Math.floor(square / 10) + rankStep;
      square = rank * 10 + file;
      if (square === landing) break;
      const piece = state.board[square];
      if (piece) found.push(piece);
    }
    cursor = landing;
  }
  return found;
}

function pick(pool: readonly DraftMove[], random: () => number): DraftMove {
  const index = Math.min(pool.length - 1, Math.max(0, Math.floor(random() * pool.length)));
  const chosen = pool[index] ?? pool[0];
  if (!chosen) throw new Error("The bot has no legal move.");
  return chosen;
}
