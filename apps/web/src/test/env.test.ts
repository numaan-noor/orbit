import { readEnv } from "@/lib/env";

describe("readEnv", () => {
  it("reports not configured when variables are missing", () => {
    expect(readEnv({}).isSupabaseConfigured).toBe(false);
  });
  it("reports configured when both variables are set", () => {
    const env = readEnv({
      VITE_SUPABASE_URL: "https://x.supabase.co",
      VITE_SUPABASE_ANON_KEY: "k",
    });
    expect(env.isSupabaseConfigured).toBe(true);
  });
});
