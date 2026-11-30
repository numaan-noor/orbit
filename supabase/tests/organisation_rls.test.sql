begin;
set local search_path = public, extensions;
select plan(290);
create or replace function public.test_affected_rows(statement text) returns integer
language plpgsql as $$ declare affected integer; begin execute statement; get diagnostics affected = row_count; return affected; end $$;

insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values
  ('10000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'owner-a@example.test', '', now(), now(), now()),
  ('10000000-0000-4000-8000-000000000003', 'authenticated', 'authenticated', 'rep-a@example.test', '', now(), now(), now()),
  ('20000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'owner-b@example.test', '', now(), now(), now());

insert into public.organisations (id, name, slug, created_by)
values
  ('10000000-0000-4000-8000-000000000010', 'Organisation A', 'organisation-a', '10000000-0000-4000-8000-000000000001'),
  ('20000000-0000-4000-8000-000000000020', 'Organisation B', 'organisation-b', '20000000-0000-4000-8000-000000000002');
insert into public.organisation_memberships (organisation_id, user_id, role)
values
  ('10000000-0000-4000-8000-000000000010', '10000000-0000-4000-8000-000000000001', 'owner'),
  ('10000000-0000-4000-8000-000000000010', '10000000-0000-4000-8000-000000000003', 'employee'),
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
  subtotal, discount_amount, total_amount, created_by
)
values
  ('10000000-0000-4000-8000-000000000012', '10000000-0000-4000-8000-000000000010', '10000000-0000-4000-8000-000000000011', 'QT-TEST-A', '[{"description":"Hotel","quantity":1,"unit_price":150}]', 150, 0, 150, '10000000-0000-4000-8000-000000000001'),
  ('20000000-0000-4000-8000-000000000022', '20000000-0000-4000-8000-000000000020', '20000000-0000-4000-8000-000000000021', 'QT-TEST-B', '[{"description":"Vehicle","quantity":1,"unit_price":120}]', 120, 0, 120, '20000000-0000-4000-8000-000000000002');
insert into public.travel_quotation_financials (
  quotation_id, organisation_id, internal_cost, profit_amount, cost_line_items, created_by
)
values
  ('10000000-0000-4000-8000-000000000012', '10000000-0000-4000-8000-000000000010', 100, 50, '[{"description":"Hotel","quantity":1,"unit_cost":100,"unit_price":150}]', '10000000-0000-4000-8000-000000000001'),
  ('20000000-0000-4000-8000-000000000022', '20000000-0000-4000-8000-000000000020', 80, 40, '[{"description":"Vehicle","quantity":1,"unit_cost":80,"unit_price":120}]', '20000000-0000-4000-8000-000000000002');
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',true);
insert into public.crm_leads (id,organisation_id,first_name,last_name,company,email,created_by,owner_id)
values
  ('10000000-0000-4000-8000-000000000031','10000000-0000-4000-8000-000000000010','Lead','A','A Company','lead-a@example.test','10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001'),
  ('10000000-0000-4000-8000-000000000033','10000000-0000-4000-8000-000000000010','Lead','Rep','Rep Company','lead-rep@example.test','10000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000003');
select set_config('request.jwt.claim.sub','',true);
insert into public.crm_leads (id,organisation_id,first_name,last_name,company,email,created_by,owner_id)
values ('20000000-0000-4000-8000-000000000032','20000000-0000-4000-8000-000000000020','Lead','B','B Company','lead-b@example.test','20000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000002');
insert into public.crm_accounts (id,organisation_id,name,created_by,owner_id)
values
  ('10000000-0000-4000-8000-000000000051','10000000-0000-4000-8000-000000000010','Account A','10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001'),
  ('20000000-0000-4000-8000-000000000052','20000000-0000-4000-8000-000000000020','Account B','20000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000002');
insert into public.crm_contacts (id,organisation_id,account_id,first_name,last_name,created_by,owner_id,email)
values
  ('10000000-0000-4000-8000-000000000061','10000000-0000-4000-8000-000000000010','10000000-0000-4000-8000-000000000051','Contact','A','10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','contact-a@example.test'),
  ('20000000-0000-4000-8000-000000000062','20000000-0000-4000-8000-000000000020','20000000-0000-4000-8000-000000000052','Contact','B','20000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000002','contact-b@example.test');
insert into public.crm_tickets (id,organisation_id,subject,contact_id,created_by,assigned_to)
values
  ('10000000-0000-4000-8000-000000000071','10000000-0000-4000-8000-000000000010','Case A','10000000-0000-4000-8000-000000000061','10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001'),
  ('20000000-0000-4000-8000-000000000072','20000000-0000-4000-8000-000000000020','Case B','20000000-0000-4000-8000-000000000062','20000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000002');
insert into public.crm_ticket_comments(organisation_id,ticket_id,author_id,body)
values ('10000000-0000-4000-8000-000000000010','10000000-0000-4000-8000-000000000071','10000000-0000-4000-8000-000000000001','Private internal note');
insert into public.crm_opportunities (id,organisation_id,pipeline_id,stage_id,title,created_by,owner_id)
select v.id,org.id,p.id,s.id,v.title,org.created_by,org.created_by
from (values
  ('10000000-0000-4000-8000-000000000041'::uuid,'10000000-0000-4000-8000-000000000010'::uuid,'Deal A'),
  ('20000000-0000-4000-8000-000000000042'::uuid,'20000000-0000-4000-8000-000000000020'::uuid,'Deal B')
) v(id,org_id,title)
join public.organisations org on org.id=v.org_id
join public.crm_pipelines p on p.organisation_id=org.id and p.is_default
join public.crm_pipeline_stages s on s.organisation_id=org.id and s.pipeline_id=p.id and s.name='New';
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
insert into public.crm_campaigns(id,organisation_id,name,created_by)
values
  ('10000000-0000-4000-8000-000000000081','10000000-0000-4000-8000-000000000010','Campaign A','10000000-0000-4000-8000-000000000001'),
  ('20000000-0000-4000-8000-000000000082','20000000-0000-4000-8000-000000000020','Campaign B','20000000-0000-4000-8000-000000000002');
insert into public.crm_products(id,organisation_id,name,unit_price,currency,created_by)
values ('10000000-0000-4000-8000-000000000091','10000000-0000-4000-8000-000000000010','Product A',100,'INR','10000000-0000-4000-8000-000000000001');
update public.crm_leads set campaign_id='10000000-0000-4000-8000-000000000081' where id='10000000-0000-4000-8000-000000000031';
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', true);
insert into public.crm_products(id,organisation_id,name,unit_price,currency,created_by)
values ('20000000-0000-4000-8000-000000000092','20000000-0000-4000-8000-000000000020','Product B',100,'INR','20000000-0000-4000-8000-000000000002');
update public.crm_leads set campaign_id='20000000-0000-4000-8000-000000000082' where id='20000000-0000-4000-8000-000000000032';
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
select is(public.save_crm_opportunity_products('10000000-0000-4000-8000-000000000010','10000000-0000-4000-8000-000000000041','[{"product_id":"10000000-0000-4000-8000-000000000091","quantity":2,"unit_price":100,"discount_percent":0,"tax_rate":5}]'::jsonb),210::numeric,'catalogue line items calculate and persist a deal total');
select public.save_crm_quote('10000000-0000-4000-8000-000000000010',null,'Opportunity proposal','10000000-0000-4000-8000-000000000051','10000000-0000-4000-8000-000000000061','10000000-0000-4000-8000-000000000041','INR',current_date+14,'Terms','Notes','[{"product_id":"10000000-0000-4000-8000-000000000091","quantity":2,"unit_price":100,"discount_percent":0,"tax_rate":5}]'::jsonb);
select is((public.crm_prepare_quote_delivery('10000000-0000-4000-8000-000000000010',(select id from public.crm_quotes limit 1),'10000000-0000-4000-8000-000000000701')->>'should_send')::boolean,true,'authorised CRM users can prepare a consented quotation email');
select is((public.crm_prepare_quote_delivery('10000000-0000-4000-8000-000000000010',(select id from public.crm_quotes limit 1),'10000000-0000-4000-8000-000000000701')->>'should_send')::boolean,false,'quotation email preparation is idempotent for the same request key');
select is((public.crm_prepare_quote_delivery('10000000-0000-4000-8000-000000000010',(select id from public.crm_quotes limit 1),'10000000-0000-4000-8000-000000000702')->>'should_send')::boolean,false,'a queued quotation email cannot be duplicated by a concurrent request');
select throws_ok($$select public.crm_prepare_quote_delivery('20000000-0000-4000-8000-000000000020',(select id from public.crm_quotes limit 1),'20000000-0000-4000-8000-000000000701')$$,'42501',null,'a different organisation cannot prepare a quotation email');
update public.crm_contacts set opted_out=true where id='10000000-0000-4000-8000-000000000061';
select throws_ok($$select public.crm_prepare_quote_delivery('10000000-0000-4000-8000-000000000010',(select id from public.crm_quotes limit 1),'10000000-0000-4000-8000-000000000703')$$,'23514',null,'customer opt-out prevents quotation emails');
update public.crm_contacts set opted_out=false where id='10000000-0000-4000-8000-000000000061';
select set_config('request.jwt.claim.role','service_role',true);
select is((public.crm_finalize_quote_delivery((select id from public.crm_quote_deliveries limit 1),'not_sent',null,null,'Email provider not configured')->>'status'),'not_sent','trusted delivery service records a configuration-based not-sent result');
select set_config('request.jwt.claim.role','authenticated',true);
insert into public.audit_log (organisation_id, actor_user_id, event_type, subject_type)
values
  ('10000000-0000-4000-8000-000000000010', '10000000-0000-4000-8000-000000000001', 'test.event', 'test'),
  ('20000000-0000-4000-8000-000000000020', '20000000-0000-4000-8000-000000000002', 'test.event', 'test');

set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
select is((select count(*)::integer from public.organisations), 1, 'a member sees only their organisation');
select is((select count(*)::integer from public.crm_lead_statuses),5,'new organisations receive the five protected system lead statuses');
select is(public.test_affected_rows($$insert into public.crm_lead_statuses(organisation_id,status_key,label,position,created_by) values ('10000000-0000-4000-8000-000000000010','nurturing','Nurturing',5,'10000000-0000-4000-8000-000000000001')$$),1,'CRM administrators can add organisation-specific lead statuses');
update public.crm_lead_statuses set is_active=false where organisation_id='10000000-0000-4000-8000-000000000010' and status_key='nurturing';
select throws_ok($$insert into public.crm_leads(organisation_id,first_name,last_name,status,created_by,owner_id) values ('10000000-0000-4000-8000-000000000010','Inactive','Status','nurturing','10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001')$$,'23514',null,'inactive custom statuses cannot be assigned to new leads');
update public.crm_lead_statuses set is_active=true where organisation_id='10000000-0000-4000-8000-000000000010' and status_key='nurturing';
select is(public.test_affected_rows($$update public.crm_lead_statuses set label='Renamed system status' where organisation_id='10000000-0000-4000-8000-000000000010' and status_key='new'$$),0,'system lead statuses cannot be renamed by organisation administrators');
select is((select count(*)::integer from public.crm_activity_types),9,'new organisations receive the nine protected system activity types');
select is(public.test_affected_rows($$insert into public.crm_activity_types(organisation_id,type_key,label,position,created_by) values ('10000000-0000-4000-8000-000000000010','webinar','Webinar',9,'10000000-0000-4000-8000-000000000001')$$),1,'CRM administrators can add organisation-specific activity types');
update public.crm_activity_types set is_active=false where organisation_id='10000000-0000-4000-8000-000000000010' and type_key='webinar';
select throws_ok($$insert into public.crm_activities(organisation_id,activity_type,subject,created_by) values ('10000000-0000-4000-8000-000000000010','webinar','Inactive type','10000000-0000-4000-8000-000000000001')$$,'23514',null,'inactive custom activity types cannot be assigned to new activities');
update public.crm_activity_types set is_active=true where organisation_id='10000000-0000-4000-8000-000000000010' and type_key='webinar';
select is(public.test_affected_rows($$update public.crm_activity_types set label='Renamed system activity' where organisation_id='10000000-0000-4000-8000-000000000010' and type_key='meeting'$$),0,'system activity types cannot be renamed by organisation administrators');
select is((select count(*)::integer from public.organisation_memberships), 2, 'an organisation owner can see their membership and team');
select is((select count(*)::integer from public.audit_log), 20, 'an organisation owner sees only their organisation audit events');
insert into public.crm_custom_field_definitions(organisation_id,entity_type,field_key,label,field_type,is_required,options,created_by)
values ('10000000-0000-4000-8000-000000000010','lead','region','Region','select',true,'["North","South"]'::jsonb,'10000000-0000-4000-8000-000000000001');
select is((select count(*)::integer from public.crm_custom_field_definitions),1,'organisation members can only read their own custom field definitions');
select throws_ok($$insert into public.crm_custom_field_definitions(organisation_id,entity_type,field_key,label,field_type,options,created_by) values ('10000000-0000-4000-8000-000000000010','lead','bad_options','Bad options','select','["Same","Same"]'::jsonb,'10000000-0000-4000-8000-000000000001')$$,'22023',null,'custom select field options are validated for duplicates');
select throws_ok($$insert into public.crm_leads(organisation_id,first_name,last_name,created_by,owner_id) values ('10000000-0000-4000-8000-000000000010','Missing','Region','10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001')$$,'22023',null,'required custom fields are enforced in the database');
select throws_ok($$insert into public.crm_leads(organisation_id,first_name,last_name,created_by,owner_id,custom_fields) values ('10000000-0000-4000-8000-000000000010','Invalid','Region','10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','{"region":"East"}'::jsonb)$$,'22023',null,'custom select values must match configured choices');
update public.crm_leads set custom_fields='{"region":"North"}'::jsonb where id='10000000-0000-4000-8000-000000000031';
select is((select custom_fields->>'region' from public.crm_leads where id='10000000-0000-4000-8000-000000000031'),'North','valid custom field values persist on CRM records');
select is((select count(*)::integer from public.organisations where id = '20000000-0000-4000-8000-000000000020'), 0, 'organisation A cannot read organisation B');
select is((select count(*)::integer from public.applications), 2, 'authenticated users can see the available application catalogue');
select is((select count(*)::integer from public.organisation_applications), 2, 'a member sees only its active Travel and CRM applications');
select is((select count(*)::integer from public.travel_enquiries), 1, 'a member sees only enquiries in their organisation');
select is((select count(*)::integer from public.travel_quotations), 1, 'a member sees only quotations in their organisation');
select is((select count(*)::integer from public.crm_leads), 2, 'an organisation owner sees all CRM leads in their organisation');
select is(jsonb_array_length(public.crm_employee_performance('10000000-0000-4000-8000-000000000010',current_date-30,current_date)->'employees'),2,'organisation administrators can view employee performance across their organisation');
select is((select count(*)::integer from public.crm_lead_assignment_history),2,'lead creation records initial employee assignments');
select is((select count(*)::integer from public.crm_accounts), 1, 'an organisation owner sees only their organisation accounts');
select is((select count(*)::integer from public.crm_contacts), 1, 'an organisation owner sees only their organisation contacts');
select is(public.test_affected_rows($$insert into public.crm_contact_methods(organisation_id,contact_id,method_type,label,value,created_by) values ('10000000-0000-4000-8000-000000000010','10000000-0000-4000-8000-000000000061','email','Work','secondary@example.test','10000000-0000-4000-8000-000000000001')$$),1,'contact editors can add an additional contact email');
select is((select count(*)::integer from public.crm_contact_methods where contact_id='10000000-0000-4000-8000-000000000061'),1,'additional contact methods are visible within the contact tenant');
select throws_ok($$insert into public.crm_contact_methods(organisation_id,contact_id,method_type,value,created_by) values ('10000000-0000-4000-8000-000000000010','10000000-0000-4000-8000-000000000061','email','SECONDARY@example.test','10000000-0000-4000-8000-000000000001')$$,'23505',null,'an organisation cannot duplicate an additional email address');
select is((select count(*)::integer from public.crm_opportunities), 1, 'a member sees only CRM opportunities in their organisation');
select throws_ok($$select public.set_crm_pipeline_stage_requirements('10000000-0000-4000-8000-000000000010',(select id from public.crm_pipelines where organisation_id='10000000-0000-4000-8000-000000000010' and is_default),(select jsonb_agg(jsonb_build_object('stage_id',s.id,'required_fields',case when s.name='New' then jsonb_build_array('expected_close_date') else '[]'::jsonb end)) from public.crm_pipeline_stages s where s.organisation_id='10000000-0000-4000-8000-000000000010' and s.pipeline_id=(select id from public.crm_pipelines where organisation_id='10000000-0000-4000-8000-000000000010' and is_default)))$$,'23514',null,'a required stage field cannot invalidate existing opportunities');
update public.crm_opportunities set expected_close_date=current_date where id='10000000-0000-4000-8000-000000000041';
select lives_ok($$select public.set_crm_pipeline_stage_requirements('10000000-0000-4000-8000-000000000010',(select id from public.crm_pipelines where organisation_id='10000000-0000-4000-8000-000000000010' and is_default),(select jsonb_agg(jsonb_build_object('stage_id',s.id,'required_fields',case when s.name='New' then jsonb_build_array('expected_close_date') else '[]'::jsonb end)) from public.crm_pipeline_stages s where s.organisation_id='10000000-0000-4000-8000-000000000010' and s.pipeline_id=(select id from public.crm_pipelines where organisation_id='10000000-0000-4000-8000-000000000010' and is_default)))$$,'an administrator can configure requirements after existing deals satisfy them');
select throws_ok($$insert into public.crm_opportunities(organisation_id,pipeline_id,stage_id,title,created_by,owner_id) values ('10000000-0000-4000-8000-000000000010',(select id from public.crm_pipelines where organisation_id='10000000-0000-4000-8000-000000000010' and is_default),(select id from public.crm_pipeline_stages where organisation_id='10000000-0000-4000-8000-000000000010' and name='New'),'Missing close date','10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001')$$,'23514',null,'required stage fields are enforced for direct database writes');
select is((select required_fields @> array['expected_close_date'] from public.crm_pipeline_stages where organisation_id='10000000-0000-4000-8000-000000000010' and name='New'),true,'stage field requirements persist on the pipeline stage');
select lives_ok($$select public.save_crm_pipeline_configuration('10000000-0000-4000-8000-000000000010',(select id from public.crm_pipelines where organisation_id='10000000-0000-4000-8000-000000000010' and is_default),(select jsonb_agg(jsonb_build_object('id',s.id,'name',s.name,'probability',s.probability,'is_won',s.is_won,'is_lost',s.is_lost,'required_fields',to_jsonb(s.required_fields)) order by s.position) from public.crm_pipeline_stages s where s.organisation_id='10000000-0000-4000-8000-000000000010' and s.pipeline_id=(select id from public.crm_pipelines where organisation_id='10000000-0000-4000-8000-000000000010' and is_default)),null)$$,'pipeline settings and stage requirements save through the combined transaction');
select throws_ok($$select public.save_crm_pipeline_configuration('10000000-0000-4000-8000-000000000010',(select id from public.crm_pipelines where organisation_id='10000000-0000-4000-8000-000000000010' and is_default),(select jsonb_agg(jsonb_build_object('id',s.id,'name',s.name,'probability',s.probability,'is_won',s.is_won,'is_lost',s.is_lost,'required_fields',case when s.name='New' then jsonb_build_array('assigned_team_id') else '[]'::jsonb end) order by s.position) from public.crm_pipeline_stages s where s.organisation_id='10000000-0000-4000-8000-000000000010' and s.pipeline_id=(select id from public.crm_pipelines where organisation_id='10000000-0000-4000-8000-000000000010' and is_default)),'Partial rename')$$,'23514',null,'the combined pipeline save rejects requirements that invalidate existing opportunities');
select is((select name from public.crm_pipelines where organisation_id='10000000-0000-4000-8000-000000000010' and is_default),'Sales pipeline','failed requirement updates roll back pipeline changes in the same transaction');
select throws_ok($$update public.crm_opportunities set stage_id=(select id from public.crm_pipeline_stages where organisation_id='10000000-0000-4000-8000-000000000010' and is_lost) where id='10000000-0000-4000-8000-000000000041'$$,'23514',null,'an opportunity cannot enter a lost stage without a loss reason');
select is((select count(*)::integer from public.crm_tickets), 1, 'organisation A sees only its support cases');
select is((select first_response_at from public.crm_tickets where id='10000000-0000-4000-8000-000000000071'),null,'internal agent notes do not count as the first customer response');
insert into public.crm_ticket_comments(organisation_id,ticket_id,author_id,body,is_internal) values ('10000000-0000-4000-8000-000000000010','10000000-0000-4000-8000-000000000071','10000000-0000-4000-8000-000000000001','Customer-visible response',false);
select is((select first_response_at is not null from public.crm_tickets where id='10000000-0000-4000-8000-000000000071'),true,'customer-visible replies start the first-response clock');
select is(public.test_affected_rows($$insert into public.crm_ticket_categories(organisation_id,name,created_by) values ('10000000-0000-4000-8000-000000000010','Warranty','10000000-0000-4000-8000-000000000001')$$),1,'an organisation administrator can create a tenant ticket category');
select is((select count(*)::integer from public.crm_ticket_categories where organisation_id='10000000-0000-4000-8000-000000000010' and name='Warranty'),1,'custom ticket categories persist for the organisation');
select throws_ok($$insert into public.crm_tickets(organisation_id,subject,category,created_by) values ('10000000-0000-4000-8000-000000000010','Invalid category case','Not configured','10000000-0000-4000-8000-000000000001')$$,'23514',null,'ticket categories are validated by the database');
select is(private.crm_storage_record_access('10000000-0000-4000-8000-000000000010/ticket/10000000-0000-4000-8000-000000000071/proof.pdf',true),true,'case editors can upload private files for an accessible case');
select is((select count(*)::integer from public.crm_campaigns), 1, 'organisation A sees only its campaigns');
select is((select count(*)::integer from public.crm_products), 1, 'organisation A sees only its product catalogue');
select is((select count(*)::integer from public.crm_opportunity_products), 1, 'organisation A sees its opportunity line items');
select is((select count(*)::integer from public.crm_quotes), 1, 'organisation A sees its CRM quotation');
select is((select count(*)::integer from public.crm_quote_line_items), 1, 'organisation A sees quotation line items');
select is((select count(*)::integer from public.crm_quote_versions), 1, 'new quotations keep an immutable first version');
select is((select count(*)::integer from public.crm_quote_deliveries),1,'the quote owner can view delivery attempts for an accessible quotation');
select is((select count(*)::integer from public.crm_global_search('10000000-0000-4000-8000-000000000010','Lead',50,0)),2,'global search returns records the active organisation member can access');
select is((select count(*)::integer from public.crm_global_search('10000000-0000-4000-8000-000000000010','Lead B',50,0)),0,'global search never returns another organisation lead');
select throws_ok($$select * from public.crm_global_search('20000000-0000-4000-8000-000000000020','Lead B',20,0)$$,'42501',null,'global search rejects another organisation identifier');
select throws_ok($$select * from public.crm_global_search('10000000-0000-4000-8000-000000000010','x',20,0)$$,'22023',null,'global search rejects queries shorter than two characters');
select throws_ok($$select public.crm_update_quote_status('10000000-0000-4000-8000-000000000010',(select id from public.crm_quotes limit 1),'sent')$$, '22023', null, 'a quote cannot be marked sent without a delivery provider');
select public.crm_update_quote_status('10000000-0000-4000-8000-000000000010',(select id from public.crm_quotes limit 1),'accepted');
select is((select count(*)::integer from public.crm_quotes where status='accepted'), 1, 'an authorised user can record an accepted quotation');
select public.crm_convert_accepted_quote_to_order('10000000-0000-4000-8000-000000000010',(select id from public.crm_quotes limit 1),current_date+30);
select is((select count(*)::integer from public.crm_sales_orders),1,'an accepted quotation converts to a separate sales order');
select is((select count(*)::integer from public.crm_sales_order_line_items),1,'the order keeps a snapshot of the accepted quotation line items');
select public.crm_update_sales_order_status('10000000-0000-4000-8000-000000000010',(select id from public.crm_sales_orders limit 1),'processing');
select is((select status from public.crm_sales_orders limit 1),'processing','an authorised user can move an order into fulfilment');
select is((public.crm_customer_retention('10000000-0000-4000-8000-000000000010',current_date-30,current_date)->>'customers_in_range')::integer,1,'customer retention counts linked customers with orders in the selected range');
select is((public.crm_customer_retention('10000000-0000-4000-8000-000000000010',current_date-30,current_date)->>'returning_customers')::integer,0,'customer retention excludes first-time customers from the returning count');
select is((public.crm_customer_retention('10000000-0000-4000-8000-000000000010',current_date-30,current_date)->>'order_count')::integer,1,'customer retention aggregates persisted orders in range');
select is((public.crm_operational_metrics('10000000-0000-4000-8000-000000000010',current_date-30,current_date)->'tickets'->>'total')::integer,1,'operational reports count the current organisation support cases');
select is((public.crm_operational_metrics('10000000-0000-4000-8000-000000000010',current_date-30,current_date)->'deal_aging'->0->>'opportunity_count')::integer,1,'deal aging aggregates accessible open opportunities by age and currency');
select throws_ok($$select public.crm_operational_metrics('20000000-0000-4000-8000-000000000020',current_date-30,current_date)$$,'42501',null,'operational reports reject cross-organisation requests');
select throws_ok($$select public.crm_operational_metrics('10000000-0000-4000-8000-000000000010',current_date-367,current_date)$$,'22023',null,'operational reports enforce a bounded date range');
select is(public.test_affected_rows($$insert into public.crm_loss_reasons(organisation_id,label,created_by) values ('10000000-0000-4000-8000-000000000010','Budget constraints','10000000-0000-4000-8000-000000000001')$$),1,'organisation admins can configure deal loss reasons');
select is((select count(*)::integer from public.crm_loss_reasons where organisation_id='10000000-0000-4000-8000-000000000010' and is_active),1,'configured deal loss reasons are visible to their organisation');
select throws_ok($$insert into public.crm_loss_reasons(organisation_id,label,created_by) values ('20000000-0000-4000-8000-000000000020','Cross-tenant reason','10000000-0000-4000-8000-000000000001')$$,'42501',null,'an organisation admin cannot create a loss reason in another organisation');
select throws_ok($$select public.crm_update_sales_order_status('10000000-0000-4000-8000-000000000010',(select id from public.crm_sales_orders limit 1),'confirmed')$$,'22023',null,'an order cannot move backward into a prior status');
select throws_ok($$select public.crm_convert_accepted_quote_to_order('10000000-0000-4000-8000-000000000010',(select id from public.crm_quotes limit 1),null)$$,'23505',null,'a quotation cannot be converted into duplicate orders');
select throws_ok($$select public.save_crm_opportunity_products('20000000-0000-4000-8000-000000000020','20000000-0000-4000-8000-000000000042','[]'::jsonb)$$, '42501', null, 'a tenant cannot change line items for another organisation opportunity');
select is((select leads_generated::integer from public.crm_campaign_metrics('10000000-0000-4000-8000-000000000010') where name='Campaign A'), 1, 'campaign metrics count attributed leads');
select is(public.test_affected_rows($$update public.crm_campaigns set status='paused' where id='20000000-0000-4000-8000-000000000082'$$),0,'a member cannot update another organisation campaign');
select is((select count(*)::integer from public.crm_ticket_comments), 2, 'support case notes and customer responses remain tenant scoped');
select is(public.test_affected_rows($$update public.crm_tickets set status='closed' where id='20000000-0000-4000-8000-000000000072'$$),0,'a member cannot update another organisation support case');
update public.crm_contacts set opted_out=true where id='10000000-0000-4000-8000-000000000061';
select throws_ok($$select public.crm_prepare_ticket_response('10000000-0000-4000-8000-000000000010','10000000-0000-4000-8000-000000000071','A reply','10000000-0000-4000-8000-000000000702')$$,'42501',null,'a customer opt-out blocks ticket email replies');
update public.crm_contacts set opted_out=false where id='10000000-0000-4000-8000-000000000061';
select set_config('test.crm_ticket_response_id', (public.crm_prepare_ticket_response(
  '10000000-0000-4000-8000-000000000010',
  '10000000-0000-4000-8000-000000000071',
  'Your request is being reviewed.',
  '10000000-0000-4000-8000-000000000701'
)->>'id'), true);
select is((select status from public.crm_ticket_responses where id=current_setting('test.crm_ticket_response_id')::uuid),'queued','customer replies are queued before provider acceptance');
select is((public.crm_prepare_ticket_response(
  '10000000-0000-4000-8000-000000000010',
  '10000000-0000-4000-8000-000000000071',
  'Your request is being reviewed.',
  '10000000-0000-4000-8000-000000000701'
)->>'id'),current_setting('test.crm_ticket_response_id'),'repeating the same idempotency key does not create another reply');
select is((select count(*)::integer from public.crm_ticket_comments where is_internal=false),1,'queued replies are not exposed as customer-visible comments');
reset role;
select set_config('request.jwt.claim.role','service_role',true);
select public.crm_finalize_ticket_response(current_setting('test.crm_ticket_response_id')::uuid,'sent','resend','provider-message-test',null);
set local role authenticated;
select set_config('request.jwt.claim.role','authenticated',true);
select is((select status from public.crm_ticket_responses where id=current_setting('test.crm_ticket_response_id')::uuid),'sent','provider acceptance is recorded as sent');
select is((select count(*)::integer from public.crm_ticket_comments where is_internal=false),2,'accepted replies are added to the customer-visible ticket timeline');
select is(public.test_affected_rows($$update public.crm_opportunities set amount=100 where id='20000000-0000-4000-8000-000000000042'$$),0,'a member cannot update another organisation opportunity');
select is(public.test_affected_rows($$update public.crm_leads set status='qualified' where id='20000000-0000-4000-8000-000000000032'$$),0,'a member cannot update another organisation CRM lead');
select is(public.test_affected_rows($$update public.crm_accounts set name='Stolen' where id='20000000-0000-4000-8000-000000000052'$$),0,'a member cannot update another organisation account');
select is(public.test_affected_rows($$update public.crm_contacts set first_name='Stolen' where id='20000000-0000-4000-8000-000000000062'$$),0,'a member cannot update another organisation contact');
select is(public.test_affected_rows($$delete from public.crm_leads where id='20000000-0000-4000-8000-000000000032'$$),0,'a member cannot delete another organisation CRM lead');
select throws_ok(
  $$insert into public.crm_leads (organisation_id,first_name,last_name,created_by) values ('20000000-0000-4000-8000-000000000020','Cross','Tenant','10000000-0000-4000-8000-000000000001')$$,
  '42501', null, 'a member cannot insert a CRM lead into another organisation'
);
select is(public.test_affected_rows($$update public.travel_enquiries set status='lost' where id='20000000-0000-4000-8000-000000000021'$$), 0, 'a member cannot update another organisation enquiry');
select is(public.test_affected_rows($$delete from public.travel_enquiries where id='20000000-0000-4000-8000-000000000021'$$), 0, 'a member cannot delete another organisation enquiry');
select throws_ok(
  $$insert into public.travel_enquiries (organisation_id, customer_name, customer_email, destination, departure_date, return_date, traveller_count, created_by)
    values ('20000000-0000-4000-8000-000000000020', 'Cross Tenant', 'cross@example.test', 'Srinagar', current_date + 30, current_date + 31, 1, '10000000-0000-4000-8000-000000000001')$$,
  '42501', null, 'a member cannot insert into another organisation'
);

select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000003', true);
select is((select count(*)::integer from public.crm_leads), 1, 'a sales representative sees only assigned CRM leads');
select is((select count(*)::integer from public.crm_leads where id='10000000-0000-4000-8000-000000000031'), 0, 'a sales representative cannot read another employee lead');
select is(public.test_affected_rows($$update public.crm_leads set status='contacted' where id='10000000-0000-4000-8000-000000000031'$$),0,'a sales representative cannot edit another employee lead');
select is((select count(*)::integer from public.crm_pipeline_stages), 7, 'sales representatives can read pipeline stages without managing them');
select is((select count(*)::integer from public.crm_tickets), 0, 'sales representatives without support permission cannot read support cases');
select is(jsonb_array_length(public.crm_employee_performance('10000000-0000-4000-8000-000000000010',current_date-30,current_date)->'employees'),1,'sales representatives receive only their own employee performance');
select throws_ok($$insert into public.crm_ticket_categories(organisation_id,name,created_by) values ('10000000-0000-4000-8000-000000000010','Restricted','10000000-0000-4000-8000-000000000003')$$,'42501',null,'sales representatives cannot administer support categories');
select is((select count(*)::integer from public.crm_products), 1, 'sales representatives can view the product catalogue for deal pricing');
select throws_ok($$select count(*) from public.crm_campaign_metrics('10000000-0000-4000-8000-000000000010')$$, '42501', null, 'sales representatives without campaign access cannot read campaign metrics');
select is((select count(*)::integer from public.crm_notifications),1,'an assignee receives an in-app notification when a lead is assigned');
select is(public.crm_mark_notification_read('10000000-0000-4000-8000-000000000010',(select id from public.crm_notifications limit 1)),true,'a user can mark their own notification as read');
select is((select count(*)::integer from public.crm_notifications where read_at is not null),1,'notification read state is persisted');
select throws_ok($$select public.crm_mark_notification_read('20000000-0000-4000-8000-000000000020','20000000-0000-4000-8000-000000000099')$$,'42501',null,'a user cannot mark another organisation notification as read');
select is((select count(*)::integer from public.crm_global_search('10000000-0000-4000-8000-000000000010','Lead',50,0)),1,'global search respects record ownership for sales representatives');
select throws_ok($$insert into public.crm_custom_field_definitions(organisation_id,entity_type,field_key,label,field_type,created_by) values ('10000000-0000-4000-8000-000000000010','lead','rep_field','Rep field','text','10000000-0000-4000-8000-000000000003')$$,'42501',null,'sales representatives cannot create custom field definitions');
select throws_ok($$insert into public.crm_email_templates(organisation_id,name,subject,body,created_by) values ('10000000-0000-4000-8000-000000000010','Rep template','Hello','Message','10000000-0000-4000-8000-000000000003')$$,'42501',null,'sales representatives cannot manage organisation email templates');

reset role;
update public.crm_membership_roles set role='marketing_manager'
where organisation_id='10000000-0000-4000-8000-000000000010' and user_id='10000000-0000-4000-8000-000000000003';
set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000003', true);
select is((select count(*)::integer from public.organisation_memberships),2,'marketing managers with lead assignment permission can view organisation employee IDs');
select is(jsonb_array_length(public.crm_employee_performance('10000000-0000-4000-8000-000000000010',current_date-30,current_date)->'employees'),1,'marketing managers receive only their own employee performance');
reset role;
update public.crm_membership_roles set role='support_agent'
where organisation_id='10000000-0000-4000-8000-000000000010' and user_id='10000000-0000-4000-8000-000000000003';
set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000003', true);
select throws_ok($$select public.crm_employee_performance('10000000-0000-4000-8000-000000000010',current_date-30,current_date)$$,'42501',null,'support agents cannot access sales employee performance without report permission');
select throws_ok($$select public.crm_sales_trends('10000000-0000-4000-8000-000000000010',current_date-30,current_date,'month')$$,'42501',null,'support agents cannot access sales revenue trends without report permission');
reset role;
update public.crm_membership_roles set role='crm_admin'
where organisation_id='10000000-0000-4000-8000-000000000010' and user_id='10000000-0000-4000-8000-000000000003';
set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000003', true);
select is((select count(*)::integer from public.organisation_memberships), 2, 'CRM administrators can view the organisation team to assign CRM roles');
select is(jsonb_array_length(public.crm_employee_performance('10000000-0000-4000-8000-000000000010',current_date-30,current_date)->'employees'),2,'CRM administrators can view all employee performance');
select is(public.test_affected_rows($$insert into public.crm_email_templates(id,organisation_id,name,subject,body,created_by) values ('10000000-0000-4000-8000-000000000104','10000000-0000-4000-8000-000000000010','Welcome','Hello {{first_name}}','Welcome to {{company}}','10000000-0000-4000-8000-000000000003')$$),1,'CRM administrators can create validated email templates');
select throws_ok($$insert into public.crm_email_templates(organisation_id,name,subject,body,created_by) values ('10000000-0000-4000-8000-000000000010','Bad variable','Hello {{unknown}}','Message','10000000-0000-4000-8000-000000000003')$$,'22023',null,'email templates reject unknown variables');
select is(public.test_affected_rows($$insert into public.crm_teams(id,organisation_id,name,description,created_by) values ('10000000-0000-4000-8000-000000000099','10000000-0000-4000-8000-000000000010','Sales East','Regional sales team','10000000-0000-4000-8000-000000000003')$$),1,'CRM administrators can create organisation teams');
select is(public.test_affected_rows($$insert into public.crm_team_members(organisation_id,team_id,user_id,added_by) select t.organisation_id,t.id,m.user_id,'10000000-0000-4000-8000-000000000003' from public.crm_teams t cross join (values ('10000000-0000-4000-8000-000000000001'::uuid),('10000000-0000-4000-8000-000000000003'::uuid)) m(user_id) where t.organisation_id='10000000-0000-4000-8000-000000000010' and t.name='Sales East'$$),2,'CRM administrators can assign organisation members to a team');
select is(public.test_affected_rows($$update public.crm_leads set assigned_team_id='10000000-0000-4000-8000-000000000099' where id='10000000-0000-4000-8000-000000000033'$$),1,'CRM administrators can bulk-route leads to a team');
select is((select count(*)::integer from public.crm_lead_assignment_history where organisation_id='10000000-0000-4000-8000-000000000010' and lead_id='10000000-0000-4000-8000-000000000033'),2,'lead assignment changes append immutable employee and team history');
select is(public.test_affected_rows($$update public.crm_tickets set assigned_team_id='10000000-0000-4000-8000-000000000099' where id='10000000-0000-4000-8000-000000000071'$$),1,'CRM administrators can route support cases to a team');
reset role;
select is((select count(*)::integer from public.crm_notifications where organisation_id='10000000-0000-4000-8000-000000000010' and recipient_user_id='10000000-0000-4000-8000-000000000001' and notification_type='crm_leads.team_assigned' and subject_id='10000000-0000-4000-8000-000000000033'),1,'team assignment notifies the other members of a sales team about the lead');
select is((select count(*)::integer from public.crm_notifications where organisation_id='10000000-0000-4000-8000-000000000010' and recipient_user_id='10000000-0000-4000-8000-000000000001' and notification_type='crm_tickets.team_assigned' and subject_id='10000000-0000-4000-8000-000000000071'),1,'team assignment notifies the other members of the support team');
insert into public.crm_tickets(id,organisation_id,subject,created_by,assigned_to)
values ('10000000-0000-4000-8000-000000000073','10000000-0000-4000-8000-000000000010','Unassigned case','10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001');
update public.crm_membership_roles set role='support_agent'
where organisation_id='10000000-0000-4000-8000-000000000010' and user_id='10000000-0000-4000-8000-000000000003';
set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000003', true);
select is((select count(*)::integer from public.crm_tickets),1,'support agents see cases assigned to their team without seeing unrelated tenant cases');
select is((select count(*)::integer from public.crm_global_search('10000000-0000-4000-8000-000000000010','Case A',50,0) where entity_type='ticket' and record_id='10000000-0000-4000-8000-000000000071'),1,'global search includes team-assigned support cases visible to support agents');
select is(public.test_affected_rows($$update public.crm_tickets set status='in_progress' where id='10000000-0000-4000-8000-000000000071'$$),1,'support agents can update a case assigned to their team');
select is(private.crm_storage_record_access('10000000-0000-4000-8000-000000000010/ticket/10000000-0000-4000-8000-000000000071/proof.pdf',false),true,'team-scoped support agents can read files on their assigned cases');
reset role;
update public.crm_membership_roles set role='crm_admin'
where organisation_id='10000000-0000-4000-8000-000000000010' and user_id='10000000-0000-4000-8000-000000000003';
set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000003', true);
select is(public.test_affected_rows($$insert into public.crm_activities(id,organisation_id,activity_type,subject,due_at,lead_id,assigned_to,created_by,recurrence_frequency) values ('10000000-0000-4000-8000-000000000101','10000000-0000-4000-8000-000000000010','task','Weekly follow-up',now()-interval '1 day','10000000-0000-4000-8000-000000000033','10000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000003','weekly')$$),1,'users can create a recurring CRM task linked to an accessible lead');
select is(public.test_affected_rows($$update public.crm_activities set completed_at=now() where id='10000000-0000-4000-8000-000000000101'$$),1,'completing a recurring activity creates its next occurrence');
select is((select count(*)::integer from public.crm_activities where organisation_id='10000000-0000-4000-8000-000000000010' and subject='Weekly follow-up' and completed_at is null and recurrence_index=1 and due_at>now()),1,'the next recurring task is persisted as an open future occurrence');
select is(public.test_affected_rows($$insert into public.crm_automation_rules(id,organisation_id,name,trigger_event,conditions,actions,created_by) values ('10000000-0000-4000-8000-000000000091','10000000-0000-4000-8000-000000000010','New lead follow-up','lead.created','[{"field":"status","operator":"equals","value":"new"}]','[{"type":"create_task","subject":"Contact new lead","due_in_days":1}]','10000000-0000-4000-8000-000000000003')$$),1,'CRM administrators can create validated automation rules');
select is(public.test_affected_rows($$insert into public.crm_accounts(id,organisation_id,name,parent_account_id,created_by,owner_id) values ('10000000-0000-4000-8000-000000000093','10000000-0000-4000-8000-000000000010','Child account','10000000-0000-4000-8000-000000000051','10000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000003')$$),1,'accounts can be linked to a parent company in their organisation');
select throws_ok($$update public.crm_accounts set parent_account_id='10000000-0000-4000-8000-000000000093' where id='10000000-0000-4000-8000-000000000051'$$,'23514',null,'account hierarchy rejects cycles');
select throws_ok($$insert into public.crm_accounts(organisation_id,name,parent_account_id,created_by,owner_id) values ('10000000-0000-4000-8000-000000000010','Cross-tenant parent','20000000-0000-4000-8000-000000000052','10000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000003')$$,'23503',null,'account parent references cannot cross organisation boundaries');
select throws_ok($$insert into public.crm_contacts(organisation_id,account_id,first_name,last_name,email,created_by,owner_id) values ('10000000-0000-4000-8000-000000000010','10000000-0000-4000-8000-000000000051','Duplicate','Contact','contact-a@example.test','10000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000003')$$,'23505',null,'contact email duplicates are rejected inside the organisation');
select is((select count(*)::integer from public.crm_automation_rules where organisation_id='10000000-0000-4000-8000-000000000010'),1,'CRM administrators can read their organisation automation rules');
insert into public.crm_leads(id,organisation_id,first_name,last_name,custom_fields,created_by,owner_id)
values ('10000000-0000-4000-8000-000000000090','10000000-0000-4000-8000-000000000010','Automation','Test','{"region":"North"}'::jsonb,'10000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000003');
select is((select count(*)::integer from public.crm_automation_runs where organisation_id='10000000-0000-4000-8000-000000000010' and subject_id='10000000-0000-4000-8000-000000000090' and status='succeeded'),1,'lead-created trigger evaluates conditions and records a successful automation run');
select is((select count(*)::integer from public.crm_activities where lead_id='10000000-0000-4000-8000-000000000090' and subject='Contact new lead' and activity_type='task'),1,'automation action creates a linked CRM task');
insert into public.crm_territories(id,organisation_id,team_id,name,priority,criteria,created_by)
values ('10000000-0000-4000-8000-000000000098','10000000-0000-4000-8000-000000000010','10000000-0000-4000-8000-000000000099','Kashmir','200','{"countries":["India"],"states":["Jammu and Kashmir"]}','10000000-0000-4000-8000-000000000003');
update public.crm_leads set assigned_team_id=(select id from public.crm_teams where organisation_id='10000000-0000-4000-8000-000000000010' and name='Sales East') where id='10000000-0000-4000-8000-000000000031';
update public.crm_leads set country='India',state='Jammu and Kashmir' where id='10000000-0000-4000-8000-000000000031';
select is((select count(*)::integer from public.crm_leads where id='10000000-0000-4000-8000-000000000031' and territory_id='10000000-0000-4000-8000-000000000098'),1,'lead geography automatically assigns its matching territory');
update public.crm_accounts set country='India',state='Jammu and Kashmir' where id='10000000-0000-4000-8000-000000000051';
update public.crm_contacts set account_id=account_id where id='10000000-0000-4000-8000-000000000061';
select is((select count(*)::integer from public.crm_accounts where id='10000000-0000-4000-8000-000000000051' and territory_id='10000000-0000-4000-8000-000000000098'),1,'account geography automatically assigns its matching territory');
select is((select count(*)::integer from public.crm_contacts where id='10000000-0000-4000-8000-000000000061' and territory_id='10000000-0000-4000-8000-000000000098'),1,'contacts inherit the territory of their account');
update public.crm_opportunities set amount=1000,currency='USD',stage_id=(select id from public.crm_pipeline_stages where organisation_id='10000000-0000-4000-8000-000000000010' and is_won) where id='10000000-0000-4000-8000-000000000041';
update public.crm_opportunities set amount=2500 where id='10000000-0000-4000-8000-000000000041';
select is((select (point->>'revenue')::numeric from jsonb_array_elements(public.crm_sales_trends('10000000-0000-4000-8000-000000000010',current_date-30,current_date,'month')->'revenue_trends') point where point->>'currency'='USD'),1000::numeric,'won revenue trends use the amount snapshot recorded at the first won transition');
select is((public.crm_sales_trends('10000000-0000-4000-8000-000000000010',current_date-30,current_date,'month')->>'average_sales_cycle_days') is not null,true,'sales cycle reports use the first won transition date');
select is((select extract(month from (point->>'period')::date)::integer in (1,4,7,10) from jsonb_array_elements(public.crm_sales_trends('10000000-0000-4000-8000-000000000010',current_date-30,current_date,'quarter')->'revenue_trends') point where point->>'currency'='USD'),true,'quarterly revenue trends group wins into calendar quarters');
select throws_ok($$select public.crm_sales_trends('10000000-0000-4000-8000-000000000010',current_date-30,current_date,'year')$$,'22023',null,'sales revenue trends reject unsupported reporting intervals');

reset role;
update public.crm_membership_roles set role='sales_representative'
where organisation_id='10000000-0000-4000-8000-000000000010' and user_id='10000000-0000-4000-8000-000000000003';
set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000003', true);
select is((select count(*)::integer from public.crm_leads),3,'sales representatives can view leads assigned to their team');
select is((select count(*)::integer from public.crm_accounts),2,'sales representatives can view accounts assigned to their team');
select is((select count(*)::integer from public.crm_contacts),1,'sales representatives can view contacts assigned to their team');
select is((select count(*)::integer from public.crm_automation_rules),0,'sales representatives cannot read automation rules');
select is((select count(*)::integer from public.crm_quote_deliveries),0,'sales representatives cannot view delivery history for another user quote');
select throws_ok($$insert into public.crm_automation_rules(organisation_id,name,trigger_event,actions,created_by) values ('10000000-0000-4000-8000-000000000010','Unauthorised rule','lead.created','[{"type":"send_notification","subject":"Test"}]','10000000-0000-4000-8000-000000000003')$$,'42501',null,'sales representatives cannot create automation rules');
select throws_ok($$insert into public.crm_loss_reasons(organisation_id,label,created_by) values ('10000000-0000-4000-8000-000000000010','Unauthorised reason','10000000-0000-4000-8000-000000000003')$$,'42501',null,'sales representatives cannot manage organisation loss reasons');
select is(public.test_affected_rows($$update public.crm_organisation_preferences set default_currency='USD',currencies=array['USD'] where organisation_id='10000000-0000-4000-8000-000000000010'$$),0,'sales representatives cannot change organisation CRM preferences');
select is(public.test_affected_rows($$update public.crm_leads set status='contacted' where id='10000000-0000-4000-8000-000000000031'$$),1,'sales representatives can update their team leads');
select is((public.crm_operational_metrics('10000000-0000-4000-8000-000000000010',current_date-30,current_date)->'tickets'->>'total')::integer,0,'sales representative operational reports exclude support cases outside their role scope');
select is(jsonb_array_length(public.crm_operational_metrics('10000000-0000-4000-8000-000000000010',current_date-30,current_date)->'deal_aging'),0,'deal aging excludes opportunities outside a sales representative record scope');
select is((select count(*)::integer from public.crm_global_search('10000000-0000-4000-8000-000000000010','Lead',50,0)),3,'global search includes records assigned to a sales representative team');
select is(((public.crm_dashboard_summary('10000000-0000-4000-8000-000000000010',current_date,current_date)->'teams'->0->>'lead_count')::integer),2,'team performance reports include team-assigned leads');
select throws_ok($$insert into public.crm_territories(organisation_id,team_id,name,criteria,created_by) values ('10000000-0000-4000-8000-000000000010','10000000-0000-4000-8000-000000000099','Unauthorised territory','{"cities":["Srinagar"]}','10000000-0000-4000-8000-000000000003')$$,'42501',null,'sales representatives cannot manage territory rules');

select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', true);
select is((select count(*)::integer from public.organisations), 1, 'switching identity exposes only organisation B to its member');
select is((select count(*)::integer from public.travel_quotations), 1, 'organisation B sees its own quotation after switching identity');
select is((select count(*)::integer from public.crm_leads), 1, 'organisation B sees only its own CRM lead after switching identity');
select is((select count(*)::integer from public.crm_lead_assignment_history),1,'organisation B sees only its own lead assignment history');
select is((select count(*)::integer from public.crm_accounts), 1, 'organisation B sees only its own CRM account after switching identity');
select is((select count(*)::integer from public.crm_contacts), 1, 'organisation B sees only its own CRM contact after switching identity');
select is((select count(*)::integer from public.crm_contact_methods),0,'organisation B cannot read organisation A contact methods');
select is((select count(*)::integer from public.crm_opportunities), 1, 'organisation B sees only its own CRM opportunity after switching identity');
select is((select count(*)::integer from public.crm_tickets), 1, 'organisation B sees only its own support case after switching identity');
select is(jsonb_array_length(public.crm_employee_performance('20000000-0000-4000-8000-000000000020',current_date-30,current_date)->'employees'),1,'employee performance remains isolated to organisation B');
select is(jsonb_array_length(public.crm_sales_trends('20000000-0000-4000-8000-000000000020',current_date-30,current_date,'month')->'revenue_trends'),0,'organisation B cannot see organisation A sales revenue trends');
select is((select count(*)::integer from public.crm_ticket_categories),1,'organisation B cannot read organisation A ticket categories');
select is((select count(*)::integer from public.crm_ticket_responses),0,'organisation B cannot read organisation A customer replies');
select is((select count(*)::integer from public.crm_lead_statuses where organisation_id='10000000-0000-4000-8000-000000000010'),0,'organisation B cannot read organisation A custom lead statuses');
select is((select count(*)::integer from public.crm_activity_types where organisation_id='10000000-0000-4000-8000-000000000010'),0,'organisation B cannot read organisation A custom activity types');
select is((select count(*)::integer from public.crm_loss_reasons where organisation_id='10000000-0000-4000-8000-000000000010'),0,'organisation B cannot read organisation A custom loss reasons');
select is(private.crm_storage_record_access('10000000-0000-4000-8000-000000000010/ticket/10000000-0000-4000-8000-000000000071/proof.pdf',false),false,'another organisation cannot access a case attachment path');
select is((select count(*)::integer from public.crm_campaigns), 1, 'organisation B sees only its own campaign after switching identity');
select is((select count(*)::integer from public.crm_products), 1, 'organisation B sees only its own product catalogue after switching identity');
select is((select count(*)::integer from public.crm_quotes), 0, 'organisation B cannot see organisation A quotations');
select is((select count(*)::integer from public.crm_quote_deliveries),0,'organisation B cannot view organisation A quotation deliveries');
select is((select count(*)::integer from public.crm_sales_orders),0,'organisation B cannot see organisation A sales orders');
select is((public.crm_customer_retention('20000000-0000-4000-8000-000000000020',current_date-30,current_date)->>'customers_in_range')::integer,0,'customer retention remains isolated between organisations');
select is((public.crm_operational_metrics('20000000-0000-4000-8000-000000000020',current_date-30,current_date)->'tickets'->>'total')::integer,1,'organisation B reports only its own support case');
select is((public.crm_operational_metrics('20000000-0000-4000-8000-000000000020',current_date-30,current_date)->'deal_aging'->0->>'opportunity_count')::integer,1,'organisation B deal aging contains only its own open opportunity');
select is((select count(*)::integer from public.crm_notifications),0,'organisation B cannot read organisation A notifications');
select is((select count(*)::integer from public.crm_teams),0,'organisation B cannot see organisation A teams');
select is((select count(*)::integer from public.crm_territories),0,'organisation B cannot see organisation A territories');
select is((select count(*)::integer from public.crm_automation_rules),0,'organisation B cannot see organisation A automation rules');
select is((select count(*)::integer from public.crm_email_templates),0,'organisation B cannot see organisation A email templates');
select is((select count(*)::integer from public.crm_automation_runs),0,'organisation B cannot see organisation A automation history');
select is((select count(*)::integer from public.crm_organisation_preferences),1,'organisation B can read its own CRM preferences');
select is((select count(*)::integer from public.crm_organisation_preferences where organisation_id='10000000-0000-4000-8000-000000000010'),0,'organisation B cannot read organisation A CRM preferences');
select is(public.test_affected_rows($$insert into public.crm_contacts(organisation_id,first_name,last_name,email,created_by,owner_id) values ('20000000-0000-4000-8000-000000000020','Separate','Tenant','contact-a@example.test','20000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000002')$$),1,'the same contact email can exist independently in another organisation');
select is(public.test_affected_rows($$delete from public.crm_teams where organisation_id='10000000-0000-4000-8000-000000000010'$$),0,'organisation B cannot delete organisation A teams');
select throws_ok($$insert into public.crm_leads(organisation_id,first_name,last_name,created_by,assigned_team_id) values ('20000000-0000-4000-8000-000000000020','Cross','Tenant','20000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000099')$$,'23503',null,'a CRM record cannot be assigned to another organisation team');
select throws_ok($$insert into public.crm_tickets(organisation_id,subject,created_by,assigned_team_id) values ('20000000-0000-4000-8000-000000000020','Cross tenant team','20000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000099')$$,'23503',null,'a support case cannot be assigned to another organisation team');
select throws_ok($$insert into public.crm_organisation_preferences(organisation_id,default_currency,currencies) values ('10000000-0000-4000-8000-000000000010','INR',array['INR','BAD!'])$$,'22023','Currencies must be three-letter uppercase ISO codes','invalid currency codes are rejected by the database');

-- Travel quotation financial confidentiality tests
select is((select count(*)::integer from public.travel_quotation_financials where organisation_id='10000000-0000-4000-8000-000000000010'),0,'organisation B owner cannot read organisation A quotation financials directly');
select throws_ok($$select * from public.get_travel_quotation_financials('10000000-0000-4000-8000-000000000010')$$,'42501',null,'organisation B owner cannot call get_travel_quotation_financials for organisation A');

select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
select set_config('test.created_travel_quote_id', public.create_travel_quotation('10000000-0000-4000-8000-000000000011','[{"description":"Flight","quantity":2,"unit_cost":200,"unit_price":300}]'::jsonb)::text, true);
select is((select internal_cost from public.travel_quotation_financials where quotation_id=current_setting('test.created_travel_quote_id')::uuid),400.00::numeric,'authorised owner can read internal cost from travel_quotation_financials');
select is((select profit_amount from public.get_travel_quotation_financials('10000000-0000-4000-8000-000000000010',current_setting('test.created_travel_quote_id')::uuid) limit 1),200.00::numeric,'authorised owner can retrieve profit amount through get_travel_quotation_financials');
select is((select ((line_items->0) ? 'unit_cost') from public.travel_quotations where id=current_setting('test.created_travel_quote_id')::uuid),false,'customer-facing travel_quotations line_items omit unit_cost');

select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000003', true);
select is((select count(*)::integer from public.travel_quotation_financials),0,'ordinary organisation employee cannot select internal costs or profits');
select throws_ok($$select * from public.get_travel_quotation_financials('10000000-0000-4000-8000-000000000010')$$,'42501',null,'ordinary organisation employee cannot execute get_travel_quotation_financials');
select is((select count(*)::integer from public.travel_quotations),2,'ordinary organisation employee still retains customer-facing quotation access');

-- Read-only CRM role enforcement
reset role;
update public.crm_membership_roles set role='read_only'
where organisation_id='10000000-0000-4000-8000-000000000010' and user_id='10000000-0000-4000-8000-000000000003';
set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000003', true);
select is((select count(*)::integer from public.crm_leads where organisation_id='10000000-0000-4000-8000-000000000010') > 0,true,'read-only CRM role can read tenant leads');
select throws_ok($$insert into public.crm_leads(organisation_id,first_name,last_name,custom_fields,created_by) values ('10000000-0000-4000-8000-000000000010','Read','Only','{"region":"North"}'::jsonb,'10000000-0000-4000-8000-000000000003')$$,'42501',null,'read-only CRM role cannot insert leads');
select is(public.test_affected_rows($$update public.crm_leads set company='Blocked' where organisation_id='10000000-0000-4000-8000-000000000010'$$),0,'read-only CRM role cannot update leads');

-- Custom lead status automation validation and execution-time enforcement
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', true);
insert into public.crm_lead_statuses(organisation_id,status_key,label,position,is_active,created_by)
values ('20000000-0000-4000-8000-000000000020','org_b_only','Org B Only',5,true,'20000000-0000-4000-8000-000000000002');

select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
insert into public.crm_lead_statuses(organisation_id,status_key,label,position,is_active,created_by)
values
  ('10000000-0000-4000-8000-000000000010','vip_nurturing','VIP Nurturing',6,true,'10000000-0000-4000-8000-000000000001'),
  ('10000000-0000-4000-8000-000000000010','dormant_custom','Dormant',7,false,'10000000-0000-4000-8000-000000000001');
select is(public.test_affected_rows($$insert into public.crm_automation_rules(id,organisation_id,name,trigger_event,conditions,actions,created_by) values ('10000000-0000-4000-8000-000000000095','10000000-0000-4000-8000-000000000010','VIP custom route','lead.created','[{"field":"source","operator":"equals","value":"VIP"}]','[{"type":"update_status","value":"vip_nurturing"}]','10000000-0000-4000-8000-000000000001')$$),1,'automation rules accept active custom lead statuses in the same organisation');
select throws_ok($$insert into public.crm_automation_rules(organisation_id,name,trigger_event,actions,created_by) values ('10000000-0000-4000-8000-000000000010','Inactive custom status','lead.created','[{"type":"update_status","value":"dormant_custom"}]','10000000-0000-4000-8000-000000000001')$$,'22023',null,'automation rules reject inactive custom lead statuses');
select throws_ok($$insert into public.crm_automation_rules(organisation_id,name,trigger_event,actions,created_by) values ('10000000-0000-4000-8000-000000000010','Cross-tenant status','lead.created','[{"type":"update_status","value":"org_b_only"}]','10000000-0000-4000-8000-000000000001')$$,'22023',null,'automation rules reject custom lead statuses from other organisations');
select throws_ok($$insert into public.crm_automation_rules(organisation_id,name,trigger_event,actions,created_by) values ('10000000-0000-4000-8000-000000000010','Invalid status','lead.created','[{"type":"update_status","value":"does_not_exist"}]','10000000-0000-4000-8000-000000000001')$$,'22023',null,'automation rules reject unknown lead status keys');
insert into public.crm_leads(id,organisation_id,first_name,last_name,source,custom_fields,created_by,owner_id)
values ('10000000-0000-4000-8000-000000000111','10000000-0000-4000-8000-000000000010','VIP','Active','VIP','{"region":"North"}'::jsonb,'10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001');
select is((select status from public.crm_leads where id='10000000-0000-4000-8000-000000000111'),'vip_nurturing','automation execution applies active custom lead statuses');
update public.crm_lead_statuses set is_active=false where organisation_id='10000000-0000-4000-8000-000000000010' and status_key='vip_nurturing';
insert into public.crm_leads(id,organisation_id,first_name,last_name,source,custom_fields,created_by,owner_id)
values ('10000000-0000-4000-8000-000000000112','10000000-0000-4000-8000-000000000010','VIP','Deactivated','VIP','{"region":"North"}'::jsonb,'10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001');
select is((select status from public.crm_automation_runs where rule_id='10000000-0000-4000-8000-000000000095' and subject_id='10000000-0000-4000-8000-000000000112'),'failed','automation execution rejects a custom lead status after deactivation and records failure');
select is((select status from public.crm_leads where id='10000000-0000-4000-8000-000000000112'),'new','failed automation execution does not assign an inactive custom lead status');

-- Sales manager permissions, lead conversion compatibility, and overdue automation dispatch
reset role;
update public.crm_membership_roles set role='sales_manager'
  where organisation_id='10000000-0000-4000-8000-000000000010' and user_id='10000000-0000-4000-8000-000000000003';
set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000003', true);
select is(private.has_crm_permission('10000000-0000-4000-8000-000000000010','pipelines.manage'),true,'sales managers can manage sales pipelines');
select is(private.has_crm_permission('10000000-0000-4000-8000-000000000010','campaigns.view_all'),false,'sales managers do not receive marketing campaign permissions');
select is(private.can_manage_crm_automation('10000000-0000-4000-8000-000000000010'),false,'sales managers cannot manage tenant automation rules');
reset role;
update public.crm_membership_roles set role='read_only'
  where organisation_id='10000000-0000-4000-8000-000000000010' and user_id='10000000-0000-4000-8000-000000000003';
set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000003', true);
select throws_ok($$select public.crm_process_overdue_automations('10000000-0000-4000-8000-000000000010')$$,'42501',null,'read-only members cannot trigger overdue task automations');
select throws_ok($$select public.crm_convert_lead('10000000-0000-4000-8000-000000000031','Read Only Co','Denied deal',100,'INR',null)$$,'42501',null,'read-only members cannot convert leads');
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', true);
select throws_ok($$select public.crm_process_overdue_automations('10000000-0000-4000-8000-000000000010')$$,'42501',null,'other organisations cannot run overdue task automations across tenants');
select throws_ok($$select public.crm_convert_lead('10000000-0000-4000-8000-000000000031','Cross Co','Cross deal',100,'INR',null)$$,'42501',null,'other organisations cannot convert organisation A leads');
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
insert into public.crm_leads(id,organisation_id,first_name,last_name,company,email,custom_fields,created_by,owner_id)
values ('10000000-0000-4000-8000-000000000113','10000000-0000-4000-8000-000000000010','Convert','Ready','Converted Travels','convert-lead@example.test','{"region":"North"}'::jsonb,'10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001');
select ok((public.crm_convert_lead('10000000-0000-4000-8000-000000000113','Converted Travels','Converted Group Deal',1500,'INR',current_date+10) ->> 'contact_id') is not null,'lead conversion succeeds even when lead-only custom fields exist');
select throws_ok($$select public.crm_convert_lead('10000000-0000-4000-8000-000000000113','Converted Travels','Duplicate Deal',1500,'INR',current_date+10)$$,'23505',null,'already-converted leads cannot be converted twice');
insert into public.crm_automation_rules(id,organisation_id,name,trigger_event,conditions,actions,created_by)
values ('10000000-0000-4000-8000-000000000114','10000000-0000-4000-8000-000000000010','Notify overdue tasks','task.overdue','[]'::jsonb,'[{"type":"send_notification","subject":"Overdue follow-up","body":"Task passed its due date."}]'::jsonb,'10000000-0000-4000-8000-000000000001');
insert into public.crm_activities(id,organisation_id,activity_type,subject,due_at,lead_id,assigned_to,created_by)
values ('10000000-0000-4000-8000-000000000115','10000000-0000-4000-8000-000000000010','task','Overdue callback',now()-interval '2 hours','10000000-0000-4000-8000-000000000031','10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001');
select ok(public.crm_process_overdue_automations('10000000-0000-4000-8000-000000000010') >= 1,'authorised CRM administrators can dispatch overdue task automations');
select is((select status from public.crm_automation_runs where rule_id='10000000-0000-4000-8000-000000000114' and subject_id='10000000-0000-4000-8000-000000000115'),'succeeded','overdue automation execution records a succeeded run');
select throws_ok($$select public.crm_process_all_overdue_automations()$$,'42501',null,'authenticated users cannot execute service-only batch overdue automations');
select throws_ok($$select private.run_scheduled_overdue_crm_automations()$$,'42501',null,'authenticated users cannot execute the private pg_cron overdue automation wrapper');
insert into public.crm_activities(id,organisation_id,activity_type,subject,due_at,lead_id,assigned_to,created_by)
values ('10000000-0000-4000-8000-000000000116','10000000-0000-4000-8000-000000000010','reminder','Scheduled batch overdue check',now()-interval '3 hours','10000000-0000-4000-8000-000000000031','10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001');
reset role;
select set_config('request.jwt.claim.role','service_role',true);
select ok(((public.crm_process_all_overdue_automations() ->> 'organisations_processed')::integer >= 1),'service role can process batch overdue automations across organisations');
set local role authenticated;
select set_config('request.jwt.claim.role','authenticated',true);
select is((select status from public.crm_automation_runs where rule_id='10000000-0000-4000-8000-000000000114' and subject_id='10000000-0000-4000-8000-000000000116'),'succeeded','batch overdue automation runner dispatches tasks and records succeeded runs');

-- Ownership immutability (even for a dual-tenant admin), storage path traversal, and inactive territory guards
reset role;
insert into public.organisation_memberships(organisation_id,user_id,role)
values ('20000000-0000-4000-8000-000000000020','10000000-0000-4000-8000-000000000001','admin')
on conflict (organisation_id,user_id) do nothing;
set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
select throws_ok($$update public.crm_leads set organisation_id='20000000-0000-4000-8000-000000000020' where id='10000000-0000-4000-8000-000000000031'$$,'42501','Organisation ownership cannot be changed','CRM record organisation ownership cannot be modified even by a dual-tenant admin');
select throws_ok($$update public.travel_enquiries set organisation_id='20000000-0000-4000-8000-000000000020' where id='10000000-0000-4000-8000-000000000011'$$,'42501','Organisation ownership cannot be changed','Travel enquiry organisation ownership cannot be modified even by a dual-tenant admin');
select is(private.crm_storage_record_access('10000000-0000-4000-8000-000000000010/ticket/10000000-0000-4000-8000-000000000071/../secret.pdf',false),false,'storage access helper blocks path traversal sequences');
select is(private.crm_storage_record_access('10000000-0000-4000-8000-000000000010/ticket/10000000-0000-4000-8000-000000000071/',false),false,'storage access helper blocks empty attachment filenames');
update public.crm_territories set is_active=false where id='10000000-0000-4000-8000-000000000098';
select throws_ok($$update public.crm_leads set territory_id='10000000-0000-4000-8000-000000000098' where id='10000000-0000-4000-8000-000000000033'$$,'23514',null,'inactive sales territories cannot be manually assigned');
select is((public.create_organisation('Onboarded Org', 'onboarded-org-test')).slug,'onboarded-org-test','authenticated onboarding creates an organisation idempotently without provisioning duplicates');

-- Subscriptions, entitlements, platform isolation, and member invitations
reset role;
insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values
  ('30000000-0000-4000-8000-000000000004', 'authenticated', 'authenticated', 'platform-op@example.test', '', now(), now(), now()),
  ('40000000-0000-4000-8000-000000000005', 'authenticated', 'authenticated', 'invited-rep@example.test', '', now(), now(), now())
on conflict (id) do nothing;
insert into public.platform_memberships (user_id, role)
values ('30000000-0000-4000-8000-000000000004', 'platform_admin')
on conflict (user_id) do nothing;

set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
select is((public.get_organisation_entitlements('10000000-0000-4000-8000-000000000010') ->> 'plan_code'), 'foundation', 'new organisations receive the configurable foundation default subscription');

select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000003', true);
select throws_ok($$select public.set_organisation_application_status('10000000-0000-4000-8000-000000000010', (select id from public.applications where slug = 'travel'), 'suspended')$$, '42501', null, 'non-admin members cannot toggle organisation application activation');

select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', true);
select throws_ok($$select public.platform_upsert_plan('rogue', 'Rogue', '', 0, 'INR', '{"applications":["travel"]}'::jsonb, true, false)$$, '42501', null, 'organisation owners cannot upsert platform subscription plans');
select throws_ok($$select public.platform_assign_organisation_subscription('10000000-0000-4000-8000-000000000010', (select id from public.platform_plans where code = 'scale'), 'active', '{}'::jsonb, 'manual')$$, '42501', null, 'organisation owners cannot assign subscriptions across tenants');
select throws_ok($$select public.platform_list_audit_events(10)$$, '42501', null, 'organisation owners cannot query platform-wide audit events');

select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
select throws_ok($$insert into public.platform_memberships(user_id, role) values ('10000000-0000-4000-8000-000000000001', 'platform_admin')$$, '42501', null, 'organisation owners cannot grant themselves platform roles');

select set_config('request.jwt.claim.sub', '30000000-0000-4000-8000-000000000004', true);
select is((public.platform_upsert_plan('custom_agency', 'Custom Agency', 'Tiered plan', 2500, 'INR', '{"applications":["travel"],"max_members":20,"travel_bookings":true,"travel_suppliers":true}'::jsonb, true, false)).code, 'custom_agency', 'platform admin can configure subscription plans and entitlements');
select is((public.platform_assign_organisation_subscription('10000000-0000-4000-8000-000000000010', (select id from public.platform_plans where code = 'custom_agency'), 'suspended', '{}'::jsonb, 'manual')).status, 'suspended', 'platform admin can suspend an organisation subscription');

select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
select throws_ok($$select public.set_organisation_application_status('10000000-0000-4000-8000-000000000010', (select id from public.applications where slug = 'crm'), 'active')$$, '42501', null, 'suspended organisation subscriptions block enabling applications');

select set_config('request.jwt.claim.sub', '30000000-0000-4000-8000-000000000004', true);
select set_config('orbit.test_restored', (public.platform_assign_organisation_subscription('10000000-0000-4000-8000-000000000010', (select id from public.platform_plans where code = 'foundation'), 'active', '{}'::jsonb, 'manual')).status, true);

select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
select is((public.set_organisation_application_status('10000000-0000-4000-8000-000000000010', (select id from public.applications where slug = 'travel'), 'active')).status, 'active', 'organisation owner can activate entitled travel application');

do $$
declare
  inv_row public.organisation_invitations;
begin
  inv_row := public.create_organisation_invitation('10000000-0000-4000-8000-000000000010', 'invited-rep@example.test', 'employee');
  perform set_config('orbit.test_invite_token', inv_row.invite_token::text, true);
  perform set_config('orbit.test_invite_status', inv_row.status, true);
end;
$$;
select is(current_setting('orbit.test_invite_status'), 'pending', 'organisation owner can create pending member invitations');

select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', true);
select throws_ok($$select public.accept_organisation_invitation(current_setting('orbit.test_invite_token')::uuid)$$, '42501', null, 'invitations cannot be accepted by a different user email');
select is((select count(*)::integer from public.organisation_invitations where organisation_id = '10000000-0000-4000-8000-000000000010'), 0, 'other organisations cannot read tenant invitations');

select set_config('request.jwt.claim.sub', '40000000-0000-4000-8000-000000000005', true);
select is((public.accept_organisation_invitation(current_setting('orbit.test_invite_token')::uuid)).role, 'employee', 'matching invited user can accept invitation to join workspace');
select throws_ok($$select public.update_organisation_member_role('10000000-0000-4000-8000-000000000010', '10000000-0000-4000-8000-000000000003', 'admin')$$, '42501', null, 'ordinary employees cannot change workspace member roles');

select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
select throws_ok($$select public.update_organisation_member_role('10000000-0000-4000-8000-000000000010', '10000000-0000-4000-8000-000000000001', 'admin')$$, '23514', null, 'the sole organisation owner cannot be demoted');
select lives_ok($$select public.remove_organisation_member('10000000-0000-4000-8000-000000000010', '40000000-0000-4000-8000-000000000005')$$, 'organisation owner can remove non-owner members');

select set_config('request.jwt.claim.sub', '30000000-0000-4000-8000-000000000004', true);
select ok((select count(*) >= 2 from public.platform_list_organisations()), 'platform admin can list platform organisations and subscriptions');
select is((public.platform_set_application_availability((select id from public.applications where slug = 'crm'), false)).is_available, false, 'platform admin can toggle application catalogue availability');
select set_config('orbit.test_crm_restored', (public.platform_set_application_availability((select id from public.applications where slug = 'crm'), true)).is_available::text, true);
select is((select count(*)::integer from public.travel_enquiries where organisation_id = '10000000-0000-4000-8000-000000000010'), 0, 'platform administrators without tenant membership cannot read tenant travel data');

-- Travel customers, suppliers, bookings, lifecycle transitions & payment recalculation
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
insert into public.travel_suppliers (id, organisation_id, name, supplier_type, status, contact_name, contact_email, country, city, created_by)
values
  ('10000000-0000-4000-8000-000000000201', '10000000-0000-4000-8000-000000000010', 'Himalayan Retreat', 'hotel', 'active', 'Aarav', 'res@retreat.example.test', 'India', 'Srinagar', '10000000-0000-4000-8000-000000000001'),
  ('10000000-0000-4000-8000-000000000202', '10000000-0000-4000-8000-000000000010', 'Archived Transfers', 'transport', 'inactive', 'Old Ops', 'old@transfers.example.test', 'India', 'Leh', '10000000-0000-4000-8000-000000000001');
select ok(exists(select 1 from public.travel_suppliers where id = '10000000-0000-4000-8000-000000000201'), 'organisation members can create travel suppliers');

select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', true);
select is((select count(*)::integer from public.travel_suppliers where organisation_id = '10000000-0000-4000-8000-000000000010'), 0, 'other organisations cannot view tenant travel suppliers');
select throws_ok($$insert into public.travel_suppliers(organisation_id, name, supplier_type, created_by) values ('10000000-0000-4000-8000-000000000010', 'Cross Supplier', 'hotel', '20000000-0000-4000-8000-000000000002')$$, '42501', null, 'other organisations cannot insert tenant travel suppliers');

select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
do $$
declare
  b_row public.travel_bookings;
begin
  b_row := public.create_travel_booking(
    '10000000-0000-4000-8000-000000000010',
    '10000000-0000-4000-8000-000000000011',
    null,
    null,
    null,
    null,
    null,
    null,
    null,
    null,
    2,
    'INR',
    75000,
    '10000000-0000-4000-8000-000000000201',
    'Booking created from pgTAP verification'
  );
  perform set_config('orbit.test_booking_id', b_row.id::text, true);
  perform set_config('orbit.test_customer_id', b_row.customer_id::text, true);
  perform set_config('orbit.test_booking_status', b_row.status, true);
end;
$$;
select is(current_setting('orbit.test_booking_status'), 'pending', 'creating a travel booking from an enquiry starts in pending status');
select throws_ok($$select public.transition_travel_booking_status('10000000-0000-4000-8000-000000000010', current_setting('orbit.test_booking_id')::uuid, 'completed', null)$$, '22023', null, 'bookings cannot skip intermediate lifecycle states');
select is((public.transition_travel_booking_status('10000000-0000-4000-8000-000000000010', current_setting('orbit.test_booking_id')::uuid, 'confirmed', null)).status, 'confirmed', 'booking owner can confirm a pending booking');

select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000003', true);
select throws_ok($$select public.transition_travel_booking_status('10000000-0000-4000-8000-000000000010', current_setting('orbit.test_booking_id')::uuid, 'in_progress', null)$$, '42501', null, 'other non-admin employees cannot transition someone elses booking');

select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
select throws_ok($$insert into public.travel_booking_suppliers(organisation_id, booking_id, supplier_id, service_description, created_by) values ('10000000-0000-4000-8000-000000000010', current_setting('orbit.test_booking_id')::uuid, '10000000-0000-4000-8000-000000000202', 'Inactive supplier test', '10000000-0000-4000-8000-000000000001')$$, '23514', null, 'inactive suppliers cannot be allocated to travel bookings');
select throws_ok($$insert into public.travel_booking_payments(organisation_id, booking_id, amount, currency, payment_method, created_by) values ('10000000-0000-4000-8000-000000000010', current_setting('orbit.test_booking_id')::uuid, 5000, 'INR', 'upi', '10000000-0000-4000-8000-000000000001')$$, '42501', null, 'direct client inserts into booking payments are blocked');
select throws_ok($$select public.record_travel_booking_payment('10000000-0000-4000-8000-000000000010', current_setting('orbit.test_booking_id')::uuid, 5000, 'USD', 'card')$$, '22023', null, 'payments must match the booking currency');

do $$
declare
  pay_row public.travel_booking_payments;
begin
  pay_row := public.record_travel_booking_payment(
    '10000000-0000-4000-8000-000000000010',
    current_setting('orbit.test_booking_id')::uuid,
    25000,
    'INR',
    'bank_transfer',
    'recorded',
    'UTR-PGTAP-1'
  );
  perform set_config('orbit.test_payment_id', pay_row.id::text, true);
end;
$$;
select is((select paid_amount from public.travel_bookings where id = current_setting('orbit.test_booking_id')::uuid), 25000.00::numeric(12, 2), 'recording a travel payment updates booking paid_amount server-side');
select set_config('orbit.test_refund_status', (public.update_travel_payment_status('10000000-0000-4000-8000-000000000010', current_setting('orbit.test_payment_id')::uuid, 'refunded')).status, true);
select is((select paid_amount from public.travel_bookings where id = current_setting('orbit.test_booking_id')::uuid), 0.00::numeric(12, 2), 'refunding a travel payment recalculates booking paid_amount back to zero');

do $$
declare
  b_cancelled public.travel_bookings;
begin
  b_cancelled := public.create_travel_booking(
    '10000000-0000-4000-8000-000000000010',
    null,
    null,
    current_setting('orbit.test_customer_id')::uuid,
    null,
    null,
    null,
    'Goa',
    current_date + 40,
    current_date + 44,
    2,
    'INR',
    30000,
    null,
    'Booking to cancel'
  );
  b_cancelled := public.transition_travel_booking_status('10000000-0000-4000-8000-000000000010', b_cancelled.id, 'cancelled', 'Client rescheduled');
  perform set_config('orbit.test_cancelled_booking_id', b_cancelled.id::text, true);
end;
$$;
select throws_ok($$select public.record_travel_booking_payment('10000000-0000-4000-8000-000000000010', current_setting('orbit.test_cancelled_booking_id')::uuid, 1000, 'INR', 'upi')$$, '22023', null, 'cancelled bookings reject new payments');
select throws_ok($$delete from public.travel_customers where id = current_setting('orbit.test_customer_id')::uuid$$, '23503', null, 'travel customers linked to existing bookings cannot be deleted');

select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000003', true);
select is((public.get_travel_dashboard_summary('10000000-0000-4000-8000-000000000010', 'month') -> 'admin_financials'), 'null'::jsonb, 'non-admin travel members receive null admin_financials in dashboard summary');

select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
select ok((public.get_travel_dashboard_summary('10000000-0000-4000-8000-000000000010', 'month') ->> 'bookings_active')::integer >= 1 and (public.get_travel_dashboard_summary('10000000-0000-4000-8000-000000000010', 'month') -> 'admin_financials') is not null, 'organisation admins receive active booking totals and admin_financials summary');

-- Corrected booking_supplier split RLS policies & suspended ORBIT Travel guards
insert into public.travel_suppliers (id, organisation_id, name, supplier_type, status, contact_name, contact_email, country, city, created_by)
values
  ('10000000-0000-4000-8000-000000000203', '10000000-0000-4000-8000-000000000010', 'Mountain Lodge', 'hotel', 'active', 'Kiran', 'lodge@example.test', 'India', 'Manali', '10000000-0000-4000-8000-000000000001');

select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000003', true);
select throws_ok($$insert into public.travel_booking_suppliers(organisation_id, booking_id, supplier_id, service_description, created_by) values ('10000000-0000-4000-8000-000000000010', current_setting('orbit.test_booking_id')::uuid, '10000000-0000-4000-8000-000000000203', 'Employee hijack', '10000000-0000-4000-8000-000000000003')$$, '42501', null, 'non-owner employees cannot assign suppliers to someone elses booking');

select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
select lives_ok($$insert into public.travel_booking_suppliers(organisation_id, booking_id, supplier_id, service_description, created_by) values ('10000000-0000-4000-8000-000000000010', current_setting('orbit.test_booking_id')::uuid, '10000000-0000-4000-8000-000000000203', 'Mountain lodge allocation', '10000000-0000-4000-8000-000000000001')$$, 'booking owner can insert booking supplier allocation under split RLS policies');
select is(public.test_affected_rows(format('update public.travel_booking_suppliers set status = %L where booking_id = %L and supplier_id = %L', 'confirmed', current_setting('orbit.test_booking_id'), '10000000-0000-4000-8000-000000000203')), 1, 'booking owner can update booking supplier allocation without tg_op policy errors');

select set_config('orbit.test_travel_suspended', (public.set_organisation_application_status('10000000-0000-4000-8000-000000000010', (select id from public.applications where slug = 'travel'), 'suspended')).status, true);
select throws_ok($$insert into public.travel_customers(organisation_id, full_name, email, created_by) values ('10000000-0000-4000-8000-000000000010', 'Blocked Guest', 'blocked@example.test', '10000000-0000-4000-8000-000000000001')$$, '42501', null, 'suspending travel blocks direct customer inserts');
select is(public.test_affected_rows(format('update public.travel_customers set nationality = %L where id = %L', 'India', current_setting('orbit.test_customer_id'))), 0, 'suspending travel blocks direct customer updates');
select throws_ok($$insert into public.travel_suppliers(organisation_id, name, supplier_type, created_by) values ('10000000-0000-4000-8000-000000000010', 'Blocked Supplier', 'hotel', '10000000-0000-4000-8000-000000000001')$$, '42501', null, 'suspending travel blocks direct supplier inserts');
select is(public.test_affected_rows(format('update public.travel_bookings set notes = %L where id = %L', 'Suspended write attempt', current_setting('orbit.test_booking_id'))), 0, 'suspending travel blocks direct booking updates');
select is(public.test_affected_rows(format('update public.travel_booking_suppliers set status = %L where booking_id = %L and supplier_id = %L', 'cancelled', current_setting('orbit.test_booking_id'), '10000000-0000-4000-8000-000000000203')), 0, 'suspending travel blocks direct booking supplier updates');
select throws_ok($$select public.transition_travel_booking_status('10000000-0000-4000-8000-000000000010', current_setting('orbit.test_booking_id')::uuid, 'in_progress', null)$$, '42501', null, 'suspending travel blocks booking status transition RPC');
select throws_ok($$select public.update_travel_payment_status('10000000-0000-4000-8000-000000000010', current_setting('orbit.test_payment_id')::uuid, 'failed')$$, '42501', null, 'suspending travel blocks payment status update RPC');

select * from finish();
rollback;
