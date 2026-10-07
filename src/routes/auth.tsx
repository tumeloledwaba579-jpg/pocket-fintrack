import { createFileRoute, redirect, useNavigate, Link } from "@tanstack/react-router";
import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "sonner";

export const Route = createFileRoute("/auth")({
  beforeLoad: async () => {
    const { data: { session } } = await supabase.auth.getSession();
    if (session) throw redirect({ to: "/dashboard" });
  },
  component: AuthPage,
  head: () => ({ meta: [{ title: "Sign in — Smart Money" }] }),
});

function GoogleIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden>
      <path fill="#EA4335" d="M12 10.2v3.9h5.5c-.24 1.4-1.66 4.1-5.5 4.1-3.32 0-6.02-2.75-6.02-6.15S8.68 5.9 12 5.9c1.88 0 3.14.8 3.86 1.5l2.63-2.53C16.86 3.3 14.66 2.3 12 2.3 6.9 2.3 2.8 6.4 2.8 11.5S6.9 20.7 12 20.7c6.94 0 9.2-4.87 9.2-7.4 0-.5-.05-.88-.12-1.25H12z"/>
    </svg>
  );
}

function AppleIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden fill="currentColor">
      <path d="M16.365 1.43c0 1.14-.42 2.23-1.24 3.06-.86.88-2.3 1.56-3.4 1.47-.14-1.13.44-2.28 1.22-3.06.9-.88 2.44-1.55 3.42-1.47zM20.5 17.06c-.57 1.32-.84 1.9-1.58 3.06-1.02 1.62-2.46 3.65-4.25 3.66-1.6.02-2-1.03-4.17-1.02-2.17.01-2.62 1.04-4.21 1.03-1.79-.02-3.15-1.85-4.17-3.47C.36 16.7-.16 12.03 1.55 9.66 2.77 7.97 4.66 6.99 6.44 6.99c1.82 0 2.97 1 4.47 1 1.46 0 2.35-1 4.45-1 1.6 0 3.29.87 4.5 2.37-3.96 2.17-3.32 7.83.64 9.5z"/>
    </svg>
  );
}

function AuthPage() {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [oauthLoading, setOauthLoading] = useState<"google" | "apple" | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");

  async function oauth(provider: "google" | "apple") {
    setOauthLoading(provider);
    const { error } = await supabase.auth.signInWithOAuth({
      provider,
      options: {
        redirectTo: `${window.location.origin}/dashboard`,
      },
    });
    if (error) {
      setOauthLoading(null);
      toast.error(error.message ?? `Could not sign in with ${provider}`);
      return;
    }
    // On success, Supabase redirects the browser to the provider — this component unmounts here.
  }

  async function signIn(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    setLoading(false);
    if (error) return toast.error(error.message);
    toast.success("Welcome back");
    navigate({ to: "/dashboard" });
  }

  async function signUp(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    const { error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: `${window.location.origin}/dashboard`,
        data: { full_name: fullName },
      },
    });
    setLoading(false);
    if (error) return toast.error(error.message);
    toast.success("Account created — check your email to confirm.");
  }

  const providerButtons = (
    <div className="space-y-2">
      <Button
        type="button"
        variant="outline"
        className="w-full"
        disabled={oauthLoading !== null}
        onClick={() => oauth("google")}
      >
        <GoogleIcon />
        <span className="ml-2">Continue with Google</span>
      </Button>
      <Button
        type="button"
        variant="outline"
        className="w-full"
        disabled={oauthLoading !== null}
        onClick={() => oauth("apple")}
      >
        <AppleIcon />
        <span className="ml-2">Continue with Apple</span>
      </Button>
    </div>
  );

  const divider = (
    <div className="my-4 flex items-center gap-3">
      <div className="h-px flex-1 bg-border" />
      <span className="text-xs uppercase tracking-wider text-muted-foreground">or email</span>
      <div className="h-px flex-1 bg-border" />
    </div>
  );

  return (
    <div className="grid min-h-screen place-items-center bg-muted/40 px-4">
      <div className="w-full max-w-md">
        <Link to="/" className="mb-6 flex items-center justify-center gap-2">
          <div className="grid h-8 w-8 place-items-center rounded-md bg-primary text-primary-foreground font-serif font-semibold text-xs tracking-tight">SM</div>
          <span className="font-serif text-lg font-semibold">Smart Money</span>
        </Link>
        <Card>
          <CardHeader>
            <CardTitle className="font-serif">Welcome</CardTitle>
            <CardDescription>Sign in or create an account to continue.</CardDescription>
          </CardHeader>
          <CardContent>
            <Tabs defaultValue="signin">
              <TabsList className="grid w-full grid-cols-2">
                <TabsTrigger value="signin">Sign in</TabsTrigger>
                <TabsTrigger value="signup">Sign up</TabsTrigger>
              </TabsList>
              <TabsContent value="signin">
                <div className="pt-4">
                  {providerButtons}
                  {divider}
                  <form onSubmit={signIn} className="space-y-4">
                    <div className="space-y-2">
                      <Label htmlFor="si-email">Email</Label>
                      <Input id="si-email" type="email" required value={email} onChange={e => setEmail(e.target.value)} />
                    </div>
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <Label htmlFor="si-pw">Password</Label>
                        <Link to="/forgot-password" className="text-xs text-muted-foreground hover:text-primary hover:underline">
                          Forgot password?
                        </Link>
                      </div>
                      <Input id="si-pw" type="password" required value={password} onChange={e => setPassword(e.target.value)} />
                    </div>
                    <Button type="submit" className="w-full" disabled={loading}>Sign in</Button>
                  </form>
                </div>
              </TabsContent>
              <TabsContent value="signup">
                <div className="pt-4">
                  {providerButtons}
                  {divider}
                  <form onSubmit={signUp} className="space-y-4">
                    <div className="space-y-2">
                      <Label htmlFor="su-name">Full name</Label>
                      <Input id="su-name" required value={fullName} onChange={e => setFullName(e.target.value)} />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="su-email">Email</Label>
                      <Input id="su-email" type="email" required value={email} onChange={e => setEmail(e.target.value)} />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="su-pw">Password</Label>
                      <Input id="su-pw" type="password" required minLength={6} value={password} onChange={e => setPassword(e.target.value)} />
                    </div>
                    <Button type="submit" className="w-full" disabled={loading}>Create account</Button>
                  </form>
                </div>
              </TabsContent>
            </Tabs>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
