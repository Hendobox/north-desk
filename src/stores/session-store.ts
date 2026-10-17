import { create } from "zustand";

import type { FundsPlay } from "@/games/queue/protocol";
import type { GameId, PlayMode, PlayerCount, StakePc } from "@/lib/games";
import type { AgeConfirmation, MatchDraft, ResponsibleLimits } from "@/types/domain";

interface SessionState {
  playMode: PlayMode;
  ageConfirmed: boolean;
  age: AgeConfirmation | null;
  limits: ResponsibleLimits;
  matchDraft: MatchDraft;
  fundsMatch: FundsPlay | null;
  seenDisconnectWarning: string | null;
  pendingReferralCode: string | null;
  setPlayMode: (mode: PlayMode) => void;
  confirmAge: (age: AgeConfirmation) => void;
  saveLimits: (limits: ResponsibleLimits) => void;
  saveMatchDraft: (draft: MatchDraft) => void;
  saveFundsMatch: (match: FundsPlay) => void;
  clearFundsMatch: () => void;
  acknowledgeDisconnectWarning: (warning: string) => void;
  setPendingReferralCode: (code: string | null) => void;
  setGame: (gameId: GameId) => void;
}

const defaultLimits: ResponsibleLimits = {
  dailyDepositPc: 1000,
  monthlyDepositPc: 5000,
  dailyLossPc: 200,
  botTier: 1,
  lossCapPc: 200,
  sessionReminder: true,
  exclusion: "7d",
  excludedUntil: null,
};

export const useSessionStore = create<SessionState>((set) => ({
  playMode: "fun",
  ageConfirmed: false,
  age: null,
  limits: defaultLimits,
  matchDraft: {
    gameId: "ludo",
    playMode: "funds",
    playerCount: 4,
    stakePc: 100,
  },
  fundsMatch: null,
  seenDisconnectWarning: null,
  pendingReferralCode: null,
  setPlayMode: (playMode) => set({ playMode }),
  confirmAge: (age) => set({ age, ageConfirmed: true, playMode: "funds" }),
  saveLimits: (limits) => set({ limits }),
  saveMatchDraft: (matchDraft) =>
    set({ matchDraft, playMode: matchDraft.playMode }),
  saveFundsMatch: (fundsMatch) => set({ fundsMatch }),
  clearFundsMatch: () => set({ fundsMatch: null }),
  acknowledgeDisconnectWarning: (seenDisconnectWarning) => set({ seenDisconnectWarning }),
  setPendingReferralCode: (pendingReferralCode) => set({ pendingReferralCode }),
  setGame: (gameId) =>
    set((state) => ({
      matchDraft: {
        ...state.matchDraft,
        gameId,
        playerCount: gameId === "chess" || gameId === "draft" ? 2 : state.matchDraft.playerCount,
      },
    })),
}));

export type { PlayerCount, StakePc };
