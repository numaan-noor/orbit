-- Private record attachments. Storage access checks both tenant and parent-record permissions.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values (
  'crm-attachments','crm-attachments',false,15728640,
  array['application/pdf','image/jpeg','image/png','text/plain','application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']
)
on conflict (id) do update set public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;

create or replace function private.crm_can_access_record(target_organisation_id uuid,target_record_type text,target_record_id uuid,require_edit boolean default false)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare can_access boolean:=false;
begin
  if not private.is_organisation_member(target_organisation_id) then return false; end if;
  if target_record_type='lead' then
    select case when require_edit then
      (private.has_crm_permission(l.organisation_id,'leads.edit_all')
        or (private.has_crm_permission(l.organisation_id,'leads.edit_own') and
          (l.owner_id=auth.uid() or l.created_by=auth.uid() or private.crm_user_is_team_member(l.organisation_id,l.assigned_team_id)
            or exists(select 1 from public.crm_territories t where t.organisation_id=l.organisation_id and t.id=l.territory_id and private.crm_user_is_team_member(t.organisation_id,t.team_id)))))
      else
      (private.has_crm_permission(l.organisation_id,'leads.view_all')
        or (private.has_crm_permission(l.organisation_id,'leads.view_own') and
          (l.owner_id=auth.uid() or l.created_by=auth.uid() or private.crm_user_is_team_member(l.organisation_id,l.assigned_team_id)
            or exists(select 1 from public.crm_territories t where t.organisation_id=l.organisation_id and t.id=l.territory_id and private.crm_user_is_team_member(t.organisation_id,t.team_id)))))
      end into can_access
    from public.crm_leads l where l.organisation_id=target_organisation_id and l.id=target_record_id;
  elsif target_record_type='contact' then
    select case when require_edit then
      (private.has_crm_permission(c.organisation_id,'contacts.edit_all')
        or (private.has_crm_permission(c.organisation_id,'contacts.edit_own') and
          (c.owner_id=auth.uid() or c.created_by=auth.uid() or private.crm_user_is_team_member(c.organisation_id,c.assigned_team_id))))
      else
      (private.has_crm_permission(c.organisation_id,'contacts.view_all')
        or (private.has_crm_permission(c.organisation_id,'contacts.view_own') and
          (c.owner_id=auth.uid() or c.created_by=auth.uid() or private.crm_user_is_team_member(c.organisation_id,c.assigned_team_id))))
      end into can_access
    from public.crm_contacts c where c.organisation_id=target_organisation_id and c.id=target_record_id;
  elsif target_record_type='account' then
    select case when require_edit then
      (private.has_crm_permission(a.organisation_id,'accounts.edit_all')
        or (private.has_crm_permission(a.organisation_id,'accounts.edit_own') and
          (a.owner_id=auth.uid() or a.created_by=auth.uid() or private.crm_user_is_team_member(a.organisation_id,a.assigned_team_id))))
      else
      (private.has_crm_permission(a.organisation_id,'accounts.view_all')
        or (private.has_crm_permission(a.organisation_id,'accounts.view_own') and
          (a.owner_id=auth.uid() or a.created_by=auth.uid() or private.crm_user_is_team_member(a.organisation_id,a.assigned_team_id))))
      end into can_access
    from public.crm_accounts a where a.organisation_id=target_organisation_id and a.id=target_record_id;
  elsif target_record_type='opportunity' then
    select case when require_edit then
      (private.has_crm_permission(o.organisation_id,'opportunities.edit_all')
        or (private.has_crm_permission(o.organisation_id,'opportunities.edit_own') and
          (o.owner_id=auth.uid() or o.created_by=auth.uid() or private.crm_user_is_team_member(o.organisation_id,o.assigned_team_id))))
      else
      (private.has_crm_permission(o.organisation_id,'opportunities.view_all')
        or (private.has_crm_permission(o.organisation_id,'opportunities.view_own') and
          (o.owner_id=auth.uid() or o.created_by=auth.uid() or private.crm_user_is_team_member(o.organisation_id,o.assigned_team_id))))
      end into can_access
    from public.crm_opportunities o where o.organisation_id=target_organisation_id and o.id=target_record_id;
  elsif target_record_type='ticket' then
    select case when require_edit then
      (private.has_crm_permission(t.organisation_id,'tickets.edit_all')
        or (t.created_by=auth.uid() and private.has_crm_permission(t.organisation_id,'tickets.create'))
        or (private.has_crm_permission(t.organisation_id,'tickets.edit_own') and private.crm_user_is_team_member(t.organisation_id,t.assigned_team_id)))
      else
      (private.has_crm_permission(t.organisation_id,'tickets.view_all')
        or (t.created_by=auth.uid() and private.has_crm_permission(t.organisation_id,'tickets.create'))
        or (private.has_crm_permission(t.organisation_id,'tickets.view_own') and private.crm_user_is_team_member(t.organisation_id,t.assigned_team_id)))
      end into can_access
    from public.crm_tickets t where t.organisation_id=target_organisation_id and t.id=target_record_id;
  end if;
  return coalesce(can_access,false);
