// Parses bank statement PDFs (Capitec & similar tabular layouts).
// Uses column/coordinate awareness so card numbers, references and balances
// are never mistaken for the transaction amount.
// Returns rows shaped for the import page.

export type BankRow = {
  date: string;          // ISO YYYY-MM-DD (posting date)
  description: string;
  amount: number;        // always positive
  type: "income" | "expense";
  balance: number;       // running balance after the transaction
};

// A single date token, e.g. "11/06/2022" or "9/6/22"
const DATE_TOKEN = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/;
// A money token: requires 2 decimals, allows space/comma thousands & a sign.
// e.g. "1 296.60", "-63.99", "10,500.00"
const MONEY_TOKEN = /^-?\d{1,3}(?:[ ,]\d{3})*\.\d{2}$/;

function toIso(token: string): string | null {
  const m = token.match(DATE_TOKEN);
  if (!m) return null;
  let [, d, mo, y] = m;
  if (y.length === 2) y = "20" + y;
  return `${y}-${mo.padStart(2, "0")}-${d.padStart(2, "0")}`;
}

function parseMoney(s: string): number {
  return parseFloat(s.replace(/[ ,]/g, ""));
}

type Item = { x: number; y: number; str: string };

/**
 * Extract positioned text items grouped into visual lines.
 * Items are clustered by their y coordinate (with a small tolerance) so a
 * single printed row reconstructs as one line even when the PDF emits the
 * tokens out of order.
 */
async function extractLines(file: File): Promise<Item[][]> {
  const pdfjs: any = await import("pdfjs-dist");
  // Vite-friendly worker URL (?url suffix is handled by Vite at build time)
  const workerUrl = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url" as any) as any).default;
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

  const buffer = await file.arrayBuffer();
  const doc = await pdfjs.getDocument({ data: buffer, isEvalSupported: false }).promise;

  const lines: Item[][] = [];
  const TOLERANCE = 3; // px

  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();

    const items: Item[] = (content.items as any[])
      .filter((it: any) => "str" in it && "transform" in it && String(it.str).trim().length > 0)
      .map((it: any) => ({ x: it.transform[4], y: it.transform[5], str: String(it.str).trim() }));

    // top-to-bottom, then left-to-right
    items.sort((a, b) => (b.y - a.y) || (a.x - b.x));

    let current: Item[] = [];
    let currentY: number | null = null;
    for (const it of items) {
      if (currentY === null || Math.abs(it.y - currentY) <= TOLERANCE) {
        current.push(it);
        if (currentY === null) currentY = it.y;
      } else {
        lines.push(current);
        current = [it];
        currentY = it.y;
      }
    }
    if (current.length) lines.push(current);
  }

  return lines;
}

/** Turn a reconstructed line into a transaction, or null if it isn't one. */
function parseRow(line: Item[]): BankRow | null {
  const tokens = [...line].sort((a, b) => a.x - b.x);
  // A transaction row starts with posting date + transaction date.
  if (tokens.length < 4) return null;
  const posting = toIso(tokens[0].str);
  if (!posting || !DATE_TOKEN.test(tokens[1].str)) return null;

  const moneyTokens = tokens.filter((t) => MONEY_TOKEN.test(t.str));
  // Need at least the amount column + the balance column.
  if (moneyTokens.length < 2) return null;

  const balanceTok = moneyTokens[moneyTokens.length - 1];
  const amountTok = moneyTokens[moneyTokens.length - 2];
  const amount = parseMoney(amountTok.str);
  const balance = parseMoney(balanceTok.str);
  if (!isFinite(amount) || amount === 0) return null;

  // Description = text tokens that sit left of the amount column (skips the
  // two leading dates, and never grabs card numbers / references that follow).
  const desc = tokens
    .slice(2)
    .filter((t) => !MONEY_TOKEN.test(t.str) && t.x < amountTok.x)
    .map((t) => t.str)
    .join(" ")
    .replace(/\s+/g, " ")
    .replace(/\s*Transfer$/i, "")
    .trim();
  if (!desc) return null;

  return {
    date: posting,
    description: desc,
    amount: Math.abs(amount),
    type: amount < 0 ? "expense" : "income",
    balance,
  };
}

export async function parseBankStatementPdf(file: File): Promise<BankRow[]> {
  const lines = await extractLines(file);
  const rows: BankRow[] = [];
  for (const line of lines) {
    const r = parseRow(line);
    if (r) rows.push(r);
  }
  return rows;
}

// ---------------------------------------------------------------------------
// CSV statements (Capitec "Posting Date · Transaction · Description ·
// Money In · Money Out · Balance" exports).
//
// These exports are watermark-stamped: a "Capitec Bank" watermark prints over
// the table and scatters stray characters/empty cells into the rows, and a
// single transaction often wraps across several physical CSV lines. To stay
// accurate we reconstruct each transaction by grouping its wrapped lines, read
// the running balance (the last money token), and derive every amount from the
// balance difference. This is immune to the watermark noise and yields the
// exact same transactions as the PDF parser for the same statement.
// ---------------------------------------------------------------------------

