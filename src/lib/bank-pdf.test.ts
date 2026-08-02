import { describe, it, expect } from "vitest";
import { parseFnbLines, parseFnbCsvText, looksLikeFnbCsv, detectBank, type Item } from "./bank-pdf";

// Helper: build a positioned PDF "line" from [x, text] pairs.
function line(y: number, tokens: [number, string][]): Item[] {
  return tokens.map(([x, str]) => ({ x, y, str }));
}

// Column x positions used by the fixtures below.
const X_DATE = 40;
const X_DESC = 90;
const X_AMT = 380;
const X_BAL = 460;
const X_ACCR = 540;

const header = line(800, [
  [X_DATE, "Date"],
  [X_DESC, "Description"],
  [X_AMT, "Amount"],
  [X_BAL, "Balance"],
  [X_ACCR, "Accrued Bank Charges"],
]);

const periodLine = line(820, [[40, "Statement Period : 31 March 2025 to 30 April 2025"]]);

describe("detectBank", () => {
  it("recognises FNB", () => {
    expect(detectBank("First National Bank\nGold Business Account")).toBe("fnb");
    expect(detectBank("Date Description Amount Balance Accrued Bank Charges")).toBe("fnb");
  });
  it("recognises Capitec", () => {
    expect(detectBank("Capitec Bank\nPosting Date Money In Money Out")).toBe("capitec");
  });
  it("returns unknown otherwise", () => {
    expect(detectBank("Hello world")).toBe("unknown");
  });
});

describe("parseFnbLines", () => {
  it("parses a Cr row as income and a plain row as an expense", () => {
    const rows = parseFnbLines([
      periodLine,
      header,
      line(700, [
        [X_DATE, "01 Apr"],
        [X_DESC, "FNB App Payment To Tutor-Wages"],
        [X_AMT, "990.00Cr"],
        [X_BAL, "5,990.00Cr"],
      ]),
      line(680, [
        [X_DATE, "15 Apr"],
        [X_DESC, "POS Purchase Woolworths"],
        [X_AMT, "1,594.00"],
        [X_BAL, "4,396.00Cr"],
      ]),
    ]);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toEqual({
      date: "2025-04-01",
      description: "FNB App Payment To Tutor-Wages",
      amount: 990,
      type: "income",
      balance: 5990,
    });
    expect(rows[1]).toMatchObject({ date: "2025-04-15", amount: 1594, type: "expense" });
  });

  it("ignores the accrued bank charges column", () => {
    const rows = parseFnbLines([
      periodLine,
      header,
      line(700, [
        [X_DATE, "23 Apr"],
        [X_DESC, "#Monthly Account Fee"],
        [X_AMT, "99.00"],
        [X_BAL, "4,297.00Cr"],
        [X_ACCR, "3.68"],
      ]),
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0].amount).toBe(99);
    expect(rows[0].type).toBe("expense");
  });

  it("handles split date tokens and a detached Cr marker", () => {
    const rows = parseFnbLines([
      periodLine,
      header,
      line(700, [
        [X_DATE, "02"],
        [X_DATE + 14, "Apr"],
        [X_DESC, "Magtape Credit Capitec"],
        [X_AMT, "2,500.00"],
        [X_AMT + 40, "Cr"],
        [X_BAL, "8,490.00Cr"],
      ]),
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ date: "2025-04-02", amount: 2500, type: "income" });
  });

  it("uses the right year when the period spans a year boundary", () => {
    const rows = parseFnbLines([
      line(820, [[40, "Statement Period : 20 December 2024 to 19 January 2025"]]),
      header,
      line(700, [
        [X_DATE, "28 Dec"],
        [X_DESC, "POS Purchase Checkers"],
        [X_AMT, "310.50"],
        [X_BAL, "1,200.00Cr"],
      ]),
      line(690, [
        [X_DATE, "05 Jan"],
        [X_DESC, "Salary"],
        [X_AMT, "9,000.00Cr"],
        [X_BAL, "10,200.00Cr"],
      ]),
    ]);
    expect(rows.map((r) => r.date)).toEqual(["2024-12-28", "2025-01-05"]);
  });

  it("skips opening and closing balance lines", () => {
    const rows = parseFnbLines([
      periodLine,
      header,
      line(710, [
        [X_DATE, "31 Mar"],
        [X_DESC, "Opening Balance"],
        [X_BAL, "5,000.00Cr"],
      ]),
      line(700, [
        [X_DATE, "01 Apr"],
        [X_DESC, "POS Purchase Checkers"],
        [X_AMT, "120.00"],
        [X_BAL, "4,880.00Cr"],
      ]),
      line(660, [
        [X_DATE, "30 Apr"],
        [X_DESC, "Closing Balance"],
        [X_BAL, "4,880.00Cr"],
      ]),
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0].description).toBe("POS Purchase Checkers");
  });
});

describe("FNB CSV", () => {
  const csv = [
    "First National Bank,,,,",
    "Statement Period,31 March 2025 to 30 April 2025,,,",
    "Date,Description,Amount,Balance,Accrued Bank Charges",
    "01 Apr 2025,FNB App Payment To Tutor-Wages,990.00Cr,5990.00Cr,",
    "15 Apr 2025,POS Purchase Woolworths,1594.00,4396.00Cr,3.68",
    "30 Apr 2025,Closing Balance,,4396.00Cr,",
  ].join("\n");

  it("is detected", () => {
    expect(looksLikeFnbCsv(csv)).toBe(true);
  });

  it("parses rows with Cr markers and ignores the closing balance", () => {
    const rows = parseFnbCsvText(csv);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ date: "2025-04-01", amount: 990, type: "income" });
    expect(rows[1]).toMatchObject({ date: "2025-04-15", amount: 1594, type: "expense", balance: 4396 });
  });

  it("supports signed amounts without markers", () => {
    const signed = [
      "FNB Cheque Account,,,",
      "Date,Description,Amount,Balance",
      "2025/04/03,Airtime,-49.00,1000.00",
      "2025/04/04,Refund,120.00,1120.00",
    ].join("\n");
    const rows = parseFnbCsvText(signed);
    expect(rows.map((r) => r.type)).toEqual(["expense", "income"]);
    expect(rows[0].amount).toBe(49);
  });
});
