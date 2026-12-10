-- Checklist photos are kept 90 days (ADR-020). The photo-cleanup edge function
-- asks for the expired files and removes them through Storage; pg_cron runs it daily.
create or replace function public.old_checklist_photos(days int default 90, lim int default 500)
returns setof text language sql stable security definer set search_path = '' as $$
  select name from storage.objects
  where bucket_id = 'checklist-photos' and created_at < now() - make_interval(days => greatest(days, 30))
  order by created_at limit least(greatest(lim, 1), 1000)
$$;
revoke all on function public.old_checklist_photos(int, int) from public, anon, authenticated;
grant execute on function public.old_checklist_photos(int, int) to service_role;

select cron.schedule('checklist-photo-cleanup', '41 3 * * *', $$
  select net.http_post(
    url := 'https://jsakozxrtxoekbyuufcv.supabase.co/functions/v1/photo-cleanup',
    body := '{}'::jsonb, headers := '{"content-type":"application/json"}'::jsonb)
$$);
