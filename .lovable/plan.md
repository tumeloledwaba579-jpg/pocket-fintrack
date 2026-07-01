
## Goal
Make Google and Apple the primary sign-in methods on the auth page so sign-ups keep working when email-confirmation credits run out.

## Changes

1. **Enable providers in Lovable Cloud**
   - Configure Google and Apple as social auth providers (managed credentials — no setup needed on your side).
   - Keep email/password enabled as a fallback (so existing accounts still work), but demote it visually.

2. **Update the auth page (`src/routes/auth.tsx`)**
   - Add two prominent buttons at the top: **Continue with Google** and **Continue with Apple**.
   - Use the Lovable-managed OAuth helper:
     ```ts
     import { lovable } from "@/integrations/lovable";
     await lovable.auth.signInWithOAuth("google", { redirect_uri: window.location.origin });
     await lovable.auth.signInWithOAuth("apple",  { redirect_uri: window.location.origin });
     ```
   - Add a subtle "or continue with email" divider below, keeping the existing email/password form collapsed or secondary.
   - Match the premium dark styling already used on the landing page (Playfair headline, glass buttons, provider logos).

3. **Post-sign-in redirect**
   - Redirect to `/dashboard` after `onAuthStateChange` reports a session (already wired in `__root.tsx`).
   - Because `handle_new_user` already seeds categories + a default account, no additional profile setup is needed for OAuth users.

## Out of scope
- Custom Apple Developer credentials (managed default is fine).
- Removing email sign-in entirely — kept as a backup.
- Phone/SMS sign-in (skipped since it consumes credits, per your earlier concern).
