export const GIFT_EMOJIS = ["👏", "🔥", "😂", "🎉", "💜"] as const;
export const GIFT_PC = 10;
export const TIP_CHOICES = [10, 25, 50, 100] as const;

export type GiftEmoji = (typeof GIFT_EMOJIS)[number];

export interface TablePlayer {
  userId: string;
  name: string;
  seat: string;
}

export interface TableAnnounce {
  type: "announce";
  roomId: string;
  name: string;
}

export interface TableGift {
  type: "gift";
  roomId: string;
  toUserId: string;
  emoji: string;
}

export interface TableTip {
  type: "tip";
  roomId: string;
  toUserId: string;
  amountPc: number;
}

export type TableClientAction = TableAnnounce | TableGift | TableTip;

export interface TableSeatedMessage {
  type: "seated";
  roomId: string;
  players: TablePlayer[];
}

export interface TableMovedMessage {
  type: "moved";
  roomId: string;
  kind: "gift" | "tip";
  emoji: string | null;
  amountPc: number;
  fromUserId: string;
  toUserId: string;
  fromName: string;
  toName: string;
}

export interface TableRejectedMessage {
  type: "rejected";
  roomId: string;
  message: string;
}

export type TableServerMessage = TableSeatedMessage | TableMovedMessage | TableRejectedMessage;

export function isGiftEmoji(value: string): value is GiftEmoji {
  return (GIFT_EMOJIS as readonly string[]).includes(value);
}
