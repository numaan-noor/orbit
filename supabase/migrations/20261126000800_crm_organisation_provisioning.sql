-- Ensure every newly created workspace starts with CRM enabled and a usable default pipeline.
create or replace function private.provision_crm_for_organisation()
returns trigger language plpgsql security definer set search_path = '' as $$
declare crm_application_id uuid; default_pipeline_id uuid;
begin
  select a.id into strict crm_application_id from public.applications a where a.slug='crm' and a.is_available;
  insert into public.organisation_applications(organisation_id,application_id,activated_by)
    values(new.id,crm_application_id,new.created_by)
    on conflict (organisation_id,application_id) do nothing;
  insert into public.crm_pipelines(organisation_id,name,is_default)
    values(new.id,'Sales pipeline',true)
    on conflict (organisation_id,name) do update set is_default=true
    returning id into default_pipeline_id;
  insert into public.crm_pipeline_stages(organisation_id,pipeline_id,name,position,probability,is_won,is_lost)
  values
    (new.id,default_pipeline_id,'New',0,10,false,false),
    (new.id,default_pipeline_id,'Qualification',1,20,false,false),
    (new.id,default_pipeline_id,'Needs Analysis',2,35,false,false),
    (new.id,default_pipeline_id,'Proposal',3,55,false,false),
    (new.id,default_pipeline_id,'Negotiation',4,75,false,false),
    (new.id,default_pipeline_id,'Won',5,100,true,false),
    (new.id,default_pipeline_id,'Lost',6,0,false,true)
  on conflict (pipeline_id,position) do nothing;
  return new;
end $$;
revoke all on function private.provision_crm_for_organisation() from public,anon,authenticated;
create trigger organisations_provision_crm after insert on public.organisations
  for each row execute function private.provision_crm_for_organisation();
