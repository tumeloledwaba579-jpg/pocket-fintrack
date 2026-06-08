import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";

type PriceResult = { symbol: string; price: number | null; currency?: string; error?: string };

const CRYPTO_TICKERS = new Set([
  "BTC", "ETH", "SOL", "ADA", "XRP", "DOGE", "DOT", "LTC", "AVAX", "MATIC", "BNB", "LINK", "TRX", "BCH",
]);

async function fetchYahoo(symbol: string): Promise<PriceResult> {
  // Auto-map bare crypto tickers to Yahoo's USD pair format
  const ySymbol = CRYPTO_TICKERS.has(symbol.toUpperCase()) ? `${symbol.toUpperCase()}-USD` : symbol;
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ySymbol)}?interval=1d&range=1d`;
  try {
    const res = await fetch(url, {
      headers: {
        // Yahoo blocks default fetch UA; mimic a browser.
        "User-Agent": "Mozilla/5.0 (compatible; SmartMoney/1.0)",
        Accept: "application/json",
      },
    });
    if (!res.ok) return { symbol, price: null, error: `HTTP ${res.status}` };
    const json: any = await res.json();
    const result = json?.chart?.result?.[0];
    const price = result?.meta?.regularMarketPrice;
    const currency = result?.meta?.currency;
    if (typeof price !== "number") return { symbol, price: null, error: "No price" };
    return { symbol, price, currency };
  } catch (e: any) {
    return { symbol, price: null, error: e?.message ?? "Fetch failed" };
  }
}

export const refreshHoldingPrices = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ ids: z.array(z.string().uuid()).optional() }).parse(d ?? {}))
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    let query = supabase.from("holdings").select("id, symbol");
    if (data.ids && data.ids.length > 0) query = query.in("id", data.ids);
    const { data: holdings, error } = await query;
    if (error) throw new Error(error.message);
    if (!holdings || holdings.length === 0) return { updated: 0, results: [] as PriceResult[] };

    const results = await Promise.all(
      holdings.map(async (h) => {
        let r = await fetchYahoo(h.symbol);
        // JSE-listed tickers need a .JO suffix on Yahoo
        if (r.price == null && !h.symbol.includes(".") && !CRYPTO_TICKERS.has(h.symbol.toUpperCase())) {
          const jo = await fetchYahoo(`${h.symbol.toUpperCase()}.JO`);
          if (jo.price != null) r = { ...jo, symbol: h.symbol };
        }
        return r;
      })
    );

    let updated = 0;
    await Promise.all(
      results.map(async (r, i) => {
        if (r.price == null) return;
        const { error: upErr } = await supabase
          .from("holdings")
          .update({ current_price: r.price, updated_at: new Date().toISOString() })
          .eq("id", holdings[i].id);
        if (!upErr) updated += 1;
      })
    );

    return { updated, results };
  });
