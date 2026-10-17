import type { LudoEvent, LudoState, Seat } from "./engine";

export type { Seat };

export type PlayerTier = "standard" | "higher";

export interface JoinAction {
  type: "join";
  roomId: string;
  playerId: string;
  seat: Seat;
  seats?: readonly Seat[];
  tier?: PlayerTier;
  /** Fill every empty seat with a bot so a single player can start. */
  fill?: "bots";
}

export interface RollAction {
  type: "roll";
  roomId: string;
}

export interface MoveAction {
  type: "move";
  roomId: string;
  token: number;
}

export interface SyncAction {
  type: "sync";
  roomId: string;
}

export interface WatchAction {
  type: "watch";
  roomId: string;
}

export type ClientAction = JoinAction | RollAction | MoveAction | SyncAction | WatchAction;

export interface SyncMessage {
  type: "sync";
  roomId: string;
  version: number;
  seated: readonly Seat[];
  state: LudoState | null;
  turnEndsAt: number | null;
}

export interface DeltaMessage {
  type: "delta";
  roomId: string;
  version: number;
  events: readonly LudoEvent[];
  /** True when the seat's timer expired, or the player had left and the bot played. */
  auto: boolean;
  turnEndsAt: number | null;
}

export interface RejectedMessage {
  type: "rejected";
  roomId: string;
  message: string;
}

export interface SettledMessage {
  type: "settled";
  roomId: string;
  notice: string;
  payoutPc: number;
  returnedPc: number;
}

export type ServerMessage = SyncMessage | DeltaMessage | RejectedMessage | SettledMessage;
