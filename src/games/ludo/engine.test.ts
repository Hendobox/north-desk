import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  FINISH,
  LudoError,
  type LudoState,
  type Seat,
  YARD,
  applyDelta,
  createGame,
  currentSeat,
  legalMoves,
  loadState,
  locate,
  move,
  roll,
} from "./engine.ts";

const FOUR: Seat[] = ["pink", "cyan", "lime", "gold"];

function withTokens(state: LudoState, seat: Seat, progress: readonly number[], patch: Partial<LudoState> = {}): LudoState {
  return loadState({
    ...state,
    ...patch,
    players: state.players.map((player) =>
      player.seat === seat ? { seat, tokens: progress.map((value) => ({ progress: value })) } : player,
    ),
  });
}

describe("seats", () => {
  it("seats four colours clockwise from the first one named", () => {
    const state = createGame(["gold", "pink", "lime", "cyan"]);
    assert.deepEqual(
      state.players.map((player) => player.seat),
      ["gold", "pink", "cyan", "lime"],
    );
    assert.equal(state.phase, "awaiting-roll");
    assert.equal(state.players[0]?.tokens.length, 4);
    assert.ok(state.players.every((player) => player.tokens.every((token) => token.progress === YARD)));
  });

  it("seats two players on opposite colours only", () => {
    assert.deepEqual(
      createGame(["lime", "pink"]).players.map((player) => player.seat),
      ["lime", "pink"],
    );
    assert.throws(() => createGame(["pink", "cyan"]), LudoError);
    assert.throws(() => createGame(["pink", "pink", "lime", "gold"]), LudoError);
    assert.throws(() => createGame(["pink"]), LudoError);
  });
});

describe("opening and sixes", () => {
  it("keeps a five in the yard and passes", () => {
    const start = createGame(FOUR);
    const step = roll(start, 5);
    assert.equal(step.state.phase, "awaiting-roll");
    assert.equal(currentSeat(step.state), "cyan");
    assert.equal(start.phase, "awaiting-roll");
    assert.equal(start.players[0]?.tokens[0]?.progress, YARD);
    assert.deepEqual(
      step.events.map((event) => event.type),
      ["rolled", "no-move", "passed"],
    );
  });

  it("brings one chosen token out on a six and rolls again", () => {
    const step = roll(createGame(FOUR), 6);
    assert.deepEqual(
      legalMoves(step.state).map((candidate) => candidate.token),
      [0, 1, 2, 3],
    );
    const played = move(step.state, 2);
    assert.equal(played.state.players[0]?.tokens[2]?.progress, 0);
    assert.equal(played.state.sixes, 1);
    assert.equal(currentSeat(played.state), "pink");
    assert.equal(played.state.phase, "awaiting-roll");
    assert.deepEqual(
      played.events.map((event) => event.type),
      ["entered", "extra-turn"],
    );
  });

  it("forfeits the third six without moving the token", () => {
    let state = createGame(["pink", "lime"]);
    state = move(roll(state, 6).state, 0).state;
    state = move(roll(state, 6).state, 0).state;
    assert.equal(state.sixes, 2);
    const before = state.players[0]?.tokens[0]?.progress;
    const step = roll(state, 6);
    assert.equal(step.state.players[0]?.tokens[0]?.progress, before);
    assert.equal(currentSeat(step.state), "lime");
    assert.equal(step.state.sixes, 0);
    assert.deepEqual(
      step.events.map((event) => event.type),
      ["rolled", "forfeited", "passed"],
    );
  });

  it("breaks the streak when the next roll is not a six", () => {
    let state = move(roll(createGame(["pink", "lime"]), 6).state, 0).state;
    state = move(roll(state, 4).state, 0).state;
    assert.equal(state.players[0]?.tokens[0]?.progress, 4);
    assert.equal(state.sixes, 0);
    assert.equal(currentSeat(state), "lime");
  });

  it("passes a six that no token can use", () => {
    const parked = withTokens(createGame(["pink", "lime"]), "pink", [56, FINISH, FINISH, FINISH], {
      phase: "awaiting-roll",
      dice: null,
      sixes: 1,
    });
    const step = roll(parked, 6);
    assert.equal(step.state.players[0]?.tokens[0]?.progress, 56);
    assert.equal(currentSeat(step.state), "lime");
    assert.equal(step.state.sixes, 0);
    assert.ok(step.events.some((event) => event.type === "no-move"));
  });
});

