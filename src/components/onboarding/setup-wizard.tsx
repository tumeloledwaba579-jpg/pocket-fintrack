import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { Plus, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { useSetup, type SetupAnswers } from "@/hooks/use-setup";
import { CURRENCIES } from "@/lib/finance";
import {
  ACCOUNT_TYPES, COUNTRIES, GOALS, OTHER_COUNTRY, SA_BANKS, landingRoute,
} from "@/lib/setup";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

type Row = { name: string; type: (typeof ACCOUNT_TYPES)[number]; balance: string };
const STEPS = 5;

const choice = (active: boolean) =>
  `w-full rounded-md border px-3 py-2.5 text-left text-sm transition ${
    active ? "border-primary bg-primary/10" : "border-border hover:bg-muted"
  }`;

/** Every screen is skippable; skipping leaves that answer untouched (null for
 *  new users). Closing the dialog = skip everything. Answers are re-editable
 *  in Settings → Preferences → Your setup. */
export function SetupWizard({ open }: { open: boolean }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { answers, save } = useSetup();
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);

  const [goal, setGoal] = useState<string | null>(null);
  const [country, setCountry] = useState<string | null>(null);
  const [banks, setBanks] = useState<string[]>([]);
  const [payPattern, setPayPattern] = useState<string | null>(null);
  const [payDay, setPayDay] = useState("");
  const [rows, setRows] = useState<Row[]>([{ name: "", type: "checking", balance: "" }]);
  const [shares, setShares] = useState<boolean | null>(null);

  // Pre-fill from existing answers (matters when the wizard is re-run).
  useEffect(() => {
    if (!open) return;
    setStep(0);
    setGoal(answers?.primary_goal ?? null);
    setCountry(answers?.country ?? null);
    setBanks(answers?.banks ?? []);
    setPayPattern(answers?.pay_pattern ?? null);
    setPayDay(answers?.pay_day ? String(answers.pay_day) : "");
    setShares(answers?.shares_finances ?? null);
    setRows([{ name: "", type: "checking", balance: "" }]);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const isZA = country === "ZA";
  const toggleBank = (b: string) => setBanks((cur) => (cur.includes(b) ? cur.filter((x) => x !== b) : [...cur, b]));
  const next = () => setStep((s) => Math.min(s + 1, STEPS - 1));

  async function skipAll() {
    setBusy(true);
    try { await save({}); } catch { toast.error("Couldn't save — you can run setup again from Settings."); }
    setBusy(false);
  }

  async function saveAccounts() {
    if (!user) return;
    const filled = rows.filter((r) => r.name.trim());
    if (filled.length === 0) return;
    const num = (s: string) => {
      const n = Number(s.replace(/\s/g, "").replace(",", "."));
      return Number.isFinite(n) ? n : 0;
    };
    // Reuse the untouched default "Main Account" for the first row instead of
    // leaving an empty, confusingly-named account behind.
    const { data: existing } = await supabase
      .from("accounts").select("id,name,starting_balance").eq("user_id", user.id);
    const main = (existing ?? []).find((a) => a.name === "Main Account" && Number(a.starting_balance) === 0);
    const cur = answers?.currency ?? "ZAR";
    let rest = filled;
    if (main) {
      const first = filled[0];
      await supabase.from("accounts")
        .update({ name: first.name.trim(), type: first.type, starting_balance: num(first.balance) })
        .eq("id", main.id);
      rest = filled.slice(1);
    }
    if (rest.length) {
      const { error } = await supabase.from("accounts").insert(
        rest.map((r) => ({ user_id: user.id, name: r.name.trim(), type: r.type, starting_balance: num(r.balance), currency: cur })),
      );
      if (error) throw error;
    }
  }

  async function finish() {
    setBusy(true);
    try {
      const patch: Partial<SetupAnswers> = {};
      if (goal) patch.primary_goal = goal;
      if (country) {
        patch.country = country;
        const cc = COUNTRIES.find((c) => c.code === country)?.currency;
        // Only auto-set currency when the country actually changed, so a
        // currency the user picked manually in Settings isn't overwritten.
        if (cc && CURRENCIES.includes(cc) && country !== answers?.country) patch.currency = cc;
      }
      patch.banks = banks;
      if (payPattern) {
        patch.pay_pattern = payPattern;
        const d = Number(payDay);
        patch.pay_day = payPattern === "monthly" && d >= 1 && d <= 31 ? d : null;
      }
      if (shares !== null) patch.shares_finances = shares;
      await saveAccounts();
      await save(patch);
      toast.success("You're set up");
      if (shares) {
        toast("Invite them from Accounts → Share", {
          action: { label: "Open Accounts", onClick: () => navigate({ to: "/accounts" }) },
        });
      }
      navigate({ to: landingRoute(goal ?? answers?.primary_goal) as "/dashboard" });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't save your setup");
    }
    setBusy(false);
  }

  const titles = [
    "What do you want to get done first?",
    "Where are you based?",
    "How do you get paid?",
    "What accounts do you have?",
    "Do you share money with anyone?",
  ];

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o && !busy) void skipAll(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <Progress value={((step + 1) / STEPS) * 100} className="mb-2 h-1" />
          <DialogTitle className="font-serif">{titles[step]}</DialogTitle>
          <DialogDescription>
            Step {step + 1} of {STEPS} · Every question is optional. You can change these any time in Settings.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2 py-2">
          {step === 0 && GOALS.map((g) => (
            <button key={g.value} type="button" className={choice(goal === g.value)} onClick={() => setGoal(g.value)}>
              <div className="font-medium">{g.label}</div>
              <div className="text-xs text-muted-foreground">{g.hint}</div>
            </button>
          ))}

          {step === 1 && (
            <>
              <Label htmlFor="su-country">Country</Label>
              <Select value={country ?? undefined} onValueChange={(v) => setCountry(v === "OTHER" ? OTHER_COUNTRY : v)}>
                <SelectTrigger id="su-country"><SelectValue placeholder="Choose a country" /></SelectTrigger>
                <SelectContent>
                  {COUNTRIES.map((c) => (
                    <SelectItem key={c.code} value={c.code}>{c.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">Sets your currency. The Tax page is South Africa only, so it's hidden elsewhere.</p>
              {isZA && (
                <div className="pt-3">
                  <Label>Which banks do you use?</Label>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {SA_BANKS.map((b) => (
                      <button key={b} type="button" onClick={() => toggleBank(b)}
                        className={`rounded-full border px-3 py-1 text-xs ${banks.includes(b) ? "border-primary bg-primary/10" : "border-border hover:bg-muted"}`}>
                        {b}
                      </button>
                    ))}
                  </div>
                  <p className="mt-2 text-xs text-muted-foreground">Used to tell you how to import each bank's statements.</p>
                </div>
              )}
            </>
          )}

          {step === 2 && (
            <>
              {([["monthly", "Monthly salary"], ["weekly", "Weekly or fortnightly"], ["irregular", "It varies (freelance, commission)"]] as const).map(([v, l]) => (
                <button key={v} type="button" className={choice(payPattern === v)} onClick={() => setPayPattern(v)}>{l}</button>
              ))}
              {payPattern === "monthly" && (
                <div className="pt-2">
                  <Label htmlFor="su-payday">Day of the month you get paid</Label>
                  <Input id="su-payday" type="number" min={1} max={31} inputMode="numeric" value={payDay}
                    onChange={(e) => setPayDay(e.target.value)} placeholder="e.g. 25" className="mt-1 w-28" />
                  <p className="mt-1 text-xs text-muted-foreground">Budgets will run payday to payday instead of calendar months. 31 means the last day.</p>
                </div>
              )}
            </>
          )}

          {step === 3 && (
            <>
              <p className="text-xs text-muted-foreground">Add what you'd like to track. The balance is what's in it today.</p>
              {rows.map((r, i) => (
                <div key={i} className="grid grid-cols-[1fr_7rem_6rem_auto] items-center gap-2">
                  <Input aria-label="Account name" placeholder="Name" value={r.name}
                    onChange={(e) => setRows((rs) => rs.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
                  <Select value={r.type} onValueChange={(v) => setRows((rs) => rs.map((x, j) => (j === i ? { ...x, type: v as Row["type"] } : x)))}>
                    <SelectTrigger aria-label="Account type"><SelectValue /></SelectTrigger>
                    <SelectContent>{ACCOUNT_TYPES.map((t) => <SelectItem key={t} value={t} className="capitalize">{t}</SelectItem>)}</SelectContent>
                  </Select>
                  <Input aria-label="Balance" inputMode="decimal" placeholder="0.00" value={r.balance}
                    onChange={(e) => setRows((rs) => rs.map((x, j) => (j === i ? { ...x, balance: e.target.value } : x)))} />
                  <Button type="button" variant="ghost" size="icon" aria-label="Remove account" disabled={rows.length === 1}
                    onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}><X className="h-4 w-4" /></Button>
                </div>
              ))}
              {rows.length < 6 && (
                <Button type="button" variant="outline" size="sm"
                  onClick={() => setRows((rs) => [...rs, { name: "", type: "checking", balance: "" }])}>
                  <Plus className="mr-1 h-3.5 w-3.5" /> Add another
                </Button>
              )}
            </>
          )}

          {step === 4 && (
            <>
              <button type="button" className={choice(shares === true)} onClick={() => setShares(true)}>
                Yes — a partner, family or housemate
                <div className="text-xs text-muted-foreground">We'll point you to account sharing.</div>
              </button>
              <button type="button" className={choice(shares === false)} onClick={() => setShares(false)}>No, just me</button>
            </>
          )}
        </div>

        <div className="flex items-center justify-between pt-2">
          <Button variant="ghost" size="sm" disabled={busy || step === 0} onClick={() => setStep((s) => s - 1)}>Back</Button>
          <div className="flex gap-2">
            {step < STEPS - 1 ? (
              <>
                <Button variant="ghost" onClick={next} disabled={busy}>Skip</Button>
                <Button onClick={next} disabled={busy}>Next</Button>
              </>
            ) : (
              <Button onClick={finish} disabled={busy}>{busy ? "Saving…" : "Finish"}</Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
