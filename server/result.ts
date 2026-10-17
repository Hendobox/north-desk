export interface TableSeat {
  playerId: string;
  color: string;
}

/** A finished table. Bots stay in the seat list; only signed-in players are recorded. */
export interface TableResult {
  draw: boolean;
  winner: string | null;
  seats: TableSeat[];
}
