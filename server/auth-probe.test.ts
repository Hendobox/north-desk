import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import test from "node:test";

import { loadEnv } from "./env.ts";
import { weekStart } from "./record.ts";

const STAGING_REF = "xngmufrmnjdksapcnoxe";
const FIRST_EMAIL = "arenathron.staging.player@gmail.com";
const FIRST_NAME = "Staging Player";
const FIRST_HANDLE = "staging.player";
const STAGING_ACCOUNTS = [
  { email: "arenathron.staging.player@gmail.com", name: "Staging Player", handle: "staging.player", tier: 1, balance: 0, review: false },
  { email: "arenathron.staging.player1@gmail.com", name: "Staging Player 1", handle: "staging.player1", tier: 5, balance: 1000, review: false },
  { email: "arenathron.staging.player2@gmail.com", name: "Staging Player 2", handle: "staging.player2", tier: 3, balance: 1000, review: false },
  { email: "arenathron.staging.player3@gmail.com", name: "Staging Player 3", handle: "staging.player3", tier: 3, balance: 1000, review: false },
  { email: "arenathron.staging.player4@gmail.com", name: "Staging Player 4", handle: "staging.player4", tier: 5, balance: 1000, review: true },
  { email: "arenathron.staging.player5@gmail.com", name: "Staging Player 5", handle: "staging.player5", tier: 3, balance: 1000, review: false },
] as const;

loadEnv();

const url = process.env.EXPO_PUBLIC_SUPABASE_URL ?? "";
const publishable = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";
const secret = process.env.SUPABASE_SECRET_KEY ?? "";
const staging = url.includes(STAGING_REF) && publishable.startsWith("sb_publishable_") && secret.startsWith("sb_secret_");

function passwordFile() {
  return new URL("../.staging-accounts.json", import.meta.url);
}

function stagingPassword(): string {
  try {
    const saved = JSON.parse(readFileSync(passwordFile(), "utf8")) as { password?: string };
    if (saved.password && saved.password.length >= 8) return saved.password;
  } catch {
    // A new staging password is written below.
  }
  const password = `Stage-${randomBytes(9).toString("base64url")}`;
  writeFileSync(passwordFile(), JSON.stringify({ password, project: STAGING_REF }, null, 2));
  return password;
}

