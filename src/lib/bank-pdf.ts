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

export type Item = { x: number; y: number; str: string };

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

// ---------------------------------------------------------------------------
// FNB statements
//
// FNB prints a single "01 Apr" date (the year lives in the statement header),
// marks credits with a trailing "Cr" instead of a sign, and adds an extra
// "Accrued Bank Charges" column that must never be mistaken for the amount.
// Column positions are read from the table header so each money token is
// assigned to the right column by x coordinate.
// ---------------------------------------------------------------------------

export type BankKind = "fnb" | "capitec" | "unknown";

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

// "1 594.00", "990.00Cr", "120.00 Dr"
const FNB_MONEY = /^-?(?:\d{1,3}(?:[ ,]\d{3})+|\d+)\.\d{2}\s*(cr|dr)?$/i;
const FNB_DATE_INLINE = /^(\d{1,2})\s+([A-Za-z]{3})[a-z]*\.?$/;
const FNB_SKIP = /opening balance|closing balance|balance brought forward|statement period|page \d+|total|vat|turnover|accrued bank charges/i;

export function linesToText(lines: Item[][]): string {
  return lines.map((l) => [...l].sort((a, b) => a.x - b.x).map((i) => i.str).join(" ")).join("\n");
}

export function detectBank(text: string): BankKind {
  const t = text.toLowerCase();
  if (/first national bank|\bfnb\b|accrued bank charges/.test(t)) return "fnb";
  if (/capitec/.test(t) || (/posting\s*date/.test(t) && /money\s*(in|out)/.test(t))) return "capitec";
  return "unknown";
}

/** Statement year(s) from header text, keyed by month number where possible. */
function fnbYears(text: string): { byMonth: Record<number, number>; fallback: number } {
  const byMonth: Record<number, number> = {};
  let fallback = new Date().getFullYear();
  const re = /\b(\d{1,2}\s+)?([A-Za-z]{3})[a-z]*\.?\s+(\d{4})\b/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const mo = MONTHS[m[2].toLowerCase()];
    const yr = parseInt(m[3], 10);
    if (!mo || yr < 1990 || yr > 2100) continue;
    byMonth[mo] = yr;
    fallback = yr;
  }
  return { byMonth, fallback };
}

function fnbAmount(raw: string): { value: number; credit: boolean } | null {
  const s = raw.trim();
  if (!FNB_MONEY.test(s)) return null;
  const credit = /cr$/i.test(s);
  const num = parseMoney(s.replace(/\s*(cr|dr)$/i, ""));
  if (!isFinite(num)) return null;
  return { value: Math.abs(num), credit };
}

type FnbCols = { amount?: number; balance?: number; accrued?: number };

/** Read the x positions of the Amount / Balance / Accrued columns from the header. */
function fnbColumns(lines: Item[][]): FnbCols {
  const cols: FnbCols = {};
  for (const line of lines) {
    const sorted = [...line].sort((a, b) => a.x - b.x);
    const text = sorted.map((i) => i.str).join(" ").toLowerCase();
    if (!/amount/.test(text) || !/balance/.test(text)) continue;
    for (const it of sorted) {
      const s = it.str.toLowerCase();
      if (s.startsWith("amount") && cols.amount === undefined) cols.amount = it.x;
      else if (s.startsWith("balance") && cols.balance === undefined) cols.balance = it.x;
      else if (/accrued|charge/.test(s) && cols.accrued === undefined) cols.accrued = it.x;
    }
    if (cols.amount !== undefined && cols.balance !== undefined) return cols;
  }
  return cols;
}

function nearestCol(x: number, cols: FnbCols): keyof FnbCols | null {
  let best: keyof FnbCols | null = null;
  let dist = Infinity;
  (["amount", "balance", "accrued"] as const).forEach((k) => {
    const cx = cols[k];
    if (cx === undefined) return;
    const d = Math.abs(x - cx);
    if (d < dist) { dist = d; best = k; }
  });
  return dist <= 90 ? best : null;
}

