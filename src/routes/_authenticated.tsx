import { createFileRoute, Link, Outlet, redirect, useNavigate, useRouterState } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { LayoutDashboard, ArrowLeftRight, Wallet, Tags, LogOut, Settings, PiggyBank, Target, BarChart3, Upload, LineChart, Receipt } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/use-auth";
import { ThemeToggle } from "@/components/theme-toggle";
import { toast } from "sonner";
import { OnboardingTour } from "@/components/onboarding/tour";
import { QuickAddTransaction } from "@/components/quick-add-transaction";
import { useOnboarding } from "@/hooks/use-onboarding";
import { useSetup } from "@/hooks/use-setup";
import { SetupWizard } from "@/components/onboarding/setup-wizard";
import { showTax } from "@/lib/setup";

export const Route = createFileRoute("/_authenticated")({
  beforeLoad: async () => {
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) throw redirect({ to: "/auth" });
  },
  component: AuthedLayout,
});

const nav = [
  { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { to: "/transactions", label: "Transactions", icon: ArrowLeftRight },
  { to: "/import", label: "Import", icon: Upload },
  { to: "/analytics", label: "Analytics", icon: BarChart3 },
  { to: "/budgets", label: "Budgets", icon: PiggyBank },
  { to: "/goals", label: "Goals", icon: Target },
  { to: "/investments", label: "Investments", icon: LineChart },
  { to: "/tax", label: "Tax", icon: Receipt },
  { to: "/accounts", label: "Accounts", icon: Wallet },
  { to: "/categories", label: "Categories", icon: Tags },
  { to: "/settings", label: "Settings", icon: Settings },
] as const;

function AuthedLayout() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const pathname = useRouterState({ select: s => s.location.pathname });
  const { shouldShow, checked, complete } = useOnboarding();
  const { answers, checked: setupChecked, needsSetup } = useSetup();
  // The setup wizard runs first; the tour only starts once setup is done/skipped.
  const visibleNav = nav.filter((n) => n.to !== "/tax" || showTax(answers?.country));

  async function signOut() {
    await supabase.auth.signOut();
    toast.success("Signed out");
    navigate({ to: "/" });
  }

  return (
    <div className="flex min-h-screen bg-muted/30">
      <aside className="hidden w-60 shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground md:sticky md:top-0 md:flex md:h-screen">
        <div className="flex h-16 items-center gap-2 border-b border-sidebar-border px-5">
          <div className="grid h-8 w-8 place-items-center rounded-md bg-sidebar-primary text-sidebar-primary-foreground font-serif font-semibold text-xs tracking-tight">SM</div>
          <span className="font-serif text-lg font-semibold">Smart Money</span>
        </div>
        <nav className="space-y-1 p-3">
          {visibleNav.map(({ to, label, icon: Icon }) => {
            const active = pathname === to;
            return (
              <Link
                key={to}
                to={to}
                data-tour={to.slice(1)}
                className={`flex items-center gap-3 rounded-md px-3 py-2 text-sm transition ${
                  active
                    ? "bg-sidebar-accent text-sidebar-accent-foreground"
                    : "text-sidebar-foreground/80 hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground"
                }`}
              >
                <Icon className="h-4 w-4" />
                {label}
              </Link>
            );
          })}
        </nav>
        <div className="mt-2 border-t border-sidebar-border p-3">
          <div className="flex items-center justify-between gap-2 px-3 pb-2">
            <div className="min-w-0 flex-1 truncate text-xs text-sidebar-foreground/60">{user?.email}</div>
            <ThemeToggle className="text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground" />
          </div>
          <Button onClick={signOut} variant="ghost" className="w-full justify-start text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground">
            <LogOut className="mr-2 h-4 w-4" /> Sign out
          </Button>
        </div>
      </aside>

      <div className="flex flex-1 flex-col">
        <header className="flex h-14 items-center justify-between border-b border-border bg-card px-4 md:hidden">
          <div className="flex items-center gap-2">
            <div className="grid h-7 w-7 place-items-center rounded-md bg-primary text-primary-foreground font-serif font-semibold text-xs tracking-tight">SM</div>
            <span className="font-serif font-semibold">Smart Money</span>
          </div>
          <div className="flex items-center gap-1">
            <ThemeToggle />
            <Button onClick={signOut} variant="ghost" size="sm"><LogOut className="h-4 w-4" /></Button>
          </div>
        </header>
        <nav className="scrollbar-none flex gap-1 overflow-x-auto border-b border-border bg-card px-2 py-2 md:hidden">
          {visibleNav.map(({ to, label, icon: Icon }) => {
            const active = pathname === to;
            return (
              <Link
                key={to}
                to={to}
                data-tour={to.slice(1)}
                className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-2 text-xs font-medium ${
                  active ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted"
                }`}
              >
                <Icon className="h-4 w-4" /> {label}
              </Link>
            );
          })}
        </nav>
        <main className="flex-1 p-4 md:p-8">
          <Outlet />
        </main>
      </div>
      <QuickAddTransaction />
      <SetupWizard open={setupChecked && needsSetup} />
      <OnboardingTour open={checked && shouldShow && setupChecked && !needsSetup} onClose={() => complete()} />
    </div>
  );
}
