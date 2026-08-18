import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export type OcrRow = {
  date: string;
  description: string;
  amount: number;
  type: "income" | "expense";
  balance: number;
};

const InputSchema = z.object({
  imageBase64: z.string().min(100).max(12_000_000), // ~9MB base64
  mimeType: z.string().regex(/^image\/(png|jpe?g|webp|gif|heic|heif)$/i),
});

const SYSTEM_PROMPT = `You extract transactions from a photo or screenshot of a bank statement.
Return only real posted transactions visible in the image. Skip headers, totals, available balance, and pending items.
Dates must be ISO format YYYY-MM-DD. If the year is not visible, infer from context or use the current year.
Amount must always be POSITIVE. Use "type" to indicate direction:
- "expense" for money out / debits / withdrawals / negative amounts
- "income" for money in / credits / deposits / positive amounts
Balance is the running balance after the transaction; use 0 if not visible.
Description should be a clean human-readable merchant/payee name, without card numbers or reference codes.`;

// Tried in order; a 404 (model not available for this key) falls through to the next.
const GEMINI_MODELS = ["gemini-3.5-flash", "gemini-2.5-flash", "gemini-flash-latest"];

export const extractTransactionsFromImage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => InputSchema.parse(input))
  .handler(async ({ data }) => {
    const apiKey = process.env["GEMINI_API_KEY"];
    if (!apiKey) {
      return { rows: [] as OcrRow[], error: "AI service is not configured." };
    }

    try {
      // Native Gemini REST endpoint (not the OpenAI-compat layer) — required for
      // "AQ." auth keys, which the OpenAI-compat layer rejects with
      // "Multiple authentication credentials received".
      // Key goes in the x-goog-api-key header, not as a Bearer token.
      const body = JSON.stringify({
        system_instruction: { parts: [{ text: SYSTEM_PROMPT }] },
        contents: [
          {
            role: "user",
            parts: [
              { text: "Extract every visible transaction from this bank statement image." },
              { inline_data: { mime_type: data.mimeType, data: data.imageBase64 } },
            ],
          },
        ],
        tools: [
          {
            functionDeclarations: [
              {
                name: "return_transactions",
                description: "Return the list of transactions extracted from the bank statement image.",
                parameters: {
                  type: "OBJECT",
                  properties: {
                    transactions: {
                      type: "ARRAY",
                      items: {
                        type: "OBJECT",
                        properties: {
                          date: { type: "STRING", description: "ISO date YYYY-MM-DD" },
                          description: { type: "STRING" },
                          amount: { type: "NUMBER", description: "Always positive" },
                          type: { type: "STRING", enum: ["income", "expense"] },
                          balance: { type: "NUMBER", description: "Running balance after the transaction, or 0 if unknown" },
                        },
                        required: ["date", "description", "amount", "type", "balance"],
                      },
                    },
                  },
                  required: ["transactions"],
                },
              },
            ],
          },
        ],
        tool_config: {
          function_calling_config: { mode: "ANY", allowed_function_names: ["return_transactions"] },
        },
      });

      let res: Response | null = null;
      for (const model of GEMINI_MODELS) {
        res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
          {
            method: "POST",
            headers: {
              "x-goog-api-key": apiKey,
              "Content-Type": "application/json",
            },
            body,
          }
        );
        if (res.status !== 404) break;
      }

      if (!res || !res.ok) {
        const status = res?.status ?? 0;
        if (status === 429) return { rows: [], error: "Too many requests. Please wait a moment and try again." };
        if (status === 401 || status === 403)
          return {
            rows: [],
            error:
              "Gemini rejected the API key. AI Studio 'AQ.' keys are short-lived — create a fresh key and save it as GEMINI_API_KEY.",
          };
        const t = res ? await res.text() : "";
        console.error("Gemini API error", status, t);
        return { rows: [], error: `AI service error (${status}).` };
      }


      const json = await res.json();
      const call = json?.candidates?.[0]?.content?.parts?.find((p: any) => p.functionCall)?.functionCall;
      const args = call?.args;
      if (!args) return { rows: [], error: "Could not read transactions from the image." };

      const raw = Array.isArray(args.transactions) ? args.transactions : [];

      const rows: OcrRow[] = raw
        .map((r: any) => ({
          date: String(r.date ?? "").slice(0, 10),
          description: String(r.description ?? "").trim(),
          amount: Math.abs(Number(r.amount) || 0),
          type: r.type === "income" ? "income" : "expense",
          balance: Number(r.balance) || 0,
        }))
        .filter((r: OcrRow) => r.date && r.description && r.amount > 0);

      return { rows, error: null };
    } catch (err) {
      console.error("OCR extract failed", err);
      return { rows: [] as OcrRow[], error: "Failed to read the image. Try a clearer photo or screenshot." };
    }
  });
