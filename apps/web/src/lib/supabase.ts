import { createClient } from "@supabase/supabase-js";
import { env } from "./env";

/**
 * Browser Supabase client using the public anon key only.
 * Null when env vars are missing: callers must handle that instead of faking a connection.
 */
export const supabase = env.isSupabaseConfigured
  ? createClient(env.supabaseUrl!, env.supabaseAnonKey!)
  : null;
