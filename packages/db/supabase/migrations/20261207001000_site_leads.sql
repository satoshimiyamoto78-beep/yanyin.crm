-- Leads from Yan on the website and in the demo (founder feedback 2026-12-06):
-- when a visitor gives a way to reach them, the yan function stores who they
-- are, what they run, what hurts, and the conversation. Only the service key
-- writes (the edge function); only the platform admins read.

create table if not exists public.site_leads (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  name text not null default '',
  contact text not null check (length(contact) between 3 and 200),
  venue text not null default '',
  city text not null default '',
  notes text not null default '',
  lang text not null default '',
  source text not null default '',
  talk jsonb not null default '[]'::jsonb,
  status text not null default 'new' check (status in ('new', 'contacted', 'won', 'lost'))
);

alter table public.site_leads enable row level security;
revoke all on public.site_leads from anon, authenticated;
grant select, update on public.site_leads to authenticated;

create policy "platform admins read leads" on public.site_leads
  for select to authenticated using (private.is_platform_admin());
create policy "platform admins update leads" on public.site_leads
  for update to authenticated using (private.is_platform_admin()) with check (private.is_platform_admin());
