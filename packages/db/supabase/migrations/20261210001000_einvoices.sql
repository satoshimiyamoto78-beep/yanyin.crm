-- E-invoices (Vietnam: Decree 123/2020, cash-register invoices from 2025).
-- Every paid order gets a queue row; a provider adapter (MISA, Viettel, VNPT,
-- BKAV...) picks rows up and writes back the provider's reference. No provider
-- is chosen yet, so rows wait in 'queued' and nothing leaves the database.

create table public.einvoices (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  location_id uuid not null references public.locations (id) on delete cascade,
  order_id uuid not null references public.orders (id) on delete restrict,
  -- 'pos': cash-register invoice for a guest with no company; 'vat': a company asked for one.
  kind text not null default 'pos' check (kind in ('pos', 'vat')),
  status text not null default 'queued' check (status in ('draft', 'queued', 'sending', 'issued', 'failed', 'cancelled')),
  buyer jsonb,
  provider text,
  provider_ref text,
  lookup_code text,
  error text,
  attempts int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  issued_at timestamptz,
  unique (order_id)
);
create index einvoices_org_idx on public.einvoices (organization_id);
create index einvoices_loc_status_idx on public.einvoices (location_id, status, created_at);
alter table public.einvoices enable row level security;
alter table public.einvoices force row level security;
create policy "finance reads e-invoices" on public.einvoices for select to authenticated
  using (organization_id in (select private.org_ids_can('finance.view')));
revoke all on public.einvoices from anon, authenticated;
grant select on public.einvoices to authenticated;

-- Tax code: 10 digits, a branch suffix -NNN, or a 12-digit personal number.
create or replace function private.vn_tax_code_ok(code text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(code, '') ~ '^\d{10}(-\d{3})?$' or coalesce(code, '') ~ '^\d{12}$'
$$;

-- A paid order joins the queue (a company request made earlier turns from draft to queued).
create or replace function private.einvoice_queue() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'paid' and old.status is distinct from 'paid' then
    insert into public.einvoices (organization_id, location_id, order_id)
    values (new.organization_id, new.location_id, new.id)
    on conflict (order_id) do update set status = 'queued', updated_at = now()
      where public.einvoices.status = 'draft';
  end if;
  return new;
end $$;
create trigger einvoice_queue after update of status on public.orders
  for each row execute function private.einvoice_queue();

-- The guest asks for a VAT invoice for their company from the bill screen.
create or replace function public.guest_request_invoice(table_token text, buyer jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare t public.dining_tables; o public.orders; b jsonb; st text;
begin
  select * into t from public.dining_tables where qr_token = table_token and archived_at is null;
  if not found then raise exception 'this QR does not take orders'; end if;
  perform private.rate_limit('invoice:' || t.id, 10, interval '1 hour');
  select * into o from public.orders where table_id = t.id and status in ('open', 'bill', 'paid')
    and created_at > now() - interval '18 hours' order by created_at desc limit 1;
  if not found then raise exception 'no order at this table yet'; end if;
  if not private.vn_tax_code_ok(buyer ->> 'taxCode') then raise exception 'tax code must be 10 or 12 digits'; end if;
  if coalesce(buyer ->> 'email', '') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'check the email'; end if;
  if length(coalesce(buyer ->> 'name', '')) < 2 then raise exception 'enter the company name'; end if;
  b := jsonb_build_object('name', left(buyer ->> 'name', 200), 'taxCode', buyer ->> 'taxCode',
    'email', left(lower(buyer ->> 'email'), 200), 'address', left(coalesce(buyer ->> 'address', ''), 300));
  st := case when o.status = 'paid' then 'queued' else 'draft' end;
  insert into public.einvoices (organization_id, location_id, order_id, kind, status, buyer)
  values (o.organization_id, o.location_id, o.id, 'vat', st, b)
  on conflict (order_id) do update set kind = 'vat', buyer = excluded.buyer, updated_at = now()
    where public.einvoices.status in ('draft', 'queued', 'failed');
  return jsonb_build_object('ok', true, 'status', st);
end $$;
revoke all on function public.guest_request_invoice(text, jsonb) from public;
grant execute on function public.guest_request_invoice(text, jsonb) to anon, authenticated;

-- Provider adapters (service role) take a batch and report back.
create or replace function public.einvoice_take(batch int default 20)
returns setof public.einvoices language sql security definer set search_path = '' as $$
  update public.einvoices e set status = 'sending', attempts = attempts + 1, updated_at = now()
  where e.id in (select id from public.einvoices where status in ('queued', 'failed') and attempts < 5
                 order by created_at limit greatest(1, least(batch, 100)) for update skip locked)
  returning e.*
$$;
create or replace function public.einvoice_done(id uuid, ok boolean, provider text, ref text default null,
  lookup text default null, err text default null)
returns void language sql security definer set search_path = '' as $$
  update public.einvoices e set
    status = case when ok then 'issued' else 'failed' end,
    provider = einvoice_done.provider, provider_ref = ref, lookup_code = lookup,
    error = case when ok then null else left(err, 500) end,
    issued_at = case when ok then now() end, updated_at = now()
  where e.id = einvoice_done.id
$$;
revoke all on function public.einvoice_take(int) from public, anon, authenticated;
revoke all on function public.einvoice_done(uuid, boolean, text, text, text, text) from public, anon, authenticated;
grant execute on function public.einvoice_take(int) to service_role;
grant execute on function public.einvoice_done(uuid, boolean, text, text, text, text) to service_role;
