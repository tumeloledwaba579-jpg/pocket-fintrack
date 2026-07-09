import { supabase } from "@/integrations/supabase/client";
import { categoriseDescription, type Category } from "@/lib/finance";

export type CategoryRule = {
  id: string;
  user_id: string;
  keyword: string;
  category_id: string;
  created_at: string;
};

export async function fetchCategoryRules(): Promise<CategoryRule[]> {
  const { data, error } = await supabase
    .from("category_rules")
    .select("*")
    .order("created_at", { ascending: false });
  if (error) throw error;
  return (data ?? []) as CategoryRule[];
}

/**
 * Resolve a description to a category id. User-defined rules win over the
 * built-in keyword fallback. Returns null when nothing matches.
 */
export function matchCategoryId(
  description: string,
  type: "income" | "expense",
  rules: CategoryRule[],
  categories: Category[],
): { categoryId: string; auto: true } | null {
  const d = (description || "").toLowerCase();
  if (!d) return null;

  // 1. User-defined rules (longest keyword first → more specific wins).
  //    Only match rules whose category matches the current transaction type,
  //    otherwise we'd hand back a category id that isn't in the type-filtered
  //    select and Radix would drop it silently.
  const sorted = [...rules].sort((a, b) => b.keyword.length - a.keyword.length);
  for (const r of sorted) {
    const k = r.keyword.trim().toLowerCase();
    if (k && d.includes(k)) {
      const cat = categories.find(c => c.id === r.category_id);
      if (cat && cat.kind === type) return { categoryId: r.category_id, auto: true };
    }
  }

  // 2. Built-in keyword fallback → category by name
  const name = categoriseDescription(description, type).toLowerCase();
  const byName = categories.find(c => c.kind === type && c.name.toLowerCase() === name);
  if (byName) return { categoryId: byName.id, auto: true };

  return null;
}
