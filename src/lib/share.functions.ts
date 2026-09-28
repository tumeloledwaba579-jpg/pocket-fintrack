import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

// The Supabase admin API has no "get user by email", so we page through users.
// (Previously this only looked at the first 200 users, so sharing silently
// stopped working for everyone past user #200.)
// If the user base ever gets large, replace this with an indexed SQL lookup
// exposed only to the service role.
async function findUserByEmail(email: string) {
  const target = email.toLowerCase();
  const perPage = 1000;
  for (let page = 1; page <= 50; page++) {
    const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage });
    if (error) throw new Error(error.message);
    const hit = data.users.find((u) => u.email?.toLowerCase() === target);
    if (hit) return hit;
    if (data.users.length < perPage) return null;
  }
  return null;
}

export const shareAccountByEmail = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z.object({
      account_id: z.string().uuid(),
      email: z.string().email().max(255),
      permission: z.enum(["view", "edit"]).default("view"),
    }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;

    // verify the current user owns this account
    const { data: acc, error: accErr } = await supabase
      .from("accounts")
      .select("id,user_id")
      .eq("id", data.account_id)
      .maybeSingle();
    if (accErr) throw new Error(accErr.message);
    if (!acc || acc.user_id !== userId) throw new Error("You don't own this account.");

    // find the recipient via admin lookup
    const recipient = await findUserByEmail(data.email);
    if (!recipient) throw new Error("No user with that email. Ask them to sign up first.");
    if (recipient.id === userId) throw new Error("You already own this account.");
    // Never share with an unconfirmed sign-up: anyone can register an email address
    // they don't own, and would otherwise receive access meant for the real owner.
    if (!recipient.email_confirmed_at) {
      throw new Error("That person hasn't confirmed their email yet. Ask them to confirm it, then try again.");
    }

    const { error: insertErr } = await supabaseAdmin.from("account_shares").upsert(
      {
        account_id: data.account_id,
        owner_id: userId,
        shared_with_user_id: recipient.id,
        permission: data.permission,
      },
      { onConflict: "account_id,shared_with_user_id" },
    );
    if (insertErr) throw new Error(insertErr.message);

    return { ok: true, email: recipient.email };
  });

export const listAccountShares = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ account_id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;

    const { data: shares, error } = await supabase
      .from("account_shares")
      .select("id, shared_with_user_id, permission, created_at")
      .eq("account_id", data.account_id)
      .eq("owner_id", userId);
    if (error) throw new Error(error.message);

    // enrich with emails via admin
    const result: Array<{ id: string; email: string; permission: "view" | "edit" }> = [];
    if (shares && shares.length > 0) {
      // Look up only the users this account is shared with (a handful), rather than
      // listing every user (which was capped at 200 and showed "(unknown)" beyond that).
      const lookups = await Promise.all(
        shares.map(async (s) => {
          const { data: u } = await supabaseAdmin.auth.admin.getUserById(s.shared_with_user_id);
          return [s.shared_with_user_id, u?.user?.email ?? ""] as const;
        }),
      );
      const byId = new Map<string, string>(lookups);
      for (const s of shares) {
        result.push({
          id: s.id,
          email: byId.get(s.shared_with_user_id) ?? "(unknown)",
          permission: s.permission as "view" | "edit",
        });
      }
    }
    return result;
  });

export const revokeShare = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ share_id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { error } = await supabase
      .from("account_shares")
      .delete()
      .eq("id", data.share_id)
      .eq("owner_id", userId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });
