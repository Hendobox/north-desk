import { io, type Socket } from "socket.io-client";

import type { QueueClientAction, QueueGameId, QueueServerMessage } from "@/games/queue/protocol";

export interface QueueClient {
  join(input: { gameId: QueueGameId; playerCount: 2 | 4; stakePc: number; accessToken: string; displayName: string }): void;
  cancel(): void;
  close(): void;
  on(listener: (message: QueueServerMessage) => void): () => void;
  onStatus(listener: (status: "connecting" | "live" | "offline") => void): () => void;
}

export function connectQueue(url: string): QueueClient {
  const socket: Socket = io(url, { autoConnect: true, transports: ["websocket"] });
  const listeners = new Set<(message: QueueServerMessage) => void>();
  const statusListeners = new Set<(status: "connecting" | "live" | "offline") => void>();

  const client: QueueClient = {
    join(input) {
      send(socket, { type: "join", ...input });
    },
    cancel() {
      send(socket, { type: "cancel" });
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

  socket.on("queue", (message: QueueServerMessage) => {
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

function send(socket: Socket, action: QueueClientAction) {
  socket.emit("queue", action);
}
