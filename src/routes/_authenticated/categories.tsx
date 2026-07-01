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
import { Plus, Trash2, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/hooks/use-auth";
import type { Category } from "@/lib/finance";

export const Route = createFileRoute("/_authenticated/categories")({
  component: CategoriesPage,
  head: () => ({ meta: [{ title: "Categories — Smart Money" }] }),
});

async function fetchCategories() {
  const { data, error } = await supabase.from("categories").select("*").order("kind").order("name");
  if (error) throw error;
  return (data ?? []) as Category[];
}

function CategoriesPage() {
  const { data, isLoading } = useQuery({ queryKey: ["categories-page"], queryFn: fetchCategories });
  const qc = useQueryClient();
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<"income" | "expense">("expense");
  const [color, setColor] = useState("#3b6fa0");

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!user) return;
    const { error } = await supabase.from("categories").insert({ user_id: user.id, name, kind, color });
    if (error) return toast.error(error.message);
    toast.success("Category added");
    setName(""); setOpen(false);
    qc.invalidateQueries({ queryKey: ["categories-page"] });
  }

  async function remove(id: string) {
    if (!confirm("Delete this category?")) return;
    const { error } = await supabase.from("categories").delete().eq("id", id);
    if (error) return toast.error(error.message);
    toast.success("Deleted");
    qc.invalidateQueries({ queryKey: ["categories-page"] });
  }

  async function addDefaults() {
    if (!user) return;
    const defaults: { name: string; kind: "income" | "expense"; color: string }[] = [
      // Income
      { name: "Salary", kind: "income", color: "#0d7a5f" },
      { name: "Freelance", kind: "income", color: "#3b6fa0" },
      { name: "Investments", kind: "income", color: "#c9a84c" },
      { name: "Bonus", kind: "income", color: "#7d9b76" },
      { name: "Refunds", kind: "income", color: "#5cbdb9" },
      { name: "Rental Income", kind: "income", color: "#a0522d" },
      // Expense
      { name: "Groceries", kind: "expense", color: "#1e3a5f" },
      { name: "Dining", kind: "expense", color: "#c14a4a" },
      { name: "Transport", kind: "expense", color: "#3b6fa0" },
      { name: "Housing", kind: "expense", color: "#0f1b3d" },
      { name: "Utilities", kind: "expense", color: "#5a7ca8" },
      { name: "Entertainment", kind: "expense", color: "#7d5ba6" },
      { name: "Health", kind: "expense", color: "#0d7a5f" },
      { name: "Shopping", kind: "expense", color: "#c9a84c" },
      { name: "Insurance", kind: "expense", color: "#4a5568" },
      { name: "Subscriptions", kind: "expense", color: "#9b72cf" },
      { name: "Education", kind: "expense", color: "#2d8a9e" },
      { name: "Travel", kind: "expense", color: "#e85d3a" },
      { name: "Gifts & Donations", kind: "expense", color: "#e88aab" },
      { name: "Personal Care", kind: "expense", color: "#c17c74" },
      { name: "Fees & Charges", kind: "expense", color: "#718096" },
      { name: "Other", kind: "expense", color: "#94a3b8" },
    ];
    const existing = new Set((data ?? []).map(c => `${c.kind}:${c.name.toLowerCase()}`));
    const toInsert = defaults
      .filter(d => !existing.has(`${d.kind}:${d.name.toLowerCase()}`))
      .map(d => ({ ...d, user_id: user.id }));
    if (toInsert.length === 0) return toast.info("All default categories already exist");
    const { error } = await supabase.from("categories").insert(toInsert);
    if (error) return toast.error(error.message);
    toast.success(`Added ${toInsert.length} default categor${toInsert.length === 1 ? "y" : "ies"}`);
    qc.invalidateQueries({ queryKey: ["categories-page"] });
    qc.invalidateQueries({ queryKey: ["categories"] });
  }

  if (isLoading || !data) return <div className="text-muted-foreground">Loading…</div>;

  const income = data.filter(c => c.kind === "income");
  const expense = data.filter(c => c.kind === "expense");

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-serif text-3xl font-semibold">Categories</h1>
          <p className="text-sm text-muted-foreground">Organize how you classify income and spending.</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={addDefaults}>
            <Sparkles className="mr-2 h-4 w-4" /> Add defaults
          </Button>
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild><Button><Plus className="mr-2 h-4 w-4" /> New category</Button></DialogTrigger>
          <DialogContent>
            <DialogHeader><DialogTitle className="font-serif">New category</DialogTitle></DialogHeader>
            <form onSubmit={add} className="space-y-4">
              <div className="space-y-2"><Label>Name</Label><Input required value={name} onChange={e => setName(e.target.value)} /></div>
              <div className="space-y-2">
                <Label>Kind</Label>
                <Select value={kind} onValueChange={v => setKind(v as any)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="expense">Expense</SelectItem>
                    <SelectItem value="income">Income</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Color</Label>
                <Input type="color" value={color} onChange={e => setColor(e.target.value)} className="h-10 w-20" />
              </div>
              <DialogFooter><Button type="submit">Save</Button></DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <CategoryList title="Expense" items={expense} onDelete={remove} />
        <CategoryList title="Income" items={income} onDelete={remove} />
      </div>

      <SmartRulesCard categories={data} />
    </div>
  );
}

