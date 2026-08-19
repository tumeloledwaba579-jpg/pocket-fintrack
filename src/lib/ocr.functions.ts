import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export type OcrRow = {
  date: string;
  description: string;
  amount: number;
  type: "income" | "expense";
  balance: number;
  /** Model self-reported confidence for this row, 0-1. */
  confidence?: number;
  /** Fields the model was unsure about, e.g. ["date","amount"]. */
  uncertainFields?: string[];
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
Description should be a clean human-readable merchant/payee name, without card numbers or reference codes.
For every transaction also report how confident you are:
- "confidence": a number between 0 and 1 for the whole row (1 = the text was perfectly legible, below 0.7 = blurry, cropped, guessed or inferred).
- "uncertain_fields": the list of fields you were not sure about ("date", "description", "amount", "type", "balance"). Empty array when everything was clearly legible.
Never inflate confidence — an honest low score helps the user verify.
Always answer by calling the return_transactions tool.`;

// Tried in order; a 404/400 (model unavailable for this key) falls through to the next.
const MISTRAL_MODELS = ["pixtral-large-latest", "mistral-medium-latest", "pixtral-12b-2409"];

const TOOL = {
  type: "function",
  function: {
    name: "return_transactions",
    description: "Return the list of transactions extracted from the bank statement image.",
    parameters: {
      type: "object",
      properties: {
        transactions: {
          type: "array",
          items: {
            type: "object",
            properties: {
              date: { type: "string", description: "ISO date YYYY-MM-DD" },
              description: { type: "string" },
              amount: { type: "number", description: "Always positive" },
              type: { type: "string", enum: ["income", "expense"] },
              balance: {
                type: "number",
                description: "Running balance after the transaction, or 0 if unknown",
              },
              confidence: {
                type: "number",
                description: "How confident you are in this row, between 0 and 1",
              },
              uncertain_fields: {
                type: "array",
                description: "Fields you were unsure about",
                items: {
                  type: "string",
                  enum: ["date", "description", "amount", "type", "balance"],
                },
              },
            },
            required: ["date", "description", "amount", "type", "balance", "confidence", "uncertain_fields"],
          },
        },
      },
      required: ["transactions"],
    },
  },
} as const;

export const extractTransactionsFromImage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => InputSchema.parse(input))
  .handler(async ({ data }) => {
    const apiKey = process.env["MISTRAL_API_KEY"];
    if (!apiKey) {
      return { rows: [] as OcrRow[], error: "AI service is not configured." };
    }

    try {
      const dataUrl = `data:${data.mimeType};base64,${data.imageBase64}`;

      let res: Response | null = null;
      for (const model of MISTRAL_MODELS) {
        res = await fetch("https://api.mistral.ai/v1/chat/completions", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({
            model,
            messages: [
              { role: "system", content: SYSTEM_PROMPT },
              {
                role: "user",
                content: [
                  {
                    type: "text",
                    text: "Extract every visible transaction from this bank statement image.",
                  },
                  { type: "image_url", image_url: dataUrl },
                ],
              },
            ],
            tools: [TOOL],
            tool_choice: "any",
          }),
        });
        if (res.status !== 404 && res.status !== 400) break;
      }

      if (!res || !res.ok) {
        const status = res?.status ?? 0;
        if (status === 429)
          return { rows: [], error: "Too many requests. Please wait a moment and try again." };
        if (status === 401 || status === 403)
          return {
            rows: [],
            error:
              "Mistral rejected the API key. Create a key at console.mistral.ai and save it as MISTRAL_API_KEY.",
          };
        const t = res ? await res.text() : "";
        console.error("Mistral API error", status, t);
        return { rows: [], error: `AI service error (${status}).` };
      }

      const json = await res.json();
      const call = json?.choices?.[0]?.message?.tool_calls?.[0];
      let args: any = null;
      if (call?.function?.arguments) {
        args =
          typeof call.function.arguments === "string"
            ? JSON.parse(call.function.arguments)
            : call.function.arguments;
      }
      if (!args) return { rows: [], error: "Could not read transactions from the image." };

      const raw = Array.isArray(args.transactions) ? args.transactions : [];

      const rows: OcrRow[] = raw
        .map((r: any) => ({
          date: String(r.date ?? "").slice(0, 10),
          description: String(r.description ?? "").trim(),
          amount: Math.abs(Number(r.amount) || 0),
          type: r.type === "income" ? "income" : "expense",
          balance: Number(r.balance) || 0,
          confidence:
            typeof r.confidence === "number" && isFinite(r.confidence)
              ? Math.max(0, Math.min(1, r.confidence))
              : undefined,
          uncertainFields: Array.isArray(r.uncertain_fields)
            ? r.uncertain_fields
                .map((f: any) => String(f))
                .filter((f: string) =>
                  ["date", "description", "amount", "type", "balance"].includes(f),
                )
            : [],
        }))
        .filter((r: OcrRow) => r.date && r.description && r.amount > 0);

      return { rows, error: null };
    } catch (err) {
      console.error("OCR extract failed", err);
      return {
        rows: [] as OcrRow[],
        error: "Failed to read the image. Try a clearer photo or screenshot.",
      };
    }
  });
