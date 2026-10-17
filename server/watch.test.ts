import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { io, type Socket } from "socket.io-client";

import { at } from "../src/games/chess/engine.ts";
import type { ServerMessage } from "../src/games/chess/protocol.ts";
import { startLudoServer } from "./index.ts";
import { manualClock } from "./room.ts";

function once(socket: Socket, pred: (message: ServerMessage) => boolean): Promise<ServerMessage> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off("chess", on);
      reject(new Error("The table did not answer."));
    }, 4000);
    timer.unref();
    function on(message: ServerMessage) {
      if (!pred(message)) return;
      clearTimeout(timer);
      socket.off("chess", on);
      resolve(message);
    }
    socket.on("chess", on);
  });
}

describe("spectator watch", () => {
  it("shows the board and the next move, and cannot play", async () => {
    const clock = manualClock();
    const server = await startLudoServer({ port: 0, clock });
    const white = io(server.url, { transports: ["websocket"] });
    const black = io(server.url, { transports: ["websocket"] });
    const watcher = io(server.url, { transports: ["websocket"] });
    try {
      await Promise.all([connected(white), connected(black), connected(watcher)]);
      const roomId = "watch-chess";
      const started = Promise.all([
        once(white, (message) => message.type === "sync" && message.state !== null),
        once(black, (message) => message.type === "sync" && message.state !== null),
      ]);
      white.emit("chess", { type: "join", roomId, playerId: "white-player", color: "white" });
      black.emit("chess", { type: "join", roomId, playerId: "black-player", color: "black" });
      await started;

      const openingPromise = once(watcher, (message) => message.type === "sync" && message.state !== null);
      watcher.emit("chess", { type: "watch", roomId });
      const opening = await openingPromise;
      if (opening.type !== "sync" || !opening.state) assert.fail("The spectator did not receive the board.");
      assert.equal(opening.state.board[at("e", 2)]?.kind, "pawn");
      assert.equal(opening.turnEndsAt === null, false);

      const seen = once(watcher, (message) => message.type === "delta");
      white.emit("chess", { type: "move", roomId, from: at("e", 2), to: at("e", 4) });
      const moved = await seen;
      if (moved.type !== "delta") assert.fail("The spectator did not see the move.");
      assert.equal(moved.events.some((event) => event.type === "moved" && event.to === at("e", 4)), true);

      const refusedPromise = once(watcher, (message) => message.type === "rejected");
      watcher.emit("chess", { type: "move", roomId, from: at("e", 7), to: at("e", 5) });
      const refused = await refusedPromise;
      if (refused.type !== "rejected") assert.fail("A spectator move was accepted.");
      assert.match(refused.message, /Join the table first/);
    } finally {
      white.close();
      black.close();
      watcher.close();
      clock.advance(0);
      await server.close();
    }
  });
});

function connected(socket: Socket): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("The room did not connect.")), 4000);
    timer.unref();
    socket.on("connect", () => {
      clearTimeout(timer);
      resolve();
    });
  });
}
