import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { io, type Socket } from "socket.io-client";

import { at } from "../src/games/draft/engine.ts";
import type { ServerMessage } from "../src/games/draft/protocol.ts";
import { DraftTable, type DraftReply } from "./draft-room.ts";
import { startLudoServer } from "./index.ts";
import { BOT_BEAT_MS, TURN_LIMIT_MS, manualClock } from "./room.ts";

const zero = () => 0;

describe("draft table", () => {
  it("answers the opening step on the bot's beat and refuses a move out of turn", () => {
    const clock = manualClock();
    const heard: DraftReply[][] = [];
    const table = new DraftTable(zero, clock, (_roomId, replies) => {
      heard.push([...replies]);
    });
    const started = table.join({ roomId: "d1", playerId: "ada", color: "white", fill: "bots" });
    assert.equal(started[0]?.message.type, "sync");
    if (started[0]?.message.type !== "sync" || !started[0].message.state) return assert.fail("missing start");
    assert.equal(started[0].message.state.board.filter((piece) => piece).length, 40);

    const played = table.move("d1", "ada", at(0, 3), [at(1, 4)]);
    assert.equal(played[0]?.message.type, "delta");
    const refused = table.move("d1", "ada", at(2, 3), [at(3, 4)]);
    assert.equal(refused[0]?.message.type, "rejected");

    clock.advance(BOT_BEAT_MS);
    const reply = heard[0]?.[0]?.message;
    assert.equal(reply?.type, "delta");
    if (reply?.type !== "delta") return assert.fail("missing reply");
    const acted = reply.events.find((event) => event.type === "moved");
    assert.deepEqual(acted, { type: "moved", from: at(1, 6), path: [at(2, 5)] });
    table.stop();
  });

  it("plays white after 20 seconds of silence", () => {
    const clock = manualClock();
    const heard: DraftReply[][] = [];
    const table = new DraftTable(zero, clock, (_roomId, replies) => {
      heard.push([...replies]);
    });
    table.join({ roomId: "d2", playerId: "ada", color: "white", fill: "bots" });
    clock.advance(TURN_LIMIT_MS);
    const reply = heard[0]?.[0]?.message;
    assert.equal(reply?.type, "delta");
    if (reply?.type !== "delta") return assert.fail("missing timeout");
    assert.equal(reply.auto, true);
    const acted = reply.events.find((event) => event.type === "moved");
    assert.deepEqual(acted, { type: "moved", from: at(0, 3), path: [at(1, 4)] });
    table.stop();
  });
});

describe("draft socket", () => {
  it("sends the bot's answer on the same connection", async () => {
    const server = await startLudoServer({ random: zero });
    const ada = await connected(server.url);
    try {
      const started = next(ada, (message) => message.type === "sync" && message.state !== null);
      ada.emit("draft", { type: "join", roomId: "live-d", playerId: "ada", color: "white", fill: "bots" });
      await started;

      const answered = next(ada, (message) => message.type === "delta" && message.version === 2);
      ada.emit("draft", { type: "move", roomId: "live-d", from: at(0, 3), path: [at(1, 4)] });
      const reply = await answered;
      if (reply.type !== "delta") return assert.fail("missing reply");
      const acted = reply.events.find((event) => event.type === "moved");
      assert.deepEqual(acted, { type: "moved", from: at(1, 6), path: [at(2, 5)] });
    } finally {
      ada.close();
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
      socket.off("draft", onMessage);
      reject(new Error("Timed out waiting for a Draft message."));
    }, 2000);
    const onMessage = (message: ServerMessage) => {
      if (!matches(message)) return;
      clearTimeout(timer);
      socket.off("draft", onMessage);
      resolve(message);
    };
    socket.on("draft", onMessage);
  });
}
