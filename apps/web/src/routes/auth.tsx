import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { env } from "@/lib/env";

export default function Auth() {
  return (
    <section className="mx-auto max-w-md px-4 py-16">
      <Card>
        <CardHeader>
          <CardTitle>Sign in</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          <p>Sign-in is not built yet. It will use Supabase Auth.</p>
          <p>
            {env.isSupabaseConfigured
              ? "Supabase credentials are present in this environment."
              : "Add your Supabase URL and anon key to apps/web/.env.local to connect."}
          </p>
        </CardContent>
      </Card>
    </section>
  );
}
