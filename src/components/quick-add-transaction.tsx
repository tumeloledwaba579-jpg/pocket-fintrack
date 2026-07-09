import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import type { Account, Category, Tx } from "@/lib/finance";
import { fetchCategoryRules, matchCategoryId, type CategoryRule } from "@/lib/category-rules";

const LAST_KEY = "sm:quick-add:last";

type LastUsed = { accountId?: string; type?: "income" | "expense" };

function readLast(): LastUsed {
  try {
    return JSON.parse(localStorage.getItem(LAST_KEY) || "{}") as LastUsed;
  } catch {
    return {};
  }
}

function todayISO() {
  const d = new Date();
  const off = d.getTimezoneOffset();
  return new Date(d.getTime() - off * 60_000).toISOString().slice(0, 10);
}
function yesterdayISO() {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  const off = d.getTimezoneOffset();
  return new Date(d.getTime() - off * 60_000).toISOString().slice(0, 10);
}

async function fetchLookups() {
  const [a, c, r, t] = await Promise.all([
    supabase.from("accounts").select("*"),
    supabase.from("categories").select("*").order("name"),
    fetchCategoryRules(),
    supabase
      .from("transactions")
      .select("description")
      .order("occurred_on", { ascending: false })
      .limit(200),
  ]);
  const descs = Array.from(
    new Set(((t.data ?? []) as Pick<Tx, "description">[]).map(x => x.description).filter(Boolean)),
  ).slice(0, 50);
  return {
    accounts: (a.data ?? []) as Account[],
    categories: (c.data ?? []) as Category[],
    rules: (r ?? []) as CategoryRule[],
    descriptions: descs,
  };
}

