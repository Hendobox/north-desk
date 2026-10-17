import type { Seat } from "./engine";

const FOUR_SEATS = ["pink", "cyan", "lime", "gold"] as const satisfies readonly Seat[];

/** 15×15 Ludo grid. Track index 0 is pink’s start, then clockwise: cyan, lime, gold. */
export const TRACK: readonly (readonly [number, number])[] = [
  [6, 1], [6, 2], [6, 3], [6, 4], [6, 5],
  [5, 6], [4, 6], [3, 6], [2, 6], [1, 6], [0, 6],
  [0, 7], [0, 8],
  [1, 8], [2, 8], [3, 8], [4, 8], [5, 8],
  [6, 9], [6, 10], [6, 11], [6, 12], [6, 13], [6, 14],
  [7, 14], [8, 14],
  [8, 13], [8, 12], [8, 11], [8, 10], [8, 9],
  [9, 8], [10, 8], [11, 8], [12, 8], [13, 8], [14, 8],
  [14, 7], [14, 6],
  [13, 6], [12, 6], [11, 6], [10, 6], [9, 6],
  [8, 5], [8, 4], [8, 3], [8, 2], [8, 1], [8, 0],
  [7, 0], [6, 0],
];

export const HOME: Record<Seat, readonly (readonly [number, number])[]> = {
  pink: [[7, 1], [7, 2], [7, 3], [7, 4], [7, 5]],
  cyan: [[1, 7], [2, 7], [3, 7], [4, 7], [5, 7]],
  lime: [[7, 13], [7, 12], [7, 11], [7, 10], [7, 9]],
  gold: [[13, 7], [12, 7], [11, 7], [10, 7], [9, 7]],
};

export const YARD: Record<Seat, readonly (readonly [number, number])[]> = {
  pink: [[2, 2], [2, 3], [3, 2], [3, 3]],
  cyan: [[2, 11], [2, 12], [3, 11], [3, 12]],
  lime: [[11, 11], [11, 12], [12, 11], [12, 12]],
  gold: [[11, 2], [11, 3], [12, 2], [12, 3]],
};

export const CENTER: readonly [number, number] = [7, 7];

export const SEAT_COLOR: Record<Seat, string> = {
  pink: "#f65ea9",
  cyan: "#54d8e8",
  lime: "#b3f36b",
  gold: "#ffd36e",
};

export function yardOf(row: number, col: number): Seat | null {
  if (row < 6 && col < 6) return "pink";
  if (row < 6 && col > 8) return "cyan";
  if (row > 8 && col > 8) return "lime";
  if (row > 8 && col < 6) return "gold";
  return null;
}

export function seatsForCount(count: number): Seat[] {
  return count === 4 ? [...FOUR_SEATS] : ["pink", "lime"];
}
