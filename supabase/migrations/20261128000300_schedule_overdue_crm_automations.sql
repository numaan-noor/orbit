-- Schedule recurring overdue CRM task/reminder automation processing inside PostgreSQL.
create extension if not exists pg_cron with schema pg_catalog;

create or replace function private.run_scheduled_overdue_crm_automations()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  previous_role text := current_setting('request.jwt.claim.role', true);
begin
  if coalesce(auth.role(), '') <> 'service_role'
    and current_user not in ('postgres', 'supabase_admin') then
    raise exception 'Only the trusted scheduler service can run batch overdue automations' using errcode = '42501';
  end if;

  perform set_config('request.jwt.claim.role', 'service_role', true);
  perform public.crm_process_all_overdue_automations();
  perform set_config('request.jwt.claim.role', coalesce(previous_role, ''), true);
exception
  when others then
    perform set_config('request.jwt.claim.role', coalesce(previous_role, ''), true);
    raise;
end;
$$;
revoke all on function private.run_scheduled_overdue_crm_automations() from public, anon, authenticated;

do $$
declare
  existing_job record;
begin
  for existing_job in
    select jobid from cron.job where jobname = 'orbit-crm-overdue-automations'
  loop
    perform cron.unschedule(existing_job.jobid);
  end loop;

  perform cron.schedule(
    'orbit-crm-overdue-automations',
    '*/15 * * * *',
    'select private.run_scheduled_overdue_crm_automations();'
  );
end;
$$;
