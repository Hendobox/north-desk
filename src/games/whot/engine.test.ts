import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  DECK,
  PACK_SIZE,
  WhotError,
  act,
  createGame,
  findCard,
  legalActions,
  loadState,
  viewFor,
  type Seat,
  type WhotState,
} from "./engine.ts";

const zero = () => 0;

function laid(input: {
  seats?: readonly Seat[];
  hands: Partial<Record<Seat, number[]>>;
  pile: number[];
  market?: number[];
  turn?: Seat;
  call?: WhotState["call"];
  pending?: WhotState["pending"];
}): WhotState {
  return loadState({
    seats: input.seats ?? ["pink", "lime"],
    hands: input.hands,
    pile: input.pile,
    market: input.market ?? [],
    turn: input.turn ?? "pink",
    call: input.call,
    pending: input.pending,
  });
}

describe("pack", () => {
  it("deals the 54-card Nigerian pack and turns up a plain card", () => {
    assert.equal(PACK_SIZE, 54);
    assert.equal(DECK.filter((card) => card.shape === "whot").length, 5);
    assert.equal(DECK.filter((card) => card.shape === "star" && card.number === 8).length, 1);
    assert.equal(DECK.some((card) => card.shape === "cross" && card.number === 8), false);

    const state = createGame(["pink", "lime"], zero);
    const dealt = state.hands.pink.length + state.hands.lime.length + state.pile.length + state.market.length;
    assert.equal(dealt, 54);
    assert.equal(state.hands.pink.length, 5);
    const top = DECK[state.pile[0] ?? -1];
    assert.ok(top);
    assert.equal(top.shape === "whot" || [1, 2, 5, 8, 14].includes(top.number), false);
  });
});

describe("matching", () => {
  it("accepts the same shape or number, and refuses a stranger", () => {
    const state = laid({
      hands: { pink: [findCard("circle", 3), findCard("triangle", 7), findCard("star", 4)] },
      pile: [findCard("circle", 7)],
      market: [findCard("square", 1)],
    });
    const plays = legalActions(state).filter((action) => action.type === "play");
    assert.deepEqual(
      plays.map((action) => (action.type === "play" ? action.card : -1)),
      [findCard("circle", 3), findCard("triangle", 7)],
    );
    assert.throws(() => act(state, { type: "play", card: findCard("star", 4) }), WhotError);
  });

  it("lets a Whot demand a shape, which the next card has to follow", () => {
    const whot = findCard("whot", 20);
    const state = laid({
      hands: { pink: [whot, findCard("triangle", 12)], lime: [findCard("star", 3), findCard("circle", 4)] },
      pile: [findCard("square", 11)],
      market: [findCard("square", 3)],
    });
    const called = act(state, { type: "play", card: whot, call: "star" }).state;
    assert.equal(called.call, "star");
    assert.equal(called.seats[called.turn], "lime");
    const follow = legalActions(called).filter((action) => action.type === "play");
    assert.deepEqual(
      follow.map((action) => (action.type === "play" ? action.card : -1)),
      [findCard("star", 3)],
    );
  });
});

