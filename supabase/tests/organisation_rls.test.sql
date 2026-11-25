begin;
select plan(5);

insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values
  ('10000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'owner-a@example.test', '', now(), now(), now()),
  ('20000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'owner-b@example.test', '', now(), now(), now());

insert into public.organisations (id, name, slug, created_by)
values
  ('10000000-0000-4000-8000-000000000010', 'Organisation A', 'organisation-a', '10000000-0000-4000-8000-000000000001'),
  ('20000000-0000-4000-8000-000000000020', 'Organisation B', 'organisation-b', '20000000-0000-4000-8000-000000000002');
insert into public.organisation_memberships (organisation_id, user_id, role)
values
  ('10000000-0000-4000-8000-000000000010', '10000000-0000-4000-8000-000000000001', 'owner'),
  ('20000000-0000-4000-8000-000000000020', '20000000-0000-4000-8000-000000000002', 'owner');
insert into public.audit_log (organisation_id, actor_user_id, event_type, subject_type)
values
  ('10000000-0000-4000-8000-000000000010', '10000000-0000-4000-8000-000000000001', 'test.event', 'test'),
  ('20000000-0000-4000-8000-000000000020', '20000000-0000-4000-8000-000000000002', 'test.event', 'test');

set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
select is((select count(*)::integer from public.organisations), 1, 'a member sees only their organisation');
select is((select count(*)::integer from public.organisation_memberships), 1, 'a member sees only their own membership and team');
select is((select count(*)::integer from public.audit_log), 1, 'an organisation owner sees only their organisation audit events');
select is((select count(*)::integer from public.organisations where id = '20000000-0000-4000-8000-000000000020'), 0, 'organisation A cannot read organisation B');

select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', true);
select is((select count(*)::integer from public.organisations), 1, 'switching identity exposes only organisation B to its member');

select * from finish();
rollback;
