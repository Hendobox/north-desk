import { WhotError, act, createGame, publicView, turnSeat, viewFor, type Seat, type Shape, type WhotState } from "../src/games/whot/engine.ts";
import type { ServerMessage } from "../src/games/whot/protocol.ts";
import { asBotTier, drawSkill, type BotTier } from "./bot.ts";
import { noteCoverMove, releaseCover, takeOver } from "./cover.ts";
import { BOT_BEAT_MS, TURN_LIMIT_MS, type Clock } from "./room.ts";
import type { TableResult } from "./result.ts";
import { chooseAction } from "./whot-bot.ts";

export interface WhotJoin {
  roomId: string;
  playerId: string;
  seat: Seat;
  seats?: readonly Seat[];
  botTier?: BotTier;
  fill?: "bots";
}

export interface WhotDelivery {
  playerId: string;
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
  state: WhotState | null;
  version: number;
  auto: Set<string>;
  turnEndsAt: number | null;
}

/**
 * In-memory Whot tables on the same process as Ludo and chess.
 * Each player receives only their own hand. A seat has 20 seconds.
 * After a timeout, or a disconnect, the bot plays that seat until they sit back down.
 */
export class WhotTable {
  private readonly rooms = new Map<string, Room>();
  private readonly timers = new Map<string, () => void>();
  private readonly random: () => number;
  private readonly clock: Clock;
  private readonly onBot?: (roomId: string, replies: readonly WhotDelivery[]) => void;
  private stopped = false;

  constructor(random: () => number = Math.random, clock: Clock = realClock(), onBot?: (roomId: string, replies: readonly WhotDelivery[]) => void) {
    this.random = random;
    this.clock = clock;
    this.onBot = onBot;
  }

  join(request: WhotJoin): WhotDelivery[] {
    const roomId = request.roomId.trim();
    const playerId = request.playerId.trim();
    if (!roomId || !playerId) return [reject(request.roomId, playerId, "A room and a player are required.")];

    let room = this.rooms.get(roomId);
    if (!room) {
      if (!request.seats || !request.seats.includes(request.seat)) {
        return [reject(roomId, playerId, "Sit at a seat that is at this table.")];
      }
      room = { id: roomId, seats: [...request.seats], claims: [], state: null, version: 0, auto: new Set(), turnEndsAt: null };
      this.rooms.set(roomId, room);
    }
    if (!room.seats.includes(request.seat)) return [reject(roomId, playerId, "That seat is not at this table.")];

    const mine = room.claims.find((claim) => claim.playerId === playerId);
    if (mine) {
      if (mine.seat !== request.seat) return [reject(roomId, playerId, "You already sit in another seat.")];
      const wasAuto = releaseCover(room.auto, room.id, playerId);
      if (wasAuto && room.state && turnSeat(room.state) === mine.seat) this.arm(room);
      return [this.snapshot(room, playerId)];
    }
    if (room.claims.some((claim) => claim.seat === request.seat)) return [reject(roomId, playerId, "That seat is taken.")];

    room.claims.push({ playerId, seat: request.seat, tier: asBotTier(request.botTier) });
    if (request.fill === "bots") {
      for (const seat of room.seats) {
        if (room.claims.some((claim) => claim.seat === seat)) continue;
        const botId = `bot:${seat}`;
        room.claims.push({ playerId: botId, seat, tier: 1 });
        room.auto.add(botId);
      }
    }
    if (!room.state && room.claims.length === room.seats.length) {
      try {
        room.state = createGame(room.seats, this.random);
      } catch (error) {
        this.rooms.delete(roomId);
        return [reject(roomId, playerId, error instanceof WhotError ? error.message : "Those seats cannot play.")];
      }
      this.arm(room);
      return room.claims.map((claim) => this.snapshot(room, claim.playerId));
    }
    return [this.snapshot(room, playerId)];
  }

  play(roomId: string, playerId: string, card: number, call?: Shape, opts?: { asBot?: boolean }): WhotDelivery[] {
    return this.perform(roomId, playerId, { type: "play", card, call }, opts);
  }

  market(roomId: string, playerId: string, opts?: { asBot?: boolean }): WhotDelivery[] {
    return this.perform(roomId, playerId, { type: "market" }, opts);
  }

  away(roomId: string, playerId: string) {
    const room = this.rooms.get(roomId);
    if (!room?.state || room.state.phase === "won") return;
    takeOver(room.auto, roomId, playerId, "disconnect", true);
    if (turnSeat(room.state) === room.claims.find((claim) => claim.playerId === playerId)?.seat) this.arm(room);
  }

