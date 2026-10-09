import { useCallback } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";

export type SetupAnswers = {
  primary_goal: string | null;
  country: string | null;
  banks: string[];
  pay_pattern: string | null;
  pay_day: number | null;
  shares_finances: boolean | null;
  setup_completed_at: string | null;
  currency: string;
};

const COLS = "primary_goal,country,banks,pay_pattern,pay_day,shares_finances,setup_completed_at,currency";

/** Reads the first-run answers. `checked` is false until the first fetch
 *  resolves, so callers don't flash the tour/wizard before they know. */
export function useSetup() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const key = ["setup", user?.id];

  const { data, isSuccess, isError } = useQuery({
    queryKey: key,
    enabled: !!user,
    staleTime: 60_000,
    queryFn: async (): Promise<SetupAnswers | null> => {
      const { data, error } = await supabase.from("profiles").select(COLS).eq("id", user!.id).maybeSingle();
      if (error) throw error;
      return data as SetupAnswers | null;
    },
  });

  const save = useCallback(
    async (patch: Partial<SetupAnswers>) => {
      if (!user) return;
      const { error } = await supabase
        .from("profiles")
        .upsert({ id: user.id, ...patch, setup_completed_at: new Date().toISOString() });
      if (error) throw error;
      await qc.invalidateQueries({ queryKey: key });
      await qc.invalidateQueries({ queryKey: ["user-currency", user.id] });
      await qc.invalidateQueries({ queryKey: ["profile"] });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [user, qc],
  );

  /** Re-open the wizard from Settings. Keeps answers so fields pre-fill. */
  const redo = useCallback(async () => {
    if (!user) return;
    const { error } = await supabase.from("profiles").update({ setup_completed_at: null }).eq("id", user.id);
    if (error) throw error;
    await qc.invalidateQueries({ queryKey: key });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, qc]);

  // On a failed fetch, treat as "checked, no setup needed" — never trap the
  // user behind a wizard because of a network blip.
  const checked = isSuccess || isError;
  const needsSetup = isSuccess && !!data && !data.setup_completed_at;
  return { answers: data ?? null, checked, needsSetup, save, redo };
}