// signed money with 1-2 decimals, optional space/comma thousands
const CSV_MONEY = /^-?\d{1,3}(?:[ ,]\d{3})*\.\d{1,2}$|^-?\d+\.\d{1,2}$/;
const CSV_NEG = /^-\d{1,3}(?:[ ,]\d{3})*\.\d{1,2}$|^-\d+\.\d{1,2}$/;
const CSV_POS = /^\d{1,3}(?:[ ,]\d{3})*(?:\.\d{1,2})?$|^\d+(?:\.\d{1,2})?$/;
// Where the processed-transactions table ends (pending items must be excluded
// so the count matches the PDF, which never lists them).
const CSV_STOP = /not yet processed|there are no unprocessed|available balance/i;

function csvCells(line: string): string[] {
  const out: string[] = [];
  let cell = "";
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) {
      if (ch === '"' && line[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') q = false;
      else cell += ch;
    } else {
      if (ch === '"') q = true;
      else if (ch === ",") { out.push(cell); cell = ""; }
      else cell += ch;
    }
  }
  out.push(cell);
  return out.map((c) => c.trim());
}

/** Heuristic: does this CSV look like a Capitec-style bank statement export? */
export function looksLikeCapitecCsv(text: string): boolean {
  const head = text.slice(0, 4000).toLowerCase();
  const hasPosting = /posting\s*date/.test(head);
  const hasBalance = /balance/.test(head);
  const hasInOut = /money\s*in/.test(head) || /money\s*out/.test(head);
  return hasPosting && hasBalance && hasInOut;
}

type CsvGroup = { date: string; desc: string; cells: string[] };

/** Parse a Capitec statement CSV (raw text) into normalized transactions. */
export function parseCapitecCsvText(text: string): BankRow[] {
  const rawLines = text.split(/\r?\n/);
  const groups: CsvGroup[] = [];
  let cur: CsvGroup | null = null;

  for (const raw of rawLines) {
    if (CSV_STOP.test(raw)) break; // reached pending / footer section
    const cells = csvCells(raw);
    const c0 = cells[0] ?? "";
    const c1 = cells[1] ?? "";
    if (DATE_TOKEN.test(c0) && DATE_TOKEN.test(c1)) {
      // start of a new transaction (posting date + transaction date)
      if (cur) groups.push(cur);
      cur = { date: toIso(c0)!, desc: cells[2] ?? "", cells: cells.slice(3) };
    } else if (cur && c0 === "" && c1 === "") {
      // wrapped continuation line — append its value cells
      cur.cells.push(...cells.slice(2));
    }
  }
  if (cur) groups.push(cur);

  // Pass 1: balance (last money token) + a fallback raw amount per group.
  const items = groups.map((g) => {
    let balIdx = -1;
    for (let i = g.cells.length - 1; i >= 0; i--) {
      if (CSV_MONEY.test(g.cells[i])) { balIdx = i; break; }
    }
    const balance = balIdx >= 0 ? parseMoney(g.cells[balIdx]) : null;
    const before = balIdx >= 0 ? g.cells.slice(0, balIdx) : g.cells;
    const neg = before.filter((c) => CSV_NEG.test(c));
    let rawAmt: number | null = neg.length ? -Math.abs(parseMoney(neg[neg.length - 1])) : null;
    if (rawAmt === null) {
      // money-in: a positive value >= 10 (filters stray watermark digits)
      const pos = before.filter((c) => CSV_POS.test(c) && parseMoney(c) >= 10);
      if (pos.length) rawAmt = Math.abs(parseMoney(pos[pos.length - 1]));
    }
    return { date: g.date, desc: g.desc.replace(/\s*Transfer$/i, "").trim(), balance, rawAmt };
  });

  // Pass 2: reconstruct any balance that the watermark destroyed.
  for (let i = 0; i < items.length; i++) {
    if (items[i].balance === null && i > 0 && items[i - 1].balance !== null && items[i].rawAmt !== null) {
      items[i].balance = Math.round((items[i - 1].balance! + items[i].rawAmt!) * 100) / 100;
    }
  }

  // Pass 3: amount = running-balance difference (authoritative), with the raw
  // money token as a fallback for the very first row or unresolved balances.
  const rows: BankRow[] = [];
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    let amount: number | null = null;
    if (i > 0 && it.balance !== null && items[i - 1].balance !== null) {
      amount = Math.round((it.balance - items[i - 1].balance!) * 100) / 100;
    }
    if (amount === null || amount === 0) amount = it.rawAmt;
    if (amount === null || !isFinite(amount) || !it.desc) continue;
    rows.push({
      date: it.date,
      description: it.desc,
      amount: Math.abs(amount),
      type: amount < 0 ? "expense" : "income",
      balance: it.balance ?? 0,
    });
  }
  return rows;
}
