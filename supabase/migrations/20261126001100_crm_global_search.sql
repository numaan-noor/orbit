-- Index searchable organisation-owned CRM entities for the tenant-scoped search RPC.
drop index if exists public.crm_leads_search_idx;
create index crm_leads_search_idx on public.crm_leads using gin (to_tsvector('simple',coalesce(first_name,'')||' '||coalesce(last_name,'')||' '||coalesce(company,'')||' '||coalesce(job_title,'')||' '||coalesce(email,'')||' '||coalesce(phone,'')));
create index crm_contacts_search_idx on public.crm_contacts using gin (to_tsvector('simple',coalesce(first_name,'')||' '||coalesce(last_name,'')||' '||coalesce(job_title,'')||' '||coalesce(email,'')||' '||coalesce(phone,'')));
create index crm_accounts_search_idx on public.crm_accounts using gin (to_tsvector('simple',coalesce(name,'')||' '||coalesce(legal_name,'')||' '||coalesce(website,'')||' '||coalesce(industry,'')));
create index crm_opportunities_search_idx on public.crm_opportunities using gin (to_tsvector('simple',coalesce(title,'')||' '||coalesce(description,'')||' '||coalesce(source,'')||' '||coalesce(competitor,'')));
create index crm_activities_search_idx on public.crm_activities using gin (to_tsvector('simple',coalesce(subject,'')||' '||coalesce(body,'')));
create index crm_quotes_search_idx on public.crm_quotes using gin (to_tsvector('simple',coalesce(title,'')||' '||status));
create index crm_tickets_search_idx on public.crm_tickets using gin (to_tsvector('simple',coalesce(subject,'')||' '||coalesce(description,'')||' '||coalesce(category,'')));