describe("travel, capture, and home", () => {
  it("turns into the home lane instead of lapping the start", () => {
    const state = withTokens(createGame(["pink", "lime"]), "pink", [51, YARD, YARD, YARD], {
      phase: "awaiting-move",
      dice: 1,
    });
    const step = move(state, 0);
    assert.equal(step.state.players[0]?.tokens[0]?.progress, 52);
    assert.deepEqual(locate("pink", 52), { where: "home", index: 0 });
    assert.deepEqual(locate("pink", 51), { where: "track", index: 51 });
  });

  it("needs the exact count to finish and refuses an overshoot", () => {
    const state = withTokens(createGame(["pink", "lime"]), "pink", [56, 54, YARD, YARD], {
      phase: "awaiting-move",
      dice: 2,
    });
    assert.deepEqual(
      legalMoves(state).map((candidate) => candidate.token),
      [1],
    );
    assert.throws(() => move(state, 0), (error: unknown) => error instanceof LudoError && error.code === "move");
    const finished = move(
      withTokens(state, "pink", [56, 54, YARD, YARD], { phase: "awaiting-move", dice: 1 }),
      0,
    );
    assert.equal(finished.state.players[0]?.tokens[0]?.progress, FINISH);
    assert.ok(finished.events.some((event) => event.type === "finished-token"));
    assert.equal(finished.state.phase, "awaiting-roll");
  });

  it("sends every opponent on an unsafe square back to the yard", () => {
    let state = withTokens(createGame(FOUR), "pink", [3, 3, YARD, YARD]);
    state = withTokens(state, "cyan", [41, YARD, YARD, YARD], { turn: 1, phase: "awaiting-move", dice: 1 });
    const step = move(state, 0);
    assert.equal(step.state.players[1]?.tokens[0]?.progress, 42);
    assert.equal(step.state.players[0]?.tokens[0]?.progress, YARD);
    assert.equal(step.state.players[0]?.tokens[1]?.progress, YARD);
    assert.equal(step.events.filter((event) => event.type === "captured").length, 2);
  });

  it("leaves tokens alone on a start square and on a star", () => {
    let state = withTokens(createGame(["pink", "lime"]), "pink", [0, YARD, YARD, YARD]);
    state = withTokens(state, "lime", [25, YARD, YARD, YARD], { turn: 1, phase: "awaiting-move", dice: 1 });
    const onStart = move(state, 0);
    assert.equal(onStart.state.players[0]?.tokens[0]?.progress, 0);
    assert.equal(locate("lime", 26).index, 0);

    let starred = withTokens(createGame(FOUR), "pink", [8, YARD, YARD, YARD]);
    starred = withTokens(starred, "gold", [20, YARD, YARD, YARD], { turn: 3, phase: "awaiting-move", dice: 1 });
    const onStar = move(starred, 0);
    assert.equal(onStar.state.players[0]?.tokens[0]?.progress, 8);
    assert.equal(locate("gold", 21).index, 8);
    assert.ok(onStar.events.every((event) => event.type !== "captured"));
  });

  it("does not capture a seat's own token", () => {
    const state = withTokens(createGame(["pink", "lime"]), "pink", [2, 3, YARD, YARD], {
      phase: "awaiting-move",
      dice: 1,
    });
    const step = move(state, 0);
    assert.equal(step.state.players[0]?.tokens[0]?.progress, 3);
    assert.equal(step.state.players[0]?.tokens[1]?.progress, 3);
    assert.ok(step.events.every((event) => event.type !== "captured"));
  });
});

describe("deltas", () => {
  it("rebuilds a roll, a move, and a pass from the events alone", () => {
    const start = createGame(["pink", "lime"]);
    const opened = roll(start, 6);
    const stepped = move(opened.state, 0);
    const passed = roll(start, 5);
    assert.deepEqual(applyDelta(start, opened.events), opened.state);
    assert.deepEqual(applyDelta(opened.state, stepped.events), stepped.state);
    assert.deepEqual(applyDelta(start, passed.events), passed.state);
  });
});

describe("winning and illegal actions", () => {
  it("ends the game when the fourth token reaches the center", () => {
    const state = withTokens(createGame(["cyan", "gold"]), "cyan", [FINISH, FINISH, FINISH, 56], {
      phase: "awaiting-move",
      dice: 1,
    });
    const step = move(state, 3);
    assert.equal(step.state.phase, "won");
    assert.equal(step.state.winner, "cyan");
    assert.equal(step.state.dice, null);
    assert.ok(step.events.some((event) => event.type === "won"));
    assert.throws(() => roll(step.state, 3), LudoError);
    assert.throws(() => move(step.state, 0), LudoError);
  });

  it("does not deal another roll when a six finishes the game", () => {
    const state = withTokens(createGame(["pink", "lime"]), "pink", [51, FINISH, FINISH, FINISH], {
      phase: "awaiting-move",
      dice: 6,
      sixes: 1,
    });
    const step = move(state, 0);
    assert.equal(step.state.phase, "won");
    assert.equal(step.state.winner, "pink");
    assert.ok(step.events.every((event) => event.type !== "extra-turn"));
  });

  it("rejects a roll out of turn, a bad die, and a move before the roll", () => {
    const state = createGame(FOUR);
    const pending = roll(state, 6).state;
    assert.throws(() => roll(pending, 6), LudoError);
    assert.throws(() => roll(state, 0), LudoError);
    assert.throws(() => move(state, 0), LudoError);
  });

  it("rejects a snapshot that could not be played", () => {
    const state = createGame(FOUR);
    assert.throws(() => loadState({ ...state, phase: "awaiting-move", dice: 6, sixes: 2 }), LudoError);
    assert.throws(() => loadState({ ...state, phase: "won", winner: null, dice: null }), LudoError);
    const [pink, cyan, lime, gold] = state.players;
    assert.ok(pink && cyan && lime && gold);
    assert.throws(() => loadState({ ...state, players: [pink, lime, cyan, gold] }), LudoError);
  });
});
