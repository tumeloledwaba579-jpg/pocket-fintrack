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

const MISTRAL_MODEL = "mistral-small-latest";

export const extractTransactionsFromImage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input) => InputSchema.parse(input))
  .handler(async ({ data }) => {
    const apiKey = process.env["MISTRAL_API_KEY"];
    if (!apiKey) {
      return { rows: [] as OcrRow[], error: "AI service is not configured." };
    }

    // Mistral's image_url content part is a plain string (data URL or http URL),
    // not nested in an { url: ... } object like OpenAI's format.
    const dataUrl = `data:${data.mimeType};base64,${data.imageBase64}`;

    try {
      const res = await fetch("https://api.mistral.ai/v1/chat/completions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: MISTRAL_MODEL,
          messages: [
            { role: "system", content: SYSTEM_PROMPT },
            {
              role: "user",
              content: [
                { type: "text", text: "Extract every visible transaction from this bank statement image." },
                { type: "image_url", image_url: dataUrl },
              ],
            },
          ],
          tools: [
            {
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
                          balance: { type: "number", description: "Running balance after the transaction, or 0 if unknown" },
                        },
                        required: ["date", "description", "amount", "type", "balance"],
                      },
                    },
                  },
                  required: ["transactions"],
                },
              },
            },
          ],
          tool_choice: "any",
        }),
      });

      if (!res.ok) {
        if (res.status === 429) return { rows: [], error: "Too many requests. Please wait a moment and try again." };
        if (res.status === 401 || res.status === 403)
          return { rows: [], error: "AI service key is invalid or lacks access. Check MISTRAL_API_KEY." };
        const t = await res.text();
        console.error("Mistral API error", res.status, t);
        return { rows: [], error: `AI service error (${res.status}).` };
      }

      const json = await res.json();
      const call = json?.choices?.[0]?.message?.tool_calls?.[0];
      const argsStr = call?.function?.arguments;
      if (!argsStr) {
        console.error("Mistral returned no tool call. Full response:", JSON.stringify(json, null, 2));
        return { rows: [], error: "Could not read transactions from the image." };
      }

      const parsed = JSON.parse(argsStr);
      const raw = Array.isArray(parsed?.transactions) ? parsed.transactions : [];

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
