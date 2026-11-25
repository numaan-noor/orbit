import { ArrowRight, Globe2 } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/features/auth/auth-context";
import { supabase } from "@/lib/supabase";
import { ROUTES } from "@orbit/shared";

type AuthMode = "sign-in" | "sign-up" | "reset-request" | "reset-password";

const inputClass =
  "h-11 w-full rounded-lg border border-[#e1e4ec] bg-white px-3 text-sm text-slate-800 outline-none transition focus:border-violet-500 focus:ring-2 focus:ring-violet-100";

function Brand({ dark = false }: { dark?: boolean }) {
  return (
    <span className={`inline-flex items-center gap-2.5 ${dark ? "text-white" : "text-ink"}`}>
      <span className="relative grid size-8 place-items-center rounded-full border-2 border-current">
        <span className="size-4 rounded-full border border-current" />
        <span className="absolute -right-1 top-0 size-2.5 rounded-full bg-[#b8a4ff]" />
      </span>
      <span className="text-[25px] font-semibold tracking-[.15em]">ORBIT</span>
    </span>
  );
}

export default function Auth() {
  const [mode, setMode] = useState<AuthMode>("sign-in");
  const [fullName, setFullName] = useState("");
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
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    if (hash.get("type") === "recovery") setMode("reset-password");
  }, []);

  useEffect(() => {
    if (user && (mode === "sign-in" || mode === "sign-up")) {
      navigate(mode === "sign-up" ? ROUTES.onboarding : (from ?? ROUTES.dashboard), {
        replace: true,
      });
    }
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
      } else if (mode === "sign-up") {
        const { data, error: authError } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: { data: { full_name: fullName.trim() } },
        });
        if (authError) throw authError;
        if (data.session) navigate(ROUTES.onboarding, { replace: true });
        else setMessage("Account created. Check your email to confirm your address, then sign in.");
      } else if (mode === "reset-request") {
        const { error: authError } = await supabase.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: `${window.location.origin}${ROUTES.auth}`,
        });
        if (authError) throw authError;
        setMessage("If an account exists for this email, a password reset link is on its way.");
      } else {
        const { error: authError } = await supabase.auth.updateUser({ password });
        if (authError) throw authError;
        setMessage("Password updated. You can continue to your workspace.");
        navigate(ROUTES.dashboard, { replace: true });
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Authentication failed. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  const isSignUp = mode === "sign-up";
  const isReset = mode === "reset-request" || mode === "reset-password";
  const title =
    mode === "sign-up"
      ? "Start your next chapter."
      : mode === "reset-request"
        ? "Reset your password"
        : mode === "reset-password"
          ? "Choose a new password"
          : "Welcome back";

  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <section className="hidden flex-col justify-between bg-[#171e30] p-12 text-white lg:flex">
        <Link to={ROUTES.home} className="self-start">
          <Brand dark />
        </Link>
        <div className="max-w-lg">
          <div className="mb-10 flex size-32 items-center justify-center rounded-full border border-[#65527f]">
            <Globe2 className="size-20 text-[#bc9eed]" strokeWidth={1.3} aria-hidden />
          </div>
          <h1 className="text-5xl font-semibold leading-tight tracking-tight">
            One world.
            <br />
            Every business.
          </h1>
          <p className="mt-6 text-lg leading-8 text-slate-300">
            Your next chapter starts with a little clarity. Welcome to your business, in orbit.
          </p>
        </div>
        <p className="text-xs text-slate-400">A product by Codestack Software Solutions</p>
      </section>

      <section className="flex items-center justify-center bg-white p-6 sm:p-10">
        <div className="w-full max-w-sm">
          <Link to={ROUTES.home} className="mb-10 inline-flex lg:hidden">
            <Brand />
          </Link>
          <span className="text-xs font-semibold tracking-widest text-violet-700">
            YOUR WORKSPACE AWAITS
          </span>
          <h2 className="mt-3 text-3xl font-semibold">{title}</h2>
          <p className="mb-8 mt-3 text-sm leading-6 text-slate-600">
            {mode === "sign-in"
              ? "Sign in to your ORBIT workspace."
              : mode === "sign-up"
                ? "One workspace for everything your business can be."
                : mode === "reset-request"
                  ? "Enter your work email and we’ll send a password reset link."
                  : "Enter a new password for your ORBIT account."}
          </p>
          <form className="space-y-5" onSubmit={submit}>
            {isSignUp && (
              <label className="block space-y-2 text-sm font-medium text-slate-700">
                Full name
                <input
                  className={inputClass}
                  required
                  autoComplete="name"
                  value={fullName}
                  onChange={(event) => setFullName(event.target.value)}
                  placeholder="Your name"
                />
              </label>
            )}
            {mode !== "reset-password" && (
              <label className="block space-y-2 text-sm font-medium text-slate-700">
                Work email
                <input
                  className={inputClass}
                  required
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="you@company.com"
                />
              </label>
            )}
            {!isReset && (
              <label className="block space-y-2 text-sm font-medium text-slate-700">
                Password
                <input
                  className={inputClass}
                  required
                  type="password"
                  minLength={8}
                  autoComplete={isSignUp ? "new-password" : "current-password"}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder={isSignUp ? "At least 8 characters" : "Your password"}
                />
              </label>
            )}
            {mode === "reset-password" && (
              <label className="block space-y-2 text-sm font-medium text-slate-700">
                New password
                <input
                  className={inputClass}
                  required
                  type="password"
                  minLength={8}
                  autoComplete="new-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="At least 8 characters"
                />
              </label>
            )}
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            {message && (
              <p role="status" className="text-sm text-emerald-700">
                {message}
              </p>
            )}
            <Button className="w-full" disabled={submitting} type="submit">
              {submitting
                ? "Please wait…"
                : mode === "sign-in"
                  ? "Sign in"
                  : mode === "sign-up"
                    ? "Create account"
                    : mode === "reset-request"
                      ? "Request reset link"
                      : "Update password"}
              <ArrowRight className="size-4" aria-hidden />
            </Button>
          </form>
          {mode === "sign-in" && (
            <button
              type="button"
              onClick={() => setMode("reset-request")}
              className="mt-3 min-h-11 text-sm font-medium text-violet-700"
            >
              Forgot password?
            </button>
          )}
          <p className="mt-5 text-center text-sm text-slate-600">
            {mode === "sign-in" ? "New to ORBIT?" : "Already have an account?"}{" "}
            <button
              className="font-medium text-violet-700 underline-offset-4 hover:underline"
              type="button"
              onClick={() => {
                setMode(isSignUp ? "sign-in" : "sign-up");
                setError(null);
                setMessage(null);
              }}
            >
              {isSignUp ? "Sign in" : "Create an account"}
            </button>
          </p>
          {isReset && (
            <button
              type="button"
              onClick={() => setMode("sign-in")}
              className="mt-3 min-h-11 w-full text-center text-sm text-slate-600"
            >
              Back to sign in
            </button>
          )}
          <p className="mt-6 text-center text-xs text-slate-500">
            Secure access for your ORBIT workspace.
          </p>
        </div>
      </section>
    </div>
  );
}
