import { createFileRoute } from "@tanstack/react-router";
import { useUserCurrency } from "@/hooks/use-currency";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAuth } from "@/hooks/use-auth";
import { toast } from "sonner";
import { Upload, FileText, CheckCircle2, AlertCircle, FileBadge, Copy, Camera, ScanLine } from "lucide-react";
import { useServerFn } from "@tanstack/react-start";
import type { Account, Category } from "@/lib/finance";
import { formatDate } from "@/lib/finance";
import { parseBankStatementPdf, parseCapitecCsvText, looksLikeCapitecCsv, parseFnbCsvText, looksLikeFnbCsv, type BankRow } from "@/lib/bank-pdf";
import { fetchCategoryRules, matchCategoryId, type CategoryRule } from "@/lib/category-rules";
import { extractTransactionsFromImage } from "@/lib/ocr.functions";
import { advance, type Frequency } from "@/lib/recurring";
import { Repeat, Trash2 } from "lucide-react";

export const Route = createFileRoute("/_authenticated/import")({
  component: ImportPage,
  head: () => ({ meta: [{ title: "Import — Smart Money" }] }),
});

type ColKey = "date" | "description" | "amount" | "type" | "category" | "notes" | "ignore";

type ParsedRow = {
  date: string;
  description: string;
  amount: number;
  type: "income" | "expense";
  category?: string;
  categoryName?: string;
  categoryAuto?: boolean;
  notes?: string;
  raw: string[];
  error?: string;
  duplicate?: "file" | "existing";
  removed?: boolean;
};

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') inQuotes = false;
      else cell += ch;
    } else {
      if (ch === '"') inQuotes = true;
      else if (ch === ",") { row.push(cell); cell = ""; }
      else if (ch === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
      else if (ch === "\r") { /* skip */ }
      else cell += ch;
    }
  }
  if (cell.length || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(c => c.trim().length));
}

function guessMapping(headers: string[]): ColKey[] {
  return headers.map(h => {
    const k = h.toLowerCase().trim();
    if (/date|posted|time/.test(k)) return "date";
    if (/desc|name|payee|merchant|memo|narration|details/.test(k)) return "description";
    if (/amount|value|sum|debit|credit/.test(k)) return "amount";
    if (/type|kind/.test(k)) return "type";
    if (/cat/.test(k)) return "category";
    if (/note|comment/.test(k)) return "notes";
    return "ignore";
  });
}

function parseAmount(raw: string): number {
  const s = raw.replace(/[^0-9.\-,]/g, "").replace(/,(?=\d{3}\b)/g, "").replace(/,/g, ".");
  return parseFloat(s);
}

function normalizeDate(raw: string): string | null {
  const t = raw.trim();
  if (!t) return null;
  // ISO YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}/.test(t)) return t.slice(0, 10);
  // D/M/Y or M/D/Y
  const m = t.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})/);
  if (m) {
    let [, a, b, y] = m;
    if (y.length === 2) y = "20" + y;
    // assume D/M/Y (most bank statements)
    const day = a.padStart(2, "0"), mo = b.padStart(2, "0");
    return `${y}-${mo}-${day}`;
  }
  const d = new Date(t);
  if (!isNaN(d.getTime())) return d.toISOString().slice(0, 10);
  return null;
}

async function fetchRefs() {
  const [a, c, t, r] = await Promise.all([
    supabase.from("accounts").select("*"),
    supabase.from("categories").select("*").order("name"),
    supabase.from("transactions").select("occurred_on, description, amount, type"),
    fetchCategoryRules(),
  ]);
  return {
    accounts: (a.data ?? []) as Account[],
    categories: (c.data ?? []) as Category[],
    existing: (t.data ?? []) as { occurred_on: string; description: string; amount: number; type: string }[],
    rules: r as CategoryRule[],
  };
}

function dupKey(date: string, description: string, amount: number, type: string) {
  return `${date}|${description.trim().toLowerCase()}|${Number(amount).toFixed(2)}|${type}`;
}

