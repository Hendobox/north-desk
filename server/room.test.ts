import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { io, type Socket } from "socket.io-client";

import { applyDelta, currentSeat, type LudoState } from "../src/games/ludo/engine.ts";
import type { ServerMessage } from "../src/games/ludo/protocol.ts";
import { startLudoServer } from "./index.ts";
import { BOT_BEAT_MS, LUDO_BEAT_MS, RoomTable, TURN_LIMIT_MS, manualClock, type RoomReply } from "./room.ts";

const SIX = () => 0.999;
const ONE = () => 0;

describe("room table", () => {
  it("waits until the opposite seat arrives, then deals pink the first turn", () => {
    const table = new RoomTable(ONE, manualClock());
    const first = table.join({ roomId: "c-1", playerId: "ada", seat: "pink", seats: ["pink", "lime"] });
    assert.equal(first[0]?.audience, "room");
    assert.equal(first[0]?.message.type, "sync");
    if (first[0]?.message.type !== "sync") return;
    assert.equal(first[0].message.state, null);
    assert.deepEqual(first[0].message.seated, ["pink"]);

    const early = table.roll("c-1", "ada");
    assert.equal(early[0]?.message.type, "rejected");

    const second = table.join({ roomId: "c-1", playerId: "tobi", seat: "lime" });
    assert.equal(second[0]?.message.type, "sync");
    if (second[0]?.message.type !== "sync") return;
    assert.equal(currentSeat(second[0].message.state as LudoState), "pink");
  });

  it("refuses a taken colour, a neighbour pair, and a roll out of turn", () => {
    const table = new RoomTable(SIX, manualClock());
    assert.equal(table.join({ roomId: "c-2", playerId: "ada", seat: "pink", seats: ["pink", "cyan"] })[0]?.message.type, "rejected");
    table.join({ roomId: "c-2", playerId: "ada", seat: "pink", seats: ["pink", "lime"] });
    table.join({ roomId: "c-2", playerId: "tobi", seat: "lime" });
    assert.equal(table.join({ roomId: "c-2", playerId: "zuri", seat: "lime" })[0]?.message.type, "rejected");
    assert.equal(table.join({ roomId: "c-2", playerId: "ada", seat: "gold" })[0]?.message.type, "rejected");
    assert.equal(table.roll("c-2", "tobi")[0]?.message.type, "rejected");
  });

  it("broadcasts only the change, and a later sync restores that same board", () => {
    const table = new RoomTable(SIX, manualClock());
    table.join({ roomId: "c-3", playerId: "ada", seat: "pink", seats: ["pink", "lime"] });
    const opened = table.join({ roomId: "c-3", playerId: "tobi", seat: "lime" });
    if (opened[0]?.message.type !== "sync" || !opened[0].message.state) return assert.fail("game did not start");
    let state = opened[0].message.state;

    const rolled = table.roll("c-3", "ada");
    assert.equal(rolled[0]?.audience, "room");
    if (rolled[0]?.message.type !== "delta") return assert.fail("expected a delta");
    assert.equal(rolled[0].message.version, 1);
    assert.equal(rolled[0].message.events[0]?.type, "rolled");
    state = applyDelta(state, rolled[0].message.events);

    const played = table.move("c-3", "ada", 0);
    if (played[0]?.message.type !== "delta") return assert.fail("expected a delta");
    assert.equal(played[0].message.version, 2);
    state = applyDelta(state, played[0].message.events);
    assert.equal(state.players[0]?.tokens[0]?.progress, 0);

    const restored = table.sync("c-3", "ada");
    if (restored[0]?.message.type !== "sync") return assert.fail("expected a sync");
    assert.equal(restored[0].message.version, 2);
    assert.deepEqual(restored[0].message.state, state);

    const refused = table.move("c-3", "ada", 9);
    assert.equal(refused[0]?.message.type, "rejected");
    const after = table.sync("c-3", "tobi");
    if (after[0]?.message.type !== "sync") return assert.fail("expected a sync");
    assert.equal(after[0].message.version, 2);
  });
});

