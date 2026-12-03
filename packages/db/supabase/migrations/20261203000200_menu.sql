-- yanyin.crm · 0002 · Menu: categories, dishes, variants, modifier library, stop-list.
-- Text is i18n jsonb ({"en": "...", "ru": "...", "vi": "..."}); money is bigint in the venue currency.

create table public.menu_categories (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  location_id uuid not null references public.locations (id) on delete cascade,
  name jsonb not null,
  role text not null default 'main',
  station text not null default 'hot' check (station in ('hot', 'cold', 'bar')),
  position integer not null default 0,
  hidden boolean not null default false,
  -- Served only in these hours, e.g. breakfast until 12:00: {"from": "07:00", "to": "12:00"}.
  hours jsonb,
  age_restricted boolean not null default false,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index menu_categories_org_idx on public.menu_categories (organization_id);
create index menu_categories_loc_idx on public.menu_categories (location_id, position);

create table public.menu_items (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  location_id uuid not null references public.locations (id) on delete cascade,
  category_id uuid not null references public.menu_categories (id) on delete restrict,
  slug text,
  name jsonb not null,
  description jsonb,
  price bigint not null check (price >= 0),
  photos text[] not null default '{}' check (cardinality(photos) <= 5),
  tags text[] not null default '{}',
  allergens text[] not null default '{}',
  station text check (station in ('hot', 'cold', 'bar')),
  cook_minutes integer check (cook_minutes between 0 and 240),
  weight_g integer,
  kcal integer,
  spicy smallint check (spicy between 0 and 3),
  channels text[] not null default array['qr', 'waiter'],
  schedule jsonb,
  vat_bp integer,
  status text not null default 'published' check (status in ('draft', 'published', 'hidden')),
  position integer not null default 0,
  builder text check (builder in ('pizza', 'drink', 'halves', 'hookah')),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index menu_items_org_idx on public.menu_items (organization_id);
create index menu_items_loc_idx on public.menu_items (location_id, category_id, position);
create unique index menu_items_slug on public.menu_items (location_id, slug) where slug is not null;

create table public.menu_variants (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  item_id uuid not null references public.menu_items (id) on delete cascade,
  name jsonb not null,
  price bigint not null check (price >= 0),
  position integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index menu_variants_org_idx on public.menu_variants (organization_id);
create index menu_variants_item_idx on public.menu_variants (item_id);

-- Modifier library: one group ("Doneness", "Sauce") attached to many dishes.
create table public.modifier_groups (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  location_id uuid not null references public.locations (id) on delete cascade,
  name jsonb not null,
  required boolean not null default false,
  min_pick integer not null default 0,
  max_pick integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (min_pick >= 0 and max_pick >= min_pick)
);
create index modifier_groups_org_idx on public.modifier_groups (organization_id);

create table public.modifier_options (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  group_id uuid not null references public.modifier_groups (id) on delete cascade,
  name jsonb not null,
  price bigint not null default 0 check (price >= 0),
  position integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index modifier_options_org_idx on public.modifier_options (organization_id);
create index modifier_options_group_idx on public.modifier_options (group_id);

create table public.item_modifier_groups (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  item_id uuid not null references public.menu_items (id) on delete cascade,
  group_id uuid not null references public.modifier_groups (id) on delete cascade,
  position integer not null default 0,
  primary key (item_id, group_id)
);
create index item_modifier_groups_org_idx on public.item_modifier_groups (organization_id);

-- Stop-list: what ran out today, per venue. Hides the dish from guests and waiters at once.
create table public.stop_list (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  location_id uuid not null references public.locations (id) on delete cascade,
  item_id uuid not null references public.menu_items (id) on delete cascade,
  by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  primary key (location_id, item_id)
);
create index stop_list_org_idx on public.stop_list (organization_id);

do $$
declare t text;
begin
  foreach t in array array['menu_categories', 'menu_items', 'menu_variants', 'modifier_groups', 'modifier_options'] loop
    execute format('create trigger touch before update on public.%I for each row execute function private.touch_updated_at()', t);
  end loop;
end $$;

-- RLS: the team reads the menu; owner, admin and manager change it; kitchen and bar run the stop-list.
do $$
declare t text;
begin
  foreach t in array array['menu_categories', 'menu_items', 'menu_variants', 'modifier_groups', 'modifier_options', 'item_modifier_groups'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format($p$create policy "team reads the menu" on public.%I for select to authenticated
      using (organization_id in (select private.user_org_ids()))$p$, t);
    execute format($p$create policy "managers edit the menu" on public.%I for all to authenticated
      using (organization_id in (select private.org_ids_with_role(array['owner', 'admin', 'manager'])))
      with check (organization_id in (select private.org_ids_with_role(array['owner', 'admin', 'manager'])))$p$, t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

alter table public.stop_list enable row level security;
alter table public.stop_list force row level security;
create policy "team reads the stop-list" on public.stop_list for select to authenticated
  using (organization_id in (select private.user_org_ids()));
create policy "kitchen, bar and managers run the stop-list" on public.stop_list for all to authenticated
  using (organization_id in (select private.org_ids_with_role(array['owner', 'admin', 'manager', 'cook', 'bartender', 'senior'])))
  with check (organization_id in (select private.org_ids_with_role(array['owner', 'admin', 'manager', 'cook', 'bartender', 'senior'])));
grant select, insert, delete on public.stop_list to authenticated;

-- The guest menu: guests never touch the tables, only this read of published fields.
create or replace function public.guest_menu(venue_slug text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'venue', jsonb_build_object(
      'slug', l.slug, 'name', l.name, 'city', l.city, 'currency', o.currency,
      'timezone', l.timezone, 'languages', l.languages, 'serviceRate', l.service_bp / 10000.0,
      'hours', l.hours
    ),
    'categories', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id, 'name', c.name, 'role', c.role, 'ageRestricted', c.age_restricted,
        'items', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', i.id, 'name', i.name, 'description', i.description, 'price', i.price,
            'photo', i.photos[1], 'photos', i.photos, 'tags', i.tags, 'allergens', i.allergens,
            'builder', i.builder,
            'soldOut', exists (select 1 from public.stop_list s where s.item_id = i.id),
            'variants', coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'name', v.name, 'price', v.price) order by v.position)
                                  from public.menu_variants v where v.item_id = i.id), '[]'::jsonb),
            'modifierGroups', coalesce((
              select jsonb_agg(jsonb_build_object(
                'id', g.id, 'name', g.name, 'required', g.required, 'min', g.min_pick, 'max', g.max_pick,
                'options', coalesce((select jsonb_agg(jsonb_build_object('id', op.id, 'name', op.name, 'price', op.price) order by op.position)
                                     from public.modifier_options op where op.group_id = g.id), '[]'::jsonb)
              ) order by img.position)
              from public.item_modifier_groups img join public.modifier_groups g on g.id = img.group_id
              where img.item_id = i.id), '[]'::jsonb)
          ) order by i.position)
          from public.menu_items i
          where i.category_id = c.id and i.status = 'published' and i.archived_at is null and 'qr' = any (i.channels)
        ), '[]'::jsonb)
      ) order by c.position)
      from public.menu_categories c
      where c.location_id = l.id and not c.hidden and c.archived_at is null
    ), '[]'::jsonb)
  )
  from public.locations l join public.organizations o on o.id = l.organization_id
  where l.slug = venue_slug and l.archived_at is null
$$;
grant execute on function public.guest_menu(text) to anon, authenticated;
