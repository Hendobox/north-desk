import { io, type Socket } from "socket.io-client";

import type { Seat, Shape, WhotView } from "@/games/whot/engine";
import type { ClientAction, PlayerTier, ServerMessage } from "@/games/whot/protocol";
import { tableChannel, type TableChannel } from "@/services/table-channel";

export interface WhotClient extends TableChannel {
  join(input: {
    roomId: string;
    playerId: string;
    seat: Seat;
    seats: readonly Seat[];
    tier?: PlayerTier;
    fill?: "bots";
  }): void;
  watch(roomId: string): void;
  play(action: { card: number; call?: Shape }): void;
  market(): void;
  pull(): void;
  close(): void;
  on(listener: (message: ServerMessage) => void): () => void;
  onStatus(listener: (status: "connecting" | "live" | "offline") => void): () => void;
  readonly view: WhotView | null;
  readonly version: number;
  readonly seated: readonly Seat[];
  readonly roomId: string | null;
  readonly turnEndsAt: number | null;
}

/** Opens a Socket.IO connection to the Whot table. The server owns the hands. */
export function connectWhot(url: string): WhotClient {
  const socket: Socket = io(url, { autoConnect: true, transports: ["websocket"] });
  const listeners = new Set<(message: ServerMessage) => void>();
  const statusListeners = new Set<(status: "connecting" | "live" | "offline") => void>();
  let view: WhotView | null = null;
  let version = 0;
  let seated: readonly Seat[] = [];
  let roomId: string | null = null;
  let turnEndsAt: number | null = null;

  const table = tableChannel(socket, () => roomId);
  const client: WhotClient = {
    ...table,
    get view() {
      return view;
    },
    get version() {
      return version;
    },
    get seated() {
      return seated;
    },
    get roomId() {
      return roomId;
    },
    get turnEndsAt() {
      return turnEndsAt;
    },
    join(input) {
      roomId = input.roomId;
      send(socket, { type: "join", ...input });
    },
    watch(id) {
      roomId = id;
      send(socket, { type: "watch", roomId: id });
    },
    play(action) {
      if (!roomId) return;
      send(socket, action.call ? { type: "play", roomId, card: action.card, call: action.call } : { type: "play", roomId, card: action.card });
    },
    market() {
      if (roomId) send(socket, { type: "market", roomId });
    },
    pull() {
      if (roomId) send(socket, { type: "sync", roomId });
    },
    close() {
      socket.close();
    },
    on(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    onStatus(listener) {
      statusListeners.add(listener);
      return () => statusListeners.delete(listener);
    },
  };

  socket.on("whot", (message: ServerMessage) => {
    if (message.type === "sync") {
      view = message.view;
      version = message.version;
      seated = message.seated;
      turnEndsAt = message.turnEndsAt;
    } else if (message.type === "delta") {
      turnEndsAt = message.turnEndsAt;
      if (message.version !== version + 1) client.pull();
      else {
        view = message.view;
        version = message.version;
      }
    }
    for (const listener of listeners) listener(message);
  });

  const report = (status: "connecting" | "live" | "offline") => {
    for (const listener of statusListeners) listener(status);
  };
  socket.on("connect", () => report("live"));
  socket.on("disconnect", () => report("offline"));
  socket.on("connect_error", () => report("offline"));
  return client;
}

function send(socket: Socket, action: ClientAction) {
  socket.emit("whot", action);
}
