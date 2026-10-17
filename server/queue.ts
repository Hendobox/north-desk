import {
  JOIN_GRACE_MS,
  QUEUE_WINDOW_MS,
  STAKE_CHOICES,
  seatsFor,
  type QueueGameId,
  type QueuePlayer,
  type QueueServerMessage,
} from "../src/games/queue/protocol.ts";

/**
 * Funds matchmaking.
 * A table starts only when enough humans are waiting on the same game,
 * seat count, and stake. Searching at the same time pairs them; it does not
 * miss them. If the window ends first, every hold is returned.
 * A bot does not fill an opening seat and a money match never starts against
 * only bots. After the humans sit down, a disconnect is covered by the
 * existing bot on that one seat. The stake still belongs to the human.
 */

export interface WalletPort {
  placeHold(userId: string, gameId: QueueGameId, seats: number, stake: number): Promise<string>;
  releaseHold(holdId: string): Promise<void>;
  openMatch(matchId: string, gameId: QueueGameId, seats: number, stake: number, holdIds: string[], colors: string[]): Promise<void>;
  refundMatch(matchId: string): Promise<void>;
}

export interface QueueClock {
  now(): number;
  schedule(delayMs: number, run: () => void): () => void;
}

export interface QueueJoinInput {
  playerId: string;
  name: string;
  gameId: QueueGameId;
  playerCount: 2 | 4;
  stakePc: number;
}

interface Waiting {
  playerId: string;
  name: string;
  holdId: string;
  gameId: QueueGameId;
  playerCount: 2 | 4;
  stakePc: number;
  endsAt: number;
  cancelTimer: () => void;
}

interface Seated extends QueuePlayer {
  holdId: string;
}

interface PendingTable {
  roomId: string;
  gameId: QueueGameId;
  playerCount: 2 | 4;
  stakePc: number;
  players: Seated[];
  started: boolean;
  cancelGrace: () => void;
}

export interface FundsRoster {
  roomId: string;
  gameId: QueueGameId;
  playerCount: 2 | 4;
  stakePc: number;
  players: QueuePlayer[];
  started: boolean;
}

const GAMES: readonly QueueGameId[] = ["ludo", "chess", "whot", "draft"];
const NO_OPPONENT = "No opponent joined in 30 seconds. Your stake is back in your wallet.";
const LEFT_SEARCH = "You left the search. Your stake is back in your wallet.";
const TABLE_MISSED = "The other players did not reach the table. Your stake is back in your wallet.";

export class FundsQueue {
  private readonly waiting = new Map<string, Waiting>();
  private readonly buckets = new Map<string, string[]>();
  private readonly pending = new Map<string, PendingTable>();
  private readonly playing = new Map<string, string>();
  private readonly wallet: WalletPort;
  private readonly clock: QueueClock;
  private readonly onEvent: (playerId: string, message: QueueServerMessage) => void;
  private readonly onAbandon: (roomId: string, gameId: QueueGameId) => void;
  private readonly nextId: () => string;
  private stopped = false;

  constructor(
    wallet: WalletPort,
    clock: QueueClock,
    onEvent: (playerId: string, message: QueueServerMessage) => void,
    options?: { onAbandon?: (roomId: string, gameId: QueueGameId) => void; nextId?: () => string },
  ) {
    this.wallet = wallet;
    this.clock = clock;
    this.onEvent = onEvent;
    this.onAbandon = options?.onAbandon ?? (() => undefined);
    let serial = 0;
    this.nextId = options?.nextId ?? (() => {
      serial += 1;
      return `${this.clock.now().toString(36)}-${serial}`;
    });
  }

  async join(input: QueueJoinInput): Promise<void> {
    if (this.stopped) {
      this.emit(input.playerId, { type: "rejected", message: "The table search is closed." });
      return;
    }
    if (!GAMES.includes(input.gameId) || (input.playerCount !== 2 && input.playerCount !== 4)) {
      this.emit(input.playerId, { type: "rejected", message: "That table cannot be searched." });
      return;
    }
    if ((input.gameId === "chess" || input.gameId === "draft") && input.playerCount !== 2) {
      this.emit(input.playerId, { type: "rejected", message: "That game seats two players." });
      return;
    }
    if (!isStake(input.stakePc)) {
      this.emit(input.playerId, { type: "rejected", message: "Choose one of the ten stake tiers." });
      return;
    }
    if (this.waiting.has(input.playerId) || this.playing.has(input.playerId)) {
      this.emit(input.playerId, { type: "rejected", message: "You are already searching for a table." });
      return;
    }
    let holdId: string;
    try {
      holdId = await this.wallet.placeHold(input.playerId, input.gameId, input.playerCount, input.stakePc);
    } catch (error) {
      this.emit(input.playerId, { type: "rejected", message: error instanceof Error ? error.message : "The stake could not be held." });
      return;
    }
    if (this.stopped || this.waiting.has(input.playerId) || this.playing.has(input.playerId)) {
      await this.wallet.releaseHold(holdId);
      this.emit(input.playerId, { type: "rejected", message: "You are already searching for a table." });
      return;
    }
    const endsAt = this.clock.now() + QUEUE_WINDOW_MS;
    const entry: Waiting = {
      playerId: input.playerId,
      name: input.name.trim().slice(0, 24) || "Player",
      holdId,
      gameId: input.gameId,
      playerCount: input.playerCount,
      stakePc: input.stakePc,
      endsAt,
      cancelTimer: this.clock.schedule(QUEUE_WINDOW_MS, () => {
        void this.finishWait(input.playerId, NO_OPPONENT);
      }),
    };
    this.waiting.set(input.playerId, entry);
    const key = bucketKey(entry);
    const line = this.buckets.get(key) ?? [];
    line.push(input.playerId);
    this.buckets.set(key, line);
    this.emit(input.playerId, {
      type: "queued",
      holdId,
      endsAt,
      stakePc: input.stakePc,
      gameId: input.gameId,
      playerCount: input.playerCount,
    });
    await this.tryMatch(key);
  }

