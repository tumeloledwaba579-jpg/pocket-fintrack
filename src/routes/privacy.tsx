import { createFileRoute, Link } from "@tanstack/react-router";

export const Route = createFileRoute("/privacy")({
  head: () => ({
    meta: [
      { title: "Privacy Policy — Smart Money" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: PrivacyPage,
});

function PrivacyPage() {
  return (
    <div className="mx-auto max-w-3xl px-6 py-24">
      <div className="mb-10 rounded-md border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-900 dark:text-amber-200">
        <strong>Draft — not yet reviewed by a lawyer.</strong> This covers
        what the app actually does today (accounts, transactions, sharing,
        and the AI-assisted features), written to be accurate rather than
        generic boilerplate. Given this app handles real financial data,
        have it properly reviewed — including whether POPIA, or any
        financial-services-specific regulation, applies to what you're
        offering — before relying on it or launching to real users.
      </div>

      <h1 className="font-serif text-4xl">Privacy Policy</h1>
      <p className="mt-2 text-sm text-muted-foreground">Last updated: {new Date().toLocaleDateString("en-ZA", { year: "numeric", month: "long", day: "numeric" })}</p>

      <div className="prose prose-neutral mt-10 max-w-none space-y-8 text-sm leading-relaxed">
        <section>
          <h2 className="font-serif text-xl">What we collect</h2>
          <p className="mt-2">
            To provide this service we store the financial information you
            enter yourself: accounts, transactions, budgets, goals,
            investment holdings, and recurring transactions. We also store
            your email address (for sign-in) and any profile details you
            provide.
          </p>
        </section>

        <section>
          <h2 className="font-serif text-xl">Setup questions</h2>
          <p className="mt-2">
            When you first sign in we offer a short, fully optional setup. If
            you answer, we store: your main goal, your country, which banks
            you use, whether you're paid monthly/weekly/irregularly (and the
            day of the month, if monthly), and whether you share money with
            others. We use these only to tailor the app to you — choosing
            your landing page, default currency, which pages are shown (for
            example the South Africa-specific Tax page), budget periods that
            start on your payday, and statement-import tips. We don't use
            them for advertising and don't share or sell them. You can skip
            any question, and view, change or clear your answers at any time
            in Settings → Preferences → Your setup.
          </p>
        </section>

        <section>
          <h2 className="font-serif text-xl">Account sharing</h2>
          <p className="mt-2">
            If you share an account with another user, that person can see
            (and, with "edit" permission, add or change) the transactions,
            holdings, and recurring transactions tied to that specific
            account. They cannot see your other private accounts, budgets,
            or goals. You can remove a share at any time from the account's
            sharing settings; someone you've shared with can also remove
            themselves.
          </p>
        </section>

        <section>
          <h2 className="font-serif text-xl">Investment price lookups</h2>
          <p className="mt-2">
            If you track investment holdings, we look up current prices
            using Yahoo Finance's public market data by ticker symbol only
            (e.g. "AAPL") — no account or personal information is sent as
            part of that lookup.
          </p>
        </section>

        <section>
          <h2 className="font-serif text-xl">Where it's stored</h2>
          <p className="mt-2">
            Data is stored using Supabase (a hosted PostgreSQL provider) and
            served via Cloudflare Workers. We use row-level security so
            that, at the database level, you can only ever access your own
            data or data explicitly shared with you.
          </p>
        </section>

        <section>
          <h2 className="font-serif text-xl">What we don't do</h2>
          <p className="mt-2">
            We do not sell your financial data. We do not use it for
            advertising. We do not share it with anyone beyond what's
            described above, except where required by law.
          </p>
        </section>

        <section>
          <h2 className="font-serif text-xl">Your rights</h2>
          <p className="mt-2">
            You can export, correct, or delete your data at any time from
            within the app. Deleting your account removes your personal
            data from our systems, other than what we're legally required
            to retain.
          </p>
        </section>

        <section>
          <h2 className="font-serif text-xl">Security</h2>
          <p className="mt-2">
            We use industry-standard practices including encrypted
            connections (HTTPS) and database-level access controls.
            However, no system is perfectly secure, and you should use a
            strong, unique password for your account.
          </p>
        </section>

        <section>
          <h2 className="font-serif text-xl">Not financial advice</h2>
          <p className="mt-2">
            This app is a personal tracking and organization tool. Nothing
            it shows — including AI-generated insights — constitutes
            financial, investment, tax, or legal advice.
          </p>
        </section>
      </div>

      <Link to="/" className="mt-12 inline-block text-sm text-blue-400 hover:underline">
        ← Back home
      </Link>
    </div>
  );
}
