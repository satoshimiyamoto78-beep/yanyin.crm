-- The guest is really at the table (Q9, ADR-049).
-- A photographed QR must not send food to the kitchen from the street. The first guest
-- order on a table that no waiter has served yet waits (held) until a waiter confirms it
-- on the floor phone; the floor team gets a notification. Once the table is confirmed,
-- later guest orders go straight to the kitchen. A venue that wants no check sets
-- locations.settings.guestConfirm = 'off'.

do $$
declare
  def text := pg_get_functiondef('public.guest_place_order(text, jsonb)'::regprocedure);
begin
  if position('guestConfirm' in def) > 0 then return; end if;
  if position('o := private.open_bill(t, 2, null);' in def) = 0
     or position($a$left(line ->> 'note', 200), 'guest');$a$ in def) = 0
     or position('  extra bigint;' in def) = 0 then
    raise exception 'guest_place_order changed: confirm not wired';
  end if;
  def := replace(def, '  extra bigint;', E'  extra bigint;\n  wait boolean;');
  def := replace(def, 'o := private.open_bill(t, 2, null);', $b$o := private.open_bill(t, 2, null);
  -- Nobody on the floor has touched this bill yet: the guest's dishes wait for a waiter's OK.
  wait := coalesce((select l.settings ->> 'guestConfirm' from public.locations l where l.id = t.location_id), 'first') <> 'off'
    and o.waiter_id is null
    and not exists (select 1 from public.order_items i where i.order_id = o.id and (i.source <> 'guest' or not i.held));
  if wait and not exists (select 1 from public.order_items i where i.order_id = o.id) then
    perform private.staff_notify(t.organization_id, t.location_id,
      (select array_agg(m.user_id) from public.memberships m
        where m.organization_id = t.organization_id and m.status = 'active'
          and (m.location_id is null or m.location_id = t.location_id)
          and m.roles && array['waiter', 'manager', 'admin', 'host']::text[]),
      null, 'guest_confirm', 'order', o.id::text, jsonb_build_object('table', t.number));
  end if;$b$);
  def := replace(def, $a$left(line ->> 'note', 200), 'guest');$a$, $a$left(line ->> 'note', 200), 'guest', wait);$a$);
  def := replace(def, 'station, note, source)', 'station, note, source, held)');
  execute def;
end $$;

-- The guest's screen says the order waits for the waiter (stage 0).
do $$
declare
  def text := pg_get_functiondef('public.guest_order_status(text, timestamptz)'::regprocedure);
begin
  if position('waiting' in def) > 0 then return; end if;
  if position($a$'stage', case when total = 0$a$ in def) = 0 then raise exception 'guest_order_status changed'; end if;
  def := replace(def, '  ready_at timestamptz;', E'  ready_at timestamptz;\n  waiting int;');
  def := replace(def, $a$    count(*) filter (where i.voided_at is null and i.state in ('cooking', 'ready', 'served')),$a$,
    $a$    count(*) filter (where i.voided_at is null and i.state in ('cooking', 'ready', 'served')),
    count(*) filter (where i.voided_at is null and i.held),$a$);
  def := replace(def, 'into items, total, done, started, ready_at', 'into items, total, done, started, waiting, ready_at');
  def := replace(def, $a$'stage', case when total = 0$a$, $a$'waiting', waiting > 0,
    'stage', case when waiting > 0 and waiting = total then 0 when total = 0$a$);
  execute def;
end $$;