async function api(path: string, bearer: string, init?: RequestInit & { json?: unknown; apikey?: string }) {
  const response = await fetch(`${url}${path}`, {
    ...init,
    headers: {
      apikey: init?.apikey ?? bearer,
      Authorization: `Bearer ${bearer}`,
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
    body: init?.json === undefined ? init?.body : JSON.stringify(init.json),
  });
  const text = await response.text();
  const body = text ? (JSON.parse(text) as unknown) : null;
  return { status: response.status, body };
}

test("staging auth creates the staging players", { skip: staging ? false : "staging keys are not configured" }, async () => {
  const password = stagingPassword();

  const signedUp = await api("/auth/v1/signup", publishable, {
    method: "POST",
    json: { email: FIRST_EMAIL, password, data: { display_name: FIRST_NAME, handle: FIRST_HANDLE } },
  });
  const signedUpBody = signedUp.body as { msg?: string; error_code?: string; session?: { access_token?: string } };
  const signupReached =
    signedUp.status === 200 ||
    signedUpBody.error_code === "user_already_exists" ||
    signedUpBody.error_code === "over_email_send_rate_limit";
  assert.ok(signupReached, `sign-up failed: ${signedUp.status} ${signedUpBody.error_code ?? ""}`);

  const signedIn = await api("/auth/v1/token?grant_type=password", publishable, {
    method: "POST",
    json: { email: FIRST_EMAIL, password },
  });
  let access = (signedIn.body as { access_token?: string }).access_token;
  if (!access) {
    const adminList = await api("/auth/v1/admin/users?page=1&per_page=200", secret);
    const users = (adminList.body as { users?: { id: string; email?: string }[] }).users ?? [];
    let existing = users.find((user) => user.email === FIRST_EMAIL);
    if (!existing) {
      const created = await api("/auth/v1/admin/users", secret, {
        method: "POST",
        json: {
          email: FIRST_EMAIL,
          password,
          email_confirm: true,
          user_metadata: { display_name: FIRST_NAME, handle: FIRST_HANDLE },
        },
      });
      existing = { id: (created.body as { id?: string }).id ?? "", email: FIRST_EMAIL };
      assert.ok(existing.id, "the staging player could not be created");
    } else {
      const confirmed = await api(`/auth/v1/admin/users/${existing.id}`, secret, {
        method: "PUT",
        json: { email_confirm: true, password },
      });
      assert.equal(confirmed.status, 200);
    }
    const retry = await api("/auth/v1/token?grant_type=password", publishable, {
      method: "POST",
      json: { email: FIRST_EMAIL, password },
    });
    access = (retry.body as { access_token?: string }).access_token;
  }
  assert.ok(access, "sign-in did not return a session");

  const me = await api("/auth/v1/user", access as string, { apikey: publishable });
  const userId = (me.body as { id?: string }).id;
  assert.equal(me.status, 200);
  assert.ok(userId);

  const profile = await api(`/rest/v1/profiles?id=eq.${userId}&select=display_name,handle`, access as string, { apikey: publishable });
  const profileRow = (profile.body as { display_name: string; handle: string }[])[0];
  assert.equal(profile.status, 200);
  assert.ok(profileRow, "sign-up did not create a profile");
  assert.equal(profileRow.display_name, FIRST_NAME);
  assert.equal(profileRow.handle, FIRST_HANDLE);

  const wallet = await api(`/rest/v1/wallets?user_id=eq.${userId}&select=balance_pc`, access as string, { apikey: publishable });
  const balance = (wallet.body as { balance_pc: number }[])[0]?.balance_pc;
  assert.equal(wallet.status, 200);
  assert.equal(balance, 0, "the real account must start at 0 PC");

  const age = await api("/rest/v1/age_verifications?on_conflict=user_id", access as string, {
    apikey: publishable,
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=representation" },
    json: {
      user_id: userId,
      date_of_birth: "1998-06-14",
      country_code: "NG",
      location_label: "Lagos, Nigeria",
      declared_legal_age: true,
      location_check_allowed: true,
    },
  });
  assert.ok(age.status === 200 || age.status === 201, `age save failed: ${age.status}`);

  const limits = await api(`/rest/v1/responsible_gaming_settings?user_id=eq.${userId}`, access as string, {
    apikey: publishable,
    method: "PATCH",
    headers: { Prefer: "return=representation" },
    json: {
      daily_deposit_limit_pc: 200,
      monthly_deposit_limit_pc: 5000,
      daily_loss_limit_pc: 200,
      session_reminder_enabled: true,
      exclusion_label: null,
      self_excluded_until: null,
    },
  });
  assert.equal(limits.status, 200);
  assert.equal((limits.body as { self_excluded_until: string | null }[])[0]?.self_excluded_until, null);

  const recorded = await api("/rest/v1/rpc/record_finished_match", secret, {
    method: "POST",
    json: {
      payload: {
        match_id: `probe-whot-${userId.slice(0, 8)}`,
        game_id: "whot",
        mode: "fun",
        stake_pc: 0,
        table_code: "probe",
        week_start: weekStart(),
        players: [{ user_id: userId, seat: 0, color: "pink", result: "win" }],
      },
    },
  });
  assert.ok(recorded.status === 200 || recorded.status === 204, `match save failed: ${recorded.status}`);

  const board = await api(
    `/rest/v1/leaderboard_entries?user_id=eq.${userId}&scope=eq.global&period=eq.week&week_start=eq.${weekStart()}&select=xp,rank`,
    access as string,
    { apikey: publishable },
  );
  const rank = (board.body as { xp: number; rank: number }[])[0];
  assert.equal(board.status, 200);
  assert.ok(rank, "the finished game did not reach the leaderboard");
  assert.equal(rank.xp, 100);
  assert.equal(rank.rank, 1);

  const stats = await api(`/rest/v1/match_players?user_id=eq.${userId}&select=result,matches(game_id)`, access as string, { apikey: publishable });
  const played = stats.body as { result: string; matches: { game_id: string } }[];
  assert.equal(stats.status, 200);
  assert.equal(played.filter((row) => row.matches?.game_id === "whot" && row.result === "win").length, 1);

  const rejected = await api("/auth/v1/token?grant_type=password", publishable, {
    method: "POST",
    json: { email: FIRST_EMAIL, password: "wrong-password" },
  });
  assert.ok(rejected.status === 400 || rejected.status === 401);

  const signedOut = await api("/auth/v1/logout", access as string, { method: "POST", apikey: publishable });
  assert.ok(signedOut.status === 204 || signedOut.status === 200);

  const again = await api("/auth/v1/token?grant_type=password", publishable, {
    method: "POST",
    json: { email: FIRST_EMAIL, password },
  });
  assert.equal(again.status, 200);
  assert.ok((again.body as { access_token?: string }).access_token);

  for (const account of STAGING_ACCOUNTS) {
    const created = await api("/auth/v1/admin/users", secret, {
      method: "POST",
      json: {
        email: account.email,
        password,
        email_confirm: true,
        user_metadata: { display_name: account.name, handle: account.handle },
      },
    });
    let accountId = (created.body as { id?: string }).id;
    if (!accountId) {
      const list = await api("/auth/v1/admin/users?page=1&per_page=200", secret);
      accountId = ((list.body as { users?: { id: string; email?: string }[] }).users ?? []).find((user) => user.email === account.email)?.id;
    }
    assert.ok(accountId, `${account.handle} was not created`);
    const granted = await api("/rest/v1/rpc/seed_staging_account", secret, {
      method: "POST",
      json: {
        p_email: account.email,
        p_tier: account.tier,
        p_balance_pc: account.balance,
        p_disconnect_review: account.review,
      },
    });
    assert.equal(granted.status, 200, `${account.handle} grant failed: ${JSON.stringify(granted.body)}`);
    const row = await api(
      `/rest/v1/profiles?id=eq.${accountId}&select=handle,display_name,bot_tier,disconnect_review,wallets(balance_pc),responsible_gaming_settings(daily_loss_limit_pc,daily_deposit_limit_pc)`,
      secret,
    );
    const profile = (row.body as {
      handle: string;
      display_name: string;
      bot_tier: number;
      disconnect_review: boolean;
      wallets: { balance_pc: number };
      responsible_gaming_settings: { daily_loss_limit_pc: number; daily_deposit_limit_pc: number };
    }[])[0];
    assert.equal(row.status, 200);
    assert.equal(profile?.handle, account.handle);
    assert.equal(profile?.display_name, account.name);
    assert.equal(profile?.bot_tier, account.tier);
    assert.equal(profile?.disconnect_review, account.review);
    assert.equal(profile?.wallets?.balance_pc, account.balance);
    const cap = ({ 1: 200, 2: 500, 3: 2000, 4: 10000, 5: 50000 } as const)[account.tier];
    assert.equal(profile?.responsible_gaming_settings?.daily_loss_limit_pc, cap);
    assert.equal(profile?.responsible_gaming_settings?.daily_deposit_limit_pc, cap);
  }
});