// ---------- Smart category rules ----------

import { fetchCategoryRules, type CategoryRule } from "@/lib/category-rules";

function SmartRulesCard({ categories }: { categories: Category[] }) {
  const qc = useQueryClient();
  const { user } = useAuth();
  const { data: rules } = useQuery({ queryKey: ["category-rules"], queryFn: fetchCategoryRules });
  const [keyword, setKeyword] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [saving, setSaving] = useState(false);

  async function addRule(e: React.FormEvent) {
    e.preventDefault();
    if (!user) return;
    const k = keyword.trim().toLowerCase();
    if (!k || !categoryId) return;
    setSaving(true);
    const { error } = await supabase
      .from("category_rules")
      .insert({ user_id: user.id, keyword: k, category_id: categoryId });
    setSaving(false);
    if (error) return toast.error(error.message);
    setKeyword("");
    setCategoryId("");
    toast.success("Rule added");
    qc.invalidateQueries({ queryKey: ["category-rules"] });
    qc.invalidateQueries({ queryKey: ["import-refs"] });
  }

  async function removeRule(id: string) {
    const { error } = await supabase.from("category_rules").delete().eq("id", id);
    if (error) return toast.error(error.message);
    qc.invalidateQueries({ queryKey: ["category-rules"] });
    qc.invalidateQueries({ queryKey: ["import-refs"] });
  }

  const catName = (id: string) => categories.find(c => c.id === id)?.name ?? "—";
  const catColor = (id: string) => categories.find(c => c.id === id)?.color ?? "#94a3b8";

  return (
    <Card>
      <CardHeader>
        <CardTitle className="font-serif">Smart rules</CardTitle>
        <p className="text-sm text-muted-foreground">
          Auto-assign a category when a transaction description contains a keyword. Used during import and quick-add.
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        <form onSubmit={addRule} className="flex flex-wrap items-end gap-3">
          <div className="flex-1 min-w-[180px] space-y-1">
            <Label className="text-xs">If description contains</Label>
            <Input
              placeholder="e.g. uber, netflix, salary"
              value={keyword}
              onChange={e => setKeyword(e.target.value)}
            />
          </div>
          <div className="flex-1 min-w-[180px] space-y-1">
            <Label className="text-xs">Then categorize as</Label>
            <Select value={categoryId} onValueChange={setCategoryId}>
              <SelectTrigger><SelectValue placeholder="Select category…" /></SelectTrigger>
              <SelectContent>
                {categories.map(c => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name} <span className="text-xs text-muted-foreground">· {c.kind}</span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button type="submit" disabled={saving || !keyword.trim() || !categoryId}>
            <Plus className="mr-2 h-4 w-4" /> Add rule
          </Button>
        </form>

        {(!rules || rules.length === 0) ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            No custom rules yet. The built-in keyword library is still used as a fallback.
          </p>
        ) : (
          <div className="divide-y divide-border rounded-md border border-border">
            {rules.map(r => (
              <div key={r.id} className="flex items-center justify-between px-3 py-2">
                <div className="flex items-center gap-3 text-sm">
                  <span className="rounded bg-muted px-2 py-0.5 font-mono text-xs">{r.keyword}</span>
                  <span className="text-muted-foreground">→</span>
                  <span className="h-2 w-2 rounded-full" style={{ background: catColor(r.category_id) }} />
                  <span className="font-medium">{catName(r.category_id)}</span>
                </div>
                <Button variant="ghost" size="sm" onClick={() => removeRule(r.id)}>
                  <Trash2 className="h-4 w-4 text-muted-foreground" />
                </Button>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function CategoryList({ title, items, onDelete }: { title: string; items: Category[]; onDelete: (id: string) => void }) {
  return (
    <Card>
      <CardHeader><CardTitle className="font-serif">{title}</CardTitle></CardHeader>
      <CardContent className="space-y-1 p-2">
        {items.length === 0 && <p className="p-4 text-sm text-muted-foreground">None yet.</p>}
        {items.map(c => (
          <div key={c.id} className="flex items-center justify-between rounded-md px-3 py-2 hover:bg-muted/40">
            <div className="flex items-center gap-3">
              <span className="h-3 w-3 rounded-full" style={{ background: c.color }} />
              <span className="font-medium">{c.name}</span>
            </div>
            <Button variant="ghost" size="sm" onClick={() => onDelete(c.id)}>
              <Trash2 className="h-4 w-4 text-muted-foreground" />
            </Button>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
