import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { formatCurrency } from "@/lib/finance";
import { useAuth } from "@/hooks/use-auth";

export function useUserCurrency() {
  const { user } = useAuth();
  const { data } = useQuery({
    queryKey: ["user-currency", user?.id],
    queryFn: async () => {
      if (!user) return "ZAR";
      const { data } = await supabase.from("profiles").select("currency").eq("id", user.id).maybeSingle();
      return data?.currency ?? "ZAR";
    },
    enabled: !!user,
    staleTime: 5 * 60 * 1000,
  });
  const currency = data ?? "ZAR";
  return {
    currency,
    format: (n: number, override?: string) => formatCurrency(n, override ?? currency),
  };
}
