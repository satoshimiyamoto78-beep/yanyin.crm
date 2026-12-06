-- Console data reads only for console people (the waiter-account leak, 2026-12-06).
-- A waiter is a member of the organisation, so "member of the org" let them read
-- the venue's documents (invite code, tech cards), stock with purchase costs and
-- suppliers, and the quests list through the hq functions. These are console data:
-- the crew and station apps never read them (they use their own device functions).

drop policy if exists venue_docs_read on public.venue_docs;
create policy venue_docs_read on public.venue_docs for select to authenticated
  using (
    (select private.is_platform_admin())
    or (private.console_ok(organization_id)
        and (not private.owner_doc(key) or private.has_role(organization_id, array['owner'])))
  );

-- hq_stock and hq_quests: the same check as the other hq_* reads.
do $$
declare
  fn text;
  def text;
begin
  foreach fn in array array['hq_stock', 'hq_quests'] loop
    def := pg_get_functiondef(('public.' || fn || '(uuid)')::regprocedure);
    if position('l.organization_id in (select private.user_org_ids())' in def) = 0 then
      raise exception '% has an unexpected access check', fn;
    end if;
    execute replace(def, 'l.organization_id in (select private.user_org_ids())',
                         'private.console_ok(l.organization_id)');
  end loop;
end $$;

-- Direct table reads through the API: payments (the venue's money) only for
-- people who may see finance; the action journal and domain events only for
-- console people. The apps read these through the hq_* functions, never directly.
drop policy if exists "team reads" on public.payments;
create policy "finance reads payments" on public.payments for select to authenticated
  using (organization_id in (select private.org_ids_can('finance.view')));

drop policy if exists "team reads" on public.audit_log;
create policy "console reads the journal" on public.audit_log for select to authenticated
  using (private.console_ok(organization_id));

drop policy if exists "team reads" on public.domain_events;
create policy "console reads events" on public.domain_events for select to authenticated
  using (private.console_ok(organization_id));
