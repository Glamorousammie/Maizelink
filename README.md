# MaizeLink Phase 2

MaizeLink is a mobile-first pilot PWA hosted on Vercel with Supabase Auth and Postgres. Buyers can browse publicly; email sign-in is required to reveal contact details, publish listings, report content, or manage an account.

## Configure Supabase

1. In Supabase, open **SQL Editor** and run [`supabase/migrations/20261202110000_phase_two.sql`](./supabase/migrations/20261202110000_phase_two.sql).
2. In **Authentication → URL Configuration**, set the Site URL to `https://maizelink.vercel.app` and add it to the allowed redirect URLs.
3. Ensure email sign-in/magic links are enabled. Configure a production SMTP provider before inviting pilot users.
4. In Supabase **Project Settings → API**, copy the Project URL and the publishable key (or legacy `anon` key).

## Configure Vercel

In the Vercel project connected to the MaizeLink GitHub repository, add these environment variables for Production (and Preview if used):

| Variable | Value |
|---|---|
| `SUPABASE_URL` | Supabase Project URL |
| `SUPABASE_ANON_KEY` | Supabase publishable key or legacy `anon` key |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase service-role/secret key |

The public API configuration endpoint exposes only the publishable/anon key. The service-role key is used only by Vercel server functions and must never be added to client code or committed to Git. Redeploy after setting or changing environment variables.

Vercel automatically serves the static PWA and the functions in [`api/`](./api). For local development, use Vercel's local development server so `/api/*` functions run; a plain static file server cannot provide these API routes.

## Grant the first moderator

1. Sign in to MaizeLink once using the email that should moderate reports.
2. In Supabase **SQL Editor**, run the following after replacing the email:

```sql
update public.profiles
set is_moderator = true
where id = (
  select id from auth.users where email = 'moderator@example.com'
);
```

Moderator privileges cannot be enabled from the public profile form. The database enforces report and listing authorization with row-level security; moderation decisions are made through an audited database function.

## Pilot checks

- Sign in with an email magic link and save a profile.
- Publish, edit, remove, and complete a listing.
- Browse and filter listings while signed out; confirm search is rate-limited per client IP.
- Sign in as a buyer and reveal contact; confirm direct profile reads do not return contact values.
- Submit a listing/profile report, then review and decide it as a moderator.
- Verify dashboard metrics and audit history.
- Test account deletion; it deletes the Supabase Auth account and cascades its profile/listings. Report and audit records are retained for safety, with free-text details redacted.

This is not launch-ready until the SQL migration, Vercel environment variables, Supabase redirect URLs, SMTP delivery, moderator assignment, and restore/rollback checks are completed. Do not use the service-role key outside Vercel's server-only environment variables.