describe("action cards", () => {
  it("holds on, skips, and sends a star eight past two players", () => {
    const held = act(
      laid({
        hands: { pink: [findCard("circle", 1), findCard("circle", 3)] },
        pile: [findCard("circle", 10)],
        market: [findCard("star", 2)],
      }),
      { type: "play", card: findCard("circle", 1) },
    ).state;
    assert.equal(held.seats[held.turn], "pink");

    const skipped = act(
      laid({
        seats: ["pink", "cyan", "lime", "gold"],
        hands: { pink: [findCard("circle", 8)] },
        pile: [findCard("circle", 4)],
        market: [findCard("star", 2)],
      }),
      { type: "play", card: findCard("circle", 8) },
    ).state;
    assert.equal(skipped.seats[skipped.turn], "lime");

    const star = act(
      laid({
        seats: ["pink", "cyan", "lime", "gold"],
        hands: { pink: [findCard("star", 8)] },
        pile: [findCard("star", 4)],
        market: [findCard("square", 2)],
      }),
      { type: "play", card: findCard("star", 8) },
    ).state;
    assert.equal(star.seats[star.turn], "gold");
  });

  it("stacks pick two, and a five is a separate pick three", () => {
    const first = act(
      laid({
        seats: ["pink", "cyan", "lime", "gold"],
        hands: {
          pink: [findCard("circle", 2), findCard("circle", 4)],
          cyan: [findCard("square", 2), findCard("triangle", 3)],
        },
        pile: [findCard("circle", 10)],
        market: [findCard("star", 1), findCard("star", 3), findCard("star", 4), findCard("star", 5)],
      }),
      { type: "play", card: findCard("circle", 2) },
    ).state;
    assert.deepEqual(first.pending, { defend: 2, amount: 2 });
    const stacked = act(first, { type: "play", card: findCard("square", 2) }).state;
    assert.equal(stacked.seats[stacked.turn], "lime");
    assert.deepEqual(stacked.pending, { defend: 2, amount: 4 });

    const paid = act(stacked, { type: "market" }, zero).state;
    assert.equal(paid.hands.lime.length, 4);
    assert.equal(paid.pending, null);
    assert.equal(paid.seats[paid.turn], "gold");

    const five = act(
      laid({
        hands: { pink: [findCard("circle", 5), findCard("circle", 11)] },
        pile: [findCard("circle", 3)],
        market: [findCard("square", 7)],
      }),
      { type: "play", card: findCard("circle", 5) },
    ).state;
    assert.deepEqual(five.pending, { defend: 5, amount: 3 });
  });

  it("sends everyone else to market on a 14 and lets that player go again", () => {
    const state = laid({
      seats: ["pink", "cyan", "lime", "gold"],
      hands: { pink: [findCard("circle", 14), findCard("circle", 3)] },
      pile: [findCard("circle", 7)],
      market: [findCard("star", 1), findCard("star", 2), findCard("star", 3)],
    });
    const played = act(state, { type: "play", card: findCard("circle", 14) }, zero).state;
    assert.equal(played.hands.cyan.length, 1);
    assert.equal(played.hands.lime.length, 1);
    assert.equal(played.hands.gold.length, 1);
    assert.equal(played.seats[played.turn], "pink");
    assert.equal(played.hands.pink.length, 1);
  });

  it("wins on the last card, and refills an empty market from the pile", () => {
    const won = act(
      laid({
        hands: { pink: [findCard("circle", 4)] },
        pile: [findCard("circle", 7)],
        market: [findCard("star", 1)],
      }),
      { type: "play", card: findCard("circle", 4) },
    );
    assert.equal(won.state.winner, "pink");
    assert.equal(won.state.phase, "won");

    const dry = laid({
      hands: { pink: [findCard("star", 5)] },
      pile: [findCard("circle", 7), findCard("square", 3)],
      market: [],
    });
    const drawn = act(dry, { type: "market" }, zero).state;
    assert.equal(drawn.hands.pink.length, 2);
    assert.equal(drawn.pile.length, 1);
    assert.equal(drawn.seats[drawn.turn], "lime");
  });
});

describe("privacy", () => {
  it("shows a player their own hand and only the size of the other hands", () => {
    const state = laid({
      hands: { pink: [findCard("circle", 3)], lime: [findCard("star", 8), findCard("square", 11)] },
      pile: [findCard("circle", 7)],
      market: [findCard("triangle", 1)],
    });
    const view = viewFor(state, "pink");
    assert.deepEqual(view.hand, [findCard("circle", 3)]);
    assert.equal(view.counts.lime, 2);
    assert.equal(JSON.stringify(view).includes(String(findCard("star", 8))), false);
  });
});
