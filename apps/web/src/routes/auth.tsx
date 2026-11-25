import { useEffect, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/features/auth/auth-context";
import { ROUTES } from "@orbit/shared";
import { supabase } from "@/lib/supabase";

export default function Auth() {
  const [mode, setMode] = useState<"sign-in" | "sign-up">("sign-in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();
  const from = (location.state as { from?: { pathname?: string } } | null)?.from?.pathname;

  useEffect(() => {
    if (user)
      navigate(mode === "sign-up" ? ROUTES.onboarding : (from ?? ROUTES.dashboard), {
        replace: true,
      });
  }, [user, navigate, from, mode]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    if (!supabase) {
      setError(
        "Supabase is not configured. Add the project URL and public anon key to apps/web/.env.local.",
      );
      return;
    }
    setSubmitting(true);
    try {
      if (mode === "sign-in") {
        const { error: authError } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (authError) throw authError;
        navigate(from ?? ROUTES.dashboard, { replace: true });
      } else {
        const { data, error: authError } = await supabase.auth.signUp({
          email: email.trim(),
          password,
        });
        if (authError) throw authError;
        if (data.session) navigate(ROUTES.onboarding, { replace: true });
        else setMessage("Account created. Check your email to confirm your address, then sign in.");
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Authentication failed. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="mx-auto max-w-md px-4 py-16">
      <Card>
        <CardHeader>
          <CardTitle>{mode === "sign-in" ? "Welcome back" : "Create your ORBIT account"}</CardTitle>
          <p className="text-sm text-muted-foreground">
            {mode === "sign-in"
              ? "Sign in to continue to your workspace."
              : "Use your work email to get started."}
          </p>
        </CardHeader>
        <CardContent>
          <form onSubmit={submit} className="space-y-4">
            <label className="block space-y-1 text-sm font-medium">
              Email address
              <input
                className="h-10 w-full rounded-md border bg-background px-3 font-normal"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </label>
            <label className="block space-y-1 text-sm font-medium">
              Password
              <input
                className="h-10 w-full rounded-md border bg-background px-3 font-normal"
                type="password"
                autoComplete={mode === "sign-in" ? "current-password" : "new-password"}
                minLength={8}
                required
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            </label>
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            {message && (
              <p role="status" className="text-sm text-primary">
                {message}
              </p>
            )}
            <Button className="w-full" disabled={submitting} type="submit">
              {submitting ? "Please wait…" : mode === "sign-in" ? "Sign in" : "Create account"}
            </Button>
          </form>
          <p className="mt-5 text-center text-sm text-muted-foreground">
            {mode === "sign-in" ? "New to ORBIT?" : "Already have an account?"}{" "}
            <button
              className="font-medium text-primary underline-offset-4 hover:underline"
              type="button"
              onClick={() => {
                setMode(mode === "sign-in" ? "sign-up" : "sign-in");
                setError(null);
                setMessage(null);
              }}
            >
              {mode === "sign-in" ? "Create an account" : "Sign in"}
            </button>
          </p>
          {mode === "sign-up" && (
            <p className="mt-3 text-center text-xs text-muted-foreground">
              By creating an account, you can set up an organisation workspace next.
            </p>
          )}
          <p className="mt-4 text-center text-xs text-muted-foreground">
            <Link to={ROUTES.home} className="underline">
              Back to ORBIT
            </Link>
          </p>
        </CardContent>
      </Card>
    </section>
  );
}
