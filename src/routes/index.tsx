import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { ArrowRight, BarChart3, PiggyBank, Wallet } from "lucide-react";

export const Route = createFileRoute("/")({
  beforeLoad: async () => {
    // A password-reset email can land here (Supabase falls back to the Site URL
    // when /reset-password isn't in its allowed Redirect URLs). Without this the
    // recovery session would be created and the user bounced straight into the
    // dashboard without ever being asked for a new password. Check the URL
    // BEFORE touching the Supabase client, which consumes and clears the hash.
    if (typeof window !== "undefined" && /(^#|&)(type=recovery|error=)/.test(window.location.hash)) {
      throw redirect({ to: "/reset-password", hash: window.location.hash.slice(1) });
    }
    const { data: { session } } = await supabase.auth.getSession();
    if (session) throw redirect({ to: "/dashboard" });
  },
  component: Landing,
  head: () => ({
    meta: [
      { title: "Smart Money — Take control of your finances" },
      { name: "description", content: "A calm, modern personal finance tracker. Manage accounts, transactions and budgets in one place." },
    ],
    links: [
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      { rel: "stylesheet", href: "https://fonts.googleapis.com/css2?family=Playfair+Display:ital,wght@0,600;0,700;1,500;1,600&display=swap" },
    ],
  }),
});

const playfair = { fontFamily: "'Playfair Display', ui-serif, Georgia, serif" } as const;

const features = [
  { icon: Wallet, title: "All accounts, one view", body: "Connect checking, savings, credit and cash accounts. See the whole picture in real-time." },
  { icon: BarChart3, title: "Visual insights", body: "Spending breakdowns, income trends and category analytics that actually help you make decisions." },
  { icon: PiggyBank, title: "Built for control", body: "Categorize, tag and refine every transaction. Your data, fully under your control." },
];

function Landing() {
  return (
    <div className="relative min-h-screen w-full overflow-x-hidden bg-[#020617] text-slate-200 selection:bg-blue-500/30 selection:text-blue-200">
      {/* Ambient glow */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -top-24 left-1/2 h-[600px] w-[1000px] -translate-x-1/2 rounded-full bg-blue-600/10 blur-[120px]" />
      </div>

      <nav className="relative z-10 mx-auto flex w-full max-w-7xl items-center justify-between px-6 py-8 md:px-8">
        <div className="group flex cursor-pointer items-center gap-3">
          <div className="grid h-9 w-9 place-items-center rounded-lg bg-blue-500 text-[13px] font-bold text-white shadow-[0_0_20px_-5px_rgba(59,130,246,0.5)] transition-transform group-hover:scale-105">
            SM
          </div>
          <span className="text-xl font-semibold tracking-tight text-white" style={playfair}>Smart Money</span>
        </div>
        <Link
          to="/auth"
          className="rounded-full border border-slate-700 px-6 py-2 text-sm font-medium text-slate-200 transition-all hover:border-slate-500 hover:bg-white/5 active:scale-95"
        >
          Sign in
        </Link>
      </nav>

      <main className="relative z-10 mx-auto flex max-w-4xl flex-col items-center px-6 pb-32 pt-16 text-center md:pt-24">
        <span className="mb-6 text-[11px] font-bold uppercase tracking-[0.2em] text-blue-400 drop-shadow-[0_0_10px_rgba(96,165,250,0.3)]">
          Personal finance, simplified
        </span>

        <h1 className="mb-8 text-5xl font-bold leading-[1.1] text-white md:text-7xl" style={playfair}>
          Take quiet, confident <br className="hidden md:block" />
          <span className="font-medium italic text-slate-300">control</span> of your money.
        </h1>

        <p className="mb-10 max-w-2xl text-lg leading-relaxed text-slate-400 md:text-xl">
          Track every account, categorize every transaction, and watch your net worth grow — all in one calm, beautifully designed dashboard.
        </p>

        <Link
          to="/auth"
          className="group inline-flex items-center gap-2 rounded-full bg-blue-500 px-8 py-4 text-sm font-semibold text-white shadow-[0_20px_40px_-12px_rgba(59,130,246,0.4)] transition-all hover:-translate-y-0.5 hover:bg-blue-400 hover:shadow-[0_25px_50px_-12px_rgba(59,130,246,0.5)] active:scale-95"
        >
          Get started
          <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
        </Link>
      </main>

      <section className="relative z-10 mx-auto w-full max-w-6xl px-6 pb-32 md:px-8">
        <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
          {features.map(({ icon: Icon, title, body }) => (
            <div
              key={title}
              className="group rounded-2xl border border-slate-800/60 bg-slate-900/40 p-8 backdrop-blur-md transition-all hover:-translate-y-1 hover:border-slate-700/80 hover:bg-slate-900/60 hover:shadow-2xl"
            >
              <div className="mb-6 grid h-12 w-12 place-items-center rounded-xl bg-blue-500/10 transition-colors group-hover:bg-blue-500/20">
                <Icon className="h-6 w-6 text-blue-400" strokeWidth={1.5} />
              </div>
              <h3 className="mb-3 text-xl font-bold text-white" style={playfair}>{title}</h3>
              <p className="text-sm leading-relaxed text-slate-400">{body}</p>
            </div>
          ))}
        </div>
      </section>

      <footer className="relative z-10 mx-auto mt-auto flex w-full max-w-7xl flex-col items-center gap-3 border-t border-slate-900/50 px-8 py-12">
        <span className="text-[11px] font-medium uppercase tracking-widest text-slate-600">
          © {new Date().getFullYear()} Smart Money — Privacy & Security First
        </span>
        <div className="flex gap-4 text-[11px] uppercase tracking-widest text-slate-600">
          <Link to="/privacy" className="hover:text-slate-400">Privacy Policy</Link>
          <Link to="/terms" className="hover:text-slate-400">Terms of Use</Link>
        </div>
      </footer>
    </div>
  );
}
