import { ArrowUpRight, Plus, Wallet } from "lucide-react-native";
import { useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";

import { AppHeader } from "@/components/app-header";
import { FUN_MODE_ONLY } from "@/config/features";
import { PrimaryButton } from "@/components/buttons";
import { SafetyLink } from "@/components/safety-link";
import { Screen } from "@/components/screen";
import { useAgeStatus, useCoinPackages, useLimits, useTransactions, useWallet } from "@/hooks/use-catalog";
import { formatNaira, formatNairaFromPc, formatPc } from "@/lib/games";
import { useResponsive } from "@/lib/layout";
import { queryClient } from "@/lib/query-client";
import { isExcludedUntil } from "@/lib/dates";
import { FEATURE_REAL_MONEY, PaymentNotConfiguredError, payments } from "@/services/payments";
import { router } from "expo-router";

export default function WalletScreen() {
  const age = useAgeStatus();
  const ageConfirmed = age.data?.confirmed ?? false;
  const excluded = isExcludedUntil(age.data?.excludedUntil ?? null);
  const wallet = useWallet();
  const packages = useCoinPackages();
  const limits = useLimits();
  const transactions = useTransactions();
  const [selectedPc, setSelectedPc] = useState<number | null>(null);
  const [withdrawPc, setWithdrawPc] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const { fontSize } = useResponsive();
  const balance = wallet.data?.balancePc ?? 0;
  const selected = packages.data?.find((item) => item.pc === selectedPc) ?? packages.data?.[0];
  const deposited = wallet.data?.depositedTodayPc ?? 0;
  const dailyLimit = wallet.data?.dailyDepositLimitPc ?? 0;
  const remaining = Math.max(0, dailyLimit - deposited);
  const eyebrow = FUN_MODE_ONLY
    ? "Play coins"
    : age.data?.verified
      ? "Funds · Verified account"
      : ageConfirmed
        ? "Funds · Age confirmed"
        : "Funds · Age check needed";

  const buy = async () => {
    if (!ageConfirmed) {
      router.push("/age-verification");
      return;
    }
    if (excluded) {
      setNotice("Funds play is paused until your self-exclusion ends. Withdrawals stay available.");
      return;
    }
    if (!selected?.id) {
      setNotice("No coin package is listed.");
      return;
    }
    setBusy(true);
    try {
      const moved = await payments.purchase_coins(selected.id);
      setNotice(moved.staging ? `Test mode — ${formatPc(selected.pc)} added. No payment was taken.` : `Added ${formatPc(selected.pc)}.`);
      await queryClient.invalidateQueries({ queryKey: ["wallet"] });
      await queryClient.invalidateQueries({ queryKey: ["transactions"] });
    } catch (error) {
      setNotice(error instanceof PaymentNotConfiguredError ? error.message : error instanceof Error ? error.message : "Purchase could not start.");
    } finally {
      setBusy(false);
    }
  };

  const withdraw = async () => {
    if (FEATURE_REAL_MONEY) {
      setNotice("Withdrawals are not available yet.");
      return;
    }
    if (!ageConfirmed) {
      router.push("/age-verification");
      return;
    }
    if (!limits.data || limits.data.dailyLossPc <= 0) {
      setNotice("Set a responsible-gaming limit before you withdraw.");
      router.push("/responsible-gaming");
      return;
    }
    const amountPc = Number(withdrawPc);
    if (!Number.isInteger(amountPc) || amountPc <= 0) {
      setNotice("Enter an amount to withdraw.");
      return;
    }
    setBusy(true);
    try {
      const moved = await payments.withdraw_coins(amountPc);
      setNotice(moved.staging ? `Test mode — ${formatPc(amountPc)} withdrawn. No payout was sent.` : `Withdrew ${formatPc(amountPc)}.`);
      await queryClient.invalidateQueries({ queryKey: ["wallet"] });
      await queryClient.invalidateQueries({ queryKey: ["transactions"] });
    } catch (error) {
      setNotice(error instanceof PaymentNotConfiguredError ? error.message : error instanceof Error ? error.message : "Withdrawal could not start.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen edges={["top"]} header={<AppHeader eyebrow={eyebrow} title="Your wallet" />}>
        <View className="gap-1.5 rounded-3xl bg-violet p-5">
          <View className="flex-row items-start justify-between">
            <Text className="font-body text-[12px] text-paper">Available funds</Text>
            <Wallet color="#fcfaff" size={22} />
          </View>
          <Text className="font-display text-paper" numberOfLines={1} adjustsFontSizeToFit style={{ fontSize: fontSize.hero }}>
            {formatPc(balance)}
          </Text>
          <View className="flex-row items-center justify-between">
            <Text className="font-body text-[12px] text-paper">{formatNairaFromPc(balance)} equivalent</Text>
            <Text className="font-body text-[11px] text-paper">In play: {wallet.data?.inPlayPc ?? 0} PC</Text>
          </View>
        </View>
        <Pressable onPress={() => router.push("/referral")} className="rounded-2xl bg-card px-4 py-4 dark:bg-card-deep">
          <Text className="font-bold text-[14px] text-paper">Your referral code</Text>
          <Text className="font-body text-[12px] text-mist">You earn 0.5% of a referred friend's winnings, paid as play coins.</Text>
        </Pressable>
        {FUN_MODE_ONLY ? (
          <View className="rounded-3xl bg-lime px-4 py-4">
            <Text className="font-display-extra text-[18px] text-lime-ink">Play coins only</Text>
            <Text className="font-body text-[12px] text-lime-ink">Purchases, withdrawals, and staked tables are turned off.</Text>
          </View>
        ) : null}
        {FUN_MODE_ONLY ? null : (
        <View className="gap-2.5 rounded-3xl bg-card p-[18px] dark:bg-card-deep">
          <View className="flex-row items-start justify-between">
            <Text className="font-display-extra text-[20px] text-paper">Buy Play coins</Text>
            <Text className="font-body text-[11px] text-mist">1 PC = ₦10</Text>
          </View>
          {FEATURE_REAL_MONEY ? null : (
            <Text className="font-bold text-[12px] text-gold">Test mode — no real payment.</Text>
          )}
          {(packages.data ?? []).length === 0 ? (
            <Text className="font-body text-[12px] text-mist">No coin packages are listed.</Text>
          ) : null}
          <View className="flex-row flex-wrap gap-2">
            {(packages.data ?? []).map((item) => {
              const active = item.pc === selected?.pc;
              return (
                <Pressable
                  key={item.pc}
                  onPress={() => setSelectedPc(item.pc)}
                  className={`h-[58px] basis-[31%] grow items-center justify-center gap-1 rounded-xl border ${
                    active ? "border-2 border-lime bg-field" : "border-track bg-ink dark:bg-ink-deep"
                  }`}
                >
                  <Text className={`font-bold text-[14px] ${active ? "text-lime" : "text-paper"}`}>{item.pc} PC</Text>
                  <Text className="font-body text-[11px] text-mist">{formatNaira(item.ngn)}</Text>
                </Pressable>
              );
            })}
          </View>
          {selected ? (
            <Text className="font-body text-[11px] text-mist">
              {wallet.data?.cardLabel ?? "No card on file"} · Total {formatNaira(selected.ngn)} · No purchase fee
            </Text>
          ) : null}
          <PrimaryButton
            label={busy ? "Working" : !selected ? "No package listed" : ageConfirmed ? `Confirm ${formatNaira(selected.ngn)} purchase` : "Verify age to buy funds"}
            onPress={buy}
            disabled={busy || !selected}
          />
          {wallet.data ? (
            <Text className="font-body text-[10px] text-mist">
              Today: {deposited.toLocaleString("en-NG")} / {dailyLimit.toLocaleString("en-NG")} PC deposited · {remaining.toLocaleString("en-NG")} PC remaining. Resets at midnight WAT.
            </Text>
          ) : null}
        </View>
        )}
        {notice ? <Text className="font-body text-[12px] text-gold">{notice}</Text> : null}
        {FUN_MODE_ONLY ? null : FEATURE_REAL_MONEY ? (
          <View className="gap-1 rounded-2xl bg-card px-4 py-4 dark:bg-card-deep">
            <Text className="font-bold text-[14px] text-paper">Withdraw funds</Text>
            <Text className="font-body text-[12px] text-mist">Withdrawals are not available yet.</Text>
          </View>
        ) : (
          <View className="gap-2.5 rounded-2xl bg-card px-4 py-4 dark:bg-card-deep">
            <Text className="font-bold text-[14px] text-paper">Withdraw funds</Text>
            <Text className="font-bold text-[12px] text-gold">Test mode — no real payment.</Text>
            <TextInput
              value={withdrawPc}
              onChangeText={setWithdrawPc}
              keyboardType="number-pad"
              placeholder="Amount in PC"
              placeholderTextColor="#beb3d4"
              className="h-12 rounded-xl bg-field px-3 font-bold text-[16px] text-paper dark:bg-field-deep"
            />
            <PrimaryButton label={busy ? "Working" : `Withdraw ${withdrawPc || "0"} PC`} onPress={withdraw} disabled={busy} />
          </View>
        )}
        <View className="gap-2.5">
          <View className="flex-row items-center justify-between">
            <Text className="font-display-extra text-[19px] text-paper">Recent activity</Text>
            <Text className="font-semibold text-[11px] text-lime">View all</Text>
          </View>
          {(transactions.data ?? []).length === 0 ? (
            <Text className="font-body text-[12px] text-mist">No wallet activity yet.</Text>
          ) : (
            (transactions.data ?? []).map((item) => (
            <Pressable
              key={item.id}
              disabled={item.kind !== "referral_credit"}
              onPress={() => router.push("/referral")}
              className={`flex-row items-center gap-2.5 ${item.kind === "notice" ? "min-h-[43px] py-1" : "h-[43px]"}`}
            >
              <View className="h-[34px] w-[34px] items-center justify-center rounded-[11px] bg-field dark:bg-field-deep">
                {item.direction === "credit" ? (
                  <Plus color="#b3f36b" size={17} />
                ) : (
                  <ArrowUpRight color="#fcfaff" size={17} />
                )}
              </View>
              <View className="flex-1">
                <Text className="font-semibold text-[12px] text-paper" numberOfLines={item.kind === "notice" ? 3 : 1}>{item.title}</Text>
                <Text className="font-body text-[9px] text-mist">{item.detail}</Text>
              </View>
              {item.kind === "notice" ? null : (
                <Text className={`font-bold text-[12px] ${item.direction === "credit" ? "text-lime" : "text-paper"}`}>
                  {item.direction === "credit" ? "+" : "−"}
                  {item.amountPc.toLocaleString("en-NG")} PC
                </Text>
              )}
            </Pressable>
            ))
          )}
        </View>
        <SafetyLink note="PC = Play coins · 1 PC = ₦10 · Funds play has risk." />
    </Screen>
  );
}
