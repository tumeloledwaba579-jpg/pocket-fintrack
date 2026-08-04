import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { TablesInsert } from "@/integrations/supabase/types";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { formatDate, type Account, type Category, type Tx } from "@/lib/finance";
import { Plus, Trash2, Pencil, Download, Repeat, RefreshCw, Wallet, ArrowRightLeft, Inbox, SearchX, X } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/hooks/use-auth";
import { useUserCurrency } from "@/hooks/use-currency";
import { Badge } from "@/components/ui/badge";
import { advance, postDueRecurringTransactions, type Frequency } from "@/lib/recurring";
import { fetchCategoryRules, matchCategoryId, type CategoryRule } from "@/lib/category-rules";
import { EmptyState } from "@/components/empty-state";
import { ChipRowSkeleton, PageHeaderSkeleton, TableSkeleton } from "@/components/page-skeletons";
import { useMinLoadingTime } from "@/hooks/use-min-loading-time";


type SearchParams = { account?: string };

export const Route = createFileRoute("/_authenticated/transactions")({
  component: TransactionsPage,
  head: () => ({ meta: [{ title: "Transactions — Smart Money" }] }),
  validateSearch: (search: Record<string, unknown>): SearchParams => ({
    account: typeof search.account === "string" ? search.account : undefined,
  }),
});

type Recurring = {
  id: string;
  account_id: string | null;
  category_id: string | null;
  amount: number;
  type: "income" | "expense";
  description: string;
  notes: string | null;
  frequency: Frequency;
  next_occurrence: string;
  active: boolean;
};



async function fetchData() {
  const [t, a, c, r, rules] = await Promise.all([
    supabase.from("transactions").select("*").order("occurred_on", { ascending: false }),
    supabase.from("accounts").select("*"),
    supabase.from("categories").select("*").order("name"),
    supabase.from("recurring_transactions").select("*").order("next_occurrence"),
    fetchCategoryRules(),
  ]);
  if (t.error) throw t.error;
  return {
    transactions: (t.data ?? []) as Tx[],
    accounts: (a.data ?? []) as Account[],
    categories: (c.data ?? []) as Category[],
    recurring: (r.data ?? []) as Recurring[],
    rules: rules as CategoryRule[],
  };
}

