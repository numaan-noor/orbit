-- Internal agent notes must never count as the first customer response.
create or replace function private.crm_mark_ticket_response()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not new.is_internal then
    update public.crm_tickets
    set first_response_at = coalesce(first_response_at, new.created_at)
    where organisation_id = new.organisation_id
      and id = new.ticket_id;
  end if;
  return new;
end
$$;
revoke all on function private.crm_mark_ticket_response() from public, anon, authenticated;
