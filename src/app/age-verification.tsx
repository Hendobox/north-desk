import { zodResolver } from "@hookform/resolvers/zod";
import { router } from "expo-router";
import {
  ArrowRight,
  CalendarDays,
  Check,
  ChevronDown,
  LocateFixed,
  MapPin,
  ShieldCheck,
} from "lucide-react-native";
import { useState, type ReactNode } from "react";
import { Controller, useForm } from "react-hook-form";
import { Pressable, Text, TextInput, View } from "react-native";

import { AppHeader } from "@/components/app-header";
import { PrimaryButton, SecondaryButton } from "@/components/buttons";
import { Screen } from "@/components/screen";
import { useAuth } from "@/providers/auth-provider";
import { queryClient } from "@/lib/query-client";
import { COUNTRY_OPTIONS } from "@/lib/regions";
import { ageVerificationSchema, type AgeVerificationValues } from "@/schemas/forms";
import { saveAgeVerification } from "@/services/account";
import { useSessionStore } from "@/stores/session-store";
import { Redirect } from "expo-router";

export default function AgeVerificationScreen() {
  const { ready, session, userId } = useAuth();
  const setPlayMode = useSessionStore((state) => state.setPlayMode);
  const [countryOpen, setCountryOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const {
    control,
    handleSubmit,
    setValue,
    watch,
    formState: { errors },
  } = useForm<AgeVerificationValues>({
    resolver: zodResolver(ageVerificationSchema),
    defaultValues: {
      dateOfBirth: "",
      countryCode: "NG",
      locationLabel: "",
      locationAllowed: false,
      declared: false,
    },
  });
  const countryCode = watch("countryCode");
  const locationAllowed = watch("locationAllowed");
  const declared = watch("declared");
  const countryLabel = COUNTRY_OPTIONS.find((option) => option.code === countryCode)?.label ?? "Nigeria";

  const onSubmit = handleSubmit(async (values) => {
    if (!userId) {
      return;
    }
    setSaving(true);
    setNotice(null);
    try {
      await saveAgeVerification(userId, values);
      await queryClient.invalidateQueries({ queryKey: ["age", userId] });
      await queryClient.invalidateQueries({ queryKey: ["profile", userId] });
      setPlayMode("funds");
      router.push("/responsible-gaming");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Eligibility could not be saved.");
    } finally {
      setSaving(false);
    }
  });

  if (!ready) {
    return null;
  }
  if (!session) {
    return <Redirect href={"/sign-in?intent=funds" as "/"} />;
  }

  return (
    <Screen header={<AppHeader eyebrow="Fun first. Funds when eligible." title="Let’s check eligibility" showBack />}>
        <View className="flex-row gap-1.5">
          <Step label="1 · Age & location" active />
          <Step label="2 · Identity" />
          <Step label="3 · Review" />
        </View>
        <View className="gap-3 rounded-3xl bg-card p-[18px] dark:bg-card-deep">
          <View className="flex-row items-center gap-3">
            <View className="h-[50px] w-[50px] items-center justify-center rounded-2xl bg-field dark:bg-field-deep">
              <ShieldCheck color="#b3f36b" size={28} />
            </View>
            <View className="gap-1">
              <Text className="font-display-extra text-[20px] text-paper">Play safely. Play legally.</Text>
              <View className="self-start rounded-full bg-field px-2.5 py-1.5 dark:bg-field-deep">
                <Text className="font-bold text-[11px] text-gold">FUNDS FEATURES LOCKED</Text>
              </View>
            </View>
          </View>
          <Text className="font-body text-[12px] leading-[18px] text-mist">
            The legal age and availability depend on where you are. We check your date of birth, identity and current location before enabling funds play.
          </Text>
        </View>
        <Field label="Date of birth" error={errors.dateOfBirth?.message}>
          <Controller
            control={control}
            name="dateOfBirth"
            render={({ field: { onChange, onBlur, value } }) => (
              <View className="h-[52px] flex-row items-center justify-between rounded-2xl bg-field px-3.5 dark:bg-field-deep">
                <TextInput
                  value={value}
                  onChangeText={onChange}
                  onBlur={onBlur}
                  placeholder="14 June 1998"
                  placeholderTextColor="#beb3d4"
                  className="flex-1 font-semibold text-[14px] text-paper"
                />
                <CalendarDays color="#beb3d4" size={18} />
              </View>
            )}
          />
        </Field>
        <Field label="Country / region" error={errors.countryCode?.message}>
          <Pressable
            accessibilityRole="button"
            onPress={() => setCountryOpen((open) => !open)}
            className="h-[52px] flex-row items-center justify-between rounded-2xl bg-field px-3.5 dark:bg-field-deep"
          >
            <Text className="font-semibold text-[14px] text-paper">{countryLabel}</Text>
            <ChevronDown color="#beb3d4" size={18} />
          </Pressable>
          {countryOpen ? (
            <View className="gap-1.5">
              {COUNTRY_OPTIONS.map((option) => (
                <Pressable
                  key={option.code}
                  onPress={() => {
                    setValue("countryCode", option.code, { shouldValidate: true });
                    setCountryOpen(false);
                  }}
                  className="rounded-xl bg-field px-3.5 py-3 dark:bg-field-deep"
                >
                  <Text className="font-semibold text-[14px] text-paper">{option.label}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
        </Field>
        <Field label="Current location" error={errors.locationLabel?.message}>
          <Controller
            control={control}
            name="locationLabel"
            render={({ field: { onChange, onBlur, value } }) => (
              <View className="h-[52px] flex-row items-center justify-between rounded-2xl bg-field px-3.5 dark:bg-field-deep">
                <TextInput
                  value={value}
                  onChangeText={onChange}
                  onBlur={onBlur}
                  placeholder="Lagos, Nigeria"
                  placeholderTextColor="#beb3d4"
                  className="flex-1 font-semibold text-[14px] text-paper"
                />
                <MapPin color="#beb3d4" size={18} />
              </View>
            )}
          />
        </Field>
        <View className="gap-1">
          <Pressable
            accessibilityRole="button"
            onPress={() => setValue("locationAllowed", !locationAllowed, { shouldValidate: true })}
            className="flex-row items-center gap-2"
          >
            <LocateFixed color="#54d8e8" size={18} />
            <Text className="font-semibold text-[12px] text-cyan">Allow location check</Text>
            <View className="rounded-full bg-field px-2.5 py-1.5 dark:bg-field-deep">
              <Text className="font-bold text-[11px] text-mist">{locationAllowed ? "Allowed" : "Required"}</Text>
            </View>
          </Pressable>
          {errors.locationAllowed ? (
            <Text className="font-body text-[11px] text-gold">{errors.locationAllowed.message}</Text>
          ) : null}
        </View>
        <View className="gap-1">
          <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: declared }}
            onPress={() => setValue("declared", !declared, { shouldValidate: true })}
            className="flex-row items-start gap-2.5"
          >
            <View className={`h-[22px] w-[22px] items-center justify-center rounded-md ${declared ? "bg-lime" : "bg-field"}`}>
              {declared ? <Check color="#193016" size={15} /> : null}
            </View>
            <Text className="flex-1 font-body text-[12px] leading-[18px] text-paper">
              I confirm these details are mine and I meet the legal gambling age in my location. Approval is still required.
            </Text>
          </Pressable>
          {errors.declared ? <Text className="font-body text-[11px] text-gold">{errors.declared.message}</Text> : null}
        </View>
        {notice ? <Text className="font-body text-[12px] text-gold">{notice}</Text> : null}
        <PrimaryButton
          label={saving ? "Saving" : "Continue to identity check"}
          icon={<ArrowRight color="#193016" size={22} />}
          disabled={saving}
          onPress={onSubmit}
        />
        <SecondaryButton
          label="Not now · play for fun"
          onPress={() => {
            setPlayMode("fun");
            router.replace("/lobby");
          }}
        />
        <Text className="text-center font-body text-[10px] leading-[15px] text-mist">
          Your details are used for eligibility checks.{"\n"}Privacy policy · Responsible gaming
        </Text>
    </Screen>
  );
}

function Step({ label, active = false }: { label: string; active?: boolean }) {
  return (
    <View className={`flex-1 items-center rounded-[10px] py-[9px] ${active ? "bg-violet" : "bg-card dark:bg-card-deep"}`}>
      <Text className={`font-bold text-[10px] ${active ? "text-paper" : "text-mist"}`}>{label}</Text>
    </View>
  );
}

function Field({
  label,
  error,
  children,
}: {
  label: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <View className="gap-1.5">
      <Text className="font-semibold text-[12px] text-mist">{label}</Text>
      {children}
      {error ? <Text className="font-body text-[11px] text-gold">{error}</Text> : null}
    </View>
  );
}
