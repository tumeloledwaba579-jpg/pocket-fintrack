# FNB statement support for the importer

Today the statement parser in `src/lib/bank-pdf.ts` only understands Capitec-style rows: two `dd/mm/yyyy` date columns at the start of the line and a signed amount. An FNB statement uses a different layout, so it currently imports zero transactions.

## FNB layout differences

| | Capitec | FNB |
|---|---|---|
| Date | `01/04/2025 01/04/2025` (two columns) | `01 Apr` (day + short month, year only in the statement header) |
| Amount sign | `-63.99` for debits | `1,594.00` for debits, `990.00Cr` for credits |
| Balance | signed | `12,340.55Cr` / `120.00Dr` |
| Extra column | none | "Accrued Bank Charges" (e.g. `3.68`) printed per row |

## What gets built

**1. Bank detection (`src/lib/bank-pdf.ts`)**
Add a `detectBank()` step that reads the first page's text and returns `"fnb" | "capitec" | "unknown"` based on markers such as "First National Bank" / "FNB" / "Accrued Bank Charges" vs the Capitec header. `parseBankStatementPdf` dispatches to the right row parser; the existing Capitec path is untouched.

**2. FNB row parser**
Reuses the existing coordinate-aware line extraction (`extractLines`), then per line:
- Read the statement year from the header ("Statement Period" / "30 April 2025") and roll it back correctly when the period spans a year boundary (Dec → Jan).
- Match a leading `dd MMM` date token and convert to ISO.
- Take the money tokens on the line by x-position: the **balance** is the right-most, the **amount** the one before it. A trailing `Cr` marks income; anything else is an expense.
- Ignore the accrued-bank-charges column (its own x-band, and it is already included in the monthly fee) — per your choice, fee rows themselves still import as normal expenses.
- Skip header, "Opening Balance", "Closing Balance", subtotal and page-footer lines.
- Join the remaining text tokens left of the amount column as the description, stripping FNB noise suffixes.

**3. FNB CSV**
Add `looksLikeFnbCsv()` + `parseFnbCsvText()` alongside the Capitec pair so FNB CSV/Excel-style exports auto-map too, using the same `Cr`/`Dr` rules.

**4. Import page (`src/routes/_authenticated/import.tsx`)**
Minimal change: the success toast names the detected bank (`Detected FNB statement — 63 transactions`), and the failure message suggests the file may be from an unsupported bank. Everything downstream — account selection, category auto-suggest, recurring checkboxes — already works off `BankRow[]` and needs no change.

**5. Tests (`src/lib/bank-pdf.test.ts`)**
Unit tests over representative FNB text lines covering: `Cr` credit, plain debit, a row with an accrued charge, the `dd MMM` year rollover, and that opening/closing balance lines are skipped. Plus a regression test that Capitec parsing is unchanged.

## Notes

- No database or schema changes.
- Balances are read but, as today, only used for the amount sanity check on wrapped rows.
- Scanned/image-only FNB PDFs still won't parse here — those go through the existing OCR path on the Import page.