end $$;
revoke all on function private.crm_can_access_record(uuid,text,uuid,boolean) from public,anon;
grant execute on function private.crm_can_access_record(uuid,text,uuid,boolean) to authenticated;

create or replace function private.crm_storage_record_access(object_name text,require_edit boolean default false)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare folders text[]; organisation_id uuid; record_id uuid;
begin
  folders:=storage.foldername(object_name);
  if coalesce(array_length(folders,1),0)<>3
    or folders[1] !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    or folders[3] !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;
  organisation_id:=folders[1]::uuid;
  record_id:=folders[3]::uuid;
  return private.crm_can_access_record(organisation_id,folders[2],record_id,require_edit);
end $$;
revoke all on function private.crm_storage_record_access(text,boolean) from public,anon;
grant execute on function private.crm_storage_record_access(text,boolean) to authenticated;

create policy "CRM users read accessible private attachments" on storage.objects for select to authenticated
  using (bucket_id='crm-attachments' and private.crm_storage_record_access(name,false));
create policy "CRM users upload accessible private attachments" on storage.objects for insert to authenticated
  with check (bucket_id='crm-attachments' and private.crm_storage_record_access(name,true));
create policy "CRM users delete accessible private attachments" on storage.objects for delete to authenticated
  using (bucket_id='crm-attachments' and private.crm_storage_record_access(name,true));

create table public.crm_attachments (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  record_type text not null check (record_type in ('lead','contact','account','opportunity','ticket')),
  record_id uuid not null,
  storage_path text not null unique,
  file_name text not null check (char_length(btrim(file_name)) between 1 and 255),
  content_type text not null,
  file_size_bytes bigint not null check (file_size_bytes between 1 and 15728640),
  uploaded_by uuid not null,
  created_at timestamptz not null default now(),
  foreign key (organisation_id,uploaded_by) references public.organisation_memberships(organisation_id,user_id) on delete cascade
);
create index crm_attachments_record_idx on public.crm_attachments(organisation_id,record_type,record_id,created_at desc);
alter table public.crm_attachments enable row level security;
revoke all on public.crm_attachments from anon,authenticated;
grant select,insert,delete on public.crm_attachments to authenticated;
create policy "CRM users read attachments on accessible records" on public.crm_attachments for select to authenticated
  using (private.crm_can_access_record(organisation_id,record_type,record_id,false));
create policy "CRM users add attachments to editable records" on public.crm_attachments for insert to authenticated
  with check (uploaded_by=(select auth.uid()) and private.crm_can_access_record(organisation_id,record_type,record_id,true));
create policy "CRM users delete attachments on editable records" on public.crm_attachments for delete to authenticated
  using (private.crm_can_access_record(organisation_id,record_type,record_id,true));

create or replace function private.crm_validate_attachment_metadata()
returns trigger language plpgsql security definer set search_path = '' as $$
declare object_metadata jsonb; object_size bigint; object_mime text;
begin
  if new.storage_path !~ ('^'||new.organisation_id::text||'/'||new.record_type||'/'||new.record_id::text||'/')
    or new.content_type not in ('application/pdf','image/jpeg','image/png','text/plain','application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/vnd.ms-excel',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    or position('/' in new.file_name)>0 or position(chr(92) in new.file_name)>0 then
    raise exception 'Attachment path, filename or content type is invalid' using errcode='22023';
  end if;
  select o.metadata into object_metadata from storage.objects o
    where o.bucket_id='crm-attachments' and o.name=new.storage_path;
  if not found then raise exception 'Upload the attachment before creating its CRM record' using errcode='23503'; end if;
  object_size:=nullif(object_metadata->>'size','')::bigint;
  object_mime:=object_metadata->>'mimetype';
  if object_size is distinct from new.file_size_bytes or object_mime is distinct from new.content_type then
    raise exception 'Attachment metadata must match the stored object' using errcode='22023';
  end if;
  return new;
end $$;
revoke all on function private.crm_validate_attachment_metadata() from public,anon,authenticated;
create trigger crm_attachments_validate before insert on public.crm_attachments
  for each row execute function private.crm_validate_attachment_metadata();
