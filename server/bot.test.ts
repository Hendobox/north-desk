import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createGame, loadState, type LudoState } from "../src/games/ludo/engine.ts";
import { chooseToken, drawSkill } from "./bot.ts";

function board(pink: readonly number[], lime: readonly number[], dice: 1 | 2 | 3 | 4 | 5 | 6): LudoState {
  const state = createGame(["pink", "lime"]);
  return loadState({
    ...state,
    phase: "awaiting-move",
    dice,
    players: [
      { seat: "pink", tokens: pink.map((progress) => ({ progress })) },
      { seat: "lime", tokens: lime.map((progress) => ({ progress })) },
    ],
  });
}

describe("bot skill", () => {
  it("rolls a fresh level inside the account tier on every move", () => {
    assert.equal(drawSkill(1, () => 0), 1);
    assert.equal(drawSkill(1, () => 0.999), 1);
    assert.equal(drawSkill(2, () => 0), 1);
    assert.equal(drawSkill(2, () => 0.999), 2);
    assert.equal(drawSkill(3, () => 0), 1);
    assert.equal(drawSkill(3, () => 0.999), 3);
    assert.equal(drawSkill(4, () => 0), 2);
    assert.equal(drawSkill(4, () => 0.999), 4);
    assert.equal(drawSkill(5, () => 0), 2);
    assert.equal(drawSkill(5, () => 0.999), 5);
  });

  it("picks at random on level 1, a capture on level 2, and a finish on level 3", () => {
    const state = board([56, 2, -1, -1], [29, -1, -1, -1], 1);
    assert.equal(chooseToken(state, 1, () => 0.99), 1);
    assert.equal(chooseToken(state, 2, () => 0), 1);
    assert.equal(chooseToken(state, 3, () => 0.99), 0);
  });

  it("breaks capture ties at random", () => {
    const state = board([2, 4, -1, -1], [29, 31, -1, -1], 1);
    assert.equal(chooseToken(state, 2, () => 0), 0);
    assert.equal(chooseToken(state, 2, () => 0.99), 1);
  });

  it("sends level 4 to the furthest step and level 5 onto a safe square instead", () => {
    const state = board([7, 30, -1, -1], [-1, -1, -1, -1], 1);
    assert.equal(chooseToken(state, 4, () => 0), 1);
    assert.equal(chooseToken(state, 5, () => 0.99), 0);
  });
});
