import { createFileRoute } from "@tanstack/react-router";
import { useUserCurrency } from "@/hooks/use-currency";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDate, ownedAccountIds, isOwnedForAggregation, type Account, type Category, type Tx } from "@/lib/finance";
import { useEffect, useMemo } from "react";
import {
  ResponsiveContainer, PieChart, Pie, Cell, Tooltip,
  LineChart, Line, XAxis, YAxis, CartesianGrid, Legend,
} from "recharts";
import { ArrowDownRight, ArrowUpRight, Wallet, TrendingUp, PiggyBank } from "lucide-react";
import { BudgetGoalAlerts } from "@/components/budget-goal-alerts";
import { useAuth } from "@/hooks/use-auth";
import { postDueRecurringTransactions } from "@/lib/recurring";
import { toast } from "sonner";
import { useMinLoadingTime } from "@/hooks/use-min-loading-time";
import { PageHeaderSkeleton, StatGridSkeleton, ChartCardSkeleton } from "@/components/page-skeletons";
import { Skeleton } from "@/components/ui/skeleton";

export const Route = createFileRoute("/_authenticated/dashboard")({
  component: Dashboard,
  head: () => ({ meta: [{ title: "Dashboard — Smart Money" }] }),
});

async function fetchAll() {
  const [t, a, c] = await Promise.all([
    supabase.from("transactions").select("*").order("occurred_on", { ascending: false }),
    supabase.from("accounts").select("*"),
    supabase.from("categories").select("*"),
  ]);
  if (t.error) throw t.error;
  if (a.error) throw a.error;
  if (c.error) throw c.error;
  return {
    transactions: (t.data ?? []) as Tx[],
    accounts: (a.data ?? []) as Account[],
    categories: (c.data ?? []) as Category[],
  };
}

