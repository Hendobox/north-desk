import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { ChessError, applyDelta, at, createGame, legalMoves, loadState, move, type Piece } from "./engine.ts";

const empty = (): (Piece | null)[] => Array.from({ length: 64 }, () => null);

function kings(extra: (Piece | null)[] = empty()): (Piece | null)[] {
  const board = extra.map((piece) => (piece ? { ...piece } : null));
  board[at("e", 1)] = { color: "white", kind: "king" };
  board[at("e", 8)] = { color: "black", kind: "king" };
  return board;
}

describe("opening", () => {
  it("starts white with twenty legal moves", () => {
    const state = createGame();
    assert.equal(state.turn, "white");
    assert.equal(legalMoves(state).length, 20);
    assert.equal(state.phase, "playing");
  });

  it("mates with the queen on h4 after the f and g pawns step out", () => {
    let state = createGame();
    state = move(state, { from: at("f", 2), to: at("f", 3) }).state;
    state = move(state, { from: at("e", 7), to: at("e", 5) }).state;
    state = move(state, { from: at("g", 2), to: at("g", 4) }).state;
    const mate = move(state, { from: at("d", 8), to: at("h", 4) });
    assert.equal(mate.state.phase, "won");
    assert.equal(mate.state.winner, "black");
    assert.equal(mate.state.reason, "checkmate");
    assert.throws(() => move(mate.state, { from: at("e", 1), to: at("f", 1) }), ChessError);
  });
});

describe("special moves", () => {
  it("castles on the king side and moves the rook beside the king", () => {
    const board = kings();
    board[at("h", 1)] = { color: "white", kind: "rook" };
    board[at("a", 8)] = { color: "black", kind: "rook" };
    const state = loadState({
      board,
      turn: "white",
      castling: { whiteKing: true, whiteQueen: false, blackKing: false, blackQueen: false },
    });
    const castled = move(state, { from: at("e", 1), to: at("g", 1) }).state;
    assert.equal(castled.board[at("g", 1)]?.kind, "king");
    assert.equal(castled.board[at("f", 1)]?.kind, "rook");
    assert.equal(castled.castling.whiteKing, false);
  });

  it("refuses to castle through check or after the king has stepped", () => {
    const board = kings();
    board[at("h", 1)] = { color: "white", kind: "rook" };
    board[at("e", 8)] = null;
    board[at("a", 8)] = { color: "black", kind: "king" };
    board[at("f", 8)] = { color: "black", kind: "rook" };
    const attacked = loadState({
      board,
      turn: "white",
      castling: { whiteKing: true, whiteQueen: false, blackKing: false, blackQueen: false },
    });
    assert.equal(
      legalMoves(attacked).some((candidate) => candidate.to === at("g", 1) && candidate.from === at("e", 1)),
      false,
    );

    const quiet = kings();
    quiet[at("h", 1)] = { color: "white", kind: "rook" };
    const stepped = loadState({
      board: quiet,
      turn: "white",
      castling: { whiteKing: true, whiteQueen: true, blackKing: false, blackQueen: false },
    });
    const away = move(stepped, { from: at("e", 1), to: at("f", 1) }).state;
    assert.equal(away.castling.whiteKing, false);
    assert.equal(away.castling.whiteQueen, false);
  });

  it("captures en passant and then forgets the chance", () => {
    let state = createGame();
    state = move(state, { from: at("e", 2), to: at("e", 4) }).state;
    state = move(state, { from: at("a", 7), to: at("a", 6) }).state;
    state = move(state, { from: at("e", 4), to: at("e", 5) }).state;
    state = move(state, { from: at("d", 7), to: at("d", 5) }).state;
    const capture = legalMoves(state).find((candidate) => candidate.from === at("e", 5) && candidate.to === at("d", 6));
    assert.ok(capture);
    const taken = move(state, capture).state;
    assert.equal(taken.board[at("d", 6)]?.color, "white");
    assert.equal(taken.board[at("d", 5)], null);
    assert.equal(taken.board[at("e", 5)], null);

    const ignored = move(state, { from: at("a", 2), to: at("a", 3) }).state;
    assert.equal(ignored.enPassant, null);
    const later = move(ignored, { from: at("h", 7), to: at("h", 6) }).state;
    assert.equal(
      legalMoves(later).some((candidate) => candidate.from === at("e", 5) && candidate.to === at("d", 6)),
      false,
    );
  });

  it("promotes a pawn only when the piece is named", () => {
    const board = empty();
    board[at("e", 1)] = { color: "white", kind: "king" };
    board[at("a", 8)] = { color: "black", kind: "king" };
    board[at("e", 7)] = { color: "white", kind: "pawn" };
    const state = loadState({ board, turn: "white" });
    const choices = legalMoves(state).filter((candidate) => candidate.from === at("e", 7));
    assert.deepEqual(
      choices.map((candidate) => candidate.promotion),
      ["queen", "rook", "bishop", "knight"],
    );
    assert.throws(() => move(state, { from: at("e", 7), to: at("e", 8) }), ChessError);
    const queen = move(state, { from: at("e", 7), to: at("e", 8), promotion: "queen" }).state;
    assert.equal(queen.board[at("e", 8)]?.kind, "queen");
  });
});

describe("ending the game", () => {
  it("is stalemate when the king has a square and every one is watched", () => {
    const board = empty();
    board[at("a", 8)] = { color: "black", kind: "king" };
    board[at("c", 7)] = { color: "white", kind: "queen" };
    board[at("a", 6)] = { color: "white", kind: "king" };
    const state = loadState({ board, turn: "black" });
    assert.equal(state.phase, "draw");
    assert.equal(state.reason, "stalemate");
  });

  it("draws a king and knight, a fifty-move rook shuffle, and a repeated knight dance", () => {
    const bare = empty();
    bare[at("a", 1)] = { color: "white", kind: "king" };
    bare[at("h", 8)] = { color: "black", kind: "king" };
    bare[at("b", 1)] = { color: "white", kind: "knight" };
    assert.equal(loadState({ board: bare, turn: "white" }).reason, "insufficient");

    const rook = empty();
    rook[at("a", 1)] = { color: "white", kind: "king" };
    rook[at("h", 8)] = { color: "black", kind: "king" };
    rook[at("a", 2)] = { color: "white", kind: "rook" };
    const long = loadState({ board: rook, turn: "white", halfmove: 99 });
    assert.equal(move(long, { from: at("a", 2), to: at("a", 3) }).state.reason, "fifty-move");

    let dance = createGame();
    const steps = [
      [at("b", 1), at("c", 3)],
      [at("b", 8), at("c", 6)],
      [at("c", 3), at("b", 1)],
      [at("c", 6), at("b", 8)],
    ] as const;
    for (let cycle = 0; cycle < 2; cycle += 1) {
      for (const [from, to] of steps) dance = move(dance, { from, to }).state;
    }
    assert.equal(dance.reason, "repetition");
  });

  it("rebuilds the board from the move alone", () => {
    const start = createGame();
    const step = move(start, { from: at("e", 2), to: at("e", 4) });
    assert.deepEqual(applyDelta(start, step.events), step.state);
  });
});
