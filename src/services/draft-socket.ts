import { io, type Socket } from "socket.io-client";

import { applyDelta, type Color, type DraftMove, type DraftState } from "@/games/draft/engine";
import type { ClientAction, PlayerTier, ServerMessage } from "@/games/draft/protocol";
import { tableChannel, type TableChannel } from "@/services/table-channel";

export interface DraftClient extends TableChannel {
  join(input: { roomId: string; playerId: string; color: Color; tier?: PlayerTier; fill?: "bots" }): void;
  watch(roomId: string): void;
  move(action: DraftMove): void;
  pull(): void;
  close(): void;
  on(listener: (message: ServerMessage) => void): () => void;
  onStatus(listener: (status: "connecting" | "live" | "offline") => void): () => void;
  readonly state: DraftState | null;
  readonly version: number;
  readonly seated: readonly Color[];
  readonly roomId: string | null;
  readonly turnEndsAt: number | null;
}

/** Opens a Socket.IO connection to the Draft table. The server owns the board. */
export function connectDraft(url: string): DraftClient {
  const socket: Socket = io(url, { autoConnect: true, transports: ["websocket"] });
  const listeners = new Set<(message: ServerMessage) => void>();
  const statusListeners = new Set<(status: "connecting" | "live" | "offline") => void>();
  let state: DraftState | null = null;
  let version = 0;
  let seated: readonly Color[] = [];
  let roomId: string | null = null;
  let turnEndsAt: number | null = null;

  const table = tableChannel(socket, () => roomId);
  const client: DraftClient = {
    ...table,
    get state() {
      return state;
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
    move(action) {
      if (roomId) send(socket, { type: "move", roomId, from: action.from, path: action.path });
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

  socket.on("draft", (message: ServerMessage) => {
    if (message.type === "sync") {
      state = message.state;
      version = message.version;
      seated = message.seated;
      turnEndsAt = message.turnEndsAt;
    } else if (message.type === "delta") {
      turnEndsAt = message.turnEndsAt;
      if (!state || message.version !== version + 1) client.pull();
      else {
        state = applyDelta(state, message.events);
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
  socket.emit("draft", action);
}
