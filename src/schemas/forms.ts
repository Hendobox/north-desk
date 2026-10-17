import { z } from "zod";

import { STAKE_OPTIONS, type StakePc } from "@/lib/games";
import { ageInYears, isLicensedCountry, LICENSED_REGIONS, parseDateOfBirth } from "@/lib/regions";

export const signInSchema = z
  .object({
    mode: z.union([z.literal("sign-in"), z.literal("sign-up")]),
    displayName: z.string(),
    email: z.string().trim().email("Enter a valid email"),
    password: z.string().min(8, "Use at least 8 characters"),
    referralCode: z.string().optional().default(""),
  })
  .superRefine((value, ctx) => {
    if (value.mode === "sign-up" && value.displayName.trim().length < 2) {
      ctx.addIssue({
        code: "custom",
        path: ["displayName"],
        message: "Enter the name friends should see",
      });
    }
  });

export type SignInValues = z.infer<typeof signInSchema>;

export const ageVerificationSchema = z
  .object({
    dateOfBirth: z.string().trim().min(1, "Enter your date of birth"),
    countryCode: z.string().min(1, "Choose a country"),
    locationLabel: z.string().trim().min(2, "Enter your current location"),
    locationAllowed: z.boolean(),
    declared: z.boolean(),
  })
  .superRefine((value, ctx) => {
    const born = parseDateOfBirth(value.dateOfBirth);
    if (!born) {
      ctx.addIssue({
        code: "custom",
        path: ["dateOfBirth"],
        message: "Use a date like 14 June 1998",
      });
      return;
    }
    if (!isLicensedCountry(value.countryCode)) {
      ctx.addIssue({
        code: "custom",
        path: ["countryCode"],
        message: "Funds play is not available in this region yet.",
      });
      return;
    }
    const minimum = LICENSED_REGIONS[value.countryCode].minAge;
    if (ageInYears(born) < minimum) {
      ctx.addIssue({
        code: "custom",
        path: ["dateOfBirth"],
        message: `Funds play requires age ${minimum} or older here.`,
      });
    }
    if (!value.locationAllowed) {
      ctx.addIssue({
        code: "custom",
        path: ["locationAllowed"],
        message: "Location check is required for funds play.",
      });
    }
    if (!value.declared) {
      ctx.addIssue({
        code: "custom",
        path: ["declared"],
        message: "Confirm you meet the legal age in your location.",
      });
    }
  });

export type AgeVerificationValues = z.infer<typeof ageVerificationSchema>;

export const limitsSchema = z.object({
  dailyDepositPc: z.number().int().positive(),
  monthlyDepositPc: z.number().int().positive(),
  dailyLossPc: z.number().int().positive(),
  sessionReminder: z.boolean(),
  exclusion: z.union([z.literal("24h"), z.literal("7d"), z.literal("6m")]),
});

export type LimitsValues = z.infer<typeof limitsSchema>;

export const matchSetupSchema = z
  .object({
    gameId: z.union([
      z.literal("ludo"),
      z.literal("chess"),
      z.literal("whot"),
      z.literal("draft"),
    ]),
    playMode: z.union([z.literal("fun"), z.literal("funds")]),
    playerCount: z.union([z.literal(2), z.literal(4)]),
    stakePc: z.number().int().refine((value): value is StakePc => (STAKE_OPTIONS as readonly number[]).includes(value), "Choose a stake tier."),
  })
  .superRefine((value, ctx) => {
    const fourPlayer = value.gameId === "ludo" || value.gameId === "whot";
    if (value.playerCount === 4 && !fourPlayer) {
      ctx.addIssue({
        code: "custom",
        path: ["playerCount"],
        message: "This game is two players only.",
      });
    }
  });

export type MatchSetupValues = z.infer<typeof matchSetupSchema>;
