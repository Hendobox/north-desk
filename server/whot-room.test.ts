import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { io, type Socket } from "socket.io-client";

import type { ServerMessage } from "../src/games/whot/protocol.ts";
import { startLudoServer } from "./index.ts";
import { BOT_BEAT_MS, TURN_LIMIT_MS, manualClock } from "./room.ts";
import { WhotTable, type WhotDelivery } from "./whot-room.ts";

const zero = () => 0;

describe("whot table", () => {
  it("hides the bot hand, accepts market, and lets the bot answer", () => {
    const clock = manualClock();
    const heard: WhotDelivery[][] = [];
    const table = new WhotTable(zero, clock, (_roomId, replies) => {
      heard.push([...replies]);
    });
    const started = table.join({
      roomId: "w1",
      playerId: "ada",
      seat: "pink",
      seats: ["pink", "lime"],
      fill: "bots",
    });
    const sync = started.find((reply) => reply.playerId === "ada")?.message;
    assert.equal(sync?.type, "sync");
    if (sync?.type !== "sync" || !sync.view) return assert.fail("missing deal");
    assert.equal(sync.view.hand.length, 5);
    assert.equal(sync.view.counts.lime, 5);
    assert.equal(JSON.stringify(sync.view.hand).includes("lime"), false);

    const drawn = table.market("w1", "ada");
    assert.equal(drawn[0]?.message.type, "delta");
    const early = table.market("w1", "ada");
    assert.equal(early[0]?.message.type, "rejected");

    clock.advance(BOT_BEAT_MS);
    const reply = heard[0]?.find((item) => item.playerId === "ada")?.message;
    assert.equal(reply?.type, "delta");
    if (reply?.type !== "delta" || drawn[0]?.message.type !== "delta") return assert.fail("missing reply");
    assert.equal(reply.version, 2);
    assert.equal(reply.view.hand.length >= drawn[0].message.view.hand.length, true);
    table.stop();
  });

  it("plays the seat after 20 seconds", () => {
    const clock = manualClock();
    const heard: WhotDelivery[][] = [];
    const table = new WhotTable(zero, clock, (_roomId, replies) => {
      heard.push([...replies]);
    });
    table.join({ roomId: "w2", playerId: "ada", seat: "pink", seats: ["pink", "lime"], fill: "bots" });
    clock.advance(TURN_LIMIT_MS);
    const reply = heard[0]?.find((item) => item.playerId === "ada")?.message;
    assert.equal(reply?.type, "delta");
    if (reply?.type !== "delta") return assert.fail("missing timeout");
    assert.equal(reply.version, 1);
    assert.equal(reply.auto, true);
    assert.equal(reply.seat, "pink");
    table.stop();
  });
});

describe("whot socket", () => {
  it("deals a private hand and sends the bot's answer", async () => {
    const server = await startLudoServer({ random: zero });
    const ada = await connected(server.url);
    try {
      const started = next(ada, (message) => message.type === "sync" && message.view !== null);
      ada.emit("whot", {
        type: "join",
        roomId: "live-w",
        playerId: "ada",
        seat: "pink",
        seats: ["pink", "lime"],
        fill: "bots",
      });
      const sync = await started;
      if (sync.type !== "sync" || !sync.view) return assert.fail("missing deal");
      assert.equal(sync.view.hand.length, 5);

      const answered = next(ada, (message) => message.type === "delta" && message.version === 2);
      ada.emit("whot", { type: "market", roomId: "live-w" });
      const reply = await answered;
      if (reply.type !== "delta") return assert.fail("missing reply");
      assert.equal(reply.view.you, "pink");
      assert.equal(reply.view.counts.lime > 0, true);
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
      socket.off("whot", onMessage);
      reject(new Error("Timed out waiting for a Whot message."));
    }, 2000);
    const onMessage = (message: ServerMessage) => {
      if (!matches(message)) return;
      clearTimeout(timer);
      socket.off("whot", onMessage);
      resolve(message);
    };
    socket.on("whot", onMessage);
  });
}
