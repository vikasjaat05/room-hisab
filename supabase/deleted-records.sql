-- Deleted records log for Room Hisab.
--
-- How to apply: Supabase dashboard > SQL Editor > New query > paste this whole
-- file > Run. It is safe to run more than once.
--
-- Every row deleted from public.expenses or public.payments is copied (full old
-- row as jsonb) into public.deleted_records by an AFTER DELETE trigger, so a
-- delete is logged even when it does not come from the app.
--
-- deleted_by comes from the PostgREST request header "x-deleted-by", which the
-- app sends URL-encoded on the delete request. The app has no login, so this
-- name is honor-system: it records who the person on that phone said they are.
-- Deletes without the header (SQL editor, scripts, other clients) are logged as
-- 'unknown (outside app)'.
--
-- The app key (anon) can only read the log. Nobody can insert, edit or wipe it
-- through the API; only the trigger function (SECURITY DEFINER) writes to it.

create table if not exists public.deleted_records (
  id bigserial primary key,
  table_name text not null,
  record_id text,
  record jsonb not null,
  deleted_by text not null default 'unknown (outside app)',
  deleted_at timestamptz not null default now(),
  user_agent text
);

create index if not exists deleted_records_deleted_at_idx
  on public.deleted_records (deleted_at desc, id desc);

-- Percent-decoding for the x-deleted-by header (names may contain spaces or
-- non-ASCII letters, which cannot travel raw in an HTTP header).
create or replace function public.deleted_records_url_decode(input text)
returns text
language plpgsql
immutable
set search_path = pg_catalog, public
as $$
declare
  bytes bytea := ''::bytea;
  i int := 1;
  n int;
  c text;
begin
  if input is null then
    return null;
  end if;
  n := length(input);
  while i <= n loop
    c := substr(input, i, 1);
    if c = '%' and i + 2 <= n and substr(input, i + 1, 2) ~ '^[0-9A-Fa-f]{2}$' then
      bytes := bytes || decode(substr(input, i + 1, 2), 'hex');
      i := i + 3;
    else
      bytes := bytes || convert_to(c, 'UTF8');
      i := i + 1;
    end if;
  end loop;
  return convert_from(bytes, 'UTF8');
exception when others then
  return input;
end;
$$;

-- Only the trigger needs the decoder; keep it off the public RPC API.
revoke all on function public.deleted_records_url_decode(text) from public, anon, authenticated;

create or replace function public.log_deleted_record()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  headers json;
  who text;
  agent text;
begin
  begin
    headers := nullif(current_setting('request.headers', true), '')::json;
  exception when others then
    headers := null;
  end;

  who := nullif(btrim(public.deleted_records_url_decode(headers ->> 'x-deleted-by')), '');
  agent := headers ->> 'user-agent';

  insert into public.deleted_records (table_name, record_id, record, deleted_by, user_agent)
  values (
    tg_table_name,
    (to_jsonb(old) ->> 'id'),
    to_jsonb(old),
    coalesce(left(who, 80), 'unknown (outside app)'),
    left(agent, 500)
  );
  return old;
end;
$$;

revoke all on function public.log_deleted_record() from public, anon, authenticated;

drop trigger if exists expenses_log_delete on public.expenses;
create trigger expenses_log_delete
  after delete on public.expenses
  for each row execute function public.log_deleted_record();

drop trigger if exists payments_log_delete on public.payments;
create trigger payments_log_delete
  after delete on public.payments
  for each row execute function public.log_deleted_record();

-- Read-only for the app key. No insert/update/delete grants and no write
-- policies, so the log cannot be changed or wiped through the API.
alter table public.deleted_records enable row level security;

revoke all on table public.deleted_records from public, anon, authenticated;
revoke all on sequence public.deleted_records_id_seq from public, anon, authenticated;
grant select on table public.deleted_records to anon, authenticated;

drop policy if exists "deleted_records are readable" on public.deleted_records;
create policy "deleted_records are readable"
  on public.deleted_records
  for select
  to anon, authenticated
  using (true);

-- Live updates for the Deleted entries view (optional, skipped if the
-- publication does not exist or already has the table).
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'deleted_records'
     ) then
    alter publication supabase_realtime add table public.deleted_records;
  end if;
end;
$$;

-- Make PostgREST see the new table right away.
notify pgrst, 'reload schema';
