export const QUEUE_WINDOW_MS = 30_000;
export const JOIN_GRACE_MS = 20_000;
export const STAKE_CHOICES = [10, 25, 50, 100, 200, 500, 1_000, 2_000, 5_000, 10_000] as const;

export type QueueGameId = "ludo" | "chess" | "whot" | "draft";
export type QueueStake = (typeof STAKE_CHOICES)[number];

export interface QueuePlayer {
  playerId: string;
  seat: string;
  name: string;
}

export interface FundsPlay {
  roomId: string;
  gameId: QueueGameId;
  playerCount: 2 | 4;
  stakePc: number;
  seat: string;
  seats: string[];
  players: QueuePlayer[];
}

export interface QueueJoin {
  type: "join";
  gameId: QueueGameId;
  playerCount: 2 | 4;
  stakePc: number;
  accessToken: string;
  displayName: string;
}

export interface QueueCancel {
  type: "cancel";
}

export type QueueClientAction = QueueJoin | QueueCancel;

export interface QueuedMessage {
  type: "queued";
  holdId: string;
  endsAt: number;
  stakePc: number;
  gameId: QueueGameId;
  playerCount: number;
}

export interface MatchedMessage extends FundsPlay {
  type: "matched";
}

export interface RefundedMessage {
  type: "refunded";
  message: string;
}

export interface RejectedQueueMessage {
  type: "rejected";
  message: string;
}

export type QueueServerMessage = QueuedMessage | MatchedMessage | RefundedMessage | RejectedQueueMessage;

export function seatsFor(gameId: QueueGameId, playerCount: 2 | 4): string[] {
  if (gameId === "chess" || gameId === "draft") return ["white", "black"];
  return playerCount === 4 ? ["pink", "cyan", "lime", "gold"] : ["pink", "lime"];
}

export function seatLabel(seat: string, mine: string, youName: string, players?: readonly QueuePlayer[]): string {
  if (seat === mine) return youName === "You" ? "You" : `${youName} · You`;
  return players?.find((player) => player.seat === seat)?.name ?? "Bot";
}
