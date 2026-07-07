import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";

export function useOnboarding() {
  const { user, loading } = useAuth();
  const [shouldShow, setShouldShow] = useState(false);
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    if (loading || !user) return;
    let cancelled = false;
    (async () => {
      const { data, error } = await supabase
        .from("profiles")
        .select("onboarding_completed_at")
        .eq("id", user.id)
        .maybeSingle();
      if (cancelled) return;
      if (error) {
        console.error("onboarding check failed", error);
        setChecked(true);
        return;
      }
      setShouldShow(!data?.onboarding_completed_at);
      setChecked(true);
    })();
    return () => { cancelled = true; };
  }, [user, loading]);

  const complete = useCallback(async () => {
    setShouldShow(false);
    if (!user) return;
    await supabase
      .from("profiles")
      .update({ onboarding_completed_at: new Date().toISOString() })
      .eq("id", user.id);
  }, [user]);

  const replay = useCallback(async () => {
    if (!user) return;
    await supabase
      .from("profiles")
      .update({ onboarding_completed_at: null })
      .eq("id", user.id);
    setShouldShow(true);
  }, [user]);

  return { shouldShow, checked, complete, replay };
}
