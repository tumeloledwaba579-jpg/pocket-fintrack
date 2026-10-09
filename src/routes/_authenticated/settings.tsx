import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Separator } from "@/components/ui/separator";
import { toast } from "sonner";
import { CURRENCIES } from "@/lib/finance";
import { useOnboarding } from "@/hooks/use-onboarding";
import { useSetup } from "@/hooks/use-setup";
import { COUNTRIES, GOALS } from "@/lib/setup";
import { useNavigate } from "@tanstack/react-router";
import { User, Shield, SlidersHorizontal, Mail, Eye, EyeOff, Check, X, PlayCircle } from "lucide-react";

export const Route = createFileRoute("/_authenticated/settings")({
  component: SettingsPage,
});

function initials(name: string, email: string | undefined) {
  const base = name.trim() || email || "?";
  const parts = base.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return base.slice(0, 2).toUpperCase();
}

function SettingsPage() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const { replay } = useOnboarding();
  const { answers: setupAnswers, redo: redoSetup } = useSetup();
  const navigate = useNavigate();

  const { data: profile, isLoading } = useQuery({
    queryKey: ["profile", user?.id],
    enabled: !!user,
    queryFn: async () => {
      const { data, error } = await supabase.from("profiles").select("*").eq("id", user!.id).single();
      if (error) throw error;
      return data;
    },
  });

  const [fullName, setFullName] = useState("");
  const [currency, setCurrency] = useState("ZAR");

  useEffect(() => {
    if (profile) {
      setFullName(profile.full_name ?? "");
      setCurrency(profile.currency ?? "ZAR");
    }
  }, [profile]);

  const saveProfile = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase
        .from("profiles")
        .upsert({ id: user!.id, full_name: fullName, currency, updated_at: new Date().toISOString() }, { onConflict: "id" })
        .select()
        .single();
      if (error) throw error;
      if (!data) throw new Error("Failed to save profile");
    },
    onSuccess: () => {
      toast.success("Profile updated");
      qc.invalidateQueries({ queryKey: ["profile"] });
      qc.invalidateQueries({ queryKey: ["user-currency"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const savePreferences = useMutation({
    mutationFn: async () => {
      const { error } = await supabase
        .from("profiles")
        .upsert({ id: user!.id, currency, updated_at: new Date().toISOString() }, { onConflict: "id" });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Preferences updated");
      qc.invalidateQueries({ queryKey: ["profile"] });
      qc.invalidateQueries({ queryKey: ["user-currency"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPw, setShowPw] = useState(false);

  const passwordsEnteredAndMismatched =
    confirmPassword.length > 0 && newPassword !== confirmPassword;
  const passwordsMatch =
    confirmPassword.length > 0 && newPassword === confirmPassword && newPassword.length >= 6;

  const changePassword = useMutation({
    mutationFn: async () => {
      if (newPassword.length < 6) throw new Error("Password must be at least 6 characters");
      if (newPassword !== confirmPassword) throw new Error("Passwords do not match");
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Password updated");
      setNewPassword("");
      setConfirmPassword("");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="flex items-center gap-4">
        <Avatar className="h-14 w-14 text-lg">
          <AvatarFallback className="bg-primary text-primary-foreground font-serif">
            {initials(fullName, user?.email)}
          </AvatarFallback>
        </Avatar>
        <div>
          <h1 className="font-serif text-3xl font-semibold">Settings</h1>
          <p className="text-sm text-muted-foreground">Manage your profile, security, and preferences.</p>
        </div>
      </div>

      <Tabs defaultValue="profile">
        <TabsList className="grid w-full grid-cols-3">
          <TabsTrigger value="profile" className="gap-1.5"><User className="h-3.5 w-3.5" /> Profile</TabsTrigger>
          <TabsTrigger value="security" className="gap-1.5"><Shield className="h-3.5 w-3.5" /> Security</TabsTrigger>
          <TabsTrigger value="preferences" className="gap-1.5"><SlidersHorizontal className="h-3.5 w-3.5" /> Preferences</TabsTrigger>
        </TabsList>

        <TabsContent value="profile" className="pt-4">
          <Card>
            <CardHeader>
              <CardTitle className="font-serif">Profile</CardTitle>
              <CardDescription>Your personal information.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="email">Email</Label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input id="email" className="pl-9" value={user?.email ?? ""} disabled />
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="fullName">Full name</Label>
                <Input
                  id="fullName"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Jane Doe"
                  disabled={isLoading}
                />
              </div>
              <Button onClick={() => saveProfile.mutate()} disabled={saveProfile.isPending || isLoading}>
                {saveProfile.isPending ? "Saving…" : "Save changes"}
              </Button>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="security" className="pt-4 space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="font-serif">Change password</CardTitle>
              <CardDescription>Use at least 6 characters.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="newPassword">New password</Label>
                <div className="relative">
                  <Input
                    id="newPassword"
                    type={showPw ? "text" : "password"}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    autoComplete="new-password"
                    className="pr-9"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPw((s) => !s)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                    tabIndex={-1}
                    aria-label={showPw ? "Hide password" : "Show password"}
                  >
                    {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="confirmPassword">Confirm new password</Label>
                <Input
                  id="confirmPassword"
                  type={showPw ? "text" : "password"}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  autoComplete="new-password"
                />
                {passwordsEnteredAndMismatched && (
                  <p className="flex items-center gap-1 text-xs text-destructive"><X className="h-3 w-3" /> Passwords don't match</p>
                )}
                {passwordsMatch && (
                  <p className="flex items-center gap-1 text-xs text-emerald-600"><Check className="h-3 w-3" /> Passwords match</p>
                )}
              </div>
              <Button
                onClick={() => changePassword.mutate()}
                disabled={changePassword.isPending || !newPassword || !confirmPassword}
              >
                {changePassword.isPending ? "Updating…" : "Update password"}
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="font-serif text-base">Forgot your password instead?</CardTitle>
              <CardDescription>
                You're already signed in, but if you'd rather reset via email link,{" "}
                <Link to="/forgot-password" className="text-primary hover:underline">request one here</Link>.
              </CardDescription>
            </CardHeader>
          </Card>
        </TabsContent>

        <TabsContent value="preferences" className="pt-4 space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="font-serif">Currency</CardTitle>
              <CardDescription>Used to format amounts across the app.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="currency">Default currency</Label>
                <Select value={currency} onValueChange={setCurrency} disabled={isLoading}>
                  <SelectTrigger id="currency"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {CURRENCIES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <Button onClick={() => savePreferences.mutate()} disabled={savePreferences.isPending || isLoading}>
                {savePreferences.isPending ? "Saving…" : "Save changes"}
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="font-serif flex items-center gap-2"><SlidersHorizontal className="h-4 w-4" /> Your setup</CardTitle>
              <CardDescription>The answers that tailor Smart Money to you. Every one is optional.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <dl className="grid grid-cols-[8rem_1fr] gap-y-1.5">
                <dt className="text-muted-foreground">Main goal</dt>
                <dd>{GOALS.find((g) => g.value === setupAnswers?.primary_goal)?.label ?? "Not set"}</dd>
                <dt className="text-muted-foreground">Country</dt>
                <dd>{COUNTRIES.find((c) => c.code === setupAnswers?.country)?.name ?? (setupAnswers?.country ? "Somewhere else" : "Not set")}</dd>
                <dt className="text-muted-foreground">Banks</dt>
                <dd>{setupAnswers?.banks?.length ? setupAnswers.banks.join(", ") : "Not set"}</dd>
                <dt className="text-muted-foreground">Pay</dt>
                <dd>
                  {setupAnswers?.pay_pattern
                    ? `${setupAnswers.pay_pattern}${setupAnswers.pay_day ? `, day ${setupAnswers.pay_day}` : ""}`
                    : "Not set"}
                </dd>
                <dt className="text-muted-foreground">Shares money</dt>
                <dd>{setupAnswers?.shares_finances == null ? "Not set" : setupAnswers.shares_finances ? "Yes" : "No"}</dd>
              </dl>
              <Button
                variant="outline"
                onClick={async () => {
                  try { await redoSetup(); } catch (e) { toast.error(e instanceof Error ? e.message : "Couldn't reopen setup"); }
                }}
              >
                Edit setup answers
              </Button>
              <Button
                variant="ghost"
                className="ml-2 text-destructive hover:text-destructive"
                onClick={async () => {
                  if (!confirm("Clear all your setup answers? Your accounts and data are not affected.")) return;
                  const { error } = await supabase.from("profiles").update({
                    primary_goal: null, country: null, banks: [], pay_pattern: null, pay_day: null, shares_finances: null,
                  }).eq("id", user!.id);
                  if (error) return toast.error(error.message);
                  await qc.invalidateQueries({ queryKey: ["setup"] });
                  toast.success("Setup answers cleared");
                }}
              >
                Clear answers
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="font-serif flex items-center gap-2"><PlayCircle className="h-4 w-4" /> Tutorial</CardTitle>
              <CardDescription>Replay the first-time walkthrough on the dashboard.</CardDescription>
            </CardHeader>
            <CardContent>
              <Button
                variant="outline"
                onClick={() => {
                  void replay();
                  navigate({ to: "/dashboard" });
                }}
              >
                Replay tutorial
              </Button>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <Separator />

      <div className="flex justify-center gap-4 pb-2 text-xs text-muted-foreground">
        <Link to="/privacy" className="hover:text-foreground hover:underline">Privacy Policy</Link>
        <Link to="/terms" className="hover:text-foreground hover:underline">Terms of Use</Link>
      </div>
    </div>
  );
}
