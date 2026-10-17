import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { at, createGame, loadState, move, type Piece } from "../src/games/chess/engine.ts";
import { chooseMove } from "./chess-bot.ts";

const zero = () => 0;
const empty = (): (Piece | null)[] => Array.from({ length: 64 }, () => null);

describe("chess bot", () => {
  it("plays the first legal step at random, and a capture when it can", () => {
    const opening = chooseMove(createGame(), 1, zero);
    assert.deepEqual(opening, { from: at("b", 1), to: at("c", 3) });

    const board = empty();
    board[at("a", 1)] = { color: "white", kind: "king" };
    board[at("h", 8)] = { color: "black", kind: "king" };
    board[at("e", 4)] = { color: "white", kind: "pawn" };
    board[at("d", 5)] = { color: "black", kind: "pawn" };
    const capture = chooseMove(loadState({ board, turn: "white" }), 2, zero);
    assert.deepEqual(capture, { from: at("e", 4), to: at("d", 5) });
  });

  it("takes the mating queen move, and skips a capture that hangs the pawn", () => {
    let state = createGame();
    state = move(state, { from: at("f", 2), to: at("f", 3) }).state;
    state = move(state, { from: at("e", 7), to: at("e", 5) }).state;
    state = move(state, { from: at("g", 2), to: at("g", 4) }).state;
    assert.deepEqual(chooseMove(state, 4, zero), { from: at("d", 8), to: at("h", 4) });

    const board = empty();
    board[at("a", 1)] = { color: "white", kind: "king" };
    board[at("h", 8)] = { color: "black", kind: "king" };
    board[at("e", 4)] = { color: "white", kind: "pawn" };
    board[at("d", 5)] = { color: "black", kind: "pawn" };
    board[at("c", 6)] = { color: "black", kind: "pawn" };
    const safe = chooseMove(loadState({ board, turn: "white" }), 5, zero);
    assert.notDeepEqual(safe, { from: at("e", 4), to: at("d", 5) });
  });
});
