import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { AlertTriangle, Target, TrendingUp } from "lucide-react";
import { useUserCurrency } from "@/hooks/use-currency";
import type { Category, Tx } from "@/lib/finance";
import { Link } from "@tanstack/react-router";

type Budget = { id: string; category_id: string; amount: number };
type Goal = { id: string; name: string; target_amount: number; current_amount: number };

async function fetchAlertData() {
  const startOfMonth = new Date();
  startOfMonth.setDate(1);
  const iso = startOfMonth.toISOString().slice(0, 10);
  const [b, c, t, g] = await Promise.all([
    supabase.from("budgets").select("*"),
    supabase.from("categories").select("*").eq("kind", "expense"),
    supabase.from("transactions").select("*").eq("type", "expense").gte("occurred_on", iso),
    supabase.from("goals").select("*"),
  ]);
  return {
    budgets: (b.data ?? []) as Budget[],
    categories: (c.data ?? []) as Category[],
    txs: (t.data ?? []) as Tx[],
    goals: (g.data ?? []) as Goal[],
  };
}

export function BudgetGoalAlerts() {
  const { format: fmt } = useUserCurrency();
  const { data } = useQuery({ queryKey: ["budget-goal-alerts"], queryFn: fetchAlertData });
  if (!data) return null;

  const catMap = new Map(data.categories.map(c => [c.id, c]));
  const spentByCat = new Map<string, number>();
  for (const tx of data.txs) {
    if (!tx.category_id) continue;
    spentByCat.set(tx.category_id, (spentByCat.get(tx.category_id) ?? 0) + Number(tx.amount));
  }

  const budgetAlerts = data.budgets
    .map(b => {
      const spent = spentByCat.get(b.category_id) ?? 0;
      const limit = Number(b.amount);
      const pct = limit > 0 ? (spent / limit) * 100 : 0;
      return { b, cat: catMap.get(b.category_id), spent, limit, pct };
    })
    .filter(x => x.pct >= 80)
    .sort((a, b) => b.pct - a.pct);

  const goalAlerts = data.goals
    .map(g => {
      const pct = Number(g.target_amount) > 0 ? (Number(g.current_amount) / Number(g.target_amount)) * 100 : 0;
      return { g, pct };
    })
    .filter(x => x.pct >= 75)
    .sort((a, b) => b.pct - a.pct);

  if (budgetAlerts.length === 0 && goalAlerts.length === 0) return null;

  return (
    <div className="space-y-2">
      {budgetAlerts.map(({ b, cat, spent, limit, pct }) => {
        const over = pct >= 100;
        return (
          <Alert key={b.id} variant={over ? "destructive" : "default"}>
            <AlertTriangle className="h-4 w-4" />
            <AlertTitle className="font-serif">
              {over ? "Over budget" : "Approaching budget"}: {cat?.name ?? "Unknown"}
            </AlertTitle>
            <AlertDescription>
              {fmt(spent)} of {fmt(limit)} spent this month ({pct.toFixed(0)}%).{" "}
              <Link to="/budgets" className="underline underline-offset-2">View budgets</Link>
            </AlertDescription>
          </Alert>
        );
      })}
      {goalAlerts.map(({ g, pct }) => {
        const done = pct >= 100;
        return (
          <Alert key={g.id}>
            {done ? <Target className="h-4 w-4" /> : <TrendingUp className="h-4 w-4" />}
            <AlertTitle className="font-serif">
              {done ? "Goal reached" : "Goal almost there"}: {g.name}
            </AlertTitle>
            <AlertDescription>
              {fmt(Number(g.current_amount))} of {fmt(Number(g.target_amount))} ({pct.toFixed(0)}%).{" "}
              <Link to="/goals" className="underline underline-offset-2">View goals</Link>
            </AlertDescription>
          </Alert>
        );
      })}
    </div>
  );
}
