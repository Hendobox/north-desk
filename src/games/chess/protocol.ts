import type { ChessEvent, ChessState, Color, Promotion } from "./engine";

export type { Color, Promotion };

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
  to: number;
  promotion?: Promotion;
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
  state: ChessState | null;
  turnEndsAt: number | null;
}

export interface DeltaMessage {
  type: "delta";
  roomId: string;
  version: number;
  events: readonly ChessEvent[];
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
