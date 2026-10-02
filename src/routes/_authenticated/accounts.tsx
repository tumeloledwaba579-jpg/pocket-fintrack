import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import { Plus, Trash2, Share2, ArrowRight } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { useAuth } from "@/hooks/use-auth";
import { type Account, type Tx } from "@/lib/finance";
import { useUserCurrency } from "@/hooks/use-currency";
import { ShareAccountDialog } from "@/components/share-account-dialog";
import { useMinLoadingTime } from "@/hooks/use-min-loading-time";
import { PageHeaderSkeleton, CardGridSkeleton } from "@/components/page-skeletons";

export const Route = createFileRoute("/_authenticated/accounts")({
  component: AccountsPage,
  head: () => ({ meta: [{ title: "Accounts — Smart Money" }] }),
});

async function fetchData() {
  const [a, t] = await Promise.all([
    supabase.from("accounts").select("*").order("created_at"),
    supabase.from("transactions").select("*"),
  ]);
  if (a.error) throw a.error;
  if (t.error) throw t.error;
  return { accounts: (a.data ?? []) as Account[], transactions: (t.data ?? []) as Tx[] };
}

function AccountsPage() {
  const { data, isLoading } = useQuery({ queryKey: ["accounts-page"], queryFn: fetchData });
  const { format: fmt } = useUserCurrency();
  const qc = useQueryClient();
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [type, setType] = useState<Account["type"]>("checking");
  const [balance, setBalance] = useState("0");
  const [shareId, setShareId] = useState<string | null>(null);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!user) return;
    const { error } = await supabase.from("accounts").insert({
      user_id: user.id, name, type, starting_balance: Number(balance),
    });
    if (error) return toast.error(error.message);
    toast.success("Account added");
    setName(""); setBalance("0"); setOpen(false);
    qc.invalidateQueries({ queryKey: ["accounts-page"] });
    qc.invalidateQueries({ queryKey: ["dashboard"] });
  }

  async function remove(id: string) {
    if (!confirm("Delete this account? Transactions will keep their data but lose the account link.")) return;
    const { error } = await supabase.from("accounts").delete().eq("id", id);
    if (error) return toast.error(error.message);
    toast.success("Deleted");
    qc.invalidateQueries({ queryKey: ["accounts-page"] });
  }

  async function leave(accountId: string) {
    if (!user) return;
    if (!confirm("Remove this shared account from your list? You'll lose access until the owner shares it with you again.")) return;
    const { error } = await supabase
      .from("account_shares")
      .delete()
      .eq("account_id", accountId)
      .eq("shared_with_user_id", user.id);
    if (error) return toast.error(error.message);
    toast.success("Left shared account");
    qc.invalidateQueries({ queryKey: ["accounts-page"] });
  }

  const showSkeleton = useMinLoadingTime(isLoading);
  if (showSkeleton || !data) {
    return (
      <div className="space-y-6">
        <PageHeaderSkeleton />
        <CardGridSkeleton count={3} />
      </div>
    );
  }

  function currentBalance(acc: Account) {
    let bal = Number(acc.starting_balance);
    for (const t of data!.transactions) {
      if (t.account_id !== acc.id) continue;
      bal += t.type === "income" ? Number(t.amount) : -Number(t.amount);
    }
    return bal;
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-serif text-3xl font-semibold">Accounts</h1>
          <p className="text-sm text-muted-foreground">Manage your accounts and starting balances.</p>
        </div>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild><Button><Plus className="mr-2 h-4 w-4" /> New account</Button></DialogTrigger>
          <DialogContent>
            <DialogHeader><DialogTitle className="font-serif">New account</DialogTitle></DialogHeader>
            <form onSubmit={add} className="space-y-4">
              <div className="space-y-2"><Label>Name</Label><Input required value={name} onChange={e => setName(e.target.value)} /></div>
              <div className="space-y-2">
                <Label>Type</Label>
                <Select value={type} onValueChange={v => setType(v as Account["type"])}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {(["checking","savings","credit","cash","investment"] as const).map(t =>
                      <SelectItem key={t} value={t}>{t[0].toUpperCase()+t.slice(1)}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2"><Label>Starting balance</Label><Input type="number" step="0.01" value={balance} onChange={e => setBalance(e.target.value)} /></div>
              <DialogFooter><Button type="submit">Save</Button></DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {data.accounts.length === 0 && (
          <Card><CardContent className="p-8 text-center text-sm text-muted-foreground">No accounts yet.</CardContent></Card>
        )}
        {data.accounts.map(acc => {
          const isOwner = acc.user_id === user?.id;
          return (
          <Card key={acc.id}>
            <CardHeader className="flex flex-row items-start justify-between space-y-0">
              <div>
                <CardTitle className="font-serif flex items-center gap-2">
                  {acc.name}
                  {!isOwner && (
                    <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-normal uppercase tracking-wide text-muted-foreground">Shared with you</span>
                  )}
                </CardTitle>
                <p className="text-xs uppercase tracking-wide text-muted-foreground">{acc.type}</p>
              </div>
              <div className="flex items-center gap-1">
                {isOwner ? (
                  <>
                    <Button variant="ghost" size="sm" onClick={() => setShareId(acc.id)} title="Share">
                      <Share2 className="h-4 w-4 text-muted-foreground" />
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => remove(acc.id)} title="Delete">
                      <Trash2 className="h-4 w-4 text-muted-foreground" />
                    </Button>
                  </>
                ) : (
                  <Button variant="ghost" size="sm" onClick={() => leave(acc.id)} title="Leave this shared account">
                    <Trash2 className="h-4 w-4 text-muted-foreground" />
                  </Button>
                )}
              </div>
            </CardHeader>
            <CardContent>
              <div className="font-serif text-3xl font-semibold tabular-nums">{fmt(currentBalance(acc))}</div>
              <p className="mt-1 text-xs text-muted-foreground">Started at {fmt(Number(acc.starting_balance))}</p>
              <Link
                to="/transactions"
                search={{ account: acc.id }}
                className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
              >
                View transactions <ArrowRight className="h-3 w-3" />
              </Link>
            </CardContent>
          </Card>
          );
        })}
      </div>

      {shareId && (
        <ShareAccountDialog
          accountId={shareId}
          accountName={data.accounts.find(a => a.id === shareId)?.name ?? ""}
          open={!!shareId}
          onOpenChange={(o) => { if (!o) setShareId(null); }}
        />
      )}
    </div>
  );
}
