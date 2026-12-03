-- yanyin.crm · 0005 · What the guest menu shows beyond the basics (builders, hookah, sauces).
alter table public.menu_items add column cover text;
alter table public.modifier_groups
  add column display text not null default 'chips' check (display in ('chips', 'scale', 'brands', 'tiles', 'remove', 'segment')),
  add column default_option_id uuid;
alter table public.modifier_options
  add column note jsonb,
  add column logo text,
  add column color text;
