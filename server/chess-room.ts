import {
  ChessError,
  createGame,
  move,
  type ChessEvent,
  type ChessState,
  type Color,
  type Promotion,
} from "../src/games/chess/engine.ts";
import type { ServerMessage } from "../src/games/chess/protocol.ts";
import { chooseMove } from "./chess-bot.ts";
import { asBotTier, drawSkill, type BotTier } from "./bot.ts";
import { noteCoverMove, releaseCover, takeOver } from "./cover.ts";
import { BOT_BEAT_MS, TURN_LIMIT_MS, type Clock } from "./room.ts";
import type { TableResult } from "./result.ts";

export interface ChessJoin {
  roomId: string;
  playerId: string;
  color: Color;
  botTier?: BotTier;
  fill?: "bots";
}

export interface ChessReply {
  audience: "room" | "actor";
  message: ServerMessage;
}

interface Claim {
  playerId: string;
  color: Color;
  tier: BotTier;
}

interface Room {
  id: string;
  claims: Claim[];
  state: ChessState | null;
  version: number;
  auto: Set<string>;
  turnEndsAt: number | null;
}

const COLORS: readonly Color[] = ["white", "black"];

/**
 * In-memory chess tables on the same process as Ludo.
 * A seat has 20 seconds to move. After a timeout, or a disconnect, the bot
 * plays that colour until the player sits back down.
 */
export class ChessTable {
  private readonly rooms = new Map<string, Room>();
  private readonly timers = new Map<string, () => void>();
  private readonly random: () => number;
  private readonly clock: Clock;
  private readonly onBot?: (roomId: string, replies: readonly ChessReply[]) => void;
  private stopped = false;

  constructor(random: () => number = Math.random, clock: Clock = realClock(), onBot?: (roomId: string, replies: readonly ChessReply[]) => void) {
    this.random = random;
    this.clock = clock;
    this.onBot = onBot;
  }

  join(request: ChessJoin): ChessReply[] {
    const roomId = request.roomId.trim();
    const playerId = request.playerId.trim();
    if (!roomId || !playerId) return [reject(request.roomId, "A room and a player are required.")];
    if (request.color !== "white" && request.color !== "black") return [reject(roomId, "Sit on white or black.")];

    let room = this.rooms.get(roomId);
    if (!room) {
      room = { id: roomId, claims: [], state: null, version: 0, auto: new Set(), turnEndsAt: null };
      this.rooms.set(roomId, room);
    }

    const mine = room.claims.find((claim) => claim.playerId === playerId);
    if (mine) {
      if (mine.color !== request.color) return [reject(roomId, "You already sit on the other colour.")];
      const wasAuto = releaseCover(room.auto, room.id, playerId);
      if (wasAuto && room.state && room.state.turn === mine.color) this.arm(room);
      return [{ audience: "actor", message: snapshot(room) }];
    }
    if (room.claims.some((claim) => claim.color === request.color)) return [reject(roomId, "That colour is taken.")];

    room.claims.push({ playerId, color: request.color, tier: asBotTier(request.botTier) });
    if (request.fill === "bots") {
      for (const color of COLORS) {
        if (room.claims.some((claim) => claim.color === color)) continue;
        const botId = `bot:${color}`;
        room.claims.push({ playerId: botId, color, tier: 1 });
        room.auto.add(botId);
      }
    }
    if (!room.state && room.claims.length === COLORS.length) {
      room.state = createGame();
      room.version = 0;
      this.arm(room);
    }
    return [{ audience: "room", message: snapshot(room) }];
  }

  move(roomId: string, playerId: string, from: number, to: number, promotion?: Promotion, opts?: { asBot?: boolean }): ChessReply[] {
    const gate = this.ready(roomId, playerId);
    if (!gate.ok) return [gate.reply];
    if (!opts?.asBot) releaseCover(gate.room.auto, roomId, playerId);
    try {
      const step = move(gate.state, { from, to, promotion });
      return this.commit(gate.room, step.state, step.events, opts?.asBot === true);
    } catch (error) {
      return [reject(roomId, error instanceof ChessError ? error.message : "That move was refused.")];
    }
  }

  away(roomId: string, playerId: string) {
    const room = this.rooms.get(roomId);
    if (!room) return;
    const live = Boolean(room.state && room.state.phase === "playing");
    takeOver(room.auto, roomId, playerId, "disconnect", live);
    if (!live || !room.state) return;
    const claim = room.claims.find((item) => item.playerId === playerId);
    if (claim && room.state.turn === claim.color) this.arm(room);
  }