  async cancel(playerId: string): Promise<void> {
    await this.finishWait(playerId, LEFT_SEARCH);
  }

  async leave(playerId: string): Promise<void> {
    await this.finishWait(playerId, LEFT_SEARCH);
  }

  roster(roomId: string): FundsRoster | null {
    const table = this.pending.get(roomId);
    if (!table) return null;
    return {
      roomId: table.roomId,
      gameId: table.gameId,
      playerCount: table.playerCount,
      stakePc: table.stakePc,
      started: table.started,
      players: table.players.map(({ playerId, seat, name }) => ({ playerId, seat, name })),
    };
  }

  markStarted(roomId: string) {
    const table = this.pending.get(roomId);
    if (!table || table.started) return;
    table.started = true;
    table.cancelGrace();
  }

  async stop(): Promise<void> {
    this.stopped = true;
    const waiting = [...this.waiting.keys()];
    for (const playerId of waiting) await this.finishWait(playerId, LEFT_SEARCH);
    const rooms = [...this.pending.values()];
    for (const table of rooms) {
      if (table.started) continue;
      await this.abandon(table.roomId);
    }
  }

  private async tryMatch(key: string): Promise<void> {
    const line = this.buckets.get(key);
    if (!line || line.length === 0) return;
    const sample = this.waiting.get(line[0]);
    if (!sample || line.length < sample.playerCount) return;
    const ids = line.splice(0, sample.playerCount);
    if (line.length === 0) this.buckets.delete(key);
    const group = ids.flatMap((id) => {
      const entry = this.waiting.get(id);
      return entry ? [entry] : [];
    });
    if (group.length !== sample.playerCount) {
      for (const entry of group) void this.finishWait(entry.playerId, TABLE_MISSED);
      return;
    }
    for (const entry of group) {
      entry.cancelTimer();
      this.waiting.delete(entry.playerId);
    }
    const seats = seatsFor(sample.gameId, sample.playerCount);
    const players: Seated[] = group.map((entry, index) => ({
      playerId: entry.playerId,
      name: entry.name,
      seat: seats[index] ?? seats[0],
      holdId: entry.holdId,
    }));
    const roomId = `funds-${sample.gameId}-${this.nextId()}`;
    try {
      await this.wallet.openMatch(
        roomId,
        sample.gameId,
        sample.playerCount,
        sample.stakePc,
        players.map((player) => player.holdId),
        players.map((player) => player.seat),
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : TABLE_MISSED;
      for (const player of players) {
        await this.wallet.releaseHold(player.holdId);
        this.emit(player.playerId, { type: "refunded", message });
      }
      return;
    }
    const table: PendingTable = {
      roomId,
      gameId: sample.gameId,
      playerCount: sample.playerCount,
      stakePc: sample.stakePc,
      players,
      started: false,
      cancelGrace: () => undefined,
    };
    table.cancelGrace = this.clock.schedule(JOIN_GRACE_MS, () => {
      void this.abandon(roomId);
    });
    this.pending.set(roomId, table);
    for (const player of players) this.playing.set(player.playerId, roomId);
    const listed: QueuePlayer[] = players.map(({ playerId, seat, name }) => ({ playerId, seat, name }));
    for (const player of players) {
      this.emit(player.playerId, {
        type: "matched",
        roomId,
        gameId: sample.gameId,
        playerCount: sample.playerCount,
        stakePc: sample.stakePc,
        seat: player.seat,
        seats,
        players: listed,
      });
    }
    if (line.length >= sample.playerCount) await this.tryMatch(key);
  }

  private async finishWait(playerId: string, message: string): Promise<void> {
    const entry = this.waiting.get(playerId);
    if (!entry) return;
    entry.cancelTimer();
    this.waiting.delete(playerId);
    const key = bucketKey(entry);
    const line = this.buckets.get(key);
    if (line) {
      const next = line.filter((id) => id !== playerId);
      if (next.length === 0) this.buckets.delete(key);
      else this.buckets.set(key, next);
    }
    await this.wallet.releaseHold(entry.holdId);
    this.emit(playerId, { type: "refunded", message });
  }

  private async abandon(roomId: string): Promise<void> {
    const table = this.pending.get(roomId);
    if (!table || table.started) return;
    this.pending.delete(roomId);
    table.cancelGrace();
    for (const player of table.players) this.playing.delete(player.playerId);
    this.onAbandon(roomId, table.gameId);
    await this.wallet.refundMatch(roomId);
    for (const player of table.players) this.emit(player.playerId, { type: "refunded", message: TABLE_MISSED });
  }

  private emit(playerId: string, message: QueueServerMessage) {
    this.onEvent(playerId, message);
  }
}

function isStake(value: number): boolean {
  return (STAKE_CHOICES as readonly number[]).includes(value);
}

function bucketKey(entry: Pick<Waiting, "gameId" | "playerCount" | "stakePc">): string {
  return `${entry.gameId}:${entry.playerCount}:${entry.stakePc}`;
}
