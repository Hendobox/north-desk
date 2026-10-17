import type { Seat, Shape, WhotView } from "./engine";

export type { Seat, Shape };

export type PlayerTier = "standard" | "higher";

export interface JoinAction {
  type: "join";
  roomId: string;
  playerId: string;
  seat: Seat;
  seats?: readonly Seat[];
  tier?: PlayerTier;
  fill?: "bots";
}

export interface PlayAction {
  type: "play";
  roomId: string;
  card: number;
  call?: Shape;
}

export interface MarketAction {
  type: "market";
  roomId: string;
}

export interface SyncAction {
  type: "sync";
  roomId: string;
}

export interface WatchAction {
  type: "watch";
  roomId: string;
}

export type ClientAction = JoinAction | PlayAction | MarketAction | SyncAction | WatchAction;

export interface SyncMessage {
  type: "sync";
  roomId: string;
  version: number;
  view: WhotView | null;
  seated: readonly Seat[];
  turnEndsAt: number | null;
}

export interface DeltaMessage {
  type: "delta";
  roomId: string;
  version: number;
  view: WhotView;
  seat: Seat;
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
