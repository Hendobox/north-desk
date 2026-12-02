import {
  LudoError,
  createGame,
  currentSeat,
  move,
  roll,
  type Dice,
  type LudoEvent,
  type LudoState,
  type Seat,
} from "../src/games/ludo/engine.ts";
import type { ServerMessage } from "../src/games/ludo/protocol.ts";
import { asBotTier, chooseToken, drawSkill, type BotTier } from "./bot.ts";
import { noteCoverMove, releaseCover, takeOver } from "./cover.ts";
import type { TableResult } from "./result.ts";

export const TURN_LIMIT_MS = 20_000;
export const BOT_BEAT_MS = 700;
/** Long enough to read whose turn it is, then the face that came up, before the token moves. */
export const LUDO_BEAT_MS = 2_200;

export interface Clock {
  schedule(delayMs: number, run: () => void): () => void;
}

export interface ManualClock extends Clock {
  advance(ms: number): void;
}

export function manualClock(): ManualClock {
  let now = 0;
  const queue: { at: number; run: () => void; cancelled: boolean }[] = [];
  return {
    schedule(delayMs, run) {
      const item = { at: now + delayMs, run, cancelled: false };
      queue.push(item);
      return () => {
        item.cancelled = true;
      };
    },
    advance(ms) {
      const target = now + ms;
      for (;;) {
        const pending = queue.filter((item) => !item.cancelled && item.at <= target).sort((a, b) => a.at - b.at);
        const next = pending[0];
        if (!next) {
          now = target;
          return;
        }
        now = next.at;
        const batch = queue.filter((item) => !item.cancelled && item.at === now);
        for (const item of batch) item.cancelled = true;
        for (const item of batch) item.run();
      }
    },
  };
}

const realClock: Clock = {
  schedule(delayMs, run) {
    const timer = setTimeout(run, delayMs);
    timer.unref();
    return () => clearTimeout(timer);
  },
};

export interface JoinRequest {
  roomId: string;
  playerId: string;
  seat: Seat;
  seats?: readonly Seat[];
  botTier?: BotTier;
  fill?: "bots";
}

export interface RoomReply {
  audience: "room" | "actor";
  message: ServerMessage;
}

interface Claim {
  playerId: string;
  seat: Seat;
  tier: BotTier;
}

interface Room {
  id: string;
  seats: Seat[];
  claims: Claim[];
  state: LudoState | null;
  version: number;
  auto: Set<string>;
  turnEndsAt: number | null;
}

/**
 * In-memory Ludo tables. The process is the authority.
 * A seat has 20 seconds to roll, then 20 seconds to choose a token.
 * After a timeout, or a disconnect, the bot plays that seat until the player sits back down.
 * Claims survive a disconnect. Rooms live until the process stops.
 */
export class RoomTable {
  private readonly rooms = new Map<string, Room>();
  private readonly timers = new Map<string, () => void>();
  private readonly random: () => number;
  private readonly clock: Clock;
  private readonly onBot?: (roomId: string, replies: readonly RoomReply[]) => void;
  private stopped = false;

  constructor(random: () => number = Math.random, clock: Clock = realClock, onBot?: (roomId: string, replies: readonly RoomReply[]) => void) {
    this.random = random;
    this.clock = clock;
    this.onBot = onBot;
  }

  join(request: JoinRequest): RoomReply[] {
    const roomId = request.roomId.trim();
    const playerId = request.playerId.trim();
    if (!roomId || !playerId) return [reject(request.roomId, "A room and a player are required.")];

    let room = this.rooms.get(roomId);
    if (!room) {
      if (!request.seats) return [reject(roomId, "Say which seats are at this table.")];
      let seats: Seat[];
      try {
        seats = createGame(request.seats).players.map((player) => player.seat);
      } catch (error) {
        return [reject(roomId, error instanceof LudoError ? error.message : "Those seats cannot play.")];
      }
      if (!seats.includes(request.seat)) return [reject(roomId, "Sit at a colour that is at this table.")];
      room = { id: roomId, seats, claims: [], state: null, version: 0, auto: new Set(), turnEndsAt: null };
      this.rooms.set(roomId, room);
    }

    const mine = room.claims.find((claim) => claim.playerId === playerId);
    if (mine) {
      if (mine.seat !== request.seat) return [reject(roomId, "You already sit on another colour.")];
      const wasAuto = releaseCover(room.auto, room.id, playerId);
      if (wasAuto && room.state && currentSeat(room.state) === mine.seat) this.arm(room);
      return [{ audience: "actor", message: snapshot(room) }];
    }
    if (!room.seats.includes(request.seat)) return [reject(roomId, "That colour is not at this table.")];
    if (room.claims.some((claim) => claim.seat === request.seat)) return [reject(roomId, "That colour is taken.")];

    room.claims.push({ playerId, seat: request.seat, tier: asBotTier(request.botTier) });
    if (request.fill === "bots") {
      for (const seat of room.seats) {
        if (room.claims.some((claim) => claim.seat === seat)) continue;
        room.claims.push({ playerId: `bot:${seat}`, seat, tier: 1 });
        room.auto.add(`bot:${seat}`);
      }
    }
    if (!room.state && room.claims.length === room.seats.length) {
      room.state = createGame(room.seats);
      room.version = 0;
      this.arm(room);
    }
    return [{ audience: "room", message: snapshot(room) }];
  }

