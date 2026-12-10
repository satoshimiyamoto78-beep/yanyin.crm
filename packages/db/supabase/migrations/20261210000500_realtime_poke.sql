-- Realtime poke (ADR-049). Instead of every phone and tablet polling every few seconds,
-- the database sends an empty broadcast on topic `venue:<location id>` when the venue's
-- orders, dishes or payments change; the device then does a delta read (device_live
-- with `since`). The poke carries no data, so a listener on the topic learns nothing
-- but "something changed". Polling stays as a slow fallback.
-- Once per transaction and venue: a 30-dish order is one poke, not thirty.

create or replace function private.venue_poke()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  loc uuid := coalesce(new.location_id, old.location_id);
  k text := 'yanyin.poked_' || replace(loc::text, '-', '');
begin
  if loc is not null and coalesce(current_setting(k, true), '') = '' then
    perform set_config(k, '1', true);
    begin
      perform realtime.send('{}'::jsonb, 'poke', 'venue:' || loc::text, false);
    exception when others then
      null; -- Realtime is a speed-up; an order never fails because of it.
    end;
  end if;
  return null;
end $$;
revoke all on function private.venue_poke() from public, anon, authenticated;

drop trigger if exists poke on public.orders;
drop trigger if exists poke on public.order_items;
drop trigger if exists poke on public.payments;
create trigger poke after insert or update on public.orders for each row execute function private.venue_poke();
create trigger poke after insert or update on public.order_items for each row execute function private.venue_poke();
create trigger poke after insert on public.payments for each row execute function private.venue_poke();
