-- ADR-050: the manager runs the venue and reads its reports (sales by day,
-- dishes, staff). The admin runs the shift: today's board, cash and close,
-- no reports. Money (finance.view, settings.money, refunds) stays the owner's.
-- An owner can still change any role's rights for their own venue.
insert into private.role_perms (role, perm) values ('manager', 'reports.view')
on conflict do nothing;
