import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";

import { AppHeader } from "@/components/app-header";
import { Screen } from "@/components/screen";
import { formatPc } from "@/lib/games";
import { fetchLiveTables, type LiveTable } from "@/services/spectate";

export default function SpectateListScreen() {
  const [tables, setTables] = useState<LiveTable[]>([]);
  const [notice, setNotice] = useState("Looking for live tables…");

  useEffect(() => {
    let gone = false;
    void fetchLiveTables()
      .then((rows) => {
        if (gone) return;
        setTables(rows);
        setNotice(rows.length === 0 ? "No live funds table right now." : "");
      })
      .catch(() => {
        if (!gone) setNotice("Live tables could not be loaded.");
      });
    return () => {
      gone = true;
    };
  }, []);

  return (
    <Screen header={<AppHeader eyebrow="Front row" title="Live tables" showBack />}>
      {notice ? <Text className="font-body text-[13px] text-mist">{notice}</Text> : null}
      {tables.map((table) => (
        <Pressable
          key={table.id}
          accessibilityRole="button"
          accessibilityLabel={`Watch ${table.gameId}`}
          onPress={() => router.push(`/spectate/${table.id}`)}
          className="gap-1 rounded-3xl bg-card p-4 dark:bg-card-deep"
        >
          <Text className="font-display text-[20px] text-paper" numberOfLines={1}>
            {label(table.gameId)} · {table.mode === "funds" ? formatPc(table.stakePc) : "Fun"}
          </Text>
          <Text className="font-body text-[12px] text-mist" numberOfLines={2}>
            {table.seats.map((seat) => seat.name).join(" vs ") || "Seats are opening"}
          </Text>
        </Pressable>
      ))}
    </Screen>
  );
}

function label(gameId: string): string {
  return gameId.charAt(0).toUpperCase() + gameId.slice(1);
}
