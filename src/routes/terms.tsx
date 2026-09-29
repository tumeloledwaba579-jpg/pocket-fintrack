import { createFileRoute, Link } from "@tanstack/react-router";

export const Route = createFileRoute("/terms")({
  head: () => ({
    meta: [
      { title: "Terms of Use — Smart Money" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: TermsPage,
});

function TermsPage() {
  return (
    <div className="mx-auto max-w-3xl px-6 py-24">
      <div className="mb-10 rounded-md border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-900 dark:text-amber-200">
        <strong>Draft — not yet reviewed by a lawyer.</strong> Given this
        app handles real financial data and lets users share access to
        accounts with each other, get this properly reviewed before
        launching to real users — particularly the liability and
        "not financial advice" sections.
      </div>

      <h1 className="font-serif text-4xl">Terms of Use</h1>
      <p className="mt-2 text-sm text-muted-foreground">Last updated: {new Date().toLocaleDateString("en-ZA", { year: "numeric", month: "long", day: "numeric" })}</p>

      <div className="prose prose-neutral mt-10 max-w-none space-y-8 text-sm leading-relaxed">
        <section>
          <h2 className="font-serif text-xl">What this app is</h2>
          <p className="mt-2">
            Smart Money is a personal finance tracking tool. It helps you
            record and organize your own financial information —
            transactions, budgets, goals, and investment holdings you enter
            yourself. It does not connect to your bank, move money, or
            execute any transactions on your behalf.
          </p>
        </section>

        <section>
          <h2 className="font-serif text-xl">Not financial advice</h2>
          <p className="mt-2">
            Nothing in this app — including budgets, projections, or any
            AI-generated insight — is financial, investment, tax, or legal
            advice. We are not a licensed financial advisor. Decisions you
            make based on information in this app are your own
            responsibility.
          </p>
        </section>

        <section>
          <h2 className="font-serif text-xl">Accuracy of your data</h2>
          <p className="mt-2">
            The information shown is only as accurate as what you (or
            anyone you share an account with) enter. We're not responsible
            for decisions made based on incomplete or incorrect data you've
            entered yourself.
          </p>
        </section>

        <section>
          <h2 className="font-serif text-xl">Sharing accounts with others</h2>
          <p className="mt-2">
            If you share an account with another person, you're responsible
            for who you share it with and what permission level you grant
            them. We are not responsible for disputes between users over
            shared account data.
          </p>
        </section>

        <section>
          <h2 className="font-serif text-xl">No warranty</h2>
          <p className="mt-2">
            This app is provided "as is" without warranty of any kind. We
            aim for high availability and accuracy but don't guarantee the
            service will be uninterrupted or error-free.
          </p>
        </section>

        <section>
          <h2 className="font-serif text-xl">Limitation of liability</h2>
          <p className="mt-2">
            To the maximum extent permitted by law, we are not liable for
            any financial loss or damages arising from your use of this
            app, including decisions made based on its data or any
            AI-generated content.
          </p>
        </section>

        <section>
          <h2 className="font-serif text-xl">Governing law</h2>
          <p className="mt-2">These terms are governed by the laws of South Africa.</p>
        </section>
      </div>

      <Link to="/" className="mt-12 inline-block text-sm text-blue-400 hover:underline">
        ← Back home
      </Link>
    </div>
  );
}
