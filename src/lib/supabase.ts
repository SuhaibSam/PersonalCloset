"use client";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { SUPABASE_KEY, SUPABASE_URL } from "./env";

const url = SUPABASE_URL;
const key = SUPABASE_KEY;

export const isConfigured = Boolean(url && key);

let client: SupabaseClient | null = null;

export function supabase(): SupabaseClient {
  if (!client) {
    if (!url || !key) throw new Error("Supabase is not configured.");
    client = createClient(url, key, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    });
  }
  return client;
}

// Photo links live in ./photos (Cloudflare or Supabase, cached on the phone for a day).
export { photoUrls as signedUrls, forgetUrl } from "./photos";