function parseFnbRow(line: Item[], cols: FnbCols, years: { byMonth: Record<number, number>; fallback: number }): BankRow | null {
  const tokens = [...line].sort((a, b) => a.x - b.x);
  if (tokens.length < 3) return null;
  const joined = tokens.map((t) => t.str).join(" ");
  if (FNB_SKIP.test(joined)) return null;

  // Date: either one "01 Apr" token or two adjacent tokens.
  let day: number | null = null;
  let month: number | null = null;
  let firstDescIdx = 0;
  const inline = tokens[0].str.match(FNB_DATE_INLINE);
  if (inline) {
    day = parseInt(inline[1], 10);
    month = MONTHS[inline[2].toLowerCase()] ?? null;
    firstDescIdx = 1;
  } else if (/^\d{1,2}$/.test(tokens[0].str) && /^[A-Za-z]{3}[a-z]*\.?$/.test(tokens[1]?.str ?? "")) {
    day = parseInt(tokens[0].str, 10);
    month = MONTHS[tokens[1].str.slice(0, 3).toLowerCase()] ?? null;
    firstDescIdx = 2;
  }
  if (!day || !month || day < 1 || day > 31) return null;
  const year = years.byMonth[month] ?? years.fallback;
  const date = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

  // Money tokens (merging a detached "Cr"/"Dr" marker into its number).
  const money: { x: number; raw: string }[] = [];
  for (let i = firstDescIdx; i < tokens.length; i++) {
    const t = tokens[i];
    if (!FNB_MONEY.test(t.str)) continue;
    const next = tokens[i + 1]?.str ?? "";
    if (/^(cr|dr)$/i.test(next)) {
      money.push({ x: t.x, raw: `${t.str}${next}` });
      i++;
    } else {
      money.push({ x: t.x, raw: t.str });
    }
  }
  if (money.length === 0) return null;

  let amountTok: { x: number; raw: string } | undefined;
  let balanceTok: { x: number; raw: string } | undefined;
  const haveCols = cols.amount !== undefined && cols.balance !== undefined;
  if (haveCols) {
    for (const tok of money) {
      const col = nearestCol(tok.x, cols);
      if (col === "amount" && !amountTok) amountTok = tok;
      else if (col === "balance" && !balanceTok) balanceTok = tok;
      // "accrued" tokens are deliberately dropped — they're rolled into the
      // monthly account fee and would double-count bank charges.
    }
  }
  if (!amountTok) {
    // Fallback: the amount is the money token immediately left of the balance.
    const candidates = money.filter((m) => !cols.accrued || m.x < cols.accrued - 40);
    if (candidates.length >= 2) {
      balanceTok = balanceTok ?? candidates[candidates.length - 1];
      amountTok = candidates[candidates.length - 2];
    } else if (candidates.length === 1) {
      amountTok = candidates[0];
    }
  }
  if (!amountTok) return null;

  const amt = fnbAmount(amountTok.raw);
  if (!amt || amt.value === 0) return null;
  const bal = balanceTok ? fnbAmount(balanceTok.raw) : null;

  const desc = tokens
    .slice(firstDescIdx)
    .filter((t) => t.x < amountTok!.x - 2 && !FNB_MONEY.test(t.str) && !/^(cr|dr)$/i.test(t.str))
    .map((t) => t.str)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
  if (!desc) return null;

  return {
    date,
    description: desc,
    amount: amt.value,
    type: amt.credit ? "income" : "expense",
    balance: bal ? (balanceTok && /dr$/i.test(balanceTok.raw) ? -bal.value : bal.value) : 0,
  };
}

export function parseFnbLines(lines: Item[][]): BankRow[] {
  const text = linesToText(lines);
  const years = fnbYears(text.slice(0, 3000));
  const cols = fnbColumns(lines);
  const rows: BankRow[] = [];
  for (const line of lines) {
    const r = parseFnbRow(line, cols, years);
    if (r) rows.push(r);
  }
  return rows;
}

