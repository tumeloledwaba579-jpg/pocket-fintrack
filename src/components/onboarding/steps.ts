export type TourStep = {
  target?: string; // data-tour attribute value; omit for centered modal
  title: string;
  body: string;
};

export const TOUR_STEPS: TourStep[] = [
  {
    title: "Welcome to Smart Money",
    body: "Take a 30-second tour to see how everything works. You can skip at any time.",
  },
  {
    target: "accounts",
    title: "Add your accounts",
    body: "Start by adding your bank, cash, or credit accounts. All balances roll up on the dashboard.",
  },
  {
    target: "transactions",
    title: "Log transactions",
    body: "Record income and expenses here. Use the ↻ button on any row to make it recurring, and the checkboxes to edit or delete in bulk.",
  },
  {
    target: "quick-add",
    title: "Quick add anywhere",
    body: "Tap the + button (or press N) from any page to log a transaction in seconds — amount, description, done.",
  },
  {
    target: "import",
    title: "Import from a file",
    body: "Bring in existing history from a CSV or PDF bank statement — categories are auto-suggested.",
  },
  {
    target: "budgets",
    title: "Set budgets and goals",
    body: "Give each category a monthly limit, and track savings goals side-by-side.",
  },
  {
    target: "analytics",
    title: "See the trends",
    body: "Spending breakdowns, income trends, and category insights — all in one place.",
  },
  {
    target: "settings",
    title: "Make it yours",
    body: "Change your currency, theme, or replay this tour any time from Settings.",
  },
  {
    title: "You're all set",
    body: "That's the tour! Head to Accounts to add your first one, or start logging transactions.",
  },
];
