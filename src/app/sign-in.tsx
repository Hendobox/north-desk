import { zodResolver } from "@hookform/resolvers/zod";
import { Redirect, router, useLocalSearchParams } from "expo-router";
import { useEffect, useState, type ReactNode } from "react";
import { Controller, useForm } from "react-hook-form";
import { Pressable, Text, TextInput, View } from "react-native";

import { AppHeader } from "@/components/app-header";
import { PrimaryButton } from "@/components/buttons";
import { Screen } from "@/components/screen";
import { useAgeStatus } from "@/hooks/use-catalog";
import { useAuth } from "@/providers/auth-provider";
import { signInSchema, type SignInValues } from "@/schemas/forms";
import { fetchAgeStatus } from "@/services/account";
import { signInWithEmail, signUpWithEmail } from "@/services/auth";
import { applyReferralCode } from "@/services/referrals";
import { useSessionStore } from "@/stores/session-store";

export default function SignInScreen() {
  const params = useLocalSearchParams<{ intent?: string }>();
  const intent = params.intent === "funds" ? "funds" : "fun";
  const { configured, ready, session } = useAuth();
  const setPlayMode = useSessionStore((state) => state.setPlayMode);
  const pendingReferralCode = useSessionStore((state) => state.pendingReferralCode);
  const setPendingReferralCode = useSessionStore((state) => state.setPendingReferralCode);
  const [notice, setNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const { control, handleSubmit, watch, setValue, formState } = useForm<SignInValues>({
    resolver: zodResolver(signInSchema),
    defaultValues: {
      mode: "sign-up",
      displayName: "",
      email: "",
      password: "",
      referralCode: pendingReferralCode ?? "",
    },
  });
  const mode = watch("mode");
  const age = useAgeStatus();

  useEffect(() => {
    if (!pendingReferralCode) return;
    setValue("mode", "sign-up");
    setValue("referralCode", pendingReferralCode);
  }, [pendingReferralCode, setValue]);

  if (ready && session) {
    if (intent === "fun") {
      return <Redirect href="/lobby" />;
    }
    if (age.isPending) {
      return null;
    }
    return <Redirect href={age.data?.confirmed ? "/lobby" : "/age-verification"} />;
  }

  const continueAfterAuth = async (nextUserId: string) => {
    setPlayMode(intent);
    if (intent === "funds") {
      const status = await fetchAgeStatus(nextUserId);
      router.replace(status.confirmed ? "/lobby" : "/age-verification");
      return;
    }
    router.replace("/lobby");
  };

  const onSubmit = handleSubmit(async (values) => {
    setNotice(null);
    setSubmitting(true);
    try {
      if (values.mode === "sign-up") {
        const result = await signUpWithEmail(values);
        if (!result.session) {
          setNotice(
            values.referralCode.trim()
              ? "Check your email to confirm the account, then sign in. The referral code was not applied yet."
              : "Check your email to confirm the account, then sign in.",
          );
          setValue("mode", "sign-in");
          return;
        }
        if (values.referralCode.trim()) {
          try {
            await applyReferralCode(result.session.user.id, values.referralCode);
            setPendingReferralCode(null);
          } catch (error) {
            setPendingReferralCode(null);
            setNotice(
              `${error instanceof Error ? error.message : "That referral code was not applied."} Your account was created.`,
            );
            setValue("mode", "sign-in");
            return;
          }
        }
        await continueAfterAuth(result.session.user.id);
        return;
      }
      const result = await signInWithEmail(values);
      if (!result.session) {
        setNotice("Sign-in did not return a session.");
        return;
      }
      await continueAfterAuth(result.session.user.id);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Sign-in could not finish.");
    } finally {
      setSubmitting(false);
    }
  });

  return (
    <Screen header={<AppHeader eyebrow="Arenathron" title={mode === "sign-up" ? "Create account" : "Sign in"} showBack />}>
      <Text className="font-body text-[13px] leading-5 text-mist">
        {intent === "funds"
          ? "Funds play starts with an account, then an age and location check."
          : "An account keeps your table, limits, and wallet on this player."}
      </Text>
      {configured ? null : (
        <Text className="font-body text-[12px] leading-5 text-gold">
          Add EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY in .env, then restart Expo. Sign-in stays closed until those keys are set.
        </Text>
      )}
      <View className="flex-row gap-1 rounded-2xl bg-card p-[5px] dark:bg-card-deep">
        {(
          [
            { id: "sign-up", label: "Create account" },
            { id: "sign-in", label: "Sign in" },
          ] as const
        ).map((item) => {
          const active = mode === item.id;
          return (
            <Pressable
              key={item.id}
              accessibilityRole="button"
              onPress={() => setValue("mode", item.id)}
              className={`h-[35px] flex-1 items-center justify-center rounded-xl ${active ? "bg-violet" : ""}`}
            >
              <Text className={`font-bold text-[12px] ${active ? "text-paper" : "text-mist"}`}>{item.label}</Text>
            </Pressable>
          );
        })}
      </View>
      {mode === "sign-up" ? (
        <Field label="Display name" error={formState.errors.displayName?.message}>
          <Controller
            control={control}
            name="displayName"
            render={({ field: { onChange, onBlur, value } }) => (
              <TextInput
                value={value}
                onChangeText={onChange}
                onBlur={onBlur}
                placeholder="Your name"
                placeholderTextColor="#beb3d4"
                autoCapitalize="words"
                className="h-[52px] rounded-2xl bg-field px-3.5 font-semibold text-[14px] text-paper dark:bg-field-deep"
              />
            )}
          />
        </Field>
      ) : null}
      <Field label="Email" error={formState.errors.email?.message}>
        <Controller
          control={control}
          name="email"
          render={({ field: { onChange, onBlur, value } }) => (
            <TextInput
              value={value}
              onChangeText={onChange}
              onBlur={onBlur}
              placeholder="you@email.com"
              placeholderTextColor="#beb3d4"
              autoCapitalize="none"
              autoComplete="email"
              keyboardType="email-address"
              className="h-[52px] rounded-2xl bg-field px-3.5 font-semibold text-[14px] text-paper dark:bg-field-deep"
            />
          )}
        />
      </Field>
      {mode === "sign-up" ? (
        <Field label="Referral code" error={formState.errors.referralCode?.message}>
          <Controller
            control={control}
            name="referralCode"
            render={({ field: { onChange, onBlur, value } }) => (
              <TextInput
                value={value}
                onChangeText={(next) => onChange(next.toUpperCase())}
                onBlur={onBlur}
                placeholder="Optional"
                placeholderTextColor="#beb3d4"
                autoCapitalize="characters"
                autoCorrect={false}
                className="h-[52px] rounded-2xl bg-field px-3.5 font-semibold text-[14px] text-paper dark:bg-field-deep"
              />
            )}
          />
        </Field>
      ) : null}
      <Field label="Password" error={formState.errors.password?.message}>
        <Controller
          control={control}
          name="password"
          render={({ field: { onChange, onBlur, value } }) => (
            <TextInput
              value={value}
              onChangeText={onChange}
              onBlur={onBlur}
              placeholder="At least 8 characters"
              placeholderTextColor="#beb3d4"
              secureTextEntry
              autoCapitalize="none"
              className="h-[52px] rounded-2xl bg-field px-3.5 font-semibold text-[14px] text-paper dark:bg-field-deep"
            />
          )}
        />
      </Field>
      {notice ? <Text className="font-body text-[12px] text-gold">{notice}</Text> : null}
      <PrimaryButton
        label={submitting ? "Please wait" : mode === "sign-up" ? "Create account" : "Sign in"}
        disabled={!configured || submitting}
        onPress={onSubmit}
      />
    </Screen>
  );
}

function Field({ label, error, children }: { label: string; error?: string; children: ReactNode }) {
  return (
    <View className="gap-1.5">
      <Text className="font-bold text-[12px] text-paper">{label}</Text>
      {children}
      {error ? <Text className="font-body text-[11px] text-gold">{error}</Text> : null}
    </View>
  );
}