function ConfidenceBadge({ meta }: { meta?: { confidence?: number; fields: string[] } }) {
  if (!meta) return <span className="text-muted-foreground">—</span>;
  const pct = typeof meta.confidence === "number" ? Math.round(meta.confidence * 100) : null;
  const low = (meta.confidence ?? 1) < 0.7 || meta.fields.length > 0;
  const tone = low
    ? "bg-accent/15 text-accent ring-accent/40"
    : "bg-[color:var(--success)]/10 text-[color:var(--success)] ring-[color:var(--success)]/30";
  return (
    <span className="flex flex-col gap-0.5">
      <span className={`inline-flex w-fit items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset ${tone}`}>
        {low ? <AlertCircle className="h-3 w-3" /> : <CheckCircle2 className="h-3 w-3" />}
        {pct !== null ? `${pct}%` : low ? "Check" : "OK"}
      </span>
      {meta.fields.length > 0 && (
        <span className="text-[10px] text-muted-foreground">check {meta.fields.join(", ")}</span>
      )}
    </span>
  );
}

function ImportPage() {
  const { format: fmt } = useUserCurrency();
  const { user } = useAuth();
  const qc = useQueryClient();
  const ocrExtract = useServerFn(extractTransactionsFromImage);
  const { data } = useQuery({ queryKey: ["import-refs"], queryFn: fetchRefs });
  const [rows, setRows] = useState<string[][]>([]);
  const [hasHeader, setHasHeader] = useState(true);
  const [mapping, setMapping] = useState<ColKey[]>([]);
  const [accountId, setAccountId] = useState("");
  const [defaultType, setDefaultType] = useState<"auto" | "expense" | "income">("auto");
  const [importing, setImporting] = useState(false);
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [autoCategorize, setAutoCategorize] = useState(true);
  const [autoMapped, setAutoMapped] = useState(false);
  // Per-row recurring marks: dedup-key -> frequency
  const [recurringMarks, setRecurringMarks] = useState<Record<number, Frequency>>({});
  // Manual per-row category picks (row index -> category id, "" = none)
  const [categoryPicks, setCategoryPicks] = useState<Record<number, string>>({});
  // Rows the user removed before importing
  const [removedRows, setRemovedRows] = useState<Record<number, true>>({});
  // Rows selected for bulk actions
  const [selectedRows, setSelectedRows] = useState<Set<number>>(new Set());
  const [bulkFreq, setBulkFreq] = useState<Frequency>("monthly");
  // OCR confidence per data-row index (only set for AI-scanned images)
  const [ocrMeta, setOcrMeta] = useState<Record<number, { confidence?: number; fields: string[] }>>({});

  function resetRowEdits() {
    setRecurringMarks({});
    setCategoryPicks({});
    setRemovedRows({});
    setSelectedRows(new Set());
    setOcrMeta({});
  }


  function loadBankRows(
    bankRows: BankRow[],
    meta?: Record<number, { confidence?: number; fields: string[] }>,
  ) {
    const header = ["Date", "Description", "Amount"];
    const body = bankRows.map(r => [
      r.date,
      r.description,
      (r.type === "expense" ? -r.amount : r.amount).toFixed(2),
    ]);
    setRows([header, ...body]);
    setHasHeader(true);
    setMapping(["date", "description", "amount"]);
    setDefaultType("auto");
    setAutoMapped(true);
    resetRowEdits();
    if (meta) setOcrMeta(meta);
  }

  function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result ?? "");
      // Auto-detect bank statement CSVs and parse them like the PDF
      // (column mapping is fully automatic and the count matches the PDF).
      if (looksLikeFnbCsv(text)) {
        const bankRows = parseFnbCsvText(text);
        if (bankRows.length === 0) return toast.error("No transactions found in this statement");
        loadBankRows(bankRows);
        toast.success(`Detected FNB statement — ${bankRows.length} transactions`);
        return;
      }
      if (looksLikeCapitecCsv(text)) {
        const bankRows = parseCapitecCsvText(text);
        if (bankRows.length === 0) return toast.error("No transactions found in this statement");
        loadBankRows(bankRows);
        toast.success(`Detected Capitec statement — ${bankRows.length} transactions`);
        return;
      }

      const parsed = parseCsv(text);
      if (parsed.length === 0) return toast.error("Empty file");
      setRows(parsed);
      const headers = parsed[0];
      setMapping(guessMapping(headers));
      setAutoMapped(false);
      resetRowEdits();

      toast.success(`Loaded ${parsed.length} rows`);
    };
    reader.readAsText(file);
  }

  async function onPdfFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const t = toast.loading("Parsing bank statement…");
    try {
      const { rows: bankRows, bank } = await parseBankStatementPdf(file);
      if (bankRows.length === 0) {
        toast.error("No transactions found. This bank's layout may not be supported yet — try a CSV export.", { id: t });
        return;
      }
      loadBankRows(bankRows);
      const label = bank === "fnb" ? "FNB" : bank === "capitec" ? "Capitec" : "bank";
      toast.success(`Detected ${label} statement — ${bankRows.length} transactions`, { id: t });
    } catch (err) {
      console.error(err);
      toast.error("Could not read PDF. Try a CSV instead.", { id: t });
    } finally {
      e.target.value = "";
    }
  }


  async function downscaleImage(file: File, maxDim = 2000, quality = 0.85): Promise<{ base64: string; mimeType: string }> {
    // HEIC and other formats the browser can't decode → send original bytes.
    const canDecode = /^image\/(png|jpe?g|webp|gif)$/i.test(file.type);
    if (!canDecode) {
      const base64 = await fileToBase64(file);
      return { base64, mimeType: file.type || "image/jpeg" };
    }
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(String(fr.result ?? ""));
      fr.onerror = () => reject(fr.error);
      fr.readAsDataURL(file);
    });
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error("decode failed"));
      i.src = dataUrl;
    });
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    const w = Math.round(img.width * scale);
    const h = Math.round(img.height * scale);
    const canvas = document.createElement("canvas");
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      const base64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
      return { base64, mimeType: file.type };
    }
    ctx.drawImage(img, 0, 0, w, h);
    const out = canvas.toDataURL("image/jpeg", quality);
    return { base64: out.slice(out.indexOf(",") + 1), mimeType: "image/jpeg" };
  }

  function fileToBase64(file: File) {
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const r = String(reader.result ?? "");
        const idx = r.indexOf(",");
        resolve(idx >= 0 ? r.slice(idx + 1) : r);
      };
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
  }

  async function onImageFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 25 * 1024 * 1024) {
      toast.error("Image is too large (max 25MB).");
      e.target.value = "";
      return;
    }
    const t = toast.loading("Reading statement with AI…");
    try {
      const { base64, mimeType } = await downscaleImage(file);
      const result = await ocrExtract({ data: { imageBase64: base64, mimeType } });
      if (result.error) {
        toast.error(result.error, { id: t });
        return;
      }
      if (!result.rows || result.rows.length === 0) {
        toast.error("No transactions found in this image.", { id: t });
        return;
      }
      const meta: Record<number, { confidence?: number; fields: string[] }> = {};
      result.rows.forEach((r: any, idx: number) => {
        meta[idx] = { confidence: r.confidence, fields: r.uncertainFields ?? [] };
      });
      loadBankRows(result.rows as BankRow[], meta);
      const scores = result.rows
        .map((r: any) => r.confidence)
        .filter((c: any) => typeof c === "number");
      const avg = scores.length ? scores.reduce((a: number, b: number) => a + b, 0) / scores.length : null;
      toast.success(
        `Found ${result.rows.length} transactions${avg !== null ? ` — ${Math.round(avg * 100)}% average confidence` : ""}. Please review the highlighted fields.`,
        { id: t },
      );
    } catch (err) {
      console.error(err);
      toast.error("Could not read the image. Try a clearer photo.", { id: t });
    } finally {
      e.target.value = "";
    }
  }


  const dataRows = useMemo(() => (hasHeader ? rows.slice(1) : rows), [rows, hasHeader]);
  const headers = useMemo(() => (hasHeader && rows[0]) ? rows[0] : (rows[0]?.map((_, i) => `Column ${i + 1}`) ?? []), [rows, hasHeader]);

  const preview: ParsedRow[] = useMemo(() => {
    const catByName = new Map((data?.categories ?? []).map(c => [c.name.toLowerCase(), c]));
    const existingKeys = new Set((data?.existing ?? []).map(e => dupKey(e.occurred_on, e.description, Number(e.amount), e.type)));
    const seen = new Set<string>();
    return dataRows.map((r, rowIndex) => {
      const get = (k: ColKey) => {
        const idx = mapping.indexOf(k);
        return idx >= 0 ? r[idx] ?? "" : "";
      };
      const dateStr = normalizeDate(get("date"));
      const description = (get("description") || "").trim();
      const amtRaw = get("amount");
      let amount = parseAmount(amtRaw);
      let type: "income" | "expense" = defaultType === "auto"
        ? (amount < 0 ? "expense" : "income")
        : defaultType;
      const typeCol = get("type").toLowerCase();
      if (typeCol) {
        if (/income|credit|deposit|in\b/.test(typeCol)) type = "income";
        else if (/expense|debit|withdraw|out\b/.test(typeCol)) type = "expense";
      }
      amount = Math.abs(amount);
      const categoryName = get("category").trim();
      let cat = categoryName ? catByName.get(categoryName.toLowerCase()) : undefined;
      let categoryAuto = false;
      // Auto-assign a sensible default category by user rules (then built-in
      // keywords) when none is provided.
      if (!cat && autoCategorize && description && data) {
        const match = matchCategoryId(description, type, data.rules, data.categories);
        if (match) {
          cat = data.categories.find(c => c.id === match.categoryId);
          if (cat) categoryAuto = true;
        }
      }
      // A manual pick by the user always wins.
      const pick = categoryPicks[rowIndex];
      if (pick !== undefined) {
        const picked = pick ? (data?.categories ?? []).find(c => c.id === pick) : undefined;
        cat = picked;
        categoryAuto = false;
      }
      let error: string | undefined;
      if (!dateStr) error = "Invalid date";
      else if (!description) error = "Missing description";
      else if (!amount || isNaN(amount)) error = "Invalid amount";

      let duplicate: "file" | "existing" | undefined;
      if (!error && dateStr) {
        const key = dupKey(dateStr, description, amount, type);
        if (existingKeys.has(key)) duplicate = "existing";
        else if (seen.has(key)) duplicate = "file";
        seen.add(key);
      }
      return {
        date: dateStr ?? "",
        description,
        amount,
        type,
        category: cat?.id,
        categoryName: cat?.name,
        categoryAuto,
        notes: get("notes") || undefined,
        raw: r,
        error,
        duplicate,
        removed: !!removedRows[rowIndex],
      };
    });
  }, [dataRows, mapping, defaultType, data, autoCategorize, categoryPicks, removedRows]);

  const dupCount = preview.filter(p => !p.error && !p.removed && p.duplicate).length;
  const autoCatCount = preview.filter(p => !p.error && !p.removed && p.categoryAuto).length;
  const uncategorizedCount = preview.filter(p => !p.error && !p.removed && !p.category).length;
  const removedCount = preview.filter(p => p.removed).length;
  const ocrEntries = Object.entries(ocrMeta).filter(([i]) => !removedRows[Number(i)]);
  const ocrCount = ocrEntries.length;
  const ocrScores = ocrEntries
    .map(([, m]) => m.confidence)
    .filter((c): c is number => typeof c === "number");
  const ocrAvg = ocrScores.length ? ocrScores.reduce((a, b) => a + b, 0) / ocrScores.length : null;
  const ocrLowCount = ocrEntries.filter(
    ([, m]) => (typeof m.confidence === "number" && m.confidence < 0.7) || m.fields.length > 0,
  ).length;
  const validRows = preview.filter(p => !p.error && !p.removed && !(skipDuplicates && p.duplicate));
  const visibleRows = preview
    .map((p, i) => ({ p, i }))
    .filter(({ p }) => !p.removed)
    .slice(0, 200);

  async function doImport() {
    if (!user || validRows.length === 0) return;
    if (!accountId) {
      toast.error("Choose a default account before importing.");
      return;
    }
    setImporting(true);
    const payload = validRows.map(p => ({
      user_id: user.id,
      occurred_on: p.date,
      description: p.description,
      amount: p.amount,
      type: p.type,
      account_id: accountId,
      category_id: p.category ?? null,
      notes: p.notes ?? null,
    }));

    // batch in chunks of 500
    let inserted = 0;
    for (let i = 0; i < payload.length; i += 500) {
      const chunk = payload.slice(i, i + 500);
      const { error } = await supabase.from("transactions").insert(chunk);
      if (error) {
        setImporting(false);
        return toast.error(error.message);
      }
      inserted += chunk.length;
    }

    // Create recurring schedules for any rows the user marked as recurring.
    const recurringPayload = preview
      .map((p, idx) => ({ p, idx, freq: recurringMarks[idx] }))
      .filter(({ p, freq }) => !!freq && !p.error && !p.removed && !(skipDuplicates && p.duplicate))
      .map(({ p, freq }) => ({
        user_id: user.id,
        account_id: accountId,
        category_id: p.category ?? null,
        amount: p.amount,
        type: p.type,
        description: p.description,
        notes: p.notes ?? null,
        frequency: freq as Frequency,
        next_occurrence: advance(p.date, freq as Frequency),
        active: true,
      }));
    let recurringCreated = 0;
    if (recurringPayload.length > 0) {
      const { error: recErr } = await supabase.from("recurring_transactions").insert(recurringPayload);
      if (recErr) {
        setImporting(false);
        toast.error(`Imported transactions, but failed to create recurring schedules: ${recErr.message}`);
        qc.invalidateQueries();
        return;
      }
      recurringCreated = recurringPayload.length;
    }

    setImporting(false);
    toast.success(
      recurringCreated > 0
        ? `Imported ${inserted} transactions · ${recurringCreated} recurring schedule${recurringCreated > 1 ? "s" : ""} created`
        : `Imported ${inserted} transactions`
    );
    setRows([]); setMapping([]); resetRowEdits();
    qc.invalidateQueries();
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-serif text-2xl font-semibold sm:text-3xl">Import transactions</h1>
        <p className="text-sm text-muted-foreground">Upload a CSV, PDF, or photo of a bank statement.</p>
      </div>

      <Card>
        <CardHeader><CardTitle className="font-serif">1. Upload statement</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <label className="flex w-full cursor-pointer items-center gap-2 rounded-md border border-dashed border-border bg-muted/40 px-4 py-3 text-sm hover:bg-muted">
              <Upload className="h-4 w-4 shrink-0" />
              <span className="truncate">Choose CSV file…</span>
              <input type="file" accept=".csv,text/csv" className="hidden" onChange={onFile} />
            </label>
            <label className="flex w-full cursor-pointer items-center gap-2 rounded-md border border-dashed border-border bg-muted/40 px-4 py-3 text-sm hover:bg-muted">
              <FileBadge className="h-4 w-4 shrink-0" />
              <span className="truncate">Choose PDF bank statement…</span>
              <input type="file" accept="application/pdf,.pdf" className="hidden" onChange={onPdfFile} />
            </label>
            <label className="flex w-full cursor-pointer items-center gap-2 rounded-md border border-dashed border-border bg-muted/40 px-4 py-3 text-sm hover:bg-muted">
              <Camera className="h-4 w-4 shrink-0" />
              <span className="truncate">Photo or screenshot…</span>
              <input type="file" accept="image/*" className="hidden" onChange={onImageFile} />
            </label>
          </div>
          {rows.length > 0 && (
            <span className="flex items-center gap-2 text-sm text-muted-foreground">
              <FileText className="h-4 w-4" /> {rows.length} rows loaded
            </span>
          )}
          <p className="text-xs text-muted-foreground">
            CSV and PDF import is tuned for Capitec-style statements. Photos and screenshots are read with AI — please review every row before importing, and blur any card numbers first.
          </p>

          {rows.length > 0 && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={hasHeader} onChange={e => setHasHeader(e.target.checked)} />
              First row is a header
            </label>
          )}
        </CardContent>
      </Card>

      {rows.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="font-serif">2. Map columns</CardTitle>
            {autoMapped && (
              <p className="flex items-center gap-1.5 text-sm text-[color:var(--success)]">
                <CheckCircle2 className="h-4 w-4" /> Bank statement detected — columns mapped automatically.
              </p>
            )}
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {headers.map((h, i) => (
                <div key={i} className="space-y-1">
                  <Label className="text-xs text-muted-foreground truncate">{h || `Column ${i + 1}`}</Label>
                  <Select value={mapping[i] ?? "ignore"} onValueChange={v => {
                    const next = [...mapping]; next[i] = v as ColKey; setMapping(next);
                  }}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="ignore">Ignore</SelectItem>
                      <SelectItem value="date">Date</SelectItem>
                      <SelectItem value="description">Description</SelectItem>
                      <SelectItem value="amount">Amount</SelectItem>
                      <SelectItem value="type">Type</SelectItem>
                      <SelectItem value="category">Category</SelectItem>
                      <SelectItem value="notes">Notes</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              ))}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label className="text-xs text-muted-foreground">Default account</Label>
                <Select value={accountId} onValueChange={setAccountId}>
                  <SelectTrigger><SelectValue placeholder="Choose account…" /></SelectTrigger>
                  <SelectContent>
                    {(data?.accounts ?? []).map(a => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs text-muted-foreground">Type detection</Label>
                <Select value={defaultType} onValueChange={v => setDefaultType(v as any)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="auto">Auto (negative = expense)</SelectItem>
                    <SelectItem value="expense">All expenses</SelectItem>
                    <SelectItem value="income">All income</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {rows.length > 0 && (
        <Card>
          <CardHeader className="space-y-3">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <CardTitle className="font-serif">3. Preview & import</CardTitle>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
                <span className="flex items-center gap-1 text-[color:var(--success)]"><CheckCircle2 className="h-4 w-4" />{validRows.length} valid</span>
                {dupCount > 0 && (
                  <span className="flex items-center gap-1 text-accent"><Copy className="h-4 w-4" />{dupCount} duplicate{dupCount > 1 ? "s" : ""}</span>
                )}
                {preview.filter(p => p.error).length > 0 && (
                  <span className="flex items-center gap-1 text-destructive"><AlertCircle className="h-4 w-4" />{preview.filter(p => p.error).length} invalid</span>
                )}
                <Button onClick={doImport} disabled={importing || validRows.length === 0} className="ml-auto sm:ml-0">
                  {importing ? "Importing…" : `Import ${validRows.length}`}
                </Button>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs font-normal text-muted-foreground">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={autoCategorize} onChange={e => setAutoCategorize(e.target.checked)} />
                Auto-categorize by description
                {autoCategorize && autoCatCount > 0 && (
                  <span className="text-[color:var(--success)]">({autoCatCount} matched)</span>
                )}
              </label>
              {dupCount > 0 && (
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={skipDuplicates} onChange={e => setSkipDuplicates(e.target.checked)} />
                  Skip duplicates ({dupCount})
                </label>
              )}
              {uncategorizedCount > 0 && (
                <span>{uncategorizedCount} uncategorized</span>
              )}
              {ocrCount > 0 && (
                <span className="flex items-center gap-1.5">
                  <ScanLine className="h-3.5 w-3.5" />
                  AI scan {ocrAvg !== null ? `${Math.round(ocrAvg * 100)}% avg confidence` : "confidence"}
                  {ocrLowCount > 0 && (
                    <span className="text-accent">· {ocrLowCount} need{ocrLowCount === 1 ? "s" : ""} a check</span>
                  )}
                </span>
              )}
              {removedCount > 0 && (
                <span className="flex items-center gap-2">
                  {removedCount} removed
                  <button type="button" className="underline hover:text-foreground" onClick={() => setRemovedRows({})}>
                    Restore all
                  </button>
                </span>
              )}
            </div>
            {selectedRows.size > 0 && (
              <div className="mt-2 flex flex-wrap items-center gap-2 rounded-md border border-primary/40 bg-primary/10 px-3 py-2 text-sm">
                <span className="font-medium">{selectedRows.size} selected</span>
                <Select value={bulkFreq} onValueChange={v => setBulkFreq(v as Frequency)}>
                  <SelectTrigger className="h-8 w-[120px] px-2 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="daily">Daily</SelectItem>
                    <SelectItem value="weekly">Weekly</SelectItem>
                    <SelectItem value="monthly">Monthly</SelectItem>
                    <SelectItem value="yearly">Yearly</SelectItem>
                  </SelectContent>
                </Select>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setRecurringMarks(prev => {
                      const next = { ...prev };
                      for (const i of selectedRows) {
                        const p = preview[i];
                        if (!p || p.error || p.removed || (skipDuplicates && p.duplicate)) continue;
                        next[i] = bulkFreq;
                      }
                      return next;
                    });
                    toast.success(`Marked ${selectedRows.size} row${selectedRows.size === 1 ? "" : "s"} as ${bulkFreq}`);
                  }}
                >
                  <Repeat className="mr-1.5 h-3.5 w-3.5" /> Mark recurring
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    setRecurringMarks(prev => {
                      const next = { ...prev };
                      for (const i of selectedRows) delete next[i];
                      return next;
                    })
                  }
                >
                  Clear recurring
                </Button>
                <Button
                  size="sm"
                  variant="destructive"
                  onClick={() => {
                    setRemovedRows(prev => {
                      const next = { ...prev };
                      for (const i of selectedRows) next[i] = true;
                      return next;
                    });
                    setRecurringMarks(prev => {
                      const next = { ...prev };
                      for (const i of selectedRows) delete next[i];
                      return next;
                    });
                    setSelectedRows(new Set());
                  }}
                >
                  <Trash2 className="mr-1.5 h-3.5 w-3.5" /> Delete selected
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setSelectedRows(new Set())}>Clear selection</Button>
              </div>
            )}
          </CardHeader>
          <CardContent className="p-0">
            <div className="max-h-96 overflow-auto">
              <table className="w-full text-sm">
                <thead className="sticky top-0 border-b border-border bg-muted/60 text-left text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2">
                      <input
                        type="checkbox"
                        aria-label="Select all rows"
                        checked={visibleRows.length > 0 && visibleRows.every(({ i }) => selectedRows.has(i))}
                        onChange={e =>
                          setSelectedRows(
                            e.target.checked ? new Set(visibleRows.map(({ i }) => i)) : new Set()
                          )
                        }
                      />
                    </th>
                    <th className="px-3 py-2">Date</th>
                    <th className="px-3 py-2">Description</th>
                    <th className="px-3 py-2">Category</th>
                    <th className="px-3 py-2">Type</th>
                    <th className="px-3 py-2 text-right">Amount</th>
                    <th className="px-3 py-2">Recurring</th>
                    {ocrCount > 0 && <th className="px-3 py-2">Confidence</th>}
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2" />
                  </tr>
                </thead>
                <tbody>
                  {visibleRows.map(({ p, i }) => {
                    const disabled = !!p.error || (skipDuplicates && !!p.duplicate);
                    const freq = recurringMarks[i];
                    const typeCategories = (data?.categories ?? []).filter(c => c.kind === p.type);
                    const m = ocrMeta[i];
                    const flagged = (f: string) =>
                      !!m && (m.fields.includes(f) || (typeof m.confidence === "number" && m.confidence < 0.5));
                    const flagCls = "rounded-sm bg-accent/15 ring-1 ring-inset ring-accent/50";
                    return (
                    <tr key={i} className={`border-b border-border last:border-0 ${p.duplicate && skipDuplicates ? "opacity-50" : ""} ${selectedRows.has(i) ? "bg-primary/5" : ""}`}>
                      <td className="px-3 py-2">
                        <input
                          type="checkbox"
                          aria-label="Select row"
                          checked={selectedRows.has(i)}
                          onChange={() =>
                            setSelectedRows(prev => {
                              const next = new Set(prev);
                              if (next.has(i)) next.delete(i); else next.add(i);
                              return next;
                            })
                          }
                        />
                      </td>

                      <td className="px-3 py-2 text-muted-foreground">
                        <span className={flagged("date") ? `px-1 ${flagCls}` : ""} title={flagged("date") ? "Low confidence — please verify the date" : undefined}>
                          {p.date ? formatDate(p.date) : "—"}
                        </span>
                      </td>
                      <td className="px-3 py-2">
                        <span className={flagged("description") ? `px-1 ${flagCls}` : ""} title={flagged("description") ? "Low confidence — please verify the description" : undefined}>
                          {p.description || "—"}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-xs">
                        <div className="flex items-center gap-1.5">
                          <Select
                            value={p.category ?? "__none"}
                            onValueChange={v => setCategoryPicks(prev => ({ ...prev, [i]: v === "__none" ? "" : v }))}
                          >
                            <SelectTrigger className={`h-7 w-[150px] px-2 text-xs ${!p.category ? "border-accent/60" : ""}`}>
                              <SelectValue placeholder="Choose…" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="__none">Uncategorized</SelectItem>
                              {typeCategories.map(c => (
                                <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          {p.categoryAuto && (
                            <span className="rounded-sm bg-muted px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-muted-foreground">Auto</span>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-2 text-muted-foreground capitalize">
                        <span className={flagged("type") ? `px-1 ${flagCls}` : ""} title={flagged("type") ? "Low confidence — please verify income vs expense" : undefined}>
                          {p.type}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        <span className={flagged("amount") ? `px-1 ${flagCls}` : ""} title={flagged("amount") ? "Low confidence — please verify the amount" : undefined}>
                          {isNaN(p.amount) ? "—" : fmt(p.amount)}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-xs">
                        <div className="flex items-center gap-1.5">
                          <input
                            type="checkbox"
                            disabled={disabled}
                            checked={!!freq}
                            onChange={e => {
                              setRecurringMarks(prev => {
                                const next = { ...prev };
                                if (e.target.checked) next[i] = next[i] ?? "monthly";
                                else delete next[i];
                                return next;
                              });
                            }}
                            aria-label="Mark as recurring"
                          />
                          {freq ? (
                            <Select
                              value={freq}
                              onValueChange={v => setRecurringMarks(prev => ({ ...prev, [i]: v as Frequency }))}
                            >
                              <SelectTrigger className="h-7 w-[110px] px-2 text-xs"><SelectValue /></SelectTrigger>
                              <SelectContent>
                                <SelectItem value="daily">Daily</SelectItem>
                                <SelectItem value="weekly">Weekly</SelectItem>
                                <SelectItem value="monthly">Monthly</SelectItem>
                                <SelectItem value="yearly">Yearly</SelectItem>
                              </SelectContent>
                            </Select>
                          ) : (
                            <span className="flex items-center gap-1 text-muted-foreground"><Repeat className="h-3 w-3" />Once</span>
                          )}
                        </div>
                      </td>
                      {ocrCount > 0 && (
                        <td className="px-3 py-2 text-xs">
                          <ConfidenceBadge meta={m} />
                        </td>
                      )}
                      <td className="px-3 py-2 text-xs">
                        {p.error
                          ? <span className="text-destructive">{p.error}</span>
                          : p.duplicate
                            ? <span className="text-accent">Duplicate ({p.duplicate === "existing" ? "already imported" : "in file"})</span>
                            : <span className="text-[color:var(--success)]">Ready</span>}
                      </td>
                      <td className="px-3 py-2 text-right">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-muted-foreground hover:text-destructive"
                          aria-label="Remove row"
                          onClick={() => {
                            setRemovedRows(prev => ({ ...prev, [i]: true }));
                            setRecurringMarks(prev => {
                              const next = { ...prev };
                              delete next[i];
                              return next;
                            });
                          }}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
              {preview.length - removedCount > 200 && (
                <div className="border-t border-border p-3 text-center text-xs text-muted-foreground">
                  Showing first 200 of {preview.length - removedCount} rows.
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