describe("turn timer", () => {
  it("plays the seat after 20 seconds and leaves the other seat on its own clock", () => {
    const clock = manualClock();
    const heard: RoomReply[] = [];
    const table = new RoomTable(ONE, clock, (_roomId, replies) => heard.push(...replies));
    table.join({ roomId: "t-1", playerId: "ada", seat: "pink", seats: ["pink", "lime"] });
    table.join({ roomId: "t-1", playerId: "tobi", seat: "lime" });
    clock.advance(TURN_LIMIT_MS - 1);
    assert.equal(heard.length, 0);
    clock.advance(1);
    assert.equal(heard[0]?.message.type, "delta");
    if (heard[0]?.message.type !== "delta") return;
    assert.equal(heard[0].message.auto, true);
    assert.equal(heard[0].message.events.some((event) => event.type === "no-move"), true);
    clock.advance(BOT_BEAT_MS);
    assert.equal(heard.length, 1);
    clock.advance(TURN_LIMIT_MS - BOT_BEAT_MS);
    assert.equal(heard.length, 2);
    table.stop();
  });

  it("cancels the bot when the player rolls in time", () => {
    const clock = manualClock();
    const heard: RoomReply[] = [];
    const table = new RoomTable(ONE, clock, (_roomId, replies) => heard.push(...replies));
    table.join({ roomId: "t-2", playerId: "ada", seat: "pink", seats: ["pink", "lime"] });
    table.join({ roomId: "t-2", playerId: "tobi", seat: "lime" });
    clock.advance(TURN_LIMIT_MS - 1);
    const rolled = table.roll("t-2", "ada");
    assert.equal(rolled[0]?.message.type, "delta");
    if (rolled[0]?.message.type === "delta") assert.equal(rolled[0].message.auto, false);
    clock.advance(1);
    assert.equal(heard.length, 0);
    table.stop();
  });

  it("covers a disconnected seat on the next beat, and hands the turn back when they sit down", () => {
    const clock = manualClock();
    const heard: RoomReply[] = [];
    const table = new RoomTable(ONE, clock, (_roomId, replies) => heard.push(...replies));
    table.join({ roomId: "t-3", playerId: "ada", seat: "pink", seats: ["pink", "lime"] });
    table.join({ roomId: "t-3", playerId: "tobi", seat: "lime" });
    clock.advance(1_000);
    table.away("t-3", "ada");
    clock.advance(LUDO_BEAT_MS - 1);
    assert.equal(heard.length, 0);
    clock.advance(1);
    assert.equal(heard.length, 1);

    const quiet = manualClock();
    const later: RoomReply[] = [];
    const returning = new RoomTable(ONE, quiet, (_roomId, replies) => later.push(...replies));
    returning.join({ roomId: "t-4", playerId: "ada", seat: "pink", seats: ["pink", "lime"] });
    returning.join({ roomId: "t-4", playerId: "tobi", seat: "lime" });
    quiet.advance(1_000);
    returning.away("t-4", "ada");
    returning.join({ roomId: "t-4", playerId: "ada", seat: "pink" });
    quiet.advance(BOT_BEAT_MS);
    assert.equal(later.length, 0);
    quiet.advance(TURN_LIMIT_MS);
    assert.equal(later.length, 1);
    returning.stop();
    table.stop();
  });

  it("chooses a token after a six goes unanswered", () => {
    const samples = [0.999];
    let cursor = 0;
    const clock = manualClock();
    const heard: RoomReply[] = [];
    const table = new RoomTable(
      () => samples[cursor++] ?? 0,
      clock,
      (_roomId, replies) => heard.push(...replies),
    );
    table.join({ roomId: "t-5", playerId: "ada", seat: "pink", seats: ["pink", "lime"] });
    table.join({ roomId: "t-5", playerId: "tobi", seat: "lime" });
    const rolled = table.roll("t-5", "ada");
    assert.equal(rolled[0]?.message.type, "delta");
    clock.advance(TURN_LIMIT_MS);
    assert.equal(heard[0]?.message.type, "delta");
    if (heard[0]?.message.type !== "delta") return;
    assert.equal(heard[0].message.auto, true);
    assert.deepEqual(
      heard[0].message.events.find((event) => event.type === "entered"),
      { type: "entered", seat: "pink", token: 0 },
    );
    table.stop();
  });

  it("starts a one-player table by seating bots, who play on their own turn", () => {
    const clock = manualClock();
    const heard: RoomReply[] = [];
    const table = new RoomTable(ONE, clock, (_roomId, replies) => heard.push(...replies));
    const opened = table.join({
      roomId: "b-1",
      playerId: "ada",
      seat: "pink",
      seats: ["pink", "lime"],
      fill: "bots",
    });
    assert.equal(opened[0]?.message.type, "sync");
    if (opened[0]?.message.type !== "sync" || !opened[0].message.state) return assert.fail("bots did not fill the table");
    assert.deepEqual(opened[0].message.seated, ["pink", "lime"]);
    assert.equal(currentSeat(opened[0].message.state), "pink");
    table.roll("b-1", "ada");
    clock.advance(LUDO_BEAT_MS);
    assert.equal(heard.length, 1);
    assert.equal(heard[0]?.message.type, "delta");
    if (heard[0]?.message.type === "delta") assert.equal(heard[0].message.auto, true);
    table.stop();
  });
});

