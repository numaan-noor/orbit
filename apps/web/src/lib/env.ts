import { z } from "zod";

const envSchema = z.object({
  VITE_SUPABASE_URL: z.string().url().optional().or(z.literal("")),
  VITE_SUPABASE_ANON_KEY: z.string().optional(),
});

export function readEnv(raw: Record<string, unknown> = import.meta.env) {
  const parsed = envSchema.safeParse(raw);
  const url = parsed.success ? parsed.data.VITE_SUPABASE_URL : undefined;
  const anonKey = parsed.success ? parsed.data.VITE_SUPABASE_ANON_KEY : undefined;
  return {
    supabaseUrl: url || undefined,
    supabaseAnonKey: anonKey || undefined,
    isSupabaseConfigured: Boolean(url && anonKey),
  };
}

export const env = readEnv();
