import type { Color, DraftEvent, DraftMove, DraftState } from "./engine";

export type { Color };

export type PlayerTier = "standard" | "higher";

export interface JoinAction {
  type: "join";
  roomId: string;
  playerId: string;
  color: Color;
  tier?: PlayerTier;
  fill?: "bots";
}

export interface MoveAction {
  type: "move";
  roomId: string;
  from: number;
  path: number[];
}

export interface SyncAction {
  type: "sync";
  roomId: string;
}

export interface WatchAction {
  type: "watch";
  roomId: string;
}

export type ClientAction = JoinAction | MoveAction | SyncAction | WatchAction;

export interface SyncMessage {
  type: "sync";
  roomId: string;
  version: number;
  seated: readonly Color[];
  state: DraftState | null;
  turnEndsAt: number | null;
}

export interface DeltaMessage {
  type: "delta";
  roomId: string;
  version: number;
  events: readonly DraftEvent[];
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

export type { DraftMove };
