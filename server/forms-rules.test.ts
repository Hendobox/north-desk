import assert from "node:assert/strict";
import { register } from "node:module";
import test from "node:test";
register(new URL("./resolve-app.ts", import.meta.url).href, { parentURL: import.meta.url });

const adult = {
  dateOfBirth: "14 June 1998",
  countryCode: "NG",
  locationLabel: "Lagos, Nigeria",
  locationAllowed: true,
  declared: true,
};

test("sign-up, age, limits, and match setup validation", async () => {
  const { ageVerificationSchema, limitsSchema, matchSetupSchema, signInSchema } = await import("../src/schemas/forms.ts");
  assert.equal(signInSchema.safeParse({ mode: "sign-up", displayName: "A", email: "ada@example.com", password: "long-enough" }).success, false);
  assert.equal(signInSchema.safeParse({ mode: "sign-up", displayName: "Ada", email: "not-an-email", password: "long-enough" }).success, false);
  assert.equal(signInSchema.safeParse({ mode: "sign-up", displayName: "Ada", email: "ada@example.com", password: "short" }).success, false);
  assert.equal(signInSchema.safeParse({ mode: "sign-up", displayName: "Ada", email: "ada@example.com", password: "long-enough" }).success, true);
  assert.equal(signInSchema.safeParse({ mode: "sign-in", displayName: "", email: "ada@example.com", password: "long-enough" }).success, true);

  assert.equal(ageVerificationSchema.safeParse(adult).success, true);
  assert.equal(ageVerificationSchema.safeParse({ ...adult, dateOfBirth: "14/06/1998" }).success, false);
  assert.equal(ageVerificationSchema.safeParse({ ...adult, dateOfBirth: "14 June 2015" }).success, false);
  assert.equal(ageVerificationSchema.safeParse({ ...adult, countryCode: "GH" }).success, false);
  assert.equal(ageVerificationSchema.safeParse({ ...adult, locationLabel: "L" }).success, false);
  assert.equal(ageVerificationSchema.safeParse({ ...adult, locationAllowed: false }).success, false);
  assert.equal(ageVerificationSchema.safeParse({ ...adult, declared: false }).success, false);

  const limits = { dailyDepositPc: 1000, monthlyDepositPc: 5000, dailyLossPc: 200, sessionReminder: true, exclusion: "7d" };
  assert.equal(limitsSchema.safeParse(limits).success, true);
  assert.equal(limitsSchema.safeParse({ ...limits, dailyLossPc: 0 }).success, false);
  assert.equal(limitsSchema.safeParse({ ...limits, dailyDepositPc: 10.5 }).success, false);
  assert.equal(limitsSchema.safeParse({ ...limits, exclusion: "forever" }).success, false);

  assert.equal(matchSetupSchema.safeParse({ gameId: "whot", playMode: "fun", playerCount: 4, stakePc: 100 }).success, true);
  assert.equal(matchSetupSchema.safeParse({ gameId: "chess", playMode: "funds", playerCount: 4, stakePc: 50 }).success, false);
  assert.equal(matchSetupSchema.safeParse({ gameId: "draft", playMode: "fun", playerCount: 2, stakePc: 200 }).success, true);
});
