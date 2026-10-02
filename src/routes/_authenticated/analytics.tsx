import { createFileRoute } from "@tanstack/react-router";
import { useUserCurrency } from "@/hooks/use-currency";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { type Account, type Category, type Tx, ownedAccountIds, isOwnedForAggregation } from "@/lib/finance";
import { useAuth } from "@/hooks/use-auth";
import {
  ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend,
  LineChart, Line, AreaChart, Area, PieChart, Pie, Cell,
} from "recharts";
import { TrendingUp, TrendingDown, Calendar, Activity, BarChart3 } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { ChartCardSkeleton, PageHeaderSkeleton, StatGridSkeleton } from "@/components/page-skeletons";
import { useMinLoadingTime } from "@/hooks/use-min-loading-time";

export const Route = createFileRoute("/_authenticated/analytics")({
  component: AnalyticsPage,
  head: () => ({ meta: [{ title: "Analytics — Smart Money" }] }),
});

async function fetchAll() {
  const [t, a, c] = await Promise.all([
    supabase.from("transactions").select("*").order("occurred_on"),
    supabase.from("accounts").select("*"),
    supabase.from("categories").select("*"),
  ]);
  return {
    transactions: (t.data ?? []) as Tx[],
    accounts: (a.data ?? []) as Account[],
    categories: (c.data ?? []) as Category[],
  };
}

const RANGES = {
  "30d": { label: "Last 30 days", days: 30 },
  "90d": { label: "Last 90 days", days: 90 },
  "6m": { label: "Last 6 months", days: 183 },
  "12m": { label: "Last 12 months", days: 365 },
  "all": { label: "All time", days: 0 },
} as const;
type RangeKey = keyof typeof RANGES;

