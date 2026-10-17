import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";

import { FUN_MODE_ONLY } from "@/config/features";
import { GIFT_EMOJIS, GIFT_PC, TIP_CHOICES, type TablePlayer, type TableServerMessage } from "@/games/table/protocol";
import type { TableChannel } from "@/services/table-channel";

const ACCOUNT = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function TableSocial({
  channel,
  youId,
  youName,
  fallback,
}: {
  channel: TableChannel | null;
  youId: string | null;
  youName: string;
  fallback: readonly { playerId: string; name: string; seat: string }[];
}) {
  const [players, setPlayers] = useState<TablePlayer[]>([]);
  const [target, setTarget] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    if (!channel) return;
    channel.announce(youName);
    return channel.onTable((message) => setNote(applyTable(message, youId, setPlayers)));
  }, [channel, youId, youName]);

  const seated = players.length > 0
    ? players
    : fallback.flatMap((player) => (ACCOUNT.test(player.playerId) && player.playerId !== youId ? [{ userId: player.playerId, name: player.name, seat: player.seat }] : []));
  const chosen = seated.find((player) => player.userId === target) ?? seated[0] ?? null;

  return (
    <View className="gap-2 rounded-2xl bg-card p-3 dark:bg-card-deep">
      <Text className="font-bold text-[12px] text-paper">Gifts and tips</Text>
      {chosen ? (
        <>
          <View className="flex-row flex-wrap gap-2">
            {seated.map((player) => {
              const active = player.userId === chosen.userId;
              return (
                <Pressable
                  key={player.userId}
                  accessibilityRole="button"
                  accessibilityLabel={`Send to ${player.name}`}
                  onPress={() => setTarget(player.userId)}
                  className={`rounded-full px-3 py-1.5 ${active ? "bg-lime" : "bg-field dark:bg-field-deep"}`}
                >
                  <Text className={`font-bold text-[12px] ${active ? "text-lime-ink" : "text-paper"}`} numberOfLines={1}>
                    {player.name}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <View className="flex-row flex-wrap gap-2">
            {GIFT_EMOJIS.map((emoji) => (
              <Pressable
                key={emoji}
                accessibilityRole="button"
                accessibilityLabel={FUN_MODE_ONLY ? `Send ${emoji}` : `Send ${emoji} for ${GIFT_PC} PC`}
                onPress={() => channel?.gift(chosen.userId, emoji)}
                className="h-10 w-10 items-center justify-center rounded-xl bg-field dark:bg-field-deep"
              >
                <Text className="text-[20px]">{emoji}</Text>
              </Pressable>
            ))}
          </View>
          <View className="flex-row flex-wrap gap-2">
            {TIP_CHOICES.map((amount) => (
              <Pressable
                key={amount}
                accessibilityRole="button"
                accessibilityLabel={FUN_MODE_ONLY ? `Tip ${amount}` : `Tip ${amount} PC`}
                onPress={() => channel?.tip(chosen.userId, amount)}
                className="rounded-xl bg-field px-3 py-2 dark:bg-field-deep"
              >
                <Text className="font-bold text-[12px] text-paper">Tip {amount}</Text>
              </Pressable>
            ))}
          </View>
          <Text className="font-body text-[11px] text-mist">
            {FUN_MODE_ONLY
              ? "A reaction is free. It reaches the other player. No coins move."
              : `A reaction is ${GIFT_PC} PC. It reaches the other player and leaves your wallet.`}
          </Text>
        </>
      ) : (
        <Text className="font-body text-[12px] text-mist">A gift needs another signed-in player at the table.</Text>
      )}
      {note ? <Text className="font-body text-[12px] text-gold">{note}</Text> : null}
    </View>
  );
}

function applyTable(message: TableServerMessage, youId: string | null, setPlayers: (players: TablePlayer[]) => void): string | null {
  if (message.type === "seated") {
    setPlayers(message.players.filter((player) => player.userId !== youId));
    return null;
  }
  if (message.type === "rejected") return message.message;
  const verb = message.kind === "gift"
    ? message.amountPc > 0 ? `${message.emoji ?? "A gift"} · ${message.amountPc} PC` : `${message.emoji ?? "A gift"}`
    : message.amountPc > 0 ? `Tip · ${message.amountPc} PC` : "Tip";
  if (message.fromUserId === youId) return `You sent ${verb} to ${message.toName}.`;
  if (message.toUserId === youId) return `${message.fromName} sent you ${verb}.`;
  return `${message.fromName} sent ${verb} to ${message.toName}.`;
}
