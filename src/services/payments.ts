import { FEATURE_REAL_MONEY } from "@/config/features";
import { supabase } from "@/services/supabase";

export { FEATURE_REAL_MONEY };

export class PaymentNotConfiguredError extends Error {
  constructor(message = "Withdrawals are not available yet.") {
    super(message);
    this.name = "PaymentNotConfiguredError";
  }
}

export interface FundsMovement {
  balancePc: number;
  staging: boolean;
}

function requireClient() {
  if (!supabase) throw new Error("Supabase is not configured.");
  return supabase;
}

function spoken(message: string): string {
  const text = message.replace(/^.*ERROR:\s*/i, "").trim();
  return text || "The wallet could not be updated.";
}

async function creditPackage(packageId: string): Promise<FundsMovement> {
  const client = requireClient();
  const { data, error } = await client.rpc("purchase_coins", { p_package_id: packageId });
  if (error || typeof data !== "number") throw new Error(spoken(error?.message ?? "The purchase could not be recorded."));
  return { balancePc: data, staging: true };
}

async function debitWallet(amount: number): Promise<FundsMovement> {
  const client = requireClient();
  const { data, error } = await client.rpc("withdraw_coins", { p_amount: amount });
  if (error || typeof data !== "number") throw new Error(spoken(error?.message ?? "The withdrawal could not be recorded."));
  return { balancePc: data, staging: true };
}

/** The only buy entry. Staging now. The provider call is the marked branch. */
export async function purchase_coins(packageId: string): Promise<FundsMovement> {
  if (FEATURE_REAL_MONEY) {
    // Provider call goes here. Charge coin_packages.ngn for this package id,
    // then credit the wallet with creditPackage(packageId).
    // No provider is named yet.
    throw new PaymentNotConfiguredError("Purchases are not available yet.");
  }
  return creditPackage(packageId);
}

/** The only withdraw entry. Staging now. The provider call is the marked branch. */
export async function withdraw_coins(amount: number): Promise<FundsMovement> {
  if (FEATURE_REAL_MONEY) {
    // Provider call goes here. Pay this amount out, then debit with debitWallet(amount).
    // The database function still checks age and the responsible-gaming limit before any debit.
    // No provider is named yet.
    throw new PaymentNotConfiguredError("Withdrawals are not available yet.");
  }
  return debitWallet(amount);
}

export const payments = { purchase_coins, withdraw_coins };
