export const GAMES = {
  ludo: {
    id: "ludo",
    label: "Ludo",
    playersLabel: "2 or 4 players",
    online: 486,
    maxPlayers: 4,
  },
  chess: {
    id: "chess",
    label: "Chess",
    playersLabel: "2 players",
    online: 212,
    maxPlayers: 2,
  },
  whot: {
    id: "whot",
    label: "Whot",
    playersLabel: "2 or 4 players",
    online: 354,
    maxPlayers: 4,
  },
  draft: {
    id: "draft",
    label: "Draft",
    playersLabel: "2 players",
    online: 196,
    maxPlayers: 2,
  },
} as const;

export type GameId = keyof typeof GAMES;

export const GAME_ORDER: GameId[] = ["ludo", "chess", "whot", "draft"];

export function isGameId(value: string): value is GameId {
  return Object.prototype.hasOwnProperty.call(GAMES, value);
}

export { STAKE_CHOICES as STAKE_OPTIONS, type QueueStake as StakePc } from "@/games/queue/protocol";

export const PLAYER_COUNTS = [2, 4] as const;
export type PlayerCount = (typeof PLAYER_COUNTS)[number];

export type PlayMode = "fun" | "funds";

export const NAIRA_PER_PC = 10;
export const PLATFORM_FEE_RATE = 0.05;

export interface StakeSummary {
  pool: number;
  fee: number;
  winnerReceives: number;
  netGain: number;
}

export function summarizeStake(stakePc: number, playerCount: number): StakeSummary {
  const pool = stakePc * playerCount;
  const fee = Math.round(pool * PLATFORM_FEE_RATE);
  const winnerReceives = pool - fee;
  return {
    pool,
    fee,
    winnerReceives,
    netGain: winnerReceives - stakePc,
  };
}

export function formatPc(amount: number): string {
  return `${amount.toLocaleString("en-NG")} PC`;
}

export function formatNairaFromPc(amountPc: number): string {
  return `₦${(amountPc * NAIRA_PER_PC).toLocaleString("en-NG")}`;
}

export function formatNaira(amountNgn: number): string {
  return `₦${amountNgn.toLocaleString("en-NG")}`;
}
