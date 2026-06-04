import { createFileRoute } from "@tanstack/react-router";
import { useUserCurrency } from "@/hooks/use-currency";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import { Plus, Trash2, Target } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/hooks/use-auth";
import { formatDate } from "@/lib/finance";
import { useMinLoadingTime } from "@/hooks/use-min-loading-time";
import { PageHeaderSkeleton, CardGridSkeleton } from "@/components/page-skeletons";

export const Route = createFileRoute("/_authenticated/goals")({
  component: GoalsPage,
  head: () => ({ meta: [{ title: "Goals — Smart Money" }] }),
});

type Goal = {
  id: string;
  name: string;
  target_amount: number;
  current_amount: number;
  target_date: string | null;
  color: string;
};

async function fetchGoals() {
  const { data, error } = await supabase.from("goals").select("*").order("created_at", { ascending: false });
  if (error) throw error;
  return (data ?? []) as Goal[];
}

function GoalsPage() {
  const { format: fmt } = useUserCurrency();
  const { data, isLoading } = useQuery({ queryKey: ["goals-page"], queryFn: fetchGoals });
  const qc = useQueryClient();
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Goal | null>(null);
  const [name, setName] = useState("");
  const [target, setTarget] = useState("");
  const [current, setCurrent] = useState("0");
  const [targetDate, setTargetDate] = useState("");
  const [color, setColor] = useState("#3b6fa0");

  function openNew() {
    setEditing(null);
    setName(""); setTarget(""); setCurrent("0"); setTargetDate(""); setColor("#3b6fa0");
    setOpen(true);
  }
  function openEdit(g: Goal) {
    setEditing(g);
    setName(g.name); setTarget(String(g.target_amount)); setCurrent(String(g.current_amount));
    setTargetDate(g.target_date ?? ""); setColor(g.color);
    setOpen(true);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!user) return;
    const payload = {
      name,
      target_amount: Number(target),
      current_amount: Number(current),
      target_date: targetDate || null,
      color,
    };
    const { error } = editing
      ? await supabase.from("goals").update(payload).eq("id", editing.id)
      : await supabase.from("goals").insert({ ...payload, user_id: user.id });
    if (error) return toast.error(error.message);
    toast.success(editing ? "Goal updated" : "Goal created");
    setOpen(false);
    qc.invalidateQueries({ queryKey: ["goals-page"] });
  }

  async function remove(id: string) {
    if (!confirm("Delete this goal?")) return;
    const { error } = await supabase.from("goals").delete().eq("id", id);
    if (error) return toast.error(error.message);
    toast.success("Deleted");
    qc.invalidateQueries({ queryKey: ["goals-page"] });
  }

  const showSkeleton = useMinLoadingTime(isLoading);
  if (showSkeleton || !data) {
    return (
      <div className="space-y-6">
        <PageHeaderSkeleton />
        <CardGridSkeleton count={2} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-serif text-3xl font-semibold">Goals</h1>
          <p className="text-sm text-muted-foreground">Track progress toward your savings targets.</p>
        </div>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild><Button onClick={openNew}><Plus className="mr-2 h-4 w-4" /> New goal</Button></DialogTrigger>
          <DialogContent>
            <DialogHeader><DialogTitle className="font-serif">{editing ? "Edit goal" : "New goal"}</DialogTitle></DialogHeader>
            <form onSubmit={save} className="space-y-4">
              <div className="space-y-2"><Label>Name</Label><Input required value={name} onChange={e => setName(e.target.value)} placeholder="Emergency fund" /></div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-2"><Label>Target</Label><Input required type="number" step="0.01" min="0.01" value={target} onChange={e => setTarget(e.target.value)} /></div>
                <div className="space-y-2"><Label>Current</Label><Input type="number" step="0.01" min="0" value={current} onChange={e => setCurrent(e.target.value)} /></div>
              </div>
              <div className="space-y-2"><Label>Target date (optional)</Label><Input type="date" value={targetDate} onChange={e => setTargetDate(e.target.value)} /></div>
              <div className="space-y-2"><Label>Color</Label><Input type="color" value={color} onChange={e => setColor(e.target.value)} className="h-10 w-20" /></div>
              <DialogFooter><Button type="submit">Save</Button></DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      {data.length === 0 ? (
        <Card><CardContent className="p-10 text-center text-muted-foreground">
          <Target className="mx-auto mb-3 h-8 w-8 opacity-50" />
          No goals yet. Create one to start tracking progress.
        </CardContent></Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {data.map(g => {
            const pct = Math.min(100, (Number(g.current_amount) / Number(g.target_amount)) * 100);
            const done = pct >= 100;
            return (
              <Card key={g.id} className="cursor-pointer transition hover:shadow-md" onClick={() => openEdit(g)}>
                <CardHeader className="flex flex-row items-start justify-between space-y-0">
                  <div className="flex items-center gap-2">
                    <span className="h-3 w-3 rounded-full" style={{ background: g.color }} />
                    <CardTitle className="font-serif text-lg">{g.name}</CardTitle>
                  </div>
                  <Button variant="ghost" size="sm" onClick={(e) => { e.stopPropagation(); remove(g.id); }}>
                    <Trash2 className="h-4 w-4 text-muted-foreground" />
                  </Button>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="flex items-baseline justify-between">
                    <span className="font-serif text-2xl font-semibold">{fmt(Number(g.current_amount))}</span>
                    <span className="text-sm text-muted-foreground">of {fmt(Number(g.target_amount))}</span>
                  </div>
                  <Progress value={pct} />
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span>{pct.toFixed(0)}% {done && "— complete 🎉"}</span>
                    {g.target_date && <span>by {formatDate(g.target_date)}</span>}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
