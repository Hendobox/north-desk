import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { io, type Socket } from "socket.io-client";

import { applyDelta, at } from "../src/games/chess/engine.ts";
import type { ServerMessage } from "../src/games/chess/protocol.ts";
import { ChessTable, type ChessReply } from "./chess-room.ts";
import { startLudoServer } from "./index.ts";
import { BOT_BEAT_MS, TURN_LIMIT_MS, manualClock } from "./room.ts";

const zero = () => 0;

describe("chess table", () => {
  it("answers e4 on the bot's beat and refuses a move out of turn", () => {
    const clock = manualClock();
    const heard: ChessReply[][] = [];
    const table = new ChessTable(zero, clock, (_roomId, replies) => {
      heard.push([...replies]);
    });
    const started = table.join({ roomId: "c1", playerId: "ada", color: "white", fill: "bots" });
    assert.equal(started[0]?.message.type, "sync");
    if (started[0]?.message.type !== "sync" || !started[0].message.state) return assert.fail("missing start");

    const played = table.move("c1", "ada", at("e", 2), at("e", 4));
    assert.equal(played[0]?.message.type, "delta");
    const refused = table.move("c1", "ada", at("a", 2), at("a", 3));
    assert.equal(refused[0]?.message.type, "rejected");

    clock.advance(BOT_BEAT_MS);
    const reply = heard[0]?.[0]?.message;
    assert.equal(reply?.type, "delta");
    if (reply?.type !== "delta" || played[0]?.message.type !== "delta") return assert.fail("missing reply");
    const board = applyDelta(applyDelta(started[0].message.state, played[0].message.events), reply.events);
    assert.equal(board.board[at("a", 6)]?.color, "black");
    assert.equal(board.board[at("a", 7)], null);
    table.stop();
  });

  it("plays white after 20 seconds of silence", () => {
    const clock = manualClock();
    const heard: ChessReply[][] = [];
    const table = new ChessTable(zero, clock, (_roomId, replies) => {
      heard.push([...replies]);
    });
    table.join({ roomId: "c2", playerId: "ada", color: "white", fill: "bots" });
    clock.advance(TURN_LIMIT_MS);
    const reply = heard[0]?.[0]?.message;
    assert.equal(reply?.type, "delta");
    if (reply?.type !== "delta") return assert.fail("missing timeout");
    const moved = reply.events.find((event) => event.type === "moved");
    assert.deepEqual(moved, { type: "moved", from: at("b", 1), to: at("c", 3) });
    table.stop();
  });
});

describe("chess socket", () => {
  it("sends the bot's answer on the same connection", async () => {
    const server = await startLudoServer({ random: zero });
    const ada = await connected(server.url);
    try {
      const started = next(ada, (message) => message.type === "sync" && message.state !== null);
      ada.emit("chess", { type: "join", roomId: "live-c", playerId: "ada", color: "white", fill: "bots" });
      const sync = await started;
      if (sync.type !== "sync" || !sync.state) return assert.fail("missing start");

      const answered = next(ada, (message) => message.type === "delta" && message.version === 2);
      ada.emit("chess", { type: "move", roomId: "live-c", from: at("e", 2), to: at("e", 4) });
      const reply = await answered;
      if (reply.type !== "delta") return assert.fail("missing reply");
      assert.equal(reply.version, 2);
      const moved = reply.events.find((event) => event.type === "moved");
      assert.deepEqual(moved, { type: "moved", from: at("a", 7), to: at("a", 6) });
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
      socket.off("chess", onMessage);
      reject(new Error("Timed out waiting for a chess message."));
    }, 2000);
    const onMessage = (message: ServerMessage) => {
      if (!matches(message)) return;
      clearTimeout(timer);
      socket.off("chess", onMessage);
      resolve(message);
    };
    socket.on("chess", onMessage);
  });
}
