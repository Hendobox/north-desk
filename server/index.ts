import { existsSync } from "node:fs";
import { createServer, type Server as HttpServer } from "node:http";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { assertShippingMode } from "../src/config/features.ts";

assertShippingMode();

import { Server } from "socket.io";

import type { ClientAction as ChessAction } from "../src/games/chess/protocol.ts";
import type { ClientAction as DraftAction } from "../src/games/draft/protocol.ts";
import type { ClientAction } from "../src/games/ludo/protocol.ts";
import type { ClientAction as WhotAction } from "../src/games/whot/protocol.ts";
import { ChessTable, type ChessReply } from "./chess-room.ts";
import { setCoverHooks } from "./cover.ts";
import { DraftTable, type DraftReply } from "./draft-room.ts";
import { STAKE_CHOICES, type QueueClientAction, type QueueGameId } from "../src/games/queue/protocol.ts";
import { GIFT_PC, isGiftEmoji, type TableClientAction } from "../src/games/table/protocol.ts";
import { FundsQueue } from "./queue.ts";
import { recordFinishedMatch } from "./record.ts";
import type { TableResult } from "./result.ts";
import { RoomTable, type Clock, type RoomReply } from "./room.ts";
import { botTierFor, ensureLiveSeat, isAccountId, logDisconnect, markSeatReturned, recordBotCoverMove, sendTableTransfer, supabaseWallet, userFromToken } from "./wallet.ts";
import { attachWeb } from "./web-host.ts";
import { WhotTable, type WhotDelivery } from "./whot-room.ts";

export interface LudoServer {
  url: string;
  close: () => Promise<void>;
}

