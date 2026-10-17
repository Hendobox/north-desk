import { supabase } from "@/services/supabase";

export interface ReferralProfile {
  code: string;
  referred: { handle: string; joinedAt: string }[];
  events: { id: string; matchId: string; amountPc: number; createdAt: string }[];
}

export async function fetchReferralProfile(userId: string): Promise<ReferralProfile | null> {
  if (!supabase) return null;
  const [{ data: profile, error }, referred, events] = await Promise.all([
    supabase.from("profiles").select("referral_code").eq("id", userId).maybeSingle(),
    supabase.from("profiles").select("handle, created_at").eq("referred_by_user_id", userId).order("created_at", { ascending: false }),
    supabase
      .from("referral_events")
      .select("id, match_id, referral_share_pc, created_at")
      .eq("referrer_user_id", userId)
      .order("created_at", { ascending: false }),
  ]);
  if (error || !profile?.referral_code) return null;
  if (referred.error) throw new Error(referred.error.message);
  if (events.error) throw new Error(events.error.message);
  return {
    code: profile.referral_code as string,
    referred: (referred.data ?? []).map((row) => ({ handle: row.handle as string, joinedAt: row.created_at as string })),
    events: (events.data ?? []).map((row) => ({
      id: row.id as string,
      matchId: row.match_id as string,
      amountPc: row.referral_share_pc as number,
      createdAt: row.created_at as string,
    })),
  };
}

export async function applyReferralCode(userId: string, code: string): Promise<void> {
  if (!supabase) throw new Error("Supabase is not configured.");
  const { error } = await supabase.rpc("apply_referral_code", { p_new_user_id: userId, p_code: code.trim() });
  if (error) {
    throw new Error(error.message.replace(/^.*ERROR:\s*/i, "").trim());
  }
}
