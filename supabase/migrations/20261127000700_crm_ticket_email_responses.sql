-- Persist customer replies separately so an unconfigured provider never appears as sent.
create table public.crm_ticket_responses (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  ticket_id uuid not null,
  author_id uuid not null references auth.users(id) on delete restrict,
  idempotency_key uuid not null,
  recipient_email text not null check (char_length(recipient_email) between 3 and 254),
  subject text not null check (char_length(btrim(subject)) between 1 and 200),
  body text not null check (char_length(btrim(body)) between 1 and 10000),
  status text not null default 'queued' check (status in ('queued','sent','failed','not_sent','unknown')),
  provider_name text,
  provider_message_id text,
  delivery_error text check (delivery_error is null or char_length(delivery_error)<=500),
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  unique (organisation_id,id),
  unique (organisation_id,author_id,idempotency_key),
  foreign key (organisation_id,ticket_id) references public.crm_tickets(organisation_id,id) on delete cascade
);
create index crm_ticket_responses_timeline_idx
  on public.crm_ticket_responses(organisation_id,ticket_id,created_at desc);
alter table public.crm_ticket_responses enable row level security;
revoke all on public.crm_ticket_responses from anon,authenticated;
grant select on public.crm_ticket_responses to authenticated;
grant select,insert,update on public.crm_ticket_responses to service_role;
create policy "CRM agents view responses on accessible cases" on public.crm_ticket_responses
  for select to authenticated using (
    exists (
      select 1 from public.crm_tickets ticket
      where ticket.organisation_id=crm_ticket_responses.organisation_id
        and ticket.id=crm_ticket_responses.ticket_id
        and (private.has_crm_permission(ticket.organisation_id,'tickets.view_all')
          or (ticket.created_by=(select auth.uid()) and private.has_crm_permission(ticket.organisation_id,'tickets.create'))
          or (private.has_crm_permission(ticket.organisation_id,'tickets.view_own')
            and private.crm_user_is_team_member(ticket.organisation_id,ticket.assigned_team_id)))
    )
  );

create or replace function public.crm_prepare_ticket_response(
  target_organisation_id uuid,
  target_ticket_id uuid,
  response_body text,
  request_idempotency_key uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  ticket_row public.crm_tickets;
  contact_row public.crm_contacts;
  response_row public.crm_ticket_responses;
begin
  if auth.uid() is null or not private.is_organisation_member(target_organisation_id) then
    raise exception 'Organisation membership required' using errcode='42501';
  end if;
  if request_idempotency_key is null or char_length(btrim(response_body)) not between 1 and 10000 then
    raise exception 'A response and idempotency key are required' using errcode='22023';
  end if;

  select * into ticket_row from public.crm_tickets ticket
  where ticket.organisation_id=target_organisation_id and ticket.id=target_ticket_id
    and (private.has_crm_permission(target_organisation_id,'tickets.edit_all')
      or (ticket.created_by=auth.uid() and private.has_crm_permission(target_organisation_id,'tickets.create'))
      or (private.has_crm_permission(target_organisation_id,'tickets.edit_own')
        and private.crm_user_is_team_member(target_organisation_id,ticket.assigned_team_id)))
  for update;
  if not found then raise exception 'Support case is not accessible for replies' using errcode='42501'; end if;

  select * into contact_row from public.crm_contacts contact
  where contact.organisation_id=target_organisation_id and contact.id=ticket_row.contact_id;
  if not found or contact_row.email is null then
    raise exception 'Link a contact with an email address before sending a reply' using errcode='23514';
  end if;
  if contact_row.opted_out or contact_row.communication_preference in ('phone','none') then
    raise exception 'This contact has opted out of email communication' using errcode='42501';
  end if;

  insert into public.crm_ticket_responses(
    organisation_id,ticket_id,author_id,idempotency_key,recipient_email,subject,body
  ) values (
    target_organisation_id,target_ticket_id,auth.uid(),request_idempotency_key,
    lower(btrim(contact_row.email)),'Re: '||ticket_row.subject,btrim(response_body)
  ) on conflict (organisation_id,author_id,idempotency_key) do nothing;

  select * into response_row from public.crm_ticket_responses response
  where response.organisation_id=target_organisation_id
    and response.author_id=auth.uid()
    and response.idempotency_key=request_idempotency_key;
  if response_row.body is distinct from btrim(response_body)
    or response_row.ticket_id is distinct from target_ticket_id then
    raise exception 'Idempotency key was already used for a different response' using errcode='23505';
  end if;

  return jsonb_build_object(
    'id',response_row.id,'status',response_row.status,'recipient_email',response_row.recipient_email,
    'subject',response_row.subject,'body',response_row.body,'provider_name',response_row.provider_name,
    'provider_message_id',response_row.provider_message_id,'delivery_error',response_row.delivery_error
  );
end
$$;
revoke all on function public.crm_prepare_ticket_response(uuid,uuid,text,uuid) from public,anon;
grant execute on function public.crm_prepare_ticket_response(uuid,uuid,text,uuid) to authenticated;

create or replace function public.crm_finalize_ticket_response(
  target_response_id uuid,
  delivery_status text,
  sending_provider text,
  external_message_id text,
  failure_message text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  response_row public.crm_ticket_responses;
  public_comment_id uuid;
begin
  if coalesce(auth.role(),'') <> 'service_role' then
    raise exception 'Server email worker required' using errcode='42501';
  end if;
  if delivery_status not in ('sent','failed','not_sent','unknown') then
    raise exception 'Invalid email delivery status' using errcode='22023';
  end if;

  select * into response_row from public.crm_ticket_responses
  where id=target_response_id for update;
  if not found then raise exception 'Ticket response not found' using errcode='P0002'; end if;
  if response_row.status <> 'queued' then
    return jsonb_build_object('id',response_row.id,'status',response_row.status);
  end if;

  if delivery_status='sent' then
    insert into public.crm_ticket_comments(organisation_id,ticket_id,author_id,body,is_internal)
    values(response_row.organisation_id,response_row.ticket_id,response_row.author_id,response_row.body,false)
    returning id into public_comment_id;
  end if;

  update public.crm_ticket_responses set
    status=delivery_status,
    provider_name=nullif(btrim(sending_provider),''),
    provider_message_id=nullif(btrim(external_message_id),''),
    delivery_error=left(nullif(btrim(failure_message),''),500),
    sent_at=case when delivery_status='sent' then now() else null end
  where id=target_response_id;

  return jsonb_build_object('id',target_response_id,'status',delivery_status,'comment_id',public_comment_id);
end
$$;
revoke all on function public.crm_finalize_ticket_response(uuid,text,text,text,text) from public,anon,authenticated;
grant execute on function public.crm_finalize_ticket_response(uuid,text,text,text,text) to service_role;
