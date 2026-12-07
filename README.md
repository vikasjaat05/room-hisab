# Room Hisab

A responsive shared-room expense app built with React, Vite and Supabase. It uses the room’s existing `expenses` and `payments` tables and preserves existing transaction data.

## Run locally

```sh
npm install
cp .env.example .env.local
# Set your existing Supabase project URL and public anon key in .env.local.
npm run dev
```

For an already configured checkout, keep the existing `.env.local`.

## What works

- Home with a selectable member balance, paid/share amounts, recent activity and room totals.
- Four main screens: Home, Entries, Hisab and Room. Stay & split lives inside Room.
- Per-member monthly statements, remembered member selection, shortcuts to older records and optional expanded monthly reports.
- Add, edit and delete expenses and direct payments. Delete always asks **Yes, delete / No, cancel**.
- Member creation with duplicate-name checks and joining month. Archive after the selected month or restore later; historical records remain included.
- Equal splits or stay-day splits, including absent roommates and live share previews.
- Amount calculations in paise with deterministic remainder allocation so shares reconcile exactly.
- Settlement suggestions and payment recording in the selected month.
- Month closing only after all balances clear. Closed months lock entries and stay settings until reopened.
- Transaction search, member/category/type filters, pagination, monthly CSV export and a WhatsApp hisab draft.
- Cloud persistence, realtime subscriptions, foreground refresh and same-browser tab updates.
- A local read cache and clear connection/error messages. Writes require a successful cloud response; failed forms retain their input.
- Responsive navigation, keyboard-accessible confirmation dialogs and production PWA shell caching.

## Storage compatibility

Member settings use a reserved system record in the existing `payments` table: ID `900000000001`, `paid_by: __SYSTEM__`, `paid_to: __MEMBERS__`. Monthly configs retain the original deterministic IDs and `__CONFIG__YYYY-MM` convention. System rows are excluded from expenses, payments and financial totals. Existing tables must allow the original app’s zero-amount system config records.

This is the existing shared-room workspace, not a separate account or multiple-room authentication system. Supabase access policies remain managed in the connected project. The browser uses only the public anon key; never use a service role key as a Vite environment variable.

## Deleted entries log

Run [`supabase/deleted-records.sql`](supabase/deleted-records.sql) once in the Supabase SQL Editor (safe to re-run). It adds a `deleted_records` table and an `AFTER DELETE` trigger on `expenses` and `payments` that copies every deleted row, including deletes made outside the app.

The delete dialog asks **Who is deleting?** and sends that name in the `x-deleted-by` header. The app has no login, so the name is what the person on that device chose; deletes from the SQL editor or other clients are logged as `unknown (outside app)`. **Room › Deleted** lists the log with live updates. The anon key can only read the table, so the log cannot be edited or cleared from the app. Until the SQL is run, deletes still work but are not logged, and the Deleted tab shows setup instructions.

## Verify

```sh
npm run lint
npm run build
npm run test:unit
npx playwright install chromium # first-time test setup
npm test
```

Browser tests use an isolated simulated Supabase API and do not modify the real room’s records. They cover CRUD, Yes/No deletion, failed saves, member history, archive/restore, splits, settlements, month locks, exports, mobile navigation and tab synchronization. Calculation tests cover decimal rounding, one-paisa debts, stay-day validation and varied group sizes.

## Production

```sh
npm run build
npm run preview
```

Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in the deployment environment before building. The service worker is registered only for production builds. The installed app can reopen cached screens offline after a successful visit; cloud writes require connectivity.
