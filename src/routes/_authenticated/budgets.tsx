import { createFileRoute } from "@tanstack/react-router";
import { useUserCurrency } from "@/hooks/use-currency";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import { Plus, Trash2, PiggyBank } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/hooks/use-auth";
import { EmptyState } from "@/components/empty-state";
import { useMinLoadingTime } from "@/hooks/use-min-loading-time";
import { BudgetRowsSkeleton, PageHeaderSkeleton } from "@/components/page-skeletons";

import { useSetup } from "@/hooks/use-setup";
import { payPeriodStart, toLocalIso } from "@/lib/pay-period";
import { ownedAccountIds, isOwnedForAggregation, type Account, type Category, type Tx } from "@/lib/finance";

export const Route = createFileRoute("/_authenticated/budgets")({
  component: BudgetsPage,
  head: () => ({ meta: [{ title: "Budgets — Smart Money" }] }),
});

type Budget = { id: string; category_id: string; amount: number };

async function fetchAll(iso: string) {
  const [b, c, t, a] = await Promise.all([
    supabase.from("budgets").select("*"),
    supabase.from("categories").select("*").eq("kind", "expense").order("name"),
    supabase.from("transactions").select("*").eq("type", "expense").gte("occurred_on", iso),
    supabase.from("accounts").select("*"),
  ]);
  if (b.error) throw b.error;
  if (c.error) throw c.error;
  if (t.error) throw t.error;
  if (a.error) throw a.error;
  return {
    budgets: (b.data ?? []) as Budget[],
    categories: (c.data ?? []) as Category[],
    txs: (t.data ?? []) as Tx[],
    accounts: (a.data ?? []) as Account[],
  };
}

function BudgetsPage() {
  const { format: fmt } = useUserCurrency();
  // Monthly-salary users who gave a payday see payday→payday, not calendar months.
  const { answers } = useSetup();
  const payDay = answers?.pay_pattern === "monthly" ? answers.pay_day : null;
  const periodStart = payPeriodStart(new Date(), payDay);
  const periodIso = toLocalIso(periodStart);
  const { data, isLoading } = useQuery({ queryKey: ["budgets-page", periodIso], queryFn: () => fetchAll(periodIso) });
  const qc = useQueryClient();
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [categoryId, setCategoryId] = useState("");
  const [amount, setAmount] = useState("");

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!user || !categoryId) return;
    const { error } = await supabase
      .from("budgets")
      .upsert({ user_id: user.id, category_id: categoryId, amount: Number(amount) }, { onConflict: "user_id,category_id" });
    if (error) return toast.error(error.message);
    toast.success("Budget saved");
    setCategoryId(""); setAmount(""); setOpen(false);
    qc.invalidateQueries({ queryKey: ["budgets-page"] });
  }

  async function remove(id: string) {
    if (!confirm("Delete this budget?")) return;
    const { error } = await supabase.from("budgets").delete().eq("id", id);
    if (error) return toast.error(error.message);
    toast.success("Deleted");
    qc.invalidateQueries({ queryKey: ["budgets-page"] });
  }

  const showSkeleton = useMinLoadingTime(isLoading);
  if (showSkeleton || !data) {
    return (
      <div className="space-y-6">
        <PageHeaderSkeleton />
        <Card>
          <CardHeader><CardTitle className="font-serif">This month</CardTitle></CardHeader>
          <CardContent><BudgetRowsSkeleton rows={4} /></CardContent>
        </Card>
      </div>
    );
  }

  const catMap = new Map(data.categories.map(c => [c.id, c]));
  // Budgets are purely personal (no account_id), but the transactions used
  // to calculate "spent so far" can include shared accounts' spending too
  // (transactions sharing predates this fix). Without scoping to owned
  // accounts, a collaborator's spending on a shared account would count
  // against this user's own personal budget. See lib/finance.ts.
  const owned = ownedAccountIds(data.accounts, user?.id);
  const spentByCat = new Map<string, number>();
  for (const tx of data.txs) {
    if (!tx.category_id || !isOwnedForAggregation(tx, owned)) continue;
    spentByCat.set(tx.category_id, (spentByCat.get(tx.category_id) ?? 0) + Number(tx.amount));
  }

  const available = data.categories.filter(c => !data.budgets.some(b => b.category_id === c.id));

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-serif text-3xl font-semibold">Budgets</h1>
          <p className="text-sm text-muted-foreground">
            Set monthly limits for expense categories.{" "}
            {payDay ? `Current period started ${periodStart.toLocaleDateString("en-ZA", { day: "numeric", month: "short" })} (your payday).` : ""}
          </p>
        </div>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild><Button><Plus className="mr-2 h-4 w-4" /> New budget</Button></DialogTrigger>
          <DialogContent>
            <DialogHeader><DialogTitle className="font-serif">New budget</DialogTitle></DialogHeader>
            <form onSubmit={add} className="space-y-4">
              <div className="space-y-2">
                <Label>Category</Label>
                <Select value={categoryId} onValueChange={setCategoryId}>
                  <SelectTrigger><SelectValue placeholder="Choose category" /></SelectTrigger>
                  <SelectContent>
                    {available.map(c => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2"><Label>Monthly limit</Label><Input required type="number" step="0.01" min="0" value={amount} onChange={e => setAmount(e.target.value)} /></div>
              <DialogFooter><Button type="submit">Save</Button></DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      <Card>
        <CardHeader><CardTitle className="font-serif">This month</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          {data.budgets.length === 0 && (
            <EmptyState
              icon={PiggyBank}
              title="No budgets yet"
              description="Set a monthly limit on any expense category to start tracking how you spend."
              action={<Button onClick={() => setOpen(true)}><Plus className="mr-2 h-4 w-4" /> Create your first budget</Button>}
            />
          )}
          {data.budgets.map(b => {
            const cat = catMap.get(b.category_id);
            const spent = spentByCat.get(b.category_id) ?? 0;
            const pct = Math.min(100, (spent / Number(b.amount)) * 100);
            const over = spent > Number(b.amount);
            return (
              <div key={b.id} className="space-y-2 rounded-md border border-border p-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="h-3 w-3 rounded-full" style={{ background: cat?.color ?? "#888" }} />
                    <span className="font-medium">{cat?.name ?? "Unknown"}</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className={`text-sm ${over ? "text-destructive font-semibold" : "text-muted-foreground"}`}>
                      {fmt(spent)} / {fmt(Number(b.amount))}
                    </span>
                    <Button variant="ghost" size="sm" onClick={() => remove(b.id)}><Trash2 className="h-4 w-4 text-muted-foreground" /></Button>
                  </div>
                </div>
                <Progress value={pct} />
              </div>
            );
          })}
        </CardContent>
      </Card>
    </div>
  );
}
