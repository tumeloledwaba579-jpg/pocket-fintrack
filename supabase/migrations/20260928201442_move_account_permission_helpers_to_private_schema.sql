-- can_access_account/can_edit_account were flagged by Supabase's linter
-- as directly callable via /rest/v1/rpc/... by any authenticated user.
-- Moving them out of the 'public' schema removes that HTTP-callable
-- surface. This does NOT break any existing RLS policy that uses them:
-- Postgres policies reference functions by internal OID, not by
-- schema-qualified name, and their EXECUTE grant to 'authenticated'
-- (needed for RLS evaluation to work at all) is unaffected by which
-- schema they live in. See docs/SECURITY-AUDIT.md.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

alter function public.can_access_account(uuid) set schema private;
alter function public.can_edit_account(uuid) set schema private;