  watch(roomId: string): ChessReply[] {
    const room = this.rooms.get(roomId.trim());
    if (!room) return [reject(roomId, "That table is not live.")];
    return [{ audience: "actor", message: snapshot(room) }];
  }

  sync(roomId: string, playerId: string): ChessReply[] {
    const room = this.rooms.get(roomId);
    if (!room || !room.claims.some((claim) => claim.playerId === playerId)) {
      return [reject(roomId, "You are not at this table.")];
    }
    return [{ audience: "actor", message: snapshot(room) }];
  }

  result(roomId: string): TableResult | null {
    const room = this.rooms.get(roomId);
    if (!room?.state || room.state.phase === "playing") return null;
    return {
      draw: room.state.phase === "draw",
      winner: room.state.winner,
      seats: room.claims.map((claim) => ({ playerId: claim.playerId, color: claim.color })),
    };
  }

  substitutes(roomId: string): string[] {
    const room = this.rooms.get(roomId);
    if (!room) return [];
    return [...room.auto].filter((playerId) => !playerId.startsWith("bot:"));
  }

  drop(roomId: string): boolean {
    const room = this.rooms.get(roomId);
    if (!room || room.state) return false;
    this.timers.get(roomId)?.();
    this.timers.delete(roomId);
    this.rooms.delete(roomId);
    return true;
  }

  stop() {
    this.stopped = true;
    for (const cancel of this.timers.values()) cancel();
    this.timers.clear();
  }

  private commit(room: Room, state: ChessState, events: readonly ChessEvent[], auto: boolean): ChessReply[] {
    room.state = state;
    room.version += 1;
    this.arm(room);
    return [{ audience: "room", message: { type: "delta", roomId: room.id, version: room.version, events, auto, turnEndsAt: room.turnEndsAt } }];
  }

  private arm(room: Room) {
    this.disarm(room.id);
    if (this.stopped || !room.state || room.state.phase !== "playing") {
      room.turnEndsAt = null;
      return;
    }
    const claim = room.claims.find((item) => item.color === room.state?.turn);
    const delay = claim && room.auto.has(claim.playerId) ? BOT_BEAT_MS : TURN_LIMIT_MS;
    room.turnEndsAt = Date.now() + delay;
    this.timers.set(
      room.id,
      this.clock.schedule(delay, () => this.botAct(room.id)),
    );
  }

  private disarm(roomId: string) {
    this.timers.get(roomId)?.();
    this.timers.delete(roomId);
  }

  private botAct(roomId: string) {
    const room = this.rooms.get(roomId);
    if (!room?.state || room.state.phase !== "playing") return;
    const claim = room.claims.find((item) => item.color === room.state?.turn);
    if (!claim) return;
    takeOver(room.auto, roomId, claim.playerId, "timeout", true);
    const chosen = chooseMove(room.state, drawSkill(claim.tier, this.random), this.random);
    const replies = this.move(roomId, claim.playerId, chosen.from, chosen.to, chosen.promotion, { asBot: true });
    const shared = replies.filter((reply) => reply.audience === "room");
    if (shared.length > 0) {
      noteCoverMove(room.auto, roomId, claim.playerId);
      this.onBot?.(roomId, shared);
    }
  }

  private ready(roomId: string, playerId: string): { ok: true; room: Room; state: ChessState } | { ok: false; reply: ChessReply } {
    const room = this.rooms.get(roomId);
    if (!room) return { ok: false, reply: reject(roomId, "That table does not exist.") };
    const claim = room.claims.find((item) => item.playerId === playerId);
    if (!claim) return { ok: false, reply: reject(roomId, "You are not at this table.") };
    if (!room.state) return { ok: false, reply: reject(roomId, "The table is not full yet.") };
    if (room.state.turn !== claim.color) return { ok: false, reply: reject(roomId, "It is not your turn.") };
    return { ok: true, room, state: room.state };
  }
}

function snapshot(room: Room): ServerMessage {
  return {
    type: "sync",
    roomId: room.id,
    version: room.version,
    seated: COLORS.filter((color) => room.claims.some((claim) => claim.color === color)),
    state: room.state,
    turnEndsAt: room.turnEndsAt,
  };
}

function reject(roomId: string, message: string): ChessReply {
  return { audience: "actor", message: { type: "rejected", roomId, message } };
}

function realClock(): Clock {
  return {
    schedule(delayMs, run) {
      const timer = setTimeout(run, delayMs);
      timer.unref();
      return () => clearTimeout(timer);
    },
  };
}