function Dashboard() {
  const { format: fmt } = useUserCurrency();
  const { user } = useAuth();
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ["dashboard"], queryFn: fetchAll });

  // Auto-post any due recurring transactions once per session per user.
  useEffect(() => {
    if (!user) return;
    const key = `recurring-posted:${user.id}:${new Date().toISOString().slice(0, 10)}`;
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, "1");
    postDueRecurringTransactions(user.id)
      .then(created => {
        if (created > 0) {
          toast.success(`Posted ${created} recurring transaction${created === 1 ? "" : "s"}`);
          qc.invalidateQueries({ queryKey: ["dashboard"] });
          qc.invalidateQueries({ queryKey: ["transactions-page"] });
          qc.invalidateQueries({ queryKey: ["budget-goal-alerts"] });
        }
      })
      .catch(err => console.error("Recurring auto-post failed:", err));
  }, [user, qc]);

  const stats = useMemo(() => {
    if (!data) return null;
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    // Sharing means data.accounts/transactions can include accounts shared
    // WITH this user, not just their own — scope personal totals to what
    // they actually own, or a recipient's "Total Balance" silently includes
    // someone else's money. See ownedAccountIds() in lib/finance.ts.
    const owned = ownedAccountIds(data.accounts, user?.id);
    const ownedAccounts = data.accounts.filter((a) => a.user_id === user?.id);
    const ownedTransactions = data.transactions.filter((t) => isOwnedForAggregation(t, owned));

    const accountsTotal = ownedAccounts.reduce((s, a) => s + Number(a.starting_balance), 0);
    let income = 0, expense = 0, monthIncome = 0, monthExpense = 0;
    for (const t of ownedTransactions) {
      if (t.transfer_group_id) continue; // transfers aren't income or expense
      const amt = Number(t.amount);
      if (t.type === "income") income += amt; else expense += amt;
      if (new Date(t.occurred_on) >= monthStart) {
        if (t.type === "income") monthIncome += amt; else monthExpense += amt;
      }
    }
    // Account balance must include transfers (they move money but still affect each account)
    let netFlow = 0;
    for (const t of ownedTransactions) {
      netFlow += t.type === "income" ? Number(t.amount) : -Number(t.amount);
    }
    const balance = accountsTotal + netFlow;

    // by category (expense)
    const catMap = new Map<string, number>();
    for (const t of ownedTransactions) {
      if (t.type !== "expense" || !t.category_id) continue;
      catMap.set(t.category_id, (catMap.get(t.category_id) ?? 0) + Number(t.amount));
    }
    const byCategory = Array.from(catMap.entries()).map(([id, value]) => {
      const c = data.categories.find(c => c.id === id);
      return { name: c?.name ?? "Unknown", value, color: c?.color ?? "#94a3b8" };
    }).sort((a, b) => b.value - a.value);

    // last 6 months trend
    const months: { month: string; income: number; expense: number }[] = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const next = new Date(now.getFullYear(), now.getMonth() - i + 1, 1);
      let inc = 0, exp = 0;
      for (const t of ownedTransactions) {
        if (t.transfer_group_id) continue;
        const td = new Date(t.occurred_on);
        if (td >= d && td < next) {
          if (t.type === "income") inc += Number(t.amount); else exp += Number(t.amount);
        }
      }
      months.push({
        month: d.toLocaleDateString("en-US", { month: "short" }),
        income: inc, expense: exp,
      });
    }

    return { balance, monthIncome, monthExpense, monthNet: monthIncome - monthExpense, byCategory, months, recent: ownedTransactions.slice(0, 8) };
  }, [data, user?.id]);

  const showSkeleton = useMinLoadingTime(isLoading);
  if (showSkeleton || !data || !stats) {
    return (
      <div className="space-y-6">
        <PageHeaderSkeleton />
        <StatGridSkeleton count={4} />
        <div className="grid gap-4 lg:grid-cols-3">
          <ChartCardSkeleton className="lg:col-span-2" />
          <ChartCardSkeleton />
        </div>
        <Card>
          <CardHeader><Skeleton className="h-5 w-48" /></CardHeader>
          <CardContent>
            <div className="space-y-3">
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="flex items-center justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-1">
                    <Skeleton className="h-4 w-40" />
                    <Skeleton className="h-3 w-24" />
                  </div>
                  <Skeleton className="h-4 w-20" />
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  const catName = (id: string | null) => data.categories.find(c => c.id === id)?.name ?? "—";

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-serif text-2xl font-semibold sm:text-3xl">Dashboard</h1>
        <p className="text-sm text-muted-foreground">Your financial overview at a glance.</p>
      </div>

      <BudgetGoalAlerts />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Total balance" value={fmt(stats.balance)} icon={Wallet} accent={stats.balance < 0 ? "destructive" : undefined} />
        <StatCard label="Income (month)" value={fmt(stats.monthIncome)} icon={ArrowUpRight} accent="success" />
        <StatCard label="Expenses (month)" value={fmt(stats.monthExpense)} icon={ArrowDownRight} accent="destructive" />
        <StatCard label="Net (month)" value={fmt(stats.monthNet)} icon={PiggyBank} accent={stats.monthNet >= 0 ? "success" : "destructive"} />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="font-serif">Income vs Expenses</CardTitle>
          </CardHeader>
          <CardContent className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={stats.months}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                <XAxis dataKey="month" stroke="var(--muted-foreground)" fontSize={12} />
                <YAxis stroke="var(--muted-foreground)" fontSize={12} />
                <Tooltip contentStyle={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 8 }} />
                <Legend />
                <Line type="monotone" dataKey="income" stroke="var(--chart-4)" strokeWidth={2.5} dot={false} />
                <Line type="monotone" dataKey="expense" stroke="var(--chart-2)" strokeWidth={2.5} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="font-serif">Spending by category</CardTitle>
          </CardHeader>
          <CardContent className="h-72">
            {stats.byCategory.length === 0 ? (
              <div className="grid h-full place-items-center text-sm text-muted-foreground">
                No expenses yet.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={stats.byCategory} dataKey="value" nameKey="name" innerRadius={50} outerRadius={90} paddingAngle={2}>
                    {stats.byCategory.map((c, i) => <Cell key={i} fill={c.color} />)}
                  </Pie>
                  <Tooltip formatter={(v: number) => fmt(v)} contentStyle={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 8 }} />
                </PieChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="font-serif">Recent transactions</CardTitle>
          <TrendingUp className="h-4 w-4 text-muted-foreground" />
        </CardHeader>
        <CardContent>
          {stats.recent.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">No transactions yet — head to the Transactions page to add one.</p>
          ) : (
            <ul className="divide-y divide-border">
              {stats.recent.map(t => (
                <li key={t.id} className="flex items-center justify-between gap-3 py-3">
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium">{t.description}</div>
                    <div className="truncate text-xs text-muted-foreground">{catName(t.category_id)} · {formatDate(t.occurred_on)}</div>
                  </div>
                  <div className={`shrink-0 font-semibold tabular-nums ${t.type === "income" ? "text-[color:var(--success)]" : "text-foreground"}`}>
                    {t.type === "income" ? "+" : "−"}{fmt(Number(t.amount))}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function StatCard({ label, value, icon: Icon, accent }: { label: string; value: string; icon: any; accent?: "success" | "destructive" }) {
  const color = accent === "success" ? "text-[color:var(--success)]" : accent === "destructive" ? "text-destructive" : "text-foreground";
  return (
    <Card>
      <CardContent className="flex items-center justify-between gap-3 p-4 sm:p-5">
        <div className="min-w-0 flex-1">
          <div className="truncate text-xs uppercase tracking-wide text-muted-foreground">{label}</div>
          <div className={`mt-1 truncate font-serif text-xl font-semibold tabular-nums sm:text-2xl ${color}`}>{value}</div>
        </div>
        <div className="grid h-10 w-10 shrink-0 place-items-center rounded-md bg-muted text-muted-foreground">
          <Icon className="h-5 w-5" />
        </div>
      </CardContent>
    </Card>
  );
}