export async function startLudoServer(options?: { port?: number; host?: string; webRoot?: string; random?: () => number; clock?: Clock }): Promise<LudoServer> {
  const httpServer = createServer();
  if (options?.webRoot) attachWeb(httpServer, options.webRoot);
  const io = new Server(httpServer, { cors: { origin: "*" } });
  const sockets = new Map<string, { roomId: string; playerId: string; game: "ludo" | "chess" | "whot" | "draft"; seat: string; name: string }>();
  const seated = new Map<string, string>();
  const queueSockets = new Map<string, string>();
  let queue: FundsQueue | null = null;
  const notices = new Map<string, { userId: string; notice: string; payoutPc: number; returnedPc: number }[]>();
  const note = (game: "ludo" | "chess" | "whot" | "draft", roomId: string, result: TableResult | null) => {
    if (!result) return;
    const funds = queue?.roster(roomId);
    const substitutes = new Set(substitutesFor(game, roomId));
    void recordFinishedMatch({
      gameId: game,
      roomId,
      result,
      mode: funds ? "funds" : "fun",
      stakePc: funds?.stakePc ?? 0,
      substitutes,
    }).then((settlement) => {
      if (!settlement) return;
      notices.set(
        roomId,
        settlement.lines.map((line) => ({
          userId: line.userId,
          notice: line.notice,
          payoutPc: line.payoutPc,
          returnedPc: line.returnedPc,
        })),
      );
      for (const line of settlement.lines) {
        const socketId = seated.get(seatKey(roomId, line.userId));
        if (!socketId) continue;
        io.to(socketId).emit(game, {
          type: "settled",
          roomId,
          notice: line.notice,
          payoutPc: line.payoutPc,
          returnedPc: line.returnedPc,
        });
      }
    });
  };
  const replayNotice = (
    socket: { emit: (event: string, message: object) => void },
    game: "ludo" | "chess" | "whot" | "draft",
    roomId: string,
    playerId: string,
  ) => {
    const line = notices.get(roomId)?.find((item) => item.userId === playerId);
    if (!line) return;
    socket.emit(game, { type: "settled", roomId, notice: line.notice, payoutPc: line.payoutPc, returnedPc: line.returnedPc });
  };
  const table = new RoomTable(options?.random, options?.clock, (roomId, replies) => {
    for (const reply of replies) io.to(roomId).emit("ludo", reply.message);
    note("ludo", roomId, table.result(roomId));
  });
  const chess = new ChessTable(options?.random, options?.clock, (roomId, replies) => {
    for (const reply of replies) io.to(roomId).emit("chess", reply.message);
    note("chess", roomId, chess.result(roomId));
  });
  const publishWhotWatch = (roomId: string) => {
    const message = whot.publicSync(roomId);
    if (message) io.to(`watch:${roomId}`).emit("whot", message);
  };
  const whot = new WhotTable(options?.random, options?.clock, (roomId, replies) => {
    deliverWhot(io, seated, roomId, replies);
    publishWhotWatch(roomId);
    note("whot", roomId, whot.result(roomId));
  });
  const draft = new DraftTable(options?.random, options?.clock, (roomId, replies) => {
    for (const reply of replies) io.to(roomId).emit("draft", reply.message);
    note("draft", roomId, draft.result(roomId));
  });
  const wallet = supabaseWallet() ?? {
    async placeHold() {
      throw new Error("The game server cannot hold a stake yet.");
    },
    async releaseHold() {
      return undefined;
    },
    async openMatch() {
      throw new Error("The game server cannot hold a stake yet.");
    },
    async refundMatch() {
      return undefined;
    },
  };
  const substitutesFor = (game: "ludo" | "chess" | "whot" | "draft", roomId: string) => {
    if (game === "chess") return chess.substitutes(roomId);
    if (game === "whot") return whot.substitutes(roomId);
    if (game === "draft") return draft.substitutes(roomId);
    return table.substitutes(roomId);
  };
  queue = new FundsQueue(
    wallet,
    {
      now: () => Date.now(),
      schedule(delayMs, run) {
        const timer = setTimeout(run, delayMs);
        timer.unref();
        return () => clearTimeout(timer);
      },
    },
    (playerId, message) => {
      const socketId = queueSockets.get(playerId);
      if (socketId) io.to(socketId).emit("queue", message);
    },
    {
      onAbandon(roomId, gameId) {
        dropRoom(gameId, roomId);
      },
    },
  );
  setCoverHooks({
    cover(roomId, playerId, reason) {
      const roster = queue?.roster(roomId);
      if (!roster) return;
      const seat = roster.players.find((player) => player.playerId === playerId)?.seat ?? "";
      void logDisconnect({
        userId: playerId,
        matchId: roomId,
        gameId: roster.gameId,
        seatCount: roster.playerCount,
        stakePc: roster.stakePc,
        seat,
        reason,
      });
    },
    back(roomId, playerId) {
      void markSeatReturned(playerId, roomId);
    },
    // Counts only after the bot plays a move for a human who is still away.
    // The second-disconnect warning is stored here and shown on the next stake confirmation.
    move(roomId, playerId) {
      if (!queue?.roster(roomId)) return;
      void recordBotCoverMove(playerId, roomId);
    },
  });

  const claimFunds = (roomId: string, playerId: string, fill?: string) => {
    if (!roomId.startsWith("funds-")) return null;
    if (fill === "bots") {
      return { error: "A funds table starts with people. A bot only covers a seat after someone drops." };
    }
    const roster = queue?.roster(roomId);
    if (!roster) return { error: "That funds table is closed." };
    const mine = roster.players.find((player) => player.playerId === playerId);
    if (!mine) return { error: "This funds table is for the players who queued." };
    return { seat: mine.seat, seats: roster.players.map((player) => player.seat) };
  };
  const watchStart = (roomId: string, replies: readonly { message: { type: string; state?: unknown; view?: unknown } }[]) => {
    if (!roomId.startsWith("funds-")) return;
    if (replies.some((reply) => reply.message.type === "sync" && (reply.message.state || reply.message.view))) {
      queue?.markStarted(roomId);
    }
  };
  const dropRoom = (gameId: QueueGameId, roomId: string) => {
    if (gameId === "chess") chess.drop(roomId);
    else if (gameId === "whot") whot.drop(roomId);
    else if (gameId === "draft") draft.drop(roomId);
    else table.drop(roomId);
  };

  io.on("connection", (socket) => {
    let queuedUser: string | null = null;
    socket.on("queue", (payload: QueueClientAction) => {
      void (async () => {
        if (!payload || typeof payload !== "object") {
          socket.emit("queue", { type: "rejected", message: "That request is incomplete." });
          return;
        }
        if (payload.type === "cancel") {
          if (queuedUser) await queue?.cancel(queuedUser);
          return;
        }
        if (payload.type !== "join" || typeof payload.accessToken !== "string") {
          socket.emit("queue", { type: "rejected", message: "Sign in before you play for funds." });
          return;
        }
        const user = await userFromToken(payload.accessToken);
        if (!user) {
          socket.emit("queue", { type: "rejected", message: "Sign in before you play for funds." });
          return;
        }
        if (queuedUser && queuedUser !== user.id) await queue?.leave(queuedUser);
        queuedUser = user.id;
        queueSockets.set(user.id, socket.id);
        const name = payload.displayName?.trim() || user.name;
        await queue?.join({
          playerId: user.id,
          name,
          gameId: payload.gameId,
          playerCount: payload.playerCount,
          stakePc: payload.stakePc,
        });
      })();
    });
    socket.on("ludo", async (payload: ClientAction) => {
      if (!payload || typeof payload !== "object" || typeof payload.roomId !== "string") {
        socket.emit("ludo", { type: "rejected", roomId: "", message: "That request is incomplete." });
        return;
      }
      if (payload.type === "watch") {
        const replies = table.watch(payload.roomId);
        if (replies.every((reply) => reply.message.type !== "rejected")) await socket.join(payload.roomId);
        deliver(io, socket, payload.roomId, "ludo", replies);
        return;
      }
      const actor = sockets.get(socket.id);
      let replies: RoomReply[];
      if (payload.type === "join") {
        if (typeof payload.playerId !== "string") {
          socket.emit("ludo", { type: "rejected", roomId: payload.roomId, message: "A room and a player are required." });
          return;
        }
        const funds = claimFunds(payload.roomId, payload.playerId, payload.fill);
        if (funds && "error" in funds) {
          socket.emit("ludo", { type: "rejected", roomId: payload.roomId, message: funds.error });
          return;
        }
        const botTier = await botTierFor(payload.playerId);
        replies = table.join(
          funds
            ? { ...payload, botTier, seat: funds.seat as typeof payload.seat, seats: funds.seats as typeof payload.seats, fill: undefined }
            : { ...payload, botTier },
        );
        const accepted = replies.every((reply) => reply.message.type !== "rejected");
        if (accepted) {
          await socket.join(payload.roomId);
          sockets.set(socket.id, { roomId: payload.roomId, playerId: payload.playerId, game: "ludo", seat: String(funds ? funds.seat : payload.seat), name: "Player" });
          seated.set(seatKey(payload.roomId, payload.playerId), socket.id);
          replayNotice(socket, "ludo", payload.roomId, payload.playerId);
        }
      } else if (!actor || actor.roomId !== payload.roomId || actor.game !== "ludo") {
        replies = [{ audience: "actor", message: { type: "rejected", roomId: payload.roomId, message: "Join the table first." } }];
      } else if (payload.type === "roll") {
        replies = table.roll(payload.roomId, actor.playerId);
      } else if (payload.type === "move") {
        replies = table.move(payload.roomId, actor.playerId, payload.token);
      } else {
        replies = table.sync(payload.roomId, actor.playerId);
      }
      deliver(io, socket, payload.roomId, "ludo", replies);
      watchStart(payload.roomId, replies);
      note("ludo", payload.roomId, table.result(payload.roomId));
    });

    socket.on("chess", async (payload: ChessAction) => {
      if (!payload || typeof payload !== "object" || typeof payload.roomId !== "string") {
        socket.emit("chess", { type: "rejected", roomId: "", message: "That request is incomplete." });
        return;
      }
      if (payload.type === "watch") {
        const replies = chess.watch(payload.roomId);
        if (replies.every((reply) => reply.message.type !== "rejected")) await socket.join(payload.roomId);
        deliver(io, socket, payload.roomId, "chess", replies);
        return;
      }
      const actor = sockets.get(socket.id);
      let replies: ChessReply[];
      if (payload.type === "join") {
        if (typeof payload.playerId !== "string" || (payload.color !== "white" && payload.color !== "black")) {
          socket.emit("chess", { type: "rejected", roomId: payload.roomId, message: "A room and a colour are required." });
          return;
        }
        const funds = claimFunds(payload.roomId, payload.playerId, payload.fill);
        if (funds && "error" in funds) {
          socket.emit("chess", { type: "rejected", roomId: payload.roomId, message: funds.error });
          return;
        }
        const botTier = await botTierFor(payload.playerId);
        replies = chess.join(
          funds ? { ...payload, botTier, color: funds.seat as typeof payload.color, fill: undefined } : { ...payload, botTier },
        );
        const accepted = replies.every((reply) => reply.message.type !== "rejected");
        if (accepted) {
          await socket.join(payload.roomId);
          sockets.set(socket.id, { roomId: payload.roomId, playerId: payload.playerId, game: "chess", seat: String(funds ? funds.seat : payload.color), name: "Player" });
          seated.set(seatKey(payload.roomId, payload.playerId), socket.id);
          replayNotice(socket, "chess", payload.roomId, payload.playerId);
        }
      } else if (!actor || actor.roomId !== payload.roomId || actor.game !== "chess") {
        replies = [{ audience: "actor", message: { type: "rejected", roomId: payload.roomId, message: "Join the table first." } }];
      } else if (payload.type === "move") {
        replies = chess.move(payload.roomId, actor.playerId, payload.from, payload.to, payload.promotion);
      } else {
        replies = chess.sync(payload.roomId, actor.playerId);
      }
      deliver(io, socket, payload.roomId, "chess", replies);
      watchStart(payload.roomId, replies);
      note("chess", payload.roomId, chess.result(payload.roomId));
    });

    socket.on("whot", async (payload: WhotAction) => {
      if (!payload || typeof payload !== "object" || typeof payload.roomId !== "string") {
        socket.emit("whot", { type: "rejected", roomId: "", message: "That request is incomplete." });
        return;
      }
      if (payload.type === "watch") {
        const replies = whot.watch(payload.roomId);
        if (replies.every((reply) => reply.message.type !== "rejected")) await socket.join(`watch:${payload.roomId}`);
        for (const reply of replies) socket.emit("whot", reply.message);
        return;
      }
      const actor = sockets.get(socket.id);
      let replies: WhotDelivery[];
      if (payload.type === "join") {
        if (typeof payload.playerId !== "string" || typeof payload.seat !== "string") {
          socket.emit("whot", { type: "rejected", roomId: payload.roomId, message: "A room and a seat are required." });
          return;
        }
        const funds = claimFunds(payload.roomId, payload.playerId, payload.fill);
        if (funds && "error" in funds) {
          socket.emit("whot", { type: "rejected", roomId: payload.roomId, message: funds.error });
          return;
        }
        const botTier = await botTierFor(payload.playerId);
        replies = whot.join(
          funds
            ? { ...payload, botTier, seat: funds.seat as typeof payload.seat, seats: funds.seats as typeof payload.seats, fill: undefined }
            : { ...payload, botTier },
        );
        const accepted = replies.every((reply) => reply.message.type !== "rejected");
        if (accepted) {
          await socket.join(payload.roomId);
          sockets.set(socket.id, { roomId: payload.roomId, playerId: payload.playerId, game: "whot", seat: String(funds ? funds.seat : payload.seat), name: "Player" });
          seated.set(seatKey(payload.roomId, payload.playerId), socket.id);
          replayNotice(socket, "whot", payload.roomId, payload.playerId);
        }
      } else if (!actor || actor.roomId !== payload.roomId || actor.game !== "whot") {
        socket.emit("whot", { type: "rejected", roomId: payload.roomId, message: "Join the table first." });
        return;
      } else if (payload.type === "play") {
        replies = whot.play(payload.roomId, actor.playerId, payload.card, payload.call);
      } else if (payload.type === "market") {
        replies = whot.market(payload.roomId, actor.playerId);
      } else {
        replies = whot.sync(payload.roomId, actor.playerId);
      }
      deliverWhot(io, seated, payload.roomId, replies, socket);
      publishWhotWatch(payload.roomId);
      watchStart(payload.roomId, replies);
      note("whot", payload.roomId, whot.result(payload.roomId));
    });

    socket.on("draft", async (payload: DraftAction) => {
      if (!payload || typeof payload !== "object" || typeof payload.roomId !== "string") {
        socket.emit("draft", { type: "rejected", roomId: "", message: "That request is incomplete." });
        return;
      }
      if (payload.type === "watch") {
        const replies = draft.watch(payload.roomId);
        if (replies.every((reply) => reply.message.type !== "rejected")) await socket.join(payload.roomId);
        deliver(io, socket, payload.roomId, "draft", replies);
        return;
      }
      const actor = sockets.get(socket.id);
      let replies: DraftReply[];
      if (payload.type === "join") {
        if (typeof payload.playerId !== "string" || (payload.color !== "white" && payload.color !== "black")) {
          socket.emit("draft", { type: "rejected", roomId: payload.roomId, message: "A room and a colour are required." });
          return;
        }
        const funds = claimFunds(payload.roomId, payload.playerId, payload.fill);
        if (funds && "error" in funds) {
          socket.emit("draft", { type: "rejected", roomId: payload.roomId, message: funds.error });
          return;
        }
        const botTier = await botTierFor(payload.playerId);
        replies = draft.join(
          funds ? { ...payload, botTier, color: funds.seat as typeof payload.color, fill: undefined } : { ...payload, botTier },
        );
        const accepted = replies.every((reply) => reply.message.type !== "rejected");
        if (accepted) {
          await socket.join(payload.roomId);
          sockets.set(socket.id, { roomId: payload.roomId, playerId: payload.playerId, game: "draft", seat: String(funds ? funds.seat : payload.color), name: "Player" });
          seated.set(seatKey(payload.roomId, payload.playerId), socket.id);
          replayNotice(socket, "draft", payload.roomId, payload.playerId);
        }
      } else if (!actor || actor.roomId !== payload.roomId || actor.game !== "draft") {
        replies = [{ audience: "actor", message: { type: "rejected", roomId: payload.roomId, message: "Join the table first." } }];
      } else if (payload.type === "move") {
        replies = draft.move(payload.roomId, actor.playerId, payload.from, payload.path);
      } else {
        replies = draft.sync(payload.roomId, actor.playerId);
      }
      deliver(io, socket, payload.roomId, "draft", replies);
      watchStart(payload.roomId, replies);
      note("draft", payload.roomId, draft.result(payload.roomId));
    });

    const roster = (roomId: string) => {
      const players: { userId: string; name: string; seat: string }[] = [];
      for (const info of sockets.values()) {
        if (info.roomId !== roomId || !isAccountId(info.playerId)) continue;
        players.push({ userId: info.playerId, name: info.name, seat: info.seat });
      }
      return players;
    };
    socket.on("table", (payload: TableClientAction) => {
      void (async () => {
        const mine = sockets.get(socket.id);
        const roomId = payload && typeof payload === "object" && typeof payload.roomId === "string" ? payload.roomId : "";
        if (!mine || mine.roomId !== roomId || !payload || typeof payload !== "object") {
          socket.emit("table", { type: "rejected", roomId, message: "Join the table first." });
          return;
        }
        if (payload.type === "announce") {
          mine.name = payload.name.trim().slice(0, 40) || "Player";
          await ensureLiveSeat({ matchId: mine.roomId, gameId: mine.game, userId: mine.playerId, seat: 0, color: mine.seat });
          io.to(mine.roomId).emit("table", { type: "seated", roomId: mine.roomId, players: roster(mine.roomId) });
          return;
        }
        if (!isAccountId(mine.playerId)) {
          socket.emit("table", { type: "rejected", roomId, message: "Sign in before you send coins." });
          return;
        }
        if (payload.type === "gift" && !isGiftEmoji(payload.emoji)) {
          socket.emit("table", { type: "rejected", roomId, message: "That reaction is not a gift." });
          return;
        }
        if (payload.type === "tip" && !(STAKE_CHOICES as readonly number[]).includes(payload.amountPc)) {
          socket.emit("table", { type: "rejected", roomId, message: "Choose one of the ten stake tiers." });
          return;
        }
        const moved = await sendTableTransfer({
          matchId: mine.roomId,
          fromUserId: mine.playerId,
          toUserId: payload.toUserId,
          amountPc: payload.type === "gift" ? GIFT_PC : payload.amountPc,
          emoji: payload.type === "gift" ? payload.emoji : null,
        });
        if ("error" in moved) {
          socket.emit("table", { type: "rejected", roomId, message: moved.error });
          return;
        }
        io.to(mine.roomId).emit("table", {
          type: "moved",
          roomId,
          kind: moved.kind,
          emoji: moved.emoji,
          amountPc: moved.amountPc,
          fromUserId: mine.playerId,
          toUserId: payload.toUserId,
          fromName: moved.fromName,
          toName: moved.toName,
        });
      })();
    });

    socket.on("disconnect", () => {
      if (queuedUser && queueSockets.get(queuedUser) === socket.id) {
        queueSockets.delete(queuedUser);
        void queue?.leave(queuedUser);
      }
      const mine = sockets.get(socket.id);
      sockets.delete(socket.id);
      if (!mine) return;
      const key = seatKey(mine.roomId, mine.playerId);
      if (seated.get(key) !== socket.id) return;
      seated.delete(key);
      if (mine.game === "chess") chess.away(mine.roomId, mine.playerId);
      else if (mine.game === "whot") whot.away(mine.roomId, mine.playerId);
      else if (mine.game === "draft") draft.away(mine.roomId, mine.playerId);
      else table.away(mine.roomId, mine.playerId);
    });
  });

  await listen(httpServer, options?.port ?? 0, options?.host ?? "127.0.0.1");
  const address = httpServer.address();
  const port = typeof address === "object" && address ? address.port : 0;
  return {
    url: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise((resolve, reject) => {
        setCoverHooks(null);
        table.stop();
        chess.stop();
        whot.stop();
        draft.stop();
        void queue?.stop();
        io.close();
        httpServer.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}

function seatKey(roomId: string, playerId: string): string {
  return `${roomId}\n${playerId}`;
}

function deliverWhot(
  io: Server,
  seated: Map<string, string>,
  roomId: string,
  replies: readonly WhotDelivery[],
  fallback?: { emit: (event: string, message: object) => void },
) {
  for (const reply of replies) {
    const socketId = seated.get(seatKey(roomId, reply.playerId));
    if (socketId) io.to(socketId).emit("whot", reply.message);
    else if (fallback && reply.message.type === "rejected") fallback.emit("whot", reply.message);
  }
}

function deliver(
  io: Server,
  socket: { emit: (event: string, message: object) => void },
  roomId: string,
  event: "ludo" | "chess" | "draft",
  replies: readonly { audience: "room" | "actor"; message: object }[],
) {
  for (const reply of replies) {
    if (reply.audience === "room") io.to(roomId).emit(event, reply.message);
    else socket.emit(event, reply.message);
  }
}

function listen(server: HttpServer, port: number, host: string): Promise<void> {
  return new Promise((resolve) => {
    server.listen(port, host, () => resolve());
  });
}

const launchedDirectly = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (launchedDirectly) {
  const port = Number(process.env.PORT ?? process.env.LUDO_PORT ?? 4010);
  const host = process.env.LUDO_HOST ?? (process.env.PORT ? "0.0.0.0" : "127.0.0.1");
  const webRoot = path.join(process.cwd(), "dist");
  startLudoServer({ port, host, webRoot: existsSync(path.join(webRoot, "index.html")) ? webRoot : undefined }).then((server) => {
    console.log(`Ludo, chess, Whot, and Draft rooms listening on ${server.url}`);
    if (host !== "127.0.0.1") console.log(`Phone tables use ${host}:${port}`);
  });
}
