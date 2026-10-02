import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import { Plus, Trash2, Pencil, TrendingUp, TrendingDown, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/hooks/use-auth";
import { useUserCurrency } from "@/hooks/use-currency";
import { CURRENCIES } from "@/lib/finance";
import { refreshHoldingPrices } from "@/lib/prices.functions";

export const Route = createFileRoute("/_authenticated/investments")({
  component: InvestmentsPage,
  head: () => ({ meta: [{ title: "Investments — Smart Money" }] }),
});

type Holding = {
  id: string;
  symbol: string;
  name: string;
  quantity: number;
  cost_basis: number;
  current_price: number;
  currency: string;
  notes: string | null;
  account_id: string | null;
  user_id: string;
};

async function fetchHoldings() {
  const { data, error } = await supabase.from("holdings").select("*").order("symbol");
  if (error) throw error;
  return (data ?? []) as Holding[];
}

function InvestmentsPage() {
  const qc = useQueryClient();
  const { user } = useAuth();
  const { format, currency: userCurrency } = useUserCurrency();
  const { data: rawHoldings, isLoading } = useQuery({ queryKey: ["holdings"], queryFn: fetchHoldings });
  // This is a personal portfolio view, not a per-account one — sharing an
  // account's holdings with someone shouldn't fold into a flat "my
  // portfolio" list/total with no way to tell them apart. Scope to owned
  // holdings only here; a "shared with me" view would need its own section.
  const holdings = useMemo(
    () => rawHoldings?.filter((h) => h.user_id === user?.id) ?? [],
    [rawHoldings, user?.id],
  );
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Holding | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const refreshPrices = useServerFn(refreshHoldingPrices);

  async function handleRefresh() {
    if (!holdings || holdings.length === 0) return;
    setRefreshing(true);
    try {
      const res = await refreshPrices({ data: {} });
      const failed = res.results.filter((r) => r.price == null);
      if (res.updated > 0) toast.success(`Updated ${res.updated} price${res.updated === 1 ? "" : "s"}`);
      if (failed.length > 0) toast.warning(`Couldn't fetch: ${failed.map((f) => f.symbol).join(", ")}`);
      if (res.updated === 0 && failed.length === 0) toast.info("No holdings to refresh");
      qc.invalidateQueries({ queryKey: ["holdings"] });
    } catch (e: any) {
      toast.error(e?.message ?? "Failed to refresh prices");
    } finally {
      setRefreshing(false);
    }
  }

  const totals = useMemo(() => {
    if (!holdings) return { value: 0, cost: 0, gain: 0, pct: 0 };
    let value = 0, cost = 0;
    for (const h of holdings) {
      value += Number(h.quantity) * Number(h.current_price);
      cost += Number(h.quantity) * Number(h.cost_basis);
    }
    const gain = value - cost;
    return { value, cost, gain, pct: cost ? (gain / cost) * 100 : 0 };
  }, [holdings]);

  async function remove(id: string) {
    if (!confirm("Delete this holding?")) return;
    const { error } = await supabase.from("holdings").delete().eq("id", id);
    if (error) return toast.error(error.message);
    toast.success("Deleted");
    qc.invalidateQueries({ queryKey: ["holdings"] });
  }

  function closeDialog() {
    setOpen(false);
    setEditing(null);
    qc.invalidateQueries({ queryKey: ["holdings"] });
  }

  async function addSamplePortfolio() {
    if (!user) return;
    const samples = [
      { symbol: "STXNDQ", name: "Satrix Nasdaq 100 ETF",     quantity: 120, cost_basis: 78.40,  current_price: 102.10 },
      { symbol: "STX40",  name: "Satrix Top 40 ETF",         quantity: 90,  cost_basis: 64.20,  current_price: 79.85 },
      { symbol: "NPN",    name: "Naspers Ltd",               quantity: 6,   cost_basis: 2850.00, current_price: 3420.00 },
      { symbol: "CPI",    name: "Capitec Bank Holdings",     quantity: 4,   cost_basis: 1850.00, current_price: 2390.00 },
      { symbol: "SOL",    name: "Sasol Ltd",                 quantity: 25,  cost_basis: 210.00, current_price: 168.50 },
      { symbol: "BTC",    name: "Bitcoin",                   quantity: 0.05, cost_basis: 520000, current_price: 1180000 },
    ].map(s => ({ ...s, currency: userCurrency, user_id: user.id }));
    const { error } = await supabase.from("holdings").insert(samples);
    if (error) return toast.error(error.message);
    toast.success("Sample portfolio added — tweak or delete anytime");
    qc.invalidateQueries({ queryKey: ["holdings"] });
  }

  if (isLoading || !holdings) return <div className="text-muted-foreground">Loading…</div>;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-serif text-3xl font-semibold">Investments</h1>
          <p className="text-sm text-muted-foreground">Track holdings, cost basis, and unrealized gains.</p>
        </div>
        <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) setEditing(null); }}>
          <div className="flex items-center gap-2">
            <Button variant="outline" onClick={handleRefresh} disabled={refreshing || holdings.length === 0}>
              <RefreshCw className={`mr-2 h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
              {refreshing ? "Refreshing…" : "Refresh prices"}
            </Button>
            <DialogTrigger asChild>
              <Button onClick={() => setEditing(null)}><Plus className="mr-2 h-4 w-4" /> New holding</Button>
            </DialogTrigger>
          </div>
          <HoldingDialog userId={user?.id} defaultCurrency={userCurrency} existing={editing} onSaved={closeDialog} />
        </Dialog>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Card><CardContent className="p-5">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Portfolio value</p>
          <p className="mt-2 font-serif text-3xl font-semibold tabular-nums">{format(totals.value)}</p>
        </CardContent></Card>
        <Card><CardContent className="p-5">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Total cost</p>
          <p className="mt-2 font-serif text-3xl font-semibold tabular-nums">{format(totals.cost)}</p>
        </CardContent></Card>
        <Card><CardContent className="p-5">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Unrealized P/L</p>
          <p className={`mt-2 font-serif text-3xl font-semibold tabular-nums ${totals.gain >= 0 ? "text-[color:var(--success)]" : "text-destructive"}`}>
            {totals.gain >= 0 ? "+" : ""}{format(totals.gain)}
          </p>
          <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
            {totals.gain >= 0 ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
            {totals.pct.toFixed(2)}%
          </p>
        </CardContent></Card>
      </div>

      <Card>
        <CardHeader><CardTitle className="font-serif">Holdings</CardTitle></CardHeader>
        <CardContent className="p-0">
          {holdings.length === 0 ? (
            <div className="flex flex-col items-center gap-3 py-12 text-center">
              <p className="text-sm text-muted-foreground">No holdings yet.</p>
              <Button variant="outline" onClick={addSamplePortfolio}>Use sample portfolio</Button>
              <p className="text-xs text-muted-foreground">Adds 6 example holdings (STXNDQ, STX40, NPN, CPI, SOL, BTC) — edit or remove them anytime.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b border-border bg-muted/40 text-left text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3">Symbol</th>
                    <th className="px-4 py-3">Name</th>
                    <th className="px-4 py-3 text-right">Qty</th>
                    <th className="px-4 py-3 text-right">Cost</th>
                    <th className="px-4 py-3 text-right">Price</th>
                    <th className="px-4 py-3 text-right">Value</th>
                    <th className="px-4 py-3 text-right">P/L</th>
                    <th className="px-4 py-3 text-right">P/L %</th>
                    <th className="px-4 py-3"></th>
                  </tr>
                </thead>
                <tbody>
                  {holdings.map(h => {
                    const value = Number(h.quantity) * Number(h.current_price);
                    const cost = Number(h.quantity) * Number(h.cost_basis);
                    const pl = value - cost;
                    return (
                      <tr key={h.id} className="border-b border-border last:border-0 hover:bg-muted/30">
                        <td className="px-4 py-3 font-mono font-semibold">{h.symbol}</td>
                        <td className="px-4 py-3 text-muted-foreground">{h.name}</td>
                        <td className="px-4 py-3 text-right tabular-nums">{Number(h.quantity)}</td>
                        <td className="px-4 py-3 text-right tabular-nums">{format(Number(h.cost_basis))}</td>
                        <td className="px-4 py-3 text-right tabular-nums">{format(Number(h.current_price))}</td>
                        <td className="px-4 py-3 text-right font-semibold tabular-nums">{format(value)}</td>
                        <td className={`px-4 py-3 text-right font-semibold tabular-nums ${pl >= 0 ? "text-[color:var(--success)]" : "text-destructive"}`}>
                          {pl >= 0 ? "+" : ""}{format(pl)}
                        </td>
                        <td className={`px-4 py-3 text-right font-semibold tabular-nums ${pl >= 0 ? "text-[color:var(--success)]" : "text-destructive"}`}>
                          {cost > 0 ? `${pl >= 0 ? "+" : ""}${((pl / cost) * 100).toFixed(2)}%` : "—"}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <Button variant="ghost" size="sm" onClick={() => { setEditing(h); setOpen(true); }}>
                            <Pencil className="h-4 w-4 text-muted-foreground" />
                          </Button>
                          <Button variant="ghost" size="sm" onClick={() => remove(h.id)}>
                            <Trash2 className="h-4 w-4 text-muted-foreground" />
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function HoldingDialog({ userId, defaultCurrency, existing, onSaved }: {
  userId?: string; defaultCurrency: string; existing: Holding | null; onSaved: () => void;
}) {
  const [symbol, setSymbol] = useState(existing?.symbol ?? "");
  const [name, setName] = useState(existing?.name ?? "");
  const [quantity, setQuantity] = useState(existing ? String(existing.quantity) : "");
  const [costBasis, setCostBasis] = useState(existing ? String(existing.cost_basis) : "");
  const [currentPrice, setCurrentPrice] = useState(existing ? String(existing.current_price) : "");
  const [currency, setCurrency] = useState(existing?.currency ?? defaultCurrency);
  const [saving, setSaving] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!userId) return;
    setSaving(true);
    const payload = {
      symbol: symbol.toUpperCase().trim(),
      name: name.trim(),
      quantity: Number(quantity),
      cost_basis: Number(costBasis),
      current_price: Number(currentPrice),
      currency,
      updated_at: new Date().toISOString(),
    };
    const { error } = existing
      ? await supabase.from("holdings").update(payload).eq("id", existing.id)
      : await supabase.from("holdings").insert({ ...payload, user_id: userId });
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success(existing ? "Holding updated" : "Holding added");
    onSaved();
  }

  return (
    <DialogContent>
      <DialogHeader><DialogTitle className="font-serif">{existing ? "Edit holding" : "New holding"}</DialogTitle></DialogHeader>
      <form onSubmit={submit} className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-2"><Label>Symbol</Label><Input required value={symbol} onChange={e => setSymbol(e.target.value)} placeholder="AAPL" /></div>
          <div className="space-y-2"><Label>Name</Label><Input required value={name} onChange={e => setName(e.target.value)} placeholder="Apple Inc." /></div>
        </div>
        <div className="grid grid-cols-3 gap-3">
          <div className="space-y-2"><Label>Quantity</Label><Input required type="number" step="0.0001" min="0" value={quantity} onChange={e => setQuantity(e.target.value)} /></div>
          <div className="space-y-2"><Label>Cost / unit</Label><Input required type="number" step="0.01" min="0" value={costBasis} onChange={e => setCostBasis(e.target.value)} /></div>
          <div className="space-y-2"><Label>Price / unit</Label><Input required type="number" step="0.01" min="0" value={currentPrice} onChange={e => setCurrentPrice(e.target.value)} /></div>
        </div>
        <div className="space-y-2">
          <Label>Currency</Label>
          <Select value={currency} onValueChange={setCurrency}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>{CURRENCIES.map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <DialogFooter><Button type="submit" disabled={saving}>{existing ? "Save changes" : "Add holding"}</Button></DialogFooter>
      </form>
    </DialogContent>
  );
}