create or replace function public.crm_global_search(target_organisation_id uuid,search_text text,result_limit integer default 20,result_offset integer default 0)
returns table(entity_type text,record_id uuid,title text,detail text,status text,created_at timestamptz,relevance real)
language plpgsql stable security definer set search_path = '' as $$
declare parsed_query pg_catalog.tsquery; normalized text;
begin
  if not private.is_organisation_member(target_organisation_id) then
    raise exception 'Organisation membership required' using errcode='42501';
  end if;
  if not (private.has_crm_permission(target_organisation_id,'leads.view_all') or private.has_crm_permission(target_organisation_id,'leads.view_own') or
      private.has_crm_permission(target_organisation_id,'contacts.view_all') or private.has_crm_permission(target_organisation_id,'contacts.view_own') or
      private.has_crm_permission(target_organisation_id,'accounts.view_all') or private.has_crm_permission(target_organisation_id,'accounts.view_own') or
      private.has_crm_permission(target_organisation_id,'opportunities.view_all') or private.has_crm_permission(target_organisation_id,'opportunities.view_own') or
      private.has_crm_permission(target_organisation_id,'activities.view_all') or private.has_crm_permission(target_organisation_id,'activities.view_own') or
      private.has_crm_permission(target_organisation_id,'tickets.view_all') or private.has_crm_permission(target_organisation_id,'tickets.create')) then
    raise exception 'CRM search permission required' using errcode='42501';
  end if;
  normalized := btrim(coalesce(search_text,''));
  if char_length(normalized)<2 or char_length(normalized)>100 then raise exception 'Search text must contain 2 to 100 characters' using errcode='22023'; end if;
  if result_limit is null or result_limit not between 1 and 50 or result_offset is null or result_offset not between 0 and 1000 then
    raise exception 'Search page is outside the supported range' using errcode='22023';
  end if;
  parsed_query := pg_catalog.websearch_to_tsquery('simple',normalized);
  return query
  with matches as (
    select 'lead'::text kind,l.id,concat_ws(' ',l.first_name,l.last_name) heading,coalesce(l.company,l.email,l.phone,'') sub,l.status state,l.created_at,
      pg_catalog.ts_rank(pg_catalog.to_tsvector('simple',coalesce(l.first_name,'')||' '||coalesce(l.last_name,'')||' '||coalesce(l.company,'')||' '||coalesce(l.job_title,'')||' '||coalesce(l.email,'')||' '||coalesce(l.phone,'')),parsed_query) score
    from public.crm_leads l where l.organisation_id=target_organisation_id
      and pg_catalog.to_tsvector('simple',coalesce(l.first_name,'')||' '||coalesce(l.last_name,'')||' '||coalesce(l.company,'')||' '||coalesce(l.job_title,'')||' '||coalesce(l.email,'')||' '||coalesce(l.phone,'')) @@ parsed_query
      and (private.has_crm_permission(target_organisation_id,'leads.view_all') or (private.has_crm_permission(target_organisation_id,'leads.view_own') and (l.owner_id=auth.uid() or l.created_by=auth.uid() or private.crm_user_is_team_member(target_organisation_id,l.assigned_team_id))))
    union all
    select 'contact',c.id,concat_ws(' ',c.first_name,c.last_name),coalesce(case when private.has_crm_permission(target_organisation_id,'accounts.view_all') or (private.has_crm_permission(target_organisation_id,'accounts.view_own') and (a.owner_id=auth.uid() or a.created_by=auth.uid())) then a.name end,c.email,c.phone,''),'',c.created_at,
      pg_catalog.ts_rank(pg_catalog.to_tsvector('simple',coalesce(c.first_name,'')||' '||coalesce(c.last_name,'')||' '||coalesce(c.job_title,'')||' '||coalesce(c.email,'')||' '||coalesce(c.phone,'')),parsed_query)
    from public.crm_contacts c left join public.crm_accounts a on a.organisation_id=c.organisation_id and a.id=c.account_id
    where c.organisation_id=target_organisation_id
      and pg_catalog.to_tsvector('simple',coalesce(c.first_name,'')||' '||coalesce(c.last_name,'')||' '||coalesce(c.job_title,'')||' '||coalesce(c.email,'')||' '||coalesce(c.phone,'')) @@ parsed_query
      and (private.has_crm_permission(target_organisation_id,'contacts.view_all') or (private.has_crm_permission(target_organisation_id,'contacts.view_own') and (c.owner_id=auth.uid() or c.created_by=auth.uid() or private.crm_user_is_team_member(target_organisation_id,c.assigned_team_id))))
    union all
    select 'account',a.id,a.name,coalesce(a.industry,a.website,''),a.status,a.created_at,
      pg_catalog.ts_rank(pg_catalog.to_tsvector('simple',coalesce(a.name,'')||' '||coalesce(a.legal_name,'')||' '||coalesce(a.website,'')||' '||coalesce(a.industry,'')),parsed_query)
    from public.crm_accounts a where a.organisation_id=target_organisation_id
      and pg_catalog.to_tsvector('simple',coalesce(a.name,'')||' '||coalesce(a.legal_name,'')||' '||coalesce(a.website,'')||' '||coalesce(a.industry,'')) @@ parsed_query
      and (private.has_crm_permission(target_organisation_id,'accounts.view_all') or (private.has_crm_permission(target_organisation_id,'accounts.view_own') and (a.owner_id=auth.uid() or a.created_by=auth.uid() or private.crm_user_is_team_member(target_organisation_id,a.assigned_team_id))))
    union all
    select 'opportunity',o.id,o.title,coalesce(case when private.has_crm_permission(target_organisation_id,'accounts.view_all') or (private.has_crm_permission(target_organisation_id,'accounts.view_own') and (a.owner_id=auth.uid() or a.created_by=auth.uid())) then a.name end,o.source,''),s.name,o.created_at,
      pg_catalog.ts_rank(pg_catalog.to_tsvector('simple',coalesce(o.title,'')||' '||coalesce(o.description,'')||' '||coalesce(o.source,'')||' '||coalesce(o.competitor,'')),parsed_query)
    from public.crm_opportunities o join public.crm_pipeline_stages s on s.organisation_id=o.organisation_id and s.id=o.stage_id
    left join public.crm_accounts a on a.organisation_id=o.organisation_id and a.id=o.account_id
    where o.organisation_id=target_organisation_id
      and pg_catalog.to_tsvector('simple',coalesce(o.title,'')||' '||coalesce(o.description,'')||' '||coalesce(o.source,'')||' '||coalesce(o.competitor,'')) @@ parsed_query
      and (private.has_crm_permission(target_organisation_id,'opportunities.view_all') or (private.has_crm_permission(target_organisation_id,'opportunities.view_own') and (o.owner_id=auth.uid() or o.created_by=auth.uid() or private.crm_user_is_team_member(target_organisation_id,o.assigned_team_id))))
    union all
    select 'activity',a.id,a.subject,a.activity_type,case when a.completed_at is null then 'open' else 'completed' end,a.created_at,
      pg_catalog.ts_rank(pg_catalog.to_tsvector('simple',coalesce(a.subject,'')||' '||coalesce(a.body,'')),parsed_query)
    from public.crm_activities a where a.organisation_id=target_organisation_id
      and pg_catalog.to_tsvector('simple',coalesce(a.subject,'')||' '||coalesce(a.body,'')) @@ parsed_query
      and (private.has_crm_permission(target_organisation_id,'activities.view_all') or (private.has_crm_permission(target_organisation_id,'activities.view_own') and (a.assigned_to=auth.uid() or a.created_by=auth.uid())))
    union all
    select 'quote',q.id,q.title,'CRM-Q-'||lpad(q.quote_number::text,6,'0'),q.status,q.created_at,
      pg_catalog.ts_rank(pg_catalog.to_tsvector('simple',coalesce(q.title,'')||' '||q.status),parsed_query)
    from public.crm_quotes q where q.organisation_id=target_organisation_id
      and pg_catalog.to_tsvector('simple',coalesce(q.title,'')||' '||q.status) @@ parsed_query
      and (private.has_crm_permission(target_organisation_id,'opportunities.view_all') or (private.has_crm_permission(target_organisation_id,'opportunities.view_own') and (q.owner_id=auth.uid() or q.created_by=auth.uid())) or exists(select 1 from public.crm_opportunities o where o.organisation_id=q.organisation_id and o.id=q.opportunity_id and private.crm_user_is_team_member(target_organisation_id,o.assigned_team_id)))
    union all
    select 'ticket',t.id,t.subject,'CASE-'||lpad(t.ticket_number::text,6,'0')||' · '||t.category,t.status,t.created_at,
      pg_catalog.ts_rank(pg_catalog.to_tsvector('simple',coalesce(t.subject,'')||' '||coalesce(t.description,'')||' '||coalesce(t.category,'')),parsed_query)
    from public.crm_tickets t where t.organisation_id=target_organisation_id
      and pg_catalog.to_tsvector('simple',coalesce(t.subject,'')||' '||coalesce(t.description,'')||' '||coalesce(t.category,'')) @@ parsed_query
      and (private.has_crm_permission(target_organisation_id,'tickets.view_all') or (t.created_by=auth.uid() and private.has_crm_permission(target_organisation_id,'tickets.create')))
  )
  select matches.kind,matches.id,matches.heading,matches.sub,matches.state,matches.created_at,matches.score
  from matches order by matches.score desc,matches.created_at desc,matches.kind,matches.id
  limit result_limit offset result_offset;
end $$;
revoke all on function public.crm_global_search(uuid,text,integer,integer) from public,anon;
grant execute on function public.crm_global_search(uuid,text,integer,integer) to authenticated;