export async function parseBankStatementPdf(file: File): Promise<{ rows: BankRow[]; bank: BankKind }> {
  const lines = await extractLines(file);
  const bank = detectBank(linesToText(lines).slice(0, 4000));

  if (bank === "fnb") {
    const rows = parseFnbLines(lines);
    if (rows.length) return { rows, bank };
  }

  const capitec: BankRow[] = [];
  for (const line of lines) {
    const r = parseRow(line);
    if (r) capitec.push(r);
  }
  if (capitec.length) return { rows: capitec, bank: bank === "unknown" ? "capitec" : bank };

  // Last resort: try FNB even when detection said otherwise.
  return { rows: parseFnbLines(lines), bank };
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

// ---------------------------------------------------------------------------
// FNB CSV / spreadsheet exports
//
// Layout varies a little between FNB products, so columns are located by their
// header names. Amounts are either signed (-990.00) or carry a "Cr"/"Dr"
// marker; both are handled. The "Accrued Bank Charges" column is ignored.
// ---------------------------------------------------------------------------

export function looksLikeFnbCsv(text: string): boolean {
  const head = text.slice(0, 4000).toLowerCase();
  if (!/\bfnb\b|first national bank|accrued bank charges/.test(head)) return false;
  return /amount/.test(head) && /balance/.test(head) && /date/.test(head);
}

function fnbCsvDate(cell: string, years: { byMonth: Record<number, number>; fallback: number }): string | null {
  const s = cell.trim();
  let m = s.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/);
  if (m) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  m = s.match(/^(\d{1,2})\s+([A-Za-z]{3})[a-z]*\.?\s+(\d{4})$/);
  if (m) {
    const mo = MONTHS[m[2].toLowerCase()];
    if (mo) return `${m[3]}-${String(mo).padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  }
  m = s.match(/^(\d{1,2})\s+([A-Za-z]{3})[a-z]*\.?$/);
  if (m) {
    const mo = MONTHS[m[2].toLowerCase()];
    if (mo) return `${years.byMonth[mo] ?? years.fallback}-${String(mo).padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  }
  const iso = toIso(s);
  return iso;
}

export function parseFnbCsvText(text: string): BankRow[] {
  const years = fnbYears(text.slice(0, 3000));
  const lines = text.split(/\r?\n/);

  // Locate the header row and the columns we care about.
  let dateIdx = -1, descIdx = -1, amtIdx = -1, balIdx = -1, accruedIdx = -1, headerLine = -1;
  for (let i = 0; i < lines.length; i++) {
    const cells = csvCells(lines[i]).map((c) => c.toLowerCase());
    if (!cells.some((c) => /amount/.test(c)) || !cells.some((c) => /balance/.test(c))) continue;
    cells.forEach((c, idx) => {
      if (dateIdx < 0 && /date/.test(c)) dateIdx = idx;
      else if (descIdx < 0 && /descri|detail|narrat|reference/.test(c)) descIdx = idx;
      if (accruedIdx < 0 && /accrued|charge/.test(c)) accruedIdx = idx;
      else if (amtIdx < 0 && /amount/.test(c)) amtIdx = idx;
      else if (balIdx < 0 && /balance/.test(c)) balIdx = idx;
    });
    headerLine = i;
    break;
  }
  if (headerLine < 0 || dateIdx < 0 || amtIdx < 0) return [];

  // If any amount in the file carries a Cr/Dr marker, the export uses markers
  // rather than signs — so an unmarked amount is a debit, not a credit.
  const markerStyle = lines.slice(headerLine + 1).some((l) => /(cr|dr)$/i.test((csvCells(l)[amtIdx] ?? "").trim()));

  const rows: BankRow[] = [];
  for (let i = headerLine + 1; i < lines.length; i++) {
    const raw = lines[i];
    if (!raw.trim()) continue;
    const cells = csvCells(raw);
    if (FNB_SKIP.test(cells.join(" "))) continue;
    const date = fnbCsvDate(cells[dateIdx] ?? "", years);
    if (!date) continue;
    const amtCell = (cells[amtIdx] ?? "").trim();
    if (!FNB_MONEY.test(amtCell)) continue;
    const signed = parseMoney(amtCell.replace(/\s*(cr|dr)$/i, ""));
    if (!isFinite(signed) || signed === 0) continue;
    const hasMarker = /(cr|dr)$/i.test(amtCell);
    const credit = hasMarker ? /cr$/i.test(amtCell) : markerStyle ? false : signed > 0;
    const desc = (descIdx >= 0 ? cells[descIdx] : "").replace(/\s+/g, " ").trim();
    if (!desc) continue;
    const balCell = balIdx >= 0 ? (cells[balIdx] ?? "").trim() : "";
    let balance = 0;
    if (FNB_MONEY.test(balCell)) {
      const b = Math.abs(parseMoney(balCell.replace(/\s*(cr|dr)$/i, "")));
      balance = /dr$/i.test(balCell) ? -b : b;
    }
    rows.push({ date, description: desc, amount: Math.abs(signed), type: credit ? "income" : "expense", balance });
  }
  return rows;
}
