import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { findCard, loadState } from "../src/games/whot/engine.ts";
import { chooseAction } from "./whot-bot.ts";

const zero = () => 0;

describe("whot bot", () => {
  it("keeps a plain card ahead of a penalty, and plays the last card", () => {
    const saving = loadState({
      seats: ["pink", "lime"],
      hands: { pink: [findCard("circle", 2), findCard("circle", 7)] },
      pile: [findCard("circle", 10)],
      market: [findCard("star", 1)],
      turn: "pink",
    });
    assert.deepEqual(chooseAction(saving, 2, zero), { type: "play", card: findCard("circle", 7) });

    const ending = loadState({
      seats: ["pink", "lime"],
      hands: { pink: [findCard("circle", 4)] },
      pile: [findCard("circle", 10)],
      market: [findCard("star", 2)],
      turn: "pink",
    });
    assert.deepEqual(chooseAction(ending, 3, zero), { type: "play", card: findCard("circle", 4) });
  });

  it("calls the shape it holds the most of", () => {
    const state = loadState({
      seats: ["pink", "lime"],
      hands: {
        pink: [findCard("whot", 20), findCard("circle", 3), findCard("circle", 4), findCard("circle", 7), findCard("star", 3)],
      },
      pile: [findCard("square", 11)],
      market: [findCard("star", 1)],
      turn: "pink",
    });
    assert.deepEqual(chooseAction(state, 5, zero), { type: "play", card: findCard("whot", 20), call: "circle" });
  });
});
