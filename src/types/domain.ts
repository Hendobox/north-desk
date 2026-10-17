import type { GameId, PlayMode, PlayerCount, StakePc } from "@/lib/games";

export interface Profile {
  id: string;
  displayName: string;
  handle: string;
  city: string;
  countryCode: string;
  joinedLabel: string;
  level: number;
  levelLabel: string;
  verified: boolean;
  ageConfirmed: boolean;
  gamesPlayed: number;
  wins: number;
  winRateLabel: string;
  weeklyRank: number | null;
  weeklyXp: number;
  rankDeltaLabel: string;
}

export interface GameStat {
  gameId: GameId;
  wins: number;
  played: number;
}

export interface WalletSnapshot {
  balancePc: number;
  inPlayPc: number;
  depositedTodayPc: number;
  dailyDepositLimitPc: number;
  cardLabel: string;
}

export interface WalletTransaction {
  id: string;
  kind: string;
  title: string;
  detail: string;
  amountPc: number;
  direction: "credit" | "debit";
  status: string;
  createdAt: string;
  note?: string | null;
}

export interface CoinPackage {
  id?: string;
  pc: number;
  ngn: number;
}

export interface LeaderboardPlayer {
  rank: number | null;
  name: string;
  xp: number;
  initial?: string;
  you?: boolean;
  deltaLabel?: string;
}

export interface LeaderboardSnapshot {
  seasonLabel: string;
  endsLabel: string;
  podium: LeaderboardPlayer[];
  rows: LeaderboardPlayer[];
  you: LeaderboardPlayer;
  emptyLabel?: string;
}

export interface MatchDraft {
  gameId: GameId;
  playMode: PlayMode;
  playerCount: PlayerCount;
  stakePc: StakePc;
}

export interface AgeConfirmation {
  dateOfBirth: string;
  countryCode: string;
  locationLabel: string;
  locationAllowed: boolean;
}

export interface ResponsibleLimits {
  dailyDepositPc: number;
  monthlyDepositPc: number;
  dailyLossPc: number;
  botTier: 1 | 2 | 3 | 4 | 5;
  lossCapPc: number;
  sessionReminder: boolean;
  exclusion: "24h" | "7d" | "6m";
  excludedUntil: string | null;
}
