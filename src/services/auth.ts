import { handleFromName } from "@/lib/handle";
import { supabase } from "@/services/supabase";

export { handleFromName };

function requireClient() {
  if (!supabase) {
    throw new Error("Add EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY before signing in.");
  }
  return supabase;
}

export async function signUpWithEmail(input: { displayName: string; email: string; password: string }) {
  const client = requireClient();
  const displayName = input.displayName.trim();
  const { data, error } = await client.auth.signUp({
    email: input.email.trim(),
    password: input.password,
    options: {
      data: {
        display_name: displayName,
        handle: handleFromName(displayName),
      },
    },
  });
  if (error) {
    throw new Error(error.message);
  }
  return data;
}

export async function signInWithEmail(input: { email: string; password: string }) {
  const client = requireClient();
  const { data, error } = await client.auth.signInWithPassword({
    email: input.email.trim(),
    password: input.password,
  });
  if (error) {
    throw new Error(error.message);
  }
  return data;
}

export async function signOut() {
  const client = requireClient();
  const { error } = await client.auth.signOut();
  if (error) {
    throw new Error(error.message);
  }
}