function csvEscape(v: unknown) {
  const s = v == null ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function TransactionsPage() {
  const qc = useQueryClient();
  const { user } = useAuth();
  const { format } = useUserCurrency();
  const { data, isLoading } = useQuery({ queryKey: ["transactions-page"], queryFn: fetchData });
  const search = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const [open, setOpen] = useState(false);
  const [transferOpen, setTransferOpen] = useState(false);
  const [recurringOpen, setRecurringOpen] = useState(false);
  const [editingRecurring, setEditingRecurring] = useState<Recurring | null>(null);
  const [recurringFromTx, setRecurringFromTx] = useState<Tx | null>(null);
  const [editing, setEditing] = useState<Tx | null>(null);
  const [filterType, setFilterType] = useState<"all" | "income" | "expense" | "transfer">("all");
  const [searchText, setSearchText] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkRecurringOpen, setBulkRecurringOpen] = useState(false);

  const accountFilter = search.account ?? "all";
  const setAccountFilter = (val: string) =>
    navigate({ search: (prev: SearchParams) => ({ ...prev, account: val === "all" ? undefined : val }), replace: true });



  const filtered = useMemo(() => {
    if (!data) return [];
    return data.transactions.filter(t => {
      if (filterType === "transfer" && !t.transfer_group_id) return false;
      if (filterType !== "all" && filterType !== "transfer") {
        if (t.transfer_group_id) return false;
        if (t.type !== filterType) return false;
      }
      if (accountFilter !== "all" && t.account_id !== accountFilter) return false;
      if (searchText && !t.description.toLowerCase().includes(searchText.toLowerCase())) return false;
      if (fromDate && t.occurred_on < fromDate) return false;
      if (toDate && t.occurred_on > toDate) return false;
      return true;
    });
  }, [data, filterType, accountFilter, searchText, fromDate, toDate]);

  // Clear selection when filters change or data reloads
  useEffect(() => {
    setSelectedIds(new Set());
  }, [filterType, accountFilter, searchText, fromDate, toDate]);

  const selectableFiltered = filtered.filter(t => !t.transfer_group_id);
  const allFilteredSelected = selectableFiltered.length > 0 && selectableFiltered.every(t => selectedIds.has(t.id));

  function toggleOne(id: string) {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  function toggleAllFiltered() {
    if (allFilteredSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(selectableFiltered.map(t => t.id)));
    }
  }

  async function bulkDelete() {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    if (!confirm(`Delete ${ids.length} transaction${ids.length === 1 ? "" : "s"}? This cannot be undone.`)) return;
    const { error } = await supabase.from("transactions").delete().in("id", ids);
    if (error) return toast.error(error.message);
    toast.success(`Deleted ${ids.length} transaction${ids.length === 1 ? "" : "s"}`);
    setSelectedIds(new Set());
    qc.invalidateQueries({ queryKey: ["transactions-page"] });
    qc.invalidateQueries({ queryKey: ["dashboard"] });
    qc.invalidateQueries({ queryKey: ["budget-goal-alerts"] });
  }

  async function remove(tx: Tx) {
    if (tx.transfer_group_id) {
      if (!confirm("Delete both sides of this transfer?")) return;
      const { error } = await supabase.from("transactions").delete().eq("transfer_group_id", tx.transfer_group_id);
      if (error) return toast.error(error.message);
    } else {
      const { error } = await supabase.from("transactions").delete().eq("id", tx.id);
      if (error) return toast.error(error.message);
    }
    toast.success("Deleted");
    qc.invalidateQueries({ queryKey: ["transactions-page"] });
    qc.invalidateQueries({ queryKey: ["dashboard"] });
  }


  async function runDueRecurring() {
    if (!user || !data) return;
    const today = new Date().toISOString().slice(0, 10);
    const due = data.recurring.filter(r => r.active && r.next_occurrence <= today);
    if (due.length === 0) return toast.info("Nothing due");
    try {
      const created = await postDueRecurringTransactions(user.id);
      toast.success(`Posted ${created} transaction${created === 1 ? "" : "s"}`);
      qc.invalidateQueries({ queryKey: ["transactions-page"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      qc.invalidateQueries({ queryKey: ["budget-goal-alerts"] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to post recurring");
    }
  }

  async function toggleRecurring(r: Recurring) {
    await supabase.from("recurring_transactions").update({ active: !r.active }).eq("id", r.id);
    qc.invalidateQueries({ queryKey: ["transactions-page"] });
  }

  async function deleteRecurring(id: string) {
    if (!confirm("Delete this recurring schedule?")) return;
    await supabase.from("recurring_transactions").delete().eq("id", id);
    qc.invalidateQueries({ queryKey: ["transactions-page"] });
  }

  function exportCsv() {
    if (!data) return;
    const header = ["Date", "Description", "Type", "Amount", "Category", "Account", "Notes"];
    const rows = filtered.map(t => [
      t.occurred_on, t.description, t.type, t.amount,
      data.categories.find(c => c.id === t.category_id)?.name ?? "",
      data.accounts.find(a => a.id === t.account_id)?.name ?? "",
      t.notes ?? "",
    ]);
    const csv = [header, ...rows].map(r => r.map(csvEscape).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `transactions-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const showSkeleton = useMinLoadingTime(isLoading);
  if (showSkeleton || !data) {
    return (
      <div className="space-y-6">
        <PageHeaderSkeleton />
        <ChipRowSkeleton count={4} />
        <TableSkeleton rows={6} cols={5} />
      </div>
    );
  }

  const catName = (id: string | null) => data.categories.find(c => c.id === id)?.name ?? "—";
  const acctName = (id: string | null) => data.accounts.find(a => a.id === id)?.name ?? "—";
  const today = new Date().toISOString().slice(0, 10);
  const dueCount = data.recurring.filter(r => r.active && r.next_occurrence <= today).length;
  const hasAccounts = data.accounts.length > 0;

  // Per-account summary (balance = starting + income - expense across ALL transactions)
  const accountSummaries = data.accounts.map(acc => {
    let bal = Number(acc.starting_balance);
    let count = 0;
    for (const t of data.transactions) {
      if (t.account_id !== acc.id) continue;
      count += 1;
      bal += t.type === "income" ? Number(t.amount) : -Number(t.amount);
    }
    return { acc, bal, count };
  });
  const totalBal = accountSummaries.reduce((s, x) => s + x.bal, 0);

  const closeAll = () => {
    setOpen(false);
    setEditing(null);
    qc.invalidateQueries({ queryKey: ["transactions-page"] });
    qc.invalidateQueries({ queryKey: ["dashboard"] });
  };

  const closeRecurring = () => {
    setRecurringOpen(false);
    setEditingRecurring(null);
    setRecurringFromTx(null);
    qc.invalidateQueries({ queryKey: ["transactions-page"] });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-serif text-3xl font-semibold">Transactions</h1>
          <p className="text-sm text-muted-foreground">{filtered.length} of {data.transactions.length}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {dueCount > 0 && (
            <Button variant="outline" onClick={runDueRecurring}>
              <RefreshCw className="mr-2 h-4 w-4" /> Post {dueCount} due
            </Button>
          )}
          <Button variant="outline" onClick={exportCsv} disabled={filtered.length === 0}>
            <Download className="mr-2 h-4 w-4" /> Export CSV
          </Button>
          {hasAccounts ? (
            <>
              <Dialog open={transferOpen} onOpenChange={setTransferOpen}>
                <DialogTrigger asChild>
                  <Button variant="outline" disabled={data.accounts.length < 2}>
                    <ArrowRightLeft className="mr-2 h-4 w-4" /> Transfer
                  </Button>
                </DialogTrigger>
                <TransferDialog
                  accounts={data.accounts}
                  userId={user?.id}
                  defaultFromAccountId={accountFilter !== "all" ? accountFilter : undefined}
                  onSaved={() => { setTransferOpen(false); closeAll(); }}
                />
              </Dialog>
              <Dialog open={recurringOpen} onOpenChange={o => { setRecurringOpen(o); if (!o) { setEditingRecurring(null); setRecurringFromTx(null); } }}>
                <RecurringDialog
                  accounts={data.accounts}
                  categories={data.categories}
                  userId={user?.id}
                  existing={editingRecurring ?? undefined}
                  prefill={recurringFromTx ?? undefined}
                  defaultAccountId={accountFilter !== "all" ? accountFilter : undefined}
                  onSaved={closeRecurring}
                />
              </Dialog>
              <Dialog open={open} onOpenChange={setOpen}>
                <DialogTrigger asChild>
                  <Button><Plus className="mr-2 h-4 w-4" /> New transaction</Button>
                </DialogTrigger>
                <TransactionDialog
                  accounts={data.accounts}
                  categories={data.categories}
                  rules={data.rules}
                  userId={user?.id}
                  defaultAccountId={accountFilter !== "all" ? accountFilter : undefined}
                  onSaved={closeAll}
                />
              </Dialog>
            </>
          ) : (
            <Button asChild>
              <Link to="/accounts"><Plus className="mr-2 h-4 w-4" /> Add an account first</Link>
            </Button>
          )}

        </div>
      </div>

      {!hasAccounts && (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 p-8 text-center">
            <Wallet className="h-8 w-8 text-muted-foreground" />
            <div>
              <p className="font-medium">No accounts yet</p>
              <p className="text-sm text-muted-foreground">Transactions live inside accounts. Create one to get started.</p>
            </div>
            <Button asChild><Link to="/accounts">Go to accounts</Link></Button>
          </CardContent>
        </Card>
      )}

      {hasAccounts && (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setAccountFilter("all")}
            className={`rounded-md border px-3 py-2 text-left text-sm transition ${accountFilter === "all" ? "border-primary bg-primary/10" : "border-border hover:bg-muted/50"}`}
          >
            <div className="text-xs uppercase tracking-wide text-muted-foreground">All accounts</div>
            <div className="font-serif text-base font-semibold tabular-nums">{format(totalBal)}</div>
            <div className="text-[10px] text-muted-foreground">{data.transactions.length} transactions</div>
          </button>
          {accountSummaries.map(({ acc, bal, count }) => (
            <button
              key={acc.id}
              type="button"
              onClick={() => setAccountFilter(acc.id)}
              className={`rounded-md border px-3 py-2 text-left text-sm transition ${accountFilter === acc.id ? "border-primary bg-primary/10" : "border-border hover:bg-muted/50"}`}
            >
              <div className="text-xs uppercase tracking-wide text-muted-foreground">{acc.name}</div>
              <div className="font-serif text-base font-semibold tabular-nums">{format(bal)}</div>
              <div className="text-[10px] text-muted-foreground">{count} transactions</div>
            </button>
          ))}
        </div>
      )}

      <Card>
        <CardContent className="flex flex-wrap gap-3 p-4">
          <Input placeholder="Search descriptions…" value={searchText} onChange={e => setSearchText(e.target.value)} className="max-w-xs" />
          <Select value={filterType} onValueChange={v => setFilterType(v as any)}>
            <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All types</SelectItem>
              <SelectItem value="income">Income</SelectItem>
              <SelectItem value="expense">Expense</SelectItem>
              <SelectItem value="transfer">Transfers</SelectItem>
            </SelectContent>

          </Select>
          <Select value={accountFilter} onValueChange={setAccountFilter}>
            <SelectTrigger className="w-48"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All accounts</SelectItem>
              {data.accounts.map(a => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}
            </SelectContent>
          </Select>
          <div className="flex items-center gap-2">
            <Label className="text-xs text-muted-foreground">From</Label>
            <Input type="date" value={fromDate} onChange={e => setFromDate(e.target.value)} className="w-40" />
          </div>
          <div className="flex items-center gap-2">
            <Label className="text-xs text-muted-foreground">To</Label>
            <Input type="date" value={toDate} onChange={e => setToDate(e.target.value)} className="w-40" />
          </div>
          {(fromDate || toDate || searchText || filterType !== "all" || accountFilter !== "all") && (
            <Button variant="ghost" size="sm" onClick={() => { setFromDate(""); setToDate(""); setSearchText(""); setFilterType("all"); setAccountFilter("all"); }}>

              Clear
            </Button>
          )}
        </CardContent>
      </Card>

      {selectedIds.size > 0 && (
        <div className="sticky top-2 z-20 flex flex-wrap items-center justify-between gap-2 rounded-md border border-primary/40 bg-primary/10 px-3 py-2 shadow-sm backdrop-blur">
          <div className="text-sm font-medium">{selectedIds.size} selected</div>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={() => setBulkOpen(true)}>
              <Pencil className="mr-1.5 h-3.5 w-3.5" /> Edit
            </Button>
            <Button size="sm" variant="outline" onClick={() => setBulkRecurringOpen(true)}>
              <Repeat className="mr-1.5 h-3.5 w-3.5" /> Make recurring
            </Button>

            <Button size="sm" variant="destructive" onClick={bulkDelete}>
              <Trash2 className="mr-1.5 h-3.5 w-3.5" /> Delete
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setSelectedIds(new Set())}>
              <X className="mr-1.5 h-3.5 w-3.5" /> Clear
            </Button>
          </div>
        </div>
      )}

      <Card>
        <CardHeader><CardTitle className="font-serif">All transactions</CardTitle></CardHeader>
        <CardContent className="p-0">
          {filtered.length === 0 ? (
            data.transactions.length === 0 ? (
              <EmptyState
                icon={Inbox}
                title="No transactions yet"
                description="Once you record income or expenses they will appear here."
              />
            ) : (
              <EmptyState
                icon={SearchX}
                title="No matches"
                description="No transactions match your current filters. Try clearing them."
              />
            )
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b border-border bg-muted/40 text-left text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="w-10 px-4 py-3">
                      <Checkbox
                        checked={allFilteredSelected}
                        onCheckedChange={toggleAllFiltered}
                        disabled={selectableFiltered.length === 0}
                        aria-label="Select all"
                      />
                    </th>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3">Description</th>
                    <th className="px-4 py-3">Category</th>
                    <th className="px-4 py-3">Account</th>
                    <th className="px-4 py-3 text-right">Amount</th>
                    <th className="px-4 py-3"></th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map(t => (
                    <tr key={t.id} className={`border-b border-border last:border-0 hover:bg-muted/30 ${selectedIds.has(t.id) ? "bg-primary/5" : ""}`}>
                      <td className="px-4 py-3">
                        <Checkbox
                          checked={selectedIds.has(t.id)}
                          onCheckedChange={() => toggleOne(t.id)}
                          disabled={!!t.transfer_group_id}
                          aria-label={`Select ${t.description}`}
                        />
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">{formatDate(t.occurred_on)}</td>
                      <td className="px-4 py-3 font-medium">
                        <span className="inline-flex items-center gap-2">
                          {t.transfer_group_id && (
                            <Badge variant="secondary" className="gap-1 text-[10px]">
                              <ArrowRightLeft className="h-3 w-3" />Transfer
                            </Badge>
                          )}
                          {t.description}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">{t.transfer_group_id ? "—" : catName(t.category_id)}</td>
                      <td className="px-4 py-3 text-muted-foreground">{acctName(t.account_id)}</td>
                      <td className={`px-4 py-3 text-right font-semibold tabular-nums ${t.transfer_group_id ? "text-muted-foreground" : t.type === "income" ? "text-[color:var(--success)]" : "text-foreground"}`}>

                        {t.type === "income" ? "+" : "−"}{format(Number(t.amount))}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => { setRecurringFromTx(t); setEditingRecurring(null); setRecurringOpen(true); }}
                          disabled={!!t.transfer_group_id}
                          title="Make recurring"
                        >
                          <Repeat className="h-4 w-4 text-muted-foreground" />
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => setEditing(t)} disabled={!!t.transfer_group_id}>
                          <Pencil className="h-4 w-4 text-muted-foreground" />
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => remove(t)}>
                          <Trash2 className="h-4 w-4 text-muted-foreground" />
                        </Button>

                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {data.recurring.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="font-serif flex items-center gap-2">
              <Repeat className="h-4 w-4" /> Recurring schedules
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 p-2">
            {data.recurring.map(r => {
              const isDue = r.active && r.next_occurrence <= today;
              return (
                <div key={r.id} className="flex items-center justify-between rounded-md px-3 py-3 hover:bg-muted/40">
                  <div>
                    <div className="font-medium">{r.description}</div>
                    <div className="text-xs text-muted-foreground">
                      {r.frequency} • next {formatDate(r.next_occurrence)}
                      {r.account_id && ` • ${acctName(r.account_id)}`}
                      {r.category_id && ` • ${catName(r.category_id)}`}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {isDue && <Badge variant="destructive">Due</Badge>}
                    <span className={`font-mono text-sm ${r.type === "income" ? "text-primary" : ""}`}>
                      {r.type === "income" ? "+" : "−"}{format(Number(r.amount))}
                    </span>
                    <Switch checked={r.active} onCheckedChange={() => toggleRecurring(r)} />
                    <Button variant="ghost" size="sm" onClick={() => { setEditingRecurring(r); setRecurringOpen(true); }}>
                      <Pencil className="h-4 w-4 text-muted-foreground" />
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => deleteRecurring(r.id)}>
                      <Trash2 className="h-4 w-4 text-muted-foreground" />
                    </Button>
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>
      )}

      <Dialog open={!!editing} onOpenChange={o => !o && setEditing(null)}>
        {editing && (
          <TransactionDialog
            accounts={data.accounts}
            categories={data.categories}
            rules={data.rules}
            userId={user?.id}
            existing={editing}
            onSaved={closeAll}
          />
        )}
      </Dialog>

      <Dialog open={bulkOpen} onOpenChange={setBulkOpen}>
        <BulkEditDialog
          accounts={data.accounts}
          categories={data.categories}
          ids={Array.from(selectedIds)}
          onSaved={() => {
            setBulkOpen(false);
            setSelectedIds(new Set());
            qc.invalidateQueries({ queryKey: ["transactions-page"] });
            qc.invalidateQueries({ queryKey: ["dashboard"] });
            qc.invalidateQueries({ queryKey: ["budget-goal-alerts"] });
          }}
        />
      </Dialog>

      <Dialog open={bulkRecurringOpen} onOpenChange={setBulkRecurringOpen}>
        <BulkRecurringDialog
          userId={user?.id}
          transactions={filtered.filter(t => selectedIds.has(t.id) && !t.transfer_group_id)}
          existing={data.recurring}
          onSaved={() => {
            setBulkRecurringOpen(false);
            setSelectedIds(new Set());
            qc.invalidateQueries({ queryKey: ["transactions-page"] });
          }}
        />
      </Dialog>

    </div>
  );
}

function TransactionDialog({ accounts, categories, rules, userId, existing, defaultAccountId, onSaved }: {
  accounts: Account[]; categories: Category[]; rules: CategoryRule[]; userId?: string; existing?: Tx; defaultAccountId?: string; onSaved: () => void;
}) {
  const [type, setType] = useState<"expense" | "income">(existing?.type ?? "expense");
  const [amount, setAmount] = useState(existing ? String(existing.amount) : "");
  const [description, setDescription] = useState(existing?.description ?? "");
  const [date, setDate] = useState(existing?.occurred_on ?? new Date().toISOString().slice(0, 10));
  const [accountId, setAccountId] = useState<string>(existing?.account_id ?? defaultAccountId ?? accounts[0]?.id ?? "");
  const [categoryId, setCategoryId] = useState<string>(existing?.category_id ?? "");
  const [categoryAuto, setCategoryAuto] = useState(false);
  const [notes, setNotes] = useState(existing?.notes ?? "");
  const [saving, setSaving] = useState(false);

  const filteredCats = categories.filter(c => c.kind === type);
  const isEdit = !!existing;

  function suggestCategory(desc: string, t: "income" | "expense") {
    if (isEdit) return;
    if (categoryId && !categoryAuto) return;
    const match = matchCategoryId(desc, t, rules, categories);
    if (match) {
      setCategoryId(match.categoryId);
      setCategoryAuto(true);
    } else if (categoryAuto) {
      setCategoryId("");
      setCategoryAuto(false);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!userId) return;
    if (!accountId) {
      toast.error("Please choose an account for this transaction.");
      return;
    }
    setSaving(true);
    const payload = {
      amount: Number(amount),
      type,
      description,
      occurred_on: date,
      account_id: accountId,
      category_id: categoryId || null,
      notes: notes || null,
    };
    const { error } = isEdit
      ? await supabase.from("transactions").update(payload).eq("id", existing!.id)
      : await supabase.from("transactions").insert({ ...payload, user_id: userId });
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success(isEdit ? "Transaction updated" : "Transaction added");
    onSaved();
  }

  return (
    <DialogContent>
      <DialogHeader><DialogTitle className="font-serif">{isEdit ? "Edit transaction" : "New transaction"}</DialogTitle></DialogHeader>
      <form onSubmit={submit} className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-2">
            <Label>Type</Label>
            <Select value={type} onValueChange={v => {
              const nt = v as "income" | "expense";
              setType(nt);
              if (categoryAuto || !categoryId) { setCategoryId(""); setCategoryAuto(false); suggestCategory(description, nt); }
            }}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="expense">Expense</SelectItem>
                <SelectItem value="income">Income</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>Amount</Label>
            <Input type="number" step="0.01" min="0" required value={amount} onChange={e => setAmount(e.target.value)} />
          </div>
        </div>
        <div className="space-y-2">
          <Label>Description</Label>
          <Input
            required
            value={description}
            onChange={e => { setDescription(e.target.value); suggestCategory(e.target.value, type); }}
            placeholder="Coffee, salary, rent…"
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-2">
            <Label>Date</Label>
            <Input type="date" required value={date} onChange={e => setDate(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label>Account <span className="text-destructive">*</span></Label>
            <Select value={accountId} onValueChange={setAccountId}>
              <SelectTrigger><SelectValue placeholder="Select an account…" /></SelectTrigger>
              <SelectContent>
                {accounts.map(a => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>

        </div>
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label>Category</Label>
            {categoryAuto && categoryId && (
              <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-muted-foreground">
                Auto from rule
              </span>
            )}
          </div>
          <Select value={categoryId} onValueChange={v => { setCategoryId(v); setCategoryAuto(false); }}>
            <SelectTrigger><SelectValue placeholder="Select…" /></SelectTrigger>
            <SelectContent>
              {filteredCats.map(c => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label>Notes</Label>
          <Textarea rows={2} value={notes} onChange={e => setNotes(e.target.value)} />
        </div>

        <DialogFooter>
          <Button type="submit" disabled={saving}>{isEdit ? "Save changes" : "Save transaction"}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}

function RecurringDialog({ accounts, categories, userId, existing, prefill, defaultAccountId, onSaved }: {
  accounts: Account[]; categories: Category[]; userId?: string; existing?: Recurring; prefill?: Tx; defaultAccountId?: string; onSaved: () => void;
}) {
  const [type, setType] = useState<"expense" | "income">(existing?.type ?? prefill?.type ?? "expense");
  const [amount, setAmount] = useState(existing ? String(existing.amount) : prefill ? String(prefill.amount) : "");
  const [description, setDescription] = useState(existing?.description ?? prefill?.description ?? "");
  const [nextDate, setNextDate] = useState(existing?.next_occurrence ?? prefill?.occurred_on ?? new Date().toISOString().slice(0, 10));
  const [accountId, setAccountId] = useState<string>(existing?.account_id ?? prefill?.account_id ?? defaultAccountId ?? accounts[0]?.id ?? "");
  const [categoryId, setCategoryId] = useState<string>(existing?.category_id ?? prefill?.category_id ?? "");
  const [notes, setNotes] = useState(existing?.notes ?? prefill?.notes ?? "");
  const [frequency, setFrequency] = useState<Frequency>(existing?.frequency ?? "monthly");
  const [active, setActive] = useState(existing?.active ?? true);
  const [saving, setSaving] = useState(false);

  const filteredCats = categories.filter(c => c.kind === type);
  const isEdit = !!existing;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!userId) return;
    if (!accountId) return toast.error("Choose an account.");
    setSaving(true);
    const payload = {
      account_id: accountId,
      category_id: categoryId || null,
      amount: Number(amount),
      type,
      description,
      notes: notes || null,
      frequency,
      next_occurrence: nextDate,
      active,
    };
    const { error } = isEdit
      ? await supabase.from("recurring_transactions").update(payload).eq("id", existing!.id)
      : await supabase.from("recurring_transactions").insert({ ...payload, user_id: userId });
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success(isEdit ? "Schedule updated" : "Recurring schedule created");
    onSaved();
  }

  return (
    <DialogContent>
      <DialogHeader>
        <DialogTitle className="font-serif">{isEdit ? "Edit recurring schedule" : "New recurring schedule"}</DialogTitle>
      </DialogHeader>
      <form onSubmit={submit} className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-2">
            <Label>Type</Label>
            <Select value={type} onValueChange={v => { setType(v as "income" | "expense"); setCategoryId(""); }}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="expense">Expense</SelectItem>
                <SelectItem value="income">Income</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>Amount</Label>
            <Input type="number" step="0.01" min="0" required value={amount} onChange={e => setAmount(e.target.value)} />
          </div>
        </div>
        <div className="space-y-2">
          <Label>Description</Label>
          <Input required value={description} onChange={e => setDescription(e.target.value)} placeholder="Rent, salary, subscription…" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-2">
            <Label>Frequency</Label>
            <Select value={frequency} onValueChange={v => setFrequency(v as Frequency)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="daily">Daily</SelectItem>
                <SelectItem value="weekly">Weekly</SelectItem>
                <SelectItem value="monthly">Monthly</SelectItem>
                <SelectItem value="yearly">Yearly</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>Next occurrence</Label>
            <Input type="date" required value={nextDate} onChange={e => setNextDate(e.target.value)} />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-2">
            <Label>Account <span className="text-destructive">*</span></Label>
            <Select value={accountId} onValueChange={setAccountId}>
              <SelectTrigger><SelectValue placeholder="Select…" /></SelectTrigger>
              <SelectContent>
                {accounts.map(a => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>Category</Label>
            <Select value={categoryId} onValueChange={setCategoryId}>
              <SelectTrigger><SelectValue placeholder="Select…" /></SelectTrigger>
              <SelectContent>
                {filteredCats.map(c => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </div>
        <div className="space-y-2">
          <Label>Notes</Label>
          <Textarea rows={2} value={notes} onChange={e => setNotes(e.target.value)} />
        </div>
        <div className="flex items-center justify-between rounded-md border border-border bg-muted/30 p-3">
          <div>
            <Label htmlFor="active" className="cursor-pointer">Active</Label>
            <p className="text-xs text-muted-foreground">Inactive schedules stop posting new transactions.</p>
          </div>
          <Switch id="active" checked={active} onCheckedChange={setActive} />
        </div>
        <p className="text-xs text-muted-foreground">
          New transactions post automatically when the next occurrence is due — or click "Post due" on this page.
        </p>
        <DialogFooter>
          <Button type="submit" disabled={saving}>{isEdit ? "Save changes" : "Create schedule"}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}

function BulkEditDialog({ accounts, categories, ids, onSaved }: {
  accounts: Account[]; categories: Category[]; ids: string[]; onSaved: () => void;
}) {
  const [changeCategory, setChangeCategory] = useState(false);
  const [changeAccount, setChangeAccount] = useState(false);
  const [changeDate, setChangeDate] = useState(false);
  const [changeType, setChangeType] = useState(false);
  const [changeNotes, setChangeNotes] = useState(false);
  const [categoryId, setCategoryId] = useState<string>("");
  const [accountId, setAccountId] = useState<string>("");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [type, setType] = useState<"income" | "expense">("expense");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);

  const catsForType = categories.filter(c => !changeType || c.kind === type);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (ids.length === 0) return;
    const patch: {
      category_id?: string | null;
      account_id?: string;
      occurred_on?: string;
      type?: "income" | "expense";
      notes?: string | null;
    } = {};
    if (changeCategory) patch.category_id = categoryId || null;
    if (changeAccount) patch.account_id = accountId;
    if (changeDate) patch.occurred_on = date;
    if (changeType) patch.type = type;
    if (changeNotes) patch.notes = notes || null;
    if (Object.keys(patch).length === 0) return toast.error("Toggle at least one field to change.");
    setSaving(true);
    const { error } = await supabase.from("transactions").update(patch).in("id", ids);
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success(`Updated ${ids.length} transaction${ids.length === 1 ? "" : "s"}`);
    onSaved();
  }

  return (
    <DialogContent>
      <DialogHeader>
        <DialogTitle className="font-serif">Edit {ids.length} transaction{ids.length === 1 ? "" : "s"}</DialogTitle>
      </DialogHeader>
      <form onSubmit={submit} className="space-y-3">
        <p className="text-xs text-muted-foreground">Toggle the fields you want to change. Untouched fields are left as-is.</p>

        <BulkField label="Category" enabled={changeCategory} onToggle={setChangeCategory}>
          <Select value={categoryId} onValueChange={setCategoryId}>
            <SelectTrigger><SelectValue placeholder="Select category (or leave empty to clear)…" /></SelectTrigger>
            <SelectContent>
              {catsForType.map(c => <SelectItem key={c.id} value={c.id}>{c.name} · {c.kind}</SelectItem>)}
            </SelectContent>
          </Select>
        </BulkField>

        <BulkField label="Account" enabled={changeAccount} onToggle={setChangeAccount}>
          <Select value={accountId} onValueChange={setAccountId}>
            <SelectTrigger><SelectValue placeholder="Select account…" /></SelectTrigger>
            <SelectContent>
              {accounts.map(a => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </BulkField>

        <BulkField label="Date" enabled={changeDate} onToggle={setChangeDate}>
          <Input type="date" value={date} onChange={e => setDate(e.target.value)} />
        </BulkField>

        <BulkField label="Type" enabled={changeType} onToggle={setChangeType}>
          <Select value={type} onValueChange={v => setType(v as "income" | "expense")}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="expense">Expense</SelectItem>
              <SelectItem value="income">Income</SelectItem>
            </SelectContent>
          </Select>
          <p className="mt-1 text-xs text-muted-foreground">Changing type may leave categories mismatched — review after.</p>
        </BulkField>

        <BulkField label="Notes (replace)" enabled={changeNotes} onToggle={setChangeNotes}>
          <Textarea rows={2} value={notes} onChange={e => setNotes(e.target.value)} placeholder="Leave blank to clear notes" />
        </BulkField>

        <DialogFooter>
          <Button type="submit" disabled={saving}>Apply to {ids.length}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}

function BulkField({ label, enabled, onToggle, children }: {
  label: string; enabled: boolean; onToggle: (v: boolean) => void; children: React.ReactNode;
}) {
  return (
    <div className="rounded-md border border-border p-3">
      <div className="mb-2 flex items-center justify-between">
        <Label className="cursor-pointer" onClick={() => onToggle(!enabled)}>{label}</Label>
        <Switch checked={enabled} onCheckedChange={onToggle} />
      </div>
      {enabled && <div>{children}</div>}
    </div>
  );
}

function TransferDialog({ accounts, userId, defaultFromAccountId, onSaved }: {
  accounts: Account[]; userId?: string; defaultFromAccountId?: string; onSaved: () => void;
}) {
  const initialFrom = defaultFromAccountId ?? accounts[0]?.id ?? "";
  const initialTo = accounts.find(a => a.id !== initialFrom)?.id ?? "";
  const [fromId, setFromId] = useState<string>(initialFrom);
  const [toId, setToId] = useState<string>(initialTo);
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!userId) return;
    if (!fromId || !toId) return toast.error("Pick both accounts.");
    if (fromId === toId) return toast.error("From and To accounts must differ.");
    const amt = Number(amount);
    if (!(amt > 0)) return toast.error("Amount must be greater than 0.");

    setSaving(true);
    const groupId = (crypto as any).randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
    const fromAcct = accounts.find(a => a.id === fromId);
    const toAcct = accounts.find(a => a.id === toId);
    const desc = `Transfer: ${fromAcct?.name ?? "?"} → ${toAcct?.name ?? "?"}`;
    const { error } = await supabase.from("transactions").insert([
      {
        user_id: userId, occurred_on: date, description: desc,
        amount: amt, type: "expense", account_id: fromId, category_id: null,
        notes: notes || null, transfer_group_id: groupId,
      },
      {
        user_id: userId, occurred_on: date, description: desc,
        amount: amt, type: "income", account_id: toId, category_id: null,
        notes: notes || null, transfer_group_id: groupId,
      },
    ]);
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success("Transfer recorded");
    onSaved();
  }

  return (
    <DialogContent>
      <DialogHeader><DialogTitle className="font-serif">New transfer</DialogTitle></DialogHeader>
      <form onSubmit={submit} className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-2">
            <Label>From <span className="text-destructive">*</span></Label>
            <Select value={fromId} onValueChange={setFromId}>
              <SelectTrigger><SelectValue placeholder="Select…" /></SelectTrigger>
              <SelectContent>
                {accounts.map(a => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>To <span className="text-destructive">*</span></Label>
            <Select value={toId} onValueChange={setToId}>
              <SelectTrigger><SelectValue placeholder="Select…" /></SelectTrigger>
              <SelectContent>
                {accounts.filter(a => a.id !== fromId).map(a => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-2">
            <Label>Amount</Label>
            <Input type="number" step="0.01" min="0" required value={amount} onChange={e => setAmount(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label>Date</Label>
            <Input type="date" required value={date} onChange={e => setDate(e.target.value)} />
          </div>
        </div>
        <div className="space-y-2">
          <Label>Notes</Label>
          <Textarea rows={2} value={notes} onChange={e => setNotes(e.target.value)} />
        </div>
        <p className="text-xs text-muted-foreground">
          Transfers move money between your accounts. They update each account's balance but are excluded from income, expense and budget totals.
        </p>
        <DialogFooter>
          <Button type="submit" disabled={saving}>Save transfer</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}

function BulkRecurringDialog({ userId, transactions, existing, onSaved }: {
  userId?: string; transactions: Tx[]; existing: Recurring[]; onSaved: () => void;
}) {
  const [frequency, setFrequency] = useState<Frequency>("monthly");
  const [saving, setSaving] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!userId) return;
    if (transactions.length === 0) return toast.error("No eligible transactions selected");
    setSaving(true);

    const key = (d: string, amt: number, acc: string | null) =>
      `${d.trim().toLowerCase()}|${Number(amt).toFixed(2)}|${acc ?? ""}`;
    const taken = new Set(existing.filter(r => r.active).map(r => key(r.description, r.amount, r.account_id)));

    const payload: TablesInsert<"recurring_transactions">[] = [];
    let skipped = 0;
    for (const t of transactions) {
      const k = key(t.description, t.amount, t.account_id);
      if (taken.has(k)) { skipped++; continue; }
      taken.add(k);
      payload.push({
        user_id: userId,
        account_id: t.account_id,
        category_id: t.category_id,
        amount: t.amount,
        type: t.type,
        description: t.description,
        notes: t.notes ?? null,
        frequency,
        next_occurrence: advance(t.occurred_on, frequency),
        active: true,
      });
    }

    if (payload.length > 0) {
      const { error } = await supabase.from("recurring_transactions").insert(payload);
      if (error) { setSaving(false); return toast.error(error.message); }
    }
    setSaving(false);
    toast.success(
      `${payload.length} schedule${payload.length === 1 ? "" : "s"} created${skipped > 0 ? ` · ${skipped} skipped (already scheduled)` : ""}`
    );
    onSaved();
  }

  return (
    <DialogContent>
      <DialogHeader><DialogTitle className="font-serif">Make recurring</DialogTitle></DialogHeader>
      <form onSubmit={submit} className="space-y-4">
        <p className="text-sm text-muted-foreground">
          Creates a recurring schedule for each of the {transactions.length} selected transaction
          {transactions.length === 1 ? "" : "s"}, copying its description, amount, account and category.
          Transfers are excluded.
        </p>
        <div className="space-y-2">
          <Label>Frequency</Label>
          <Select value={frequency} onValueChange={v => setFrequency(v as Frequency)}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="daily">Daily</SelectItem>
              <SelectItem value="weekly">Weekly</SelectItem>
              <SelectItem value="monthly">Monthly</SelectItem>
              <SelectItem value="yearly">Yearly</SelectItem>
            </SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">
            Each schedule starts one period after that transaction's own date.
          </p>
        </div>
        <DialogFooter>
          <Button type="submit" disabled={saving || transactions.length === 0}>
            {saving ? "Creating…" : `Create ${transactions.length} schedule${transactions.length === 1 ? "" : "s"}`}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}