function AnalyticsPage() {
  const { format: fmt } = useUserCurrency();
  const { user } = useAuth();
  const { data, isLoading } = useQuery({ queryKey: ["analytics"], queryFn: fetchAll });
  const [range, setRange] = useState<RangeKey>("6m");

  const insights = useMemo(() => {
    if (!data) return null;
    const cutoff = new Date();
    const days = RANGES[range].days;
    if (days) cutoff.setDate(cutoff.getDate() - days);
    else cutoff.setFullYear(1970);

    // Scope to accounts the user actually owns — RLS also returns accounts
    // merely shared with them, which shouldn't count toward their own
    // spending insights. See ownedAccountIds() in lib/finance.ts.
    const owned = ownedAccountIds(data.accounts, user?.id);
    const filtered = data.transactions.filter(
      t => !t.transfer_group_id && new Date(t.occurred_on) >= cutoff && isOwnedForAggregation(t, owned),
    );

    let income = 0, expense = 0;
    const dayMap = new Map<string, { income: number; expense: number }>();
    const dowMap = new Array(7).fill(0).map(() => ({ income: 0, expense: 0 }));
    const monthMap = new Map<string, { income: number; expense: number }>();
    const catMap = new Map<string, number>();
    const merchantMap = new Map<string, { count: number; total: number }>();

    for (const t of filtered) {
      const amt = Number(t.amount);
      const d = new Date(t.occurred_on);
      const monthKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      const dayKey = t.occurred_on.slice(0, 10);

      if (t.type === "income") income += amt; else expense += amt;

      const ent = dayMap.get(dayKey) ?? { income: 0, expense: 0 };
      if (t.type === "income") ent.income += amt; else ent.expense += amt;
      dayMap.set(dayKey, ent);

      const mEnt = monthMap.get(monthKey) ?? { income: 0, expense: 0 };
      if (t.type === "income") mEnt.income += amt; else mEnt.expense += amt;
      monthMap.set(monthKey, mEnt);

      const dow = dowMap[d.getDay()];
      if (t.type === "income") dow.income += amt; else dow.expense += amt;

      if (t.type === "expense") {
        const catKey = t.category_id ?? "__uncat__";
        catMap.set(catKey, (catMap.get(catKey) ?? 0) + amt);
      }

      if (t.type === "expense") {
        const key = t.description.trim().toLowerCase();
        const m = merchantMap.get(key) ?? { count: 0, total: 0 };
        m.count++; m.total += amt;
        merchantMap.set(key, m);
      }
    }

    const net = income - expense;
    const savingsRate = income > 0 ? ((income - expense) / income) * 100 : 0;
    const expenseDays = Array.from(dayMap.values()).filter(d => d.expense > 0).length;
    const avgDailySpend = expenseDays > 0 ? expense / expenseDays : 0;

    const months = Array.from(monthMap.entries()).sort().map(([k, v]) => {
      const [y, m] = k.split("-").map(Number);
      const label = new Date(y, m - 1, 1).toLocaleDateString("en-US", { month: "short", year: "2-digit" });
      return { month: label, income: v.income, expense: v.expense, net: v.income - v.expense };
    });

    // cumulative net (cash flow)
    let cum = 0;
    const daily = Array.from(dayMap.entries()).sort().map(([k, v]) => {
      cum += (v.income - v.expense);
      return { date: k, net: v.income - v.expense, cumulative: cum };
    });

    const dow = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((label, i) => ({
      day: label, income: dowMap[i].income, expense: dowMap[i].expense,
    }));

    const byCategory = Array.from(catMap.entries()).map(([id, value]) => {
      if (id === "__uncat__") return { name: "Uncategorised", value, color: "#94a3b8" };
      const c = data.categories.find(c => c.id === id);
      return { name: c?.name ?? "Uncategorised", value, color: c?.color ?? "#94a3b8" };
    }).sort((a, b) => b.value - a.value);

    const topMerchants = Array.from(merchantMap.entries())
      .map(([key, v]) => ({ name: key, count: v.count, total: v.total }))
      .sort((a, b) => b.total - a.total)
      .slice(0, 10);

    // month-over-month change
    let momChange = 0;
    if (months.length >= 2) {
      const last = months[months.length - 1].expense;
      const prev = months[months.length - 2].expense;
      momChange = prev > 0 ? ((last - prev) / prev) * 100 : 0;
    }

    const avgMonthlyExpense = months.length > 0 ? expense / months.length : 0;
    const avgMonthlyIncome = months.length > 0 ? income / months.length : 0;

    // 3-month linear forecast from the last up to 6 months of net.
    const recent = months.slice(-6);
    let forecast: Array<{ month: string; net: number; projected: number | null; actual: number | null }> = [];
    if (recent.length >= 2) {
      const n = recent.length;
      const xs = recent.map((_, i) => i);
      const ys = recent.map(m => m.net);
      const meanX = xs.reduce((a, b) => a + b, 0) / n;
      const meanY = ys.reduce((a, b) => a + b, 0) / n;
      let num = 0, den = 0;
      for (let i = 0; i < n; i++) { num += (xs[i] - meanX) * (ys[i] - meanY); den += (xs[i] - meanX) ** 2; }
      const slope = den ? num / den : 0;
      const intercept = meanY - slope * meanX;
      forecast = recent.map((m, i) => ({
        month: m.month,
        net: m.net,
        actual: m.net,
        // anchor the projected line to the last actual point so the two lines connect
        projected: i === recent.length - 1 ? m.net : null,
      }));
      const last = recent[recent.length - 1];
      const [ly, lm] = last.month.split(" ").length === 2
        ? [parseInt("20" + last.month.split(" ")[1]), new Date(`${last.month.split(" ")[0]} 1, 2000`).getMonth()]
        : [new Date().getFullYear(), new Date().getMonth()];
      for (let k = 1; k <= 3; k++) {
        const idx = n - 1 + k;
        const d = new Date(ly, lm + k, 1);
        const label = d.toLocaleDateString("en-US", { month: "short", year: "2-digit" });
        forecast.push({ month: label, net: intercept + slope * idx, projected: intercept + slope * idx, actual: null });
      }
    }
    const future = forecast.filter(f => f.actual === null && f.projected !== null);
    const projectedAvg = future.reduce((a, b) => a + (b.projected ?? 0), 0) / Math.max(1, future.length);

    return {
      income, expense, net, savingsRate, avgDailySpend, momChange,
      avgMonthlyExpense, avgMonthlyIncome,
      months, daily, dow, byCategory, topMerchants,
      forecast, projectedAvg,
      totalTx: filtered.length,
    };
  }, [data, range, user?.id]);


  const showSkeleton = useMinLoadingTime(isLoading);
  if (showSkeleton || !insights) {
    return (
      <div className="space-y-6">
        <PageHeaderSkeleton />
        <StatGridSkeleton count={4} />
        <div className="grid gap-4 lg:grid-cols-2">
          <ChartCardSkeleton />
          <ChartCardSkeleton />
          <ChartCardSkeleton />
          <ChartCardSkeleton />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-serif text-3xl font-semibold">Analytics</h1>
          <p className="text-sm text-muted-foreground">{insights.totalTx} transactions in this period.</p>
        </div>
        <Select value={range} onValueChange={v => setRange(v as RangeKey)}>
          <SelectTrigger className="w-48"><SelectValue /></SelectTrigger>
          <SelectContent>
            {Object.entries(RANGES).map(([k, v]) => <SelectItem key={k} value={k}>{v.label}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>


      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Savings rate" value={`${insights.savingsRate.toFixed(1)}%`} icon={TrendingUp} accent={insights.savingsRate >= 0 ? "success" : "destructive"} />
        <Stat label="Avg daily spend" value={fmt(insights.avgDailySpend)} icon={Calendar} />
        <Stat label="Avg monthly expense" value={fmt(insights.avgMonthlyExpense)} icon={Activity} />
        <Stat
          label="MoM change"
          value={`${insights.momChange >= 0 ? "+" : ""}${insights.momChange.toFixed(1)}%`}
          icon={insights.momChange >= 0 ? TrendingUp : TrendingDown}
          accent={insights.momChange <= 0 ? "success" : "destructive"}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="font-serif">Monthly income vs expense</CardTitle>
          </CardHeader>
          <CardContent className="h-72">
            {insights.months.length === 0 ? <Empty /> : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={insights.months}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                  <XAxis dataKey="month" stroke="var(--muted-foreground)" fontSize={12} />
                  <YAxis stroke="var(--muted-foreground)" fontSize={12} />
                  <Tooltip formatter={(v: number) => fmt(v)} contentStyle={tooltipStyle} />
                  <Legend />
                  <Bar dataKey="income" fill="var(--chart-4)" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="expense" fill="var(--chart-2)" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="font-serif">Cumulative cash flow</CardTitle>
          </CardHeader>
          <CardContent className="h-72">
            {insights.daily.length === 0 ? <Empty /> : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={insights.daily}>
                  <defs>
                    <linearGradient id="netFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="var(--chart-1)" stopOpacity={0.4} />
                      <stop offset="95%" stopColor="var(--chart-1)" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                  <XAxis dataKey="date" stroke="var(--muted-foreground)" fontSize={11} tickFormatter={d => new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric" })} />
                  <YAxis stroke="var(--muted-foreground)" fontSize={12} />
                  <Tooltip formatter={(v: number) => fmt(v)} labelFormatter={d => new Date(d).toLocaleDateString()} contentStyle={tooltipStyle} />
                  <Area type="monotone" dataKey="cumulative" name="Running balance" stroke="var(--chart-1)" strokeWidth={3} fill="url(#netFill)" dot={false} activeDot={{ r: 4 }} />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="font-serif">Spending by day of week</CardTitle>
          </CardHeader>
          <CardContent className="h-72">
            {insights.dow.every(d => d.expense === 0) ? <Empty /> : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={insights.dow}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                  <XAxis dataKey="day" stroke="var(--muted-foreground)" fontSize={12} />
                  <YAxis stroke="var(--muted-foreground)" fontSize={12} />
                  <Tooltip formatter={(v: number) => fmt(v)} contentStyle={tooltipStyle} />
                  <Bar dataKey="expense" fill="var(--chart-2)" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="font-serif">Net trend</CardTitle>
          </CardHeader>
          <CardContent className="h-72">
            {insights.months.length === 0 ? <Empty /> : (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={insights.months}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                  <XAxis dataKey="month" stroke="var(--muted-foreground)" fontSize={12} />
                  <YAxis stroke="var(--muted-foreground)" fontSize={12} />
                  <Tooltip formatter={(v: number) => fmt(v)} contentStyle={tooltipStyle} />
                  <Line type="monotone" dataKey="net" name="Net" stroke="var(--chart-1)" strokeWidth={3} dot={{ r: 4 }} activeDot={{ r: 6 }} />
                </LineChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="font-serif">Top categories</CardTitle>
          </CardHeader>
          <CardContent className="h-72">
            {insights.byCategory.length === 0 ? <Empty /> : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={insights.byCategory} dataKey="value" nameKey="name" innerRadius={50} outerRadius={90} paddingAngle={2}>
                    {insights.byCategory.map((c, i) => <Cell key={i} fill={c.color} />)}
                  </Pie>
                  <Tooltip formatter={(v: number) => fmt(v)} contentStyle={tooltipStyle} />
                  <Legend />
                </PieChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="font-serif">Top merchants</CardTitle></CardHeader>
          <CardContent className="p-0">
            {insights.topMerchants.length === 0 ? <div className="p-8"><Empty /></div> : (
              <ul className="divide-y divide-border">
                {insights.topMerchants.map((m, i) => (
                  <li key={i} className="flex items-center justify-between px-5 py-3">
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium capitalize">{m.name}</div>
                      <div className="text-xs text-muted-foreground">{m.count} {m.count === 1 ? "transaction" : "transactions"}</div>
                    </div>
                    <div className="font-semibold tabular-nums">{fmt(m.total)}</div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="font-serif">Forecast — next 3 months</CardTitle>
        </CardHeader>
        <CardContent className="h-72">
          {insights.forecast.length < 2 ? <Empty /> : (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={insights.forecast}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                <XAxis dataKey="month" stroke="var(--muted-foreground)" fontSize={12} />
                <YAxis stroke="var(--muted-foreground)" fontSize={12} />
                <Tooltip formatter={(v: number) => fmt(v)} contentStyle={tooltipStyle} />
                <Legend />
                <Line type="monotone" dataKey="actual" name="Actual" stroke="var(--chart-1)" strokeWidth={2.5} dot={{ r: 3 }} connectNulls={false} />
                <Line type="monotone" dataKey="projected" name="Projected" stroke="var(--chart-4)" strokeWidth={2.5} strokeDasharray="6 4" dot={{ r: 3 }} connectNulls={false} />
              </LineChart>
            </ResponsiveContainer>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

const tooltipStyle = { background: "var(--card)", border: "1px solid var(--border)", borderRadius: 8 };

function Empty() {
  return (
    <EmptyState
      icon={BarChart3}
      title="Not enough data yet"
      description="Add a few transactions and this chart will come to life."
      className="h-full py-6"
    />
  );
}

function Stat({ label, value, icon: Icon, accent, hint }: { label: string; value: string; icon: any; accent?: "success" | "destructive"; hint?: string }) {
  const color = accent === "success" ? "text-[color:var(--success)]" : accent === "destructive" ? "text-destructive" : "text-foreground";
  return (
    <Card>
      <CardContent className="flex items-center justify-between p-5">
        <div>
          <div className="text-xs uppercase tracking-wide text-muted-foreground">{label}</div>
          <div className={`mt-1 font-serif text-2xl font-semibold tabular-nums ${color}`}>{value}</div>
          {hint && <div className="mt-0.5 text-xs text-muted-foreground">{hint}</div>}
        </div>
        <div className="grid h-10 w-10 place-items-center rounded-md bg-muted text-muted-foreground">
          <Icon className="h-5 w-5" />
        </div>
      </CardContent>
    </Card>
  );
}