  watch(roomId: string): WhotDelivery[] {
    const message = this.publicSync(roomId);
    if (!message) return [reject(roomId, "", "That table is not live.")];
    return [{ playerId: "", message }];
  }

  publicSync(roomId: string): ServerMessage | null {
    const room = this.rooms.get(roomId.trim());
    if (!room) return null;
    return {
      type: "sync",
      roomId: room.id,
      version: room.version,
      view: room.state ? publicView(room.state) : null,
      seated: room.claims.map((claim) => claim.seat),
      turnEndsAt: room.turnEndsAt,
    };
  }

  sync(roomId: string, playerId: string): WhotDelivery[] {
    const room = this.rooms.get(roomId);
    if (!room || !room.claims.some((claim) => claim.playerId === playerId)) {
      return [reject(roomId, playerId, "You are not at this table.")];
    }
    return [this.snapshot(room, playerId)];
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

  private perform(roomId: string, playerId: string, action: { type: "play"; card: number; call?: Shape } | { type: "market" }, opts?: { asBot?: boolean }): WhotDelivery[] {
    const gate = this.ready(roomId, playerId);
    if (!gate.ok) return [gate.reply];
    if (!opts?.asBot) releaseCover(gate.room.auto, roomId, playerId);
    const seat = turnSeat(gate.state);
    try {
      const step = act(gate.state, action, this.random);
      return this.commit(gate.room, step.state, seat, opts?.asBot === true);
    } catch (error) {
      return [reject(roomId, playerId, error instanceof WhotError ? error.message : "That card was refused.")];
    }
  }

  private commit(room: Room, state: WhotState, seat: Seat, auto: boolean): WhotDelivery[] {
    room.state = state;
    room.version += 1;
    this.arm(room);
    return room.claims.map((claim) => ({
      playerId: claim.playerId,
      message: {
        type: "delta",
        roomId: room.id,
        version: room.version,
        view: viewFor(state, claim.seat),
        seat,
        auto,
        turnEndsAt: room.turnEndsAt,
      },
    }));
  }

  private snapshot(room: Room, playerId: string): WhotDelivery {
    const claim = room.claims.find((item) => item.playerId === playerId);
    return {
      playerId,
      message: {
        type: "sync",
        roomId: room.id,
        version: room.version,
        view: room.state && claim ? viewFor(room.state, claim.seat) : null,
        seated: room.claims.map((item) => item.seat),
        turnEndsAt: room.turnEndsAt,
      },
    };
  }

  private arm(room: Room) {
    this.disarm(room.id);
    if (this.stopped || !room.state || room.state.phase !== "playing") {
      room.turnEndsAt = null;
      return;
    }
    const seat = turnSeat(room.state);
    const claim = room.claims.find((item) => item.seat === seat);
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
    const claim = room.claims.find((item) => item.seat === turnSeat(room.state as WhotState));
    if (!claim) return;
    takeOver(room.auto, roomId, claim.playerId, "timeout", true);
    const chosen = chooseAction(room.state, drawSkill(claim.tier, this.random), this.random);
    const replies =
      chosen.type === "market"
        ? this.market(roomId, claim.playerId, { asBot: true })
        : this.play(roomId, claim.playerId, chosen.card, chosen.call, { asBot: true });
    if (replies.some((reply) => reply.message.type === "delta")) {
      noteCoverMove(room.auto, roomId, claim.playerId);
      this.onBot?.(roomId, replies);
    }
  }

  private ready(roomId: string, playerId: string): { ok: true; room: Room; state: WhotState } | { ok: false; reply: WhotDelivery } {
    const room = this.rooms.get(roomId);
    if (!room) return { ok: false, reply: reject(roomId, playerId, "That table does not exist.") };
    const claim = room.claims.find((item) => item.playerId === playerId);
    if (!claim) return { ok: false, reply: reject(roomId, playerId, "You are not at this table.") };
    if (!room.state) return { ok: false, reply: reject(roomId, playerId, "The table is not full yet.") };
    if (turnSeat(room.state) !== claim.seat) return { ok: false, reply: reject(roomId, playerId, "It is not your turn.") };
    return { ok: true, room, state: room.state };
  }
}

function reject(roomId: string, playerId: string, message: string): WhotDelivery {
  return { playerId, message: { type: "rejected", roomId, message } };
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
