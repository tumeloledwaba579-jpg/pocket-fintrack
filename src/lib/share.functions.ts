import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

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
    const { data: list, error: listErr } = await supabaseAdmin.auth.admin.listUsers({
      page: 1,
      perPage: 200,
    });
    if (listErr) throw new Error(listErr.message);
    const recipient = list.users.find(
      (u) => u.email?.toLowerCase() === data.email.toLowerCase(),
    );
    if (!recipient) throw new Error("No user with that email. Ask them to sign up first.");
    if (recipient.id === userId) throw new Error("You already own this account.");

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
      const { data: list } = await supabaseAdmin.auth.admin.listUsers({ page: 1, perPage: 200 });
      const byId = new Map(list.users.map((u) => [u.id, u.email ?? ""]));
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