  roll(roomId: string, playerId: string, opts?: { asBot?: boolean }): RoomReply[] {
    const gate = this.ready(roomId, playerId);
    if (!gate.ok) return [gate.reply];
    if (!opts?.asBot) releaseCover(gate.room.auto, roomId, playerId);
    try {
      const step = roll(gate.state, face(this.random()));
      return this.commit(gate.room, step.state, step.events, opts?.asBot === true);
    } catch (error) {
      return [reject(roomId, error instanceof LudoError ? error.message : "That roll was refused.")];
    }
  }

  move(roomId: string, playerId: string, token: number, opts?: { asBot?: boolean }): RoomReply[] {
    const gate = this.ready(roomId, playerId);
    if (!gate.ok) return [gate.reply];
    if (!opts?.asBot) releaseCover(gate.room.auto, roomId, playerId);
    try {
      const step = move(gate.state, token);
      return this.commit(gate.room, step.state, step.events, opts?.asBot === true);
    } catch (error) {
      return [reject(roomId, error instanceof LudoError ? error.message : "That move was refused.")];
    }
  }

  /** The socket dropped. The seat keeps its claim, and the bot covers the turn. */
  away(roomId: string, playerId: string) {
    const room = this.rooms.get(roomId);
    if (!room) return;
    const state = room.state;
    const live = Boolean(state && state.phase !== "won");
    takeOver(room.auto, roomId, playerId, "disconnect", live);
    if (!state || state.phase === "won") return;
    const claim = room.claims.find((item) => item.playerId === playerId);
    if (claim && currentSeat(state) === claim.seat) this.arm(room);
  }

  watch(roomId: string): RoomReply[] {
    const room = this.rooms.get(roomId.trim());
    if (!room) return [reject(roomId, "That table is not live.")];
    return [{ audience: "actor", message: snapshot(room) }];
  }

  sync(roomId: string, playerId: string): RoomReply[] {
    const room = this.rooms.get(roomId);
    if (!room || !room.claims.some((claim) => claim.playerId === playerId)) {
      return [reject(roomId, "You are not at this table.")];
    }
    return [{ audience: "actor", message: snapshot(room) }];
  }

  result(roomId: string): TableResult | null {
    const room = this.rooms.get(roomId);
    if (!room?.state || room.state.phase !== "won") return null;
    return {
      draw: false,
      winner: room.state.winner,
      seats: room.claims.map((claim) => ({ playerId: claim.playerId, color: claim.seat })),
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

  private commit(room: Room, state: LudoState, events: readonly LudoEvent[], auto: boolean): RoomReply[] {
    room.state = state;
    room.version += 1;
    this.arm(room);
    return [{ audience: "room", message: { type: "delta", roomId: room.id, version: room.version, events, auto, turnEndsAt: room.turnEndsAt } }];
  }

  private arm(room: Room) {
    this.disarm(room.id);
    if (this.stopped || !room.state || room.state.phase === "won") {
      room.turnEndsAt = null;
      return;
    }
    const seat = currentSeat(room.state);
    const claim = room.claims.find((item) => item.seat === seat);
    const delay = claim && room.auto.has(claim.playerId) ? LUDO_BEAT_MS : TURN_LIMIT_MS;
    room.turnEndsAt = Date.now() + delay;
    const cancel = this.clock.schedule(delay, () => this.botAct(room.id));
    this.timers.set(room.id, cancel);
  }

  private disarm(roomId: string) {
    this.timers.get(roomId)?.();
    this.timers.delete(roomId);
  }

  private botAct(roomId: string) {
    const room = this.rooms.get(roomId);
    if (!room?.state || room.state.phase === "won") return;
    const claim = room.claims.find((item) => item.seat === currentSeat(room.state as LudoState));
    if (!claim) return;
    takeOver(room.auto, roomId, claim.playerId, "timeout", true);
    const replies =
      room.state.phase === "awaiting-roll"
        ? this.roll(roomId, claim.playerId, { asBot: true })
        : this.move(roomId, claim.playerId, chooseToken(room.state, drawSkill(claim.tier, this.random), this.random), { asBot: true });
    const shared = replies.filter((reply) => reply.audience === "room");
    if (shared.length > 0) {
      noteCoverMove(room.auto, roomId, claim.playerId);
      this.onBot?.(roomId, shared);
    }
  }

  private ready(
    roomId: string,
    playerId: string,
  ): { ok: true; room: Room; state: LudoState } | { ok: false; reply: RoomReply } {
    const room = this.rooms.get(roomId);
    if (!room) return { ok: false, reply: reject(roomId, "That table does not exist.") };
    const claim = room.claims.find((item) => item.playerId === playerId);
    if (!claim) return { ok: false, reply: reject(roomId, "You are not at this table.") };
    if (!room.state) return { ok: false, reply: reject(roomId, "The table is not full yet.") };
    if (currentSeat(room.state) !== claim.seat) return { ok: false, reply: reject(roomId, "It is not your turn.") };
    return { ok: true, room, state: room.state };
  }
}

function snapshot(room: Room): ServerMessage {
  return {
    type: "sync",
    roomId: room.id,
    version: room.version,
    seated: room.seats.filter((seat) => room.claims.some((claim) => claim.seat === seat)),
    state: room.state,
    turnEndsAt: room.turnEndsAt,
  };
}

function reject(roomId: string, message: string): RoomReply {
  return { audience: "actor", message: { type: "rejected", roomId, message } };
}

function face(sample: number): Dice {
  const index = Math.min(5, Math.max(0, Math.floor(sample * 6)));
  const value = index + 1;
  if (value === 1 || value === 2 || value === 3 || value === 4 || value === 5 || value === 6) return value;
  return 1;
}
