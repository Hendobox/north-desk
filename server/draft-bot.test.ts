import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { at, createGame, loadState } from "../src/games/draft/engine.ts";
import { chooseMove } from "./draft-bot.ts";

const zero = () => 0;

describe("draft bot", () => {
  it("steps the left man at random, and takes a king ahead of a man", () => {
    assert.deepEqual(chooseMove(createGame(), 1, zero), { from: at(0, 3), path: [at(1, 4)] });

    const choice = loadState({
      turn: "white",
      men: { white: [at(5, 4)], black: [at(6, 5)] },
      kings: { black: [at(4, 3)] },
    });
    assert.deepEqual(chooseMove(choice, 1, zero), { from: at(5, 4), path: [at(7, 6)] });
    assert.deepEqual(chooseMove(choice, 2, zero), { from: at(5, 4), path: [at(3, 2)] });
  });

  it("takes the most pieces at level 3, and crowns a man before that at level 4", () => {
    const state = loadState({
      turn: "white",
      men: { white: [at(4, 7)], black: [at(5, 8), at(5, 6), at(7, 6), at(1, 0)] },
    });
    assert.deepEqual(chooseMove(state, 3, zero), { from: at(4, 7), path: [at(6, 5), at(8, 7)] });
    assert.deepEqual(chooseMove(state, 4, zero), { from: at(4, 7), path: [at(6, 9)] });
  });
});
