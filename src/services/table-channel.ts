import type { Socket } from "socket.io-client";

import type { TableClientAction, TableServerMessage } from "@/games/table/protocol";

export interface TableChannel {
  announce(name: string): void;
  gift(toUserId: string, emoji: string): void;
  tip(toUserId: string, amountPc: number): void;
  onTable(listener: (message: TableServerMessage) => void): () => void;
}

export function tableChannel(socket: Socket, roomId: () => string | null): TableChannel {
  const listeners = new Set<(message: TableServerMessage) => void>();
  socket.on("table", (message: TableServerMessage) => {
    for (const listener of listeners) listener(message);
  });
  const send = (action: TableClientAction) => {
    if (roomId()) socket.emit("table", action);
  };
  return {
    announce(name) {
      const id = roomId();
      if (id) send({ type: "announce", roomId: id, name });
    },
    gift(toUserId, emoji) {
      const id = roomId();
      if (id) send({ type: "gift", roomId: id, toUserId, emoji });
    },
    tip(toUserId, amountPc) {
      const id = roomId();
      if (id) send({ type: "tip", roomId: id, toUserId, amountPc });
    },
    onTable(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
