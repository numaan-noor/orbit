begin;
select plan(13);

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
insert into public.organisation_applications (organisation_id, application_id, activated_by)
select org.id, app.id, org.created_by
from public.organisations org cross join public.applications app
where app.slug = 'travel';
insert into public.travel_enquiries (
  id, organisation_id, customer_name, customer_email, destination,
  departure_date, return_date, traveller_count, created_by
)
values
  ('10000000-0000-4000-8000-000000000011', '10000000-0000-4000-8000-000000000010', 'Customer A', 'a@example.test', 'Srinagar', current_date + 30, current_date + 35, 2, '10000000-0000-4000-8000-000000000001'),
  ('20000000-0000-4000-8000-000000000021', '20000000-0000-4000-8000-000000000020', 'Customer B', 'b@example.test', 'Gulmarg', current_date + 40, current_date + 45, 3, '20000000-0000-4000-8000-000000000002');
insert into public.travel_quotations (
  id, organisation_id, enquiry_id, quotation_number, line_items,
  subtotal, discount_amount, total_amount, internal_cost, profit_amount, created_by
)
values
  ('10000000-0000-4000-8000-000000000012', '10000000-0000-4000-8000-000000000010', '10000000-0000-4000-8000-000000000011', 'QT-TEST-A', '[{"description":"Hotel","quantity":1,"unit_cost":100,"unit_price":150}]', 150, 0, 150, 100, 50, '10000000-0000-4000-8000-000000000001'),
  ('20000000-0000-4000-8000-000000000022', '20000000-0000-4000-8000-000000000020', '20000000-0000-4000-8000-000000000021', 'QT-TEST-B', '[{"description":"Vehicle","quantity":1,"unit_cost":80,"unit_price":120}]', 120, 0, 120, 80, 40, '20000000-0000-4000-8000-000000000002');
insert into public.audit_log (organisation_id, actor_user_id, event_type, subject_type)
values
  ('10000000-0000-4000-8000-000000000010', '10000000-0000-4000-8000-000000000001', 'test.event', 'test'),
  ('20000000-0000-4000-8000-000000000020', '20000000-0000-4000-8000-000000000002', 'test.event', 'test');

set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
select is((select count(*)::integer from public.organisations), 1, 'a member sees only their organisation');
select is((select count(*)::integer from public.organisation_memberships), 1, 'a member sees only their own membership and team');
select is((select count(*)::integer from public.audit_log), 2, 'an organisation owner sees only their organisation audit events');
select is((select count(*)::integer from public.organisations where id = '20000000-0000-4000-8000-000000000020'), 0, 'organisation A cannot read organisation B');
select is((select count(*)::integer from public.applications), 1, 'authenticated users can see the available application catalogue');
select is((select count(*)::integer from public.organisation_applications), 1, 'a member sees only their organisation application activations');
select is((select count(*)::integer from public.travel_enquiries), 1, 'a member sees only enquiries in their organisation');
select is((select count(*)::integer from public.travel_quotations), 1, 'a member sees only quotations in their organisation');
select is((with changed as (
  update public.travel_enquiries set status = 'lost'
  where id = '20000000-0000-4000-8000-000000000021' returning id
) select count(*)::integer from changed), 0, 'a member cannot update another organisation enquiry');
select is((with removed as (
  delete from public.travel_enquiries where id = '20000000-0000-4000-8000-000000000021' returning id
) select count(*)::integer from removed), 0, 'a member cannot delete another organisation enquiry');
select throws_ok(
  $$insert into public.travel_enquiries (organisation_id, customer_name, customer_email, destination, departure_date, return_date, traveller_count, created_by)
    values ('20000000-0000-4000-8000-000000000020', 'Cross Tenant', 'cross@example.test', 'Srinagar', current_date + 30, current_date + 31, 1, '10000000-0000-4000-8000-000000000001')$$,
  '42501', null, 'a member cannot insert into another organisation'
);

select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', true);
select is((select count(*)::integer from public.organisations), 1, 'switching identity exposes only organisation B to its member');
select is((select count(*)::integer from public.travel_quotations), 1, 'organisation B sees its own quotation after switching identity');

select * from finish();
rollback;
