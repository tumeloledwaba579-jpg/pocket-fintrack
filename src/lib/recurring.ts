import { supabase } from "@/integrations/supabase/client";

export type Frequency = "daily" | "weekly" | "monthly" | "yearly";

export type RecurringRow = {
  id: string;
  user_id: string;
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

export function advance(dateStr: string, freq: Frequency): string {
  const d = new Date(dateStr + "T00:00:00");
  if (freq === "daily") d.setDate(d.getDate() + 1);
  else if (freq === "weekly") d.setDate(d.getDate() + 7);
  else if (freq === "monthly") d.setMonth(d.getMonth() + 1);
  else d.setFullYear(d.getFullYear() + 1);
  return d.toISOString().slice(0, 10);
}

/**
 * Post any active recurring schedules whose next_occurrence is on or before
 * today. Catches up multiple periods at once (e.g. a monthly bill missed for
 * 3 months posts 3 transactions) and advances next_occurrence accordingly.
 * Returns the number of transactions created.
 */
export async function postDueRecurringTransactions(userId: string): Promise<number> {
  const today = new Date().toISOString().slice(0, 10);
  const { data: rows, error } = await supabase
    .from("recurring_transactions")
    .select("*")
    .eq("user_id", userId)
    .eq("active", true)
    .lte("next_occurrence", today);
  if (error) throw error;
  const due = (rows ?? []) as RecurringRow[];
  if (due.length === 0) return 0;

  let created = 0;
  for (const r of due) {
    let next = r.next_occurrence;
    const inserts: Array<{
      user_id: string;
      account_id: string | null;
      category_id: string | null;
      amount: number;
      type: "income" | "expense";
      description: string;
      notes: string | null;
      occurred_on: string;
    }> = [];
    while (next <= today) {
      inserts.push({
        user_id: userId,
        account_id: r.account_id,
        category_id: r.category_id,
        amount: Number(r.amount),
        type: r.type,
        description: r.description,
        notes: r.notes,
        occurred_on: next,
      });
      next = advance(next, r.frequency);
    }
    if (inserts.length > 0) {
      const { error: insErr } = await supabase.from("transactions").insert(inserts);
      if (insErr) throw insErr;
      created += inserts.length;
      const { error: updErr } = await supabase
        .from("recurring_transactions")
        .update({ next_occurrence: next })
        .eq("id", r.id);
      if (updErr) throw updErr;
    }
  }
  return created;
}
