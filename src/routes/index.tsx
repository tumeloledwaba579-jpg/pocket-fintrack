import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { ArrowRight, BarChart3, PiggyBank, Wallet } from "lucide-react";

export const Route = createFileRoute("/")({
  beforeLoad: async () => {
    const { data: { session } } = await supabase.auth.getSession();
    if (session) throw redirect({ to: "/dashboard" });
  },
  component: Landing,
  head: () => ({
    meta: [
      { title: "Smart Money — Take control of your finances" },
      { name: "description", content: "A calm, modern personal finance tracker. Manage accounts, transactions and budgets in one place." },
    ],
  }),
});

function Landing() {
  return (
    <div className="min-h-screen bg-background">
      <header className="border-b border-border">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-5">
          <div className="flex items-center gap-2">
            <div className="grid h-8 w-8 place-items-center rounded-md bg-primary text-primary-foreground font-serif font-semibold text-xs tracking-tight">SM</div>
            <span className="font-serif text-lg font-semibold">Smart Money</span>
          </div>
          <Link to="/auth" className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition hover:bg-primary/90">
            Sign in
          </Link>
        </div>
      </header>

      <main>
        <section className="mx-auto max-w-6xl px-6 py-24 text-center">
          <p className="mb-4 text-sm font-medium uppercase tracking-widest text-accent">Personal finance, simplified</p>
          <h1 className="font-serif text-5xl font-semibold leading-tight text-foreground sm:text-6xl">
            Take quiet, confident<br />control of your money.
          </h1>
          <p className="mx-auto mt-6 max-w-xl text-lg text-muted-foreground">
            Track every account, categorize every transaction, and watch your net worth grow — all in one calm, beautifully designed dashboard.
          </p>
          <div className="mt-10 flex justify-center gap-3">
            <Link to="/auth" className="inline-flex items-center gap-2 rounded-md bg-primary px-6 py-3 text-sm font-medium text-primary-foreground transition hover:bg-primary/90">
              Get started <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </section>

        <section className="mx-auto grid max-w-6xl gap-6 px-6 pb-24 sm:grid-cols-3">
          {[
            { icon: Wallet, title: "All accounts, one view", body: "Connect checking, savings, credit and cash accounts. See the whole picture." },
            { icon: BarChart3, title: "Visual insights", body: "Spending breakdowns, income trends and category analytics that actually help." },
            { icon: PiggyBank, title: "Built for control", body: "Categorize, tag and refine every transaction. Your data, fully under your control." },
          ].map(({ icon: Icon, title, body }) => (
            <div key={title} className="rounded-lg border border-border bg-card p-6">
              <Icon className="h-6 w-6 text-accent" />
              <h3 className="mt-4 font-serif text-lg font-semibold">{title}</h3>
              <p className="mt-2 text-sm text-muted-foreground">{body}</p>
            </div>
          ))}
        </section>
      </main>

      <footer className="border-t border-border py-6 text-center text-xs text-muted-foreground">
        © {new Date().getFullYear()} Smart Money
      </footer>
    </div>
  );
}