export function QuickAddTransaction() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [otherOverlayOpen, setOtherOverlayOpen] = useState(false);
  const [prefillAccount, setPrefillAccount] = useState<string | undefined>(undefined);
  const [prefillType, setPrefillType] = useState<"income" | "expense" | undefined>(undefined);

  // Watch for other Radix overlays (dialogs, popovers, sheets) so we can hide
  // the FAB when another modal is on screen and avoid a stacked "+" button.
  useEffect(() => {
    function refresh() {
      const overlays = document.querySelectorAll(
        '[data-radix-portal] [role="dialog"][data-state="open"], [data-radix-portal] [role="alertdialog"][data-state="open"]',
      );
      // If our own dialog is open it will be one of the matches — ignore it.
      const others = Array.from(overlays).filter(el => !el.querySelector('[data-quick-add-form="true"]'));
      setOtherOverlayOpen(others.length > 0);
    }
    refresh();
    const obs = new MutationObserver(refresh);
    obs.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-state"] });
    return () => obs.disconnect();
  }, []);

  // Global "N" shortcut
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== "n" && e.key !== "N") return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (otherOverlayOpen) return;
      const el = document.activeElement as HTMLElement | null;
      const tag = el?.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select" || el?.isContentEditable) return;
      e.preventDefault();
      openFresh();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [otherOverlayOpen]);

  function openFresh() {
    const last = readLast();
    setPrefillAccount(last.accountId);
    setPrefillType(last.type ?? "expense");
    setOpen(true);
  }

  if (!user) return null;

  return (
    <>
      {!otherOverlayOpen && (
        <Button
          type="button"
          onClick={openFresh}
          aria-label="Quick add transaction (press N)"
          title="Quick add transaction (N)"
          data-tour="quick-add"
          className="fixed bottom-5 right-5 z-40 h-14 w-14 rounded-full p-0 shadow-lg md:bottom-8 md:right-8"
        >
          <Plus className="h-6 w-6" />
        </Button>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        {open && (
          <QuickAddForm
            userId={user.id}
            prefillAccount={prefillAccount}
            prefillType={prefillType}
            onClose={() => setOpen(false)}
            onSaved={(nextPrefill) => {
              setOpen(false);
              qc.invalidateQueries({ queryKey: ["transactions-page"] });
              qc.invalidateQueries({ queryKey: ["dashboard"] });
              qc.invalidateQueries({ queryKey: ["budget-goal-alerts"] });
              toast.success("Transaction added", {
                action: {
                  label: "Add another",
                  onClick: () => {
                    setPrefillAccount(nextPrefill.accountId);
                    setPrefillType(nextPrefill.type);
                    setOpen(true);
                  },
                },
              });
            }}
          />
        )}
      </Dialog>
    </>
  );
}

function QuickAddForm({
  userId,
  prefillAccount,
  prefillType,
  onClose,
  onSaved,
}: {
  userId: string;
  prefillAccount?: string;
  prefillType?: "income" | "expense";
  onClose: () => void;
  onSaved: (next: { accountId?: string; type: "income" | "expense" }) => void;
}) {
  const { data, isLoading } = useQuery({ queryKey: ["quick-add-lookups"], queryFn: fetchLookups });

  const [amount, setAmount] = useState("");
  const [type, setType] = useState<"income" | "expense">(prefillType ?? "expense");
  const [description, setDescription] = useState("");
  const [accountId, setAccountId] = useState<string>(prefillAccount ?? "");
  const [categoryId, setCategoryId] = useState<string>("");
  const [categoryAuto, setCategoryAuto] = useState(false);
  const [date, setDate] = useState<string>(todayISO());
  const [notes, setNotes] = useState("");
  const [showMore, setShowMore] = useState(false);
  const [saving, setSaving] = useState(false);
  const amountRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    // Auto-focus amount on open
    const t = setTimeout(() => amountRef.current?.focus(), 40);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    if (!data) return;
    if (!accountId && data.accounts.length > 0) {
      setAccountId(prefillAccount && data.accounts.some(a => a.id === prefillAccount)
        ? prefillAccount
        : data.accounts[0].id);
    }
  }, [data, prefillAccount, accountId]);

  const filteredCats = useMemo(
    () => (data?.categories ?? []).filter(c => c.kind === type),
    [data, type],
  );

  function onDescriptionChange(v: string) {
    setDescription(v);
    if (!data) return;
    if (categoryId && !categoryAuto) return;
    const match = matchCategoryId(v, type, data.rules, data.categories);
    if (match) {
      setCategoryId(match.categoryId);
      setCategoryAuto(true);
    } else if (categoryAuto) {
      setCategoryId("");
      setCategoryAuto(false);
    }
  }

  function onTypeChange(next: "income" | "expense") {
    setType(next);
    if (categoryAuto) {
      setCategoryId("");
      setCategoryAuto(false);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    const amt = Number(amount);
    if (!amt || amt <= 0) {
      toast.error("Enter an amount");
      amountRef.current?.focus();
      return;
    }
    if (!accountId) {
      toast.error("Choose an account");
      return;
    }
    if (!description.trim()) {
      toast.error("Add a description");
      return;
    }
    setSaving(true);
    const { error } = await supabase.from("transactions").insert({
      user_id: userId,
      amount: amt,
      type,
      description: description.trim(),
      occurred_on: date,
      account_id: accountId,
      category_id: categoryId || null,
      notes: notes.trim() || null,
    });
    setSaving(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    try {
      localStorage.setItem(LAST_KEY, JSON.stringify({ accountId, type } satisfies LastUsed));
    } catch { /* noop */ }
    onSaved({ accountId, type });
  }

  const descListId = "quick-add-desc-suggestions";

  return (
    <DialogContent className="sm:max-w-md">
      <DialogHeader>
        <DialogTitle className="font-serif">Quick add transaction</DialogTitle>
      </DialogHeader>
      <form onSubmit={submit} className="space-y-4" data-quick-add-form="true">
        {/* Type toggle */}
        <div className="grid grid-cols-2 gap-1 rounded-md bg-muted p-1">
          {(["expense", "income"] as const).map(t => (
            <button
              key={t}
              type="button"
              onClick={() => onTypeChange(t)}
              className={`rounded px-3 py-1.5 text-sm font-medium capitalize transition ${
                type === t ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {t}
            </button>
          ))}
        </div>

        <div className="space-y-2">
          <Label htmlFor="qa-amount">Amount</Label>
          <Input
            id="qa-amount"
            ref={amountRef}
            type="number"
            inputMode="decimal"
            step="0.01"
            min="0"
            placeholder="0.00"
            value={amount}
            onChange={e => setAmount(e.target.value)}
            className="text-lg"
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="qa-desc">Description</Label>
          <Input
            id="qa-desc"
            list={descListId}
            placeholder="Coffee, Uber, Salary…"
            value={description}
            onChange={e => onDescriptionChange(e.target.value)}
            autoComplete="off"
          />
          <datalist id={descListId}>
            {(data?.descriptions ?? []).map(d => <option key={d} value={d} />)}
          </datalist>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-2">
            <Label htmlFor="qa-account">Account</Label>
            <Select value={accountId} onValueChange={setAccountId} disabled={isLoading || (data?.accounts.length ?? 0) === 0}>
              <SelectTrigger id="qa-account"><SelectValue placeholder="Account" /></SelectTrigger>
              <SelectContent>
                {(data?.accounts ?? []).map(a => (
                  <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="qa-category">Category</Label>
            <Select
              value={categoryId}
              onValueChange={v => { setCategoryId(v); setCategoryAuto(false); }}
              disabled={isLoading || filteredCats.length === 0}
            >
              <SelectTrigger id="qa-category"><SelectValue placeholder="Uncategorised" /></SelectTrigger>
              <SelectContent>
                {filteredCats.map(c => (
                  <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="space-y-2">
          <Label>Date</Label>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setDate(todayISO())}
              className={`rounded-md border px-2.5 py-1 text-xs ${date === todayISO() ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground hover:bg-muted"}`}
            >
              Today
            </button>
            <button
              type="button"
              onClick={() => setDate(yesterdayISO())}
              className={`rounded-md border px-2.5 py-1 text-xs ${date === yesterdayISO() ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground hover:bg-muted"}`}
            >
              Yesterday
            </button>
            <Input
              type="date"
              value={date}
              onChange={e => setDate(e.target.value)}
              className="h-8 w-auto flex-1 min-w-[10rem]"
            />
          </div>
        </div>

        {showMore ? (
          <div className="space-y-2">
            <Label htmlFor="qa-notes">Notes</Label>
            <Textarea
              id="qa-notes"
              rows={2}
              value={notes}
              onChange={e => setNotes(e.target.value)}
              placeholder="Optional"
            />
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setShowMore(true)}
            className="text-xs text-muted-foreground hover:text-foreground"
          >
            + Add notes
          </button>
        )}

        <div className="flex items-center justify-between pt-1">
          <span className="text-xs text-muted-foreground hidden sm:inline">Tip: press N anywhere to open</span>
          <div className="ml-auto flex gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={saving}>{saving ? "Saving…" : "Save"}</Button>
          </div>
        </div>
      </form>
    </DialogContent>
  );
}
