import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";

const LS_KEY = "sm:onboarding-completed";

function lsKeyFor(userId: string) {
  return `${LS_KEY}:${userId}`;
}

export function useOnboarding() {
  const { user, loading } = useAuth();
  const [shouldShow, setShouldShow] = useState(false);
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    if (loading || !user) return;
    // Fast path: if we've marked complete locally for this user, skip the tour
    // immediately (no flash on subsequent sign-ins).
    if (localStorage.getItem(lsKeyFor(user.id))) {
      setShouldShow(false);
      setChecked(true);
      return;
    }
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
      const completed = !!data?.onboarding_completed_at;
      if (completed) localStorage.setItem(lsKeyFor(user.id), "1");
      setShouldShow(!completed);
      setChecked(true);
    })();
    return () => { cancelled = true; };
  }, [user, loading]);

  const complete = useCallback(async () => {
    setShouldShow(false);
    if (!user) return;
    localStorage.setItem(lsKeyFor(user.id), "1");
    await supabase
      .from("profiles")
      .update({ onboarding_completed_at: new Date().toISOString() })
      .eq("id", user.id);
  }, [user]);

  const replay = useCallback(async () => {
    if (user) localStorage.removeItem(lsKeyFor(user.id));
    setShouldShow(true);
    setChecked(true);
    if (!user) return;
    void supabase
      .from("profiles")
      .update({ onboarding_completed_at: null })
      .eq("id", user.id);
  }, [user]);

  return { shouldShow, checked, complete, replay };
}