describe("socket room", () => {
  it("sends the same board again after a player drops and rejoins", async () => {
    const server = await startLudoServer({ random: SIX });
    const ada = await connected(server.url);
    const tobi = await connected(server.url);
    try {
      const waiting = next(ada, (message) => message.type === "sync" && message.state === null);
      ada.emit("ludo", { type: "join", roomId: "live-1", playerId: "ada", seat: "pink", seats: ["pink", "lime"] });
      await waiting;

      const started = Promise.all([
        next(ada, (message) => message.type === "sync" && message.state !== null),
        next(tobi, (message) => message.type === "sync" && message.state !== null),
      ]);
      tobi.emit("ludo", { type: "join", roomId: "live-1", playerId: "tobi", seat: "lime" });
      const [adaView, tobiView] = await started;
      if (adaView.type !== "sync" || !adaView.state || tobiView.type !== "sync") return assert.fail("missing start");

      const rolled = next(tobi, (message) => message.type === "delta");
      ada.emit("ludo", { type: "roll", roomId: "live-1" });
      const rollDelta = await rolled;
      if (rollDelta.type !== "delta") return assert.fail("missing roll");
      let state: LudoState = applyDelta(adaView.state, rollDelta.events);

      const moved = next(tobi, (message) => message.type === "delta" && message.version === 2);
      ada.emit("ludo", { type: "move", roomId: "live-1", token: 0 });
      const moveDelta = await moved;
      if (moveDelta.type !== "delta") return assert.fail("missing move");
      state = applyDelta(state, moveDelta.events);

      tobi.disconnect();
      const again = await connected(server.url);
      const restored = next(again, (message) => message.type === "sync" && message.version === 2);
      again.emit("ludo", { type: "join", roomId: "live-1", playerId: "tobi", seat: "lime" });
      const sync = await restored;
      if (sync.type !== "sync") return assert.fail("missing restore");
      assert.deepEqual(sync.state, state);
      again.close();
    } finally {
      ada.close();
      tobi.close();
      await server.close();
    }
  });
});

function connected(url: string): Promise<Socket> {
  const socket = io(url, { transports: ["websocket"], forceNew: true });
  return new Promise((resolve, reject) => {
    socket.once("connect", () => resolve(socket));
    socket.once("connect_error", reject);
  });
}

function next(socket: Socket, matches: (message: ServerMessage) => boolean): Promise<ServerMessage> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off("ludo", onMessage);
      reject(new Error("Timed out waiting for a room message."));
    }, 2000);
    const onMessage = (message: ServerMessage) => {
      if (!matches(message)) return;
      clearTimeout(timer);
      socket.off("ludo", onMessage);
      resolve(message);
    };
    socket.on("ludo", onMessage);
  });
}
