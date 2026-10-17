import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { applyDelta, at, createGame, legalMoves, loadState, move, type DraftMove } from "./engine.ts";

describe("opening", () => {
  it("sets twenty men a side and lets white step forward from the left", () => {
    const state = createGame();
    const moves = legalMoves(state);
    assert.equal(state.board.filter((piece) => piece?.color === "white").length, 20);
    assert.equal(state.board.filter((piece) => piece?.color === "black").length, 20);
    assert.equal(moves.length, 9);
    assert.deepEqual(moves[0], { from: at(0, 3), path: [at(1, 4)] });
    assert.equal(moves.every((candidate) => Math.floor(candidate.path[0] / 10) > Math.floor(candidate.from / 10)), true);
  });
});

describe("captures", () => {
  it("refuses a quiet step when a man can jump backward", () => {
    const state = loadState({
      turn: "white",
      men: { white: [at(5, 4)], black: [at(4, 3)] },
    });
    const moves = legalMoves(state);
    assert.deepEqual(moves, [{ from: at(5, 4), path: [at(3, 2)] }]);
    assert.throws(() => move(state, { from: at(5, 4), path: [at(6, 5)] }));
  });

  it("allows a short capture beside a longer one, and finishes the longer one", () => {
    const state = loadState({
      turn: "white",
      men: { white: [at(5, 4)], black: [at(4, 5), at(6, 3), at(8, 3)] },
    });
    const paths = legalMoves(state).map(pathOf);
    assert.deepEqual(paths, [
      [at(3, 6)],
      [at(7, 2), at(9, 4)],
    ]);
  });

  it("makes a king take the second piece, and crowns a man only when it stops on the last rank", () => {
    const flying = loadState({
      turn: "white",
      kings: { white: [at(1, 0)] },
      men: { black: [at(3, 2), at(6, 5)] },
    });
    const flights = legalMoves(flying).map(pathOf);
    assert.equal(flights.some((path) => path.length === 1), false);
    assert.deepEqual(flights[0], [at(4, 3), at(7, 6)]);

    const crowned = move(loadState({
      turn: "white",
      men: { white: [at(4, 7)], black: [at(5, 8)] },
    }), { from: at(4, 7), path: [at(6, 9)] });
    assert.equal(crowned.state.board[at(6, 9)]?.kind, "king");

    const running = loadState({
      turn: "white",
      men: { white: [at(4, 7)], black: [at(5, 8), at(7, 8)] },
    });
    assert.deepEqual(legalMoves(running).map(pathOf), [[at(6, 9), at(8, 7)]]);
    const kept = move(running, { from: at(4, 7), path: [at(6, 9), at(8, 7)] });
    assert.equal(kept.state.board[at(8, 7)]?.kind, "man");
    assert.equal(kept.state.board[at(6, 9)], null);
  });
});

describe("ending the game", () => {
  it("wins by taking the last piece, and when the other side cannot move", () => {
    const taken = move(loadState({
      turn: "white",
      men: { white: [at(5, 4)], black: [at(4, 3)] },
    }), { from: at(5, 4), path: [at(3, 2)] });
    assert.equal(taken.state.phase, "won");
    assert.equal(taken.state.winner, "white");
    assert.equal(taken.state.reason, "none-left");

    const blocked = move(loadState({
      turn: "white",
      kings: { white: [at(5, 4)] },
      men: { black: [at(1, 0)] },
    }), { from: at(5, 4), path: [at(7, 6)] });
    assert.equal(blocked.state.phase, "won");
    assert.equal(blocked.state.reason, "blocked");
  });

  it("draws after 25 quiet king turns and rebuilds that move from the event", () => {
    const state = loadState({
      turn: "white",
      kings: { white: [at(1, 0)], black: [at(8, 9)] },
      quietKings: 24,
    });
    const step = move(state, { from: at(1, 0), path: [at(3, 2)] });
    assert.equal(step.state.phase, "draw");
    assert.equal(step.state.reason, "kings");
    assert.deepEqual(applyDelta(state, step.events), step.state);
  });
});

function pathOf(candidate: DraftMove): number[] {
  return candidate.path;
}
