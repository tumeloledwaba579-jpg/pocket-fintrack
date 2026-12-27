import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Eye, EyeOff, Lock, AlertTriangle } from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/reset-password")({
  component: ResetPasswordPage,
  head: () => ({ meta: [{ title: "Set a new password — Smart Money" }] }),
});

// How the recovery link works: Supabase's reset email points here with
// tokens in the URL. The client library picks those up automatically on
// load and fires a PASSWORD_RECOVERY auth event, establishing a session
// scoped just to changing the password. We wait for that event (or an
// already-established session, in case it fired before this component
// mounted) rather than assuming it's there immediately.
function ResetPasswordPage() {
  const navigate = useNavigate();
  const [ready, setReady] = useState<"checking" | "ready" | "invalid">("checking");
  const [linkError, setLinkError] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let settled = false;
    // Supabase reports a bad or used link in the URL hash, e.g.
    // #error=access_denied&error_code=otp_expired&error_description=...
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    if (hashParams.get("error")) {
      setLinkError(
        hashParams.get("error_code") === "otp_expired"
          ? "This link has expired or was already used. Some email apps open links automatically, which uses them up."
          : (hashParams.get("error_description")?.replace(/\+/g, " ") ?? null),
      );
      setReady("invalid");
      return;
    }
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY" || (event === "SIGNED_IN" && session)) {
        settled = true;
        setReady("ready");
      }
    });
    // In case the recovery session was already established (and the event
    // already fired) before this component mounted.
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (!settled && session) setReady("ready");
      else if (!settled) {
        // Give the URL-hash handshake time before giving up: it makes a network
        // call, which can be slow on mobile or while the database wakes up.
        setTimeout(() => {
          if (!settled) setReady((r) => (r === "checking" ? "invalid" : r));
        }, 10000);
      }
    });
    return () => subscription.unsubscribe();
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (password.length < 6) return toast.error("Password must be at least 6 characters");
    if (password !== confirm) return toast.error("Passwords do not match");
    setLoading(true);
    const { error } = await supabase.auth.updateUser({ password });
    setLoading(false);
    if (error) return toast.error(error.message);
    toast.success("Password updated — you're signed in.");
    navigate({ to: "/dashboard" });
  }

  return (
    <div className="grid min-h-screen place-items-center bg-muted/40 px-4">
      <div className="w-full max-w-md">
        <Link to="/" className="mb-6 flex items-center justify-center gap-2">
          <div className="grid h-8 w-8 place-items-center rounded-md bg-primary text-primary-foreground font-serif font-semibold text-xs tracking-tight">SM</div>
          <span className="font-serif text-lg font-semibold">Smart Money</span>
        </Link>
        <Card>
          {ready === "invalid" ? (
            <CardContent className="flex flex-col items-center gap-3 py-8 text-center">
              <AlertTriangle className="h-10 w-10 text-amber-500" />
              <h1 className="font-serif text-xl font-semibold">Link expired or invalid</h1>
              <p className="text-sm text-muted-foreground">
                {linkError ??
                  "Password reset links only work once and expire after a short time."}{" "}
                Request a new one to continue.
              </p>
              <Link to="/forgot-password">
                <Button className="mt-2">Request a new link</Button>
              </Link>
            </CardContent>
          ) : (
            <>
              <CardHeader>
                <CardTitle className="font-serif">Set a new password</CardTitle>
                <CardDescription>Use at least 6 characters.</CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleSubmit} className="space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="rp-pw">New password</Label>
                    <div className="relative">
                      <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                      <Input
                        id="rp-pw"
                        type={show ? "text" : "password"}
                        required
                        minLength={6}
                        autoFocus
                        autoComplete="new-password"
                        className="px-9"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        disabled={ready !== "ready"}
                      />
                      <button
                        type="button"
                        onClick={() => setShow((s) => !s)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                        tabIndex={-1}
                        aria-label={show ? "Hide password" : "Show password"}
                      >
                        {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="rp-confirm">Confirm new password</Label>
                    <Input
                      id="rp-confirm"
                      type={show ? "text" : "password"}
                      required
                      autoComplete="new-password"
                      value={confirm}
                      onChange={(e) => setConfirm(e.target.value)}
                      disabled={ready !== "ready"}
                    />
                  </div>
                  <Button type="submit" className="w-full" disabled={loading || ready !== "ready"}>
                    {ready === "checking" ? "Verifying link…" : loading ? "Updating…" : "Update password"}
                  </Button>
                </form>
              </CardContent>
            </>
          )}
        </Card>
      </div>
    </div>
  );
}
