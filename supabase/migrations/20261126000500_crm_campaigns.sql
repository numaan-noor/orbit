-- Campaign management and persisted lead attribution.
create table public.crm_campaigns (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 2 and 160),
  campaign_type text not null default 'other' check (campaign_type in ('email','event','webinar','advertising','social','referral','other')),
  description text not null default '' check (char_length(description) <= 10000),
  start_date date,
  end_date date,
  budget numeric(14,2) not null default 0 check (budget >= 0),
  actual_spend numeric(14,2) not null default 0 check (actual_spend >= 0),
  currency text not null default 'INR' check (currency ~ '^[A-Z]{3}$'),
  target_audience text not null default '' check (char_length(target_audience) <= 1000),
  source text not null default '' check (char_length(source) <= 100),
  status text not null default 'draft' check (status in ('draft','active','paused','completed')),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id,id),
  check (start_date is null or end_date is null or start_date <= end_date)
);
create index crm_campaigns_org_status_idx on public.crm_campaigns(organisation_id,status,start_date desc);
alter table public.crm_campaigns enable row level security;
revoke all on public.crm_campaigns from anon,authenticated;
grant select,insert,update,delete on public.crm_campaigns to authenticated;
create policy "CRM roles view campaigns" on public.crm_campaigns for select to authenticated
  using (private.has_crm_permission(organisation_id,'campaigns.view_all'));
create policy "CRM roles create campaigns" on public.crm_campaigns for insert to authenticated
  with check (private.has_crm_permission(organisation_id,'campaigns.manage') and created_by=(select auth.uid()));
create policy "CRM roles update campaigns" on public.crm_campaigns for update to authenticated
  using (private.has_crm_permission(organisation_id,'campaigns.manage')) with check (private.has_crm_permission(organisation_id,'campaigns.manage'));
create policy "CRM roles delete campaigns" on public.crm_campaigns for delete to authenticated
  using (private.has_crm_permission(organisation_id,'campaigns.manage'));
create trigger crm_campaigns_touch_audit before insert or update or delete on public.crm_campaigns
  for each row execute function private.crm_touch_and_audit();

alter table public.crm_leads add column campaign_id uuid;
alter table public.crm_leads add constraint crm_leads_campaign_fk
  foreign key (organisation_id,campaign_id) references public.crm_campaigns(organisation_id,id) on delete set null (campaign_id);
create index crm_leads_campaign_idx on public.crm_leads(organisation_id,campaign_id) where campaign_id is not null;

create or replace function private.crm_validate_lead_campaign_access()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.campaign_id is not null and not private.has_crm_permission(new.organisation_id,'campaigns.view_all') then
    raise exception 'Campaign access is required to attribute a lead to that campaign' using errcode='42501';
  end if;
  return new;
end $$;
revoke all on function private.crm_validate_lead_campaign_access() from public,anon,authenticated;
create trigger crm_leads_validate_campaign before insert or update of campaign_id on public.crm_leads
  for each row execute function private.crm_validate_lead_campaign_access();

create or replace function public.crm_campaign_metrics(target_organisation_id uuid)
returns table (
  id uuid, name text, campaign_type text, description text, start_date date, end_date date,
  budget numeric, actual_spend numeric, currency text, target_audience text, source text,
  status text, leads_generated bigint, leads_converted bigint, opportunities_generated bigint,
  revenue_generated numeric, roi_percent numeric
) language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.has_crm_permission(target_organisation_id,'campaigns.view_all') then
    raise exception 'Not authorised to view campaign metrics' using errcode='42501';
  end if;
  return query
  select c.id,c.name,c.campaign_type,c.description,c.start_date,c.end_date,c.budget,c.actual_spend,c.currency,
    c.target_audience,c.source,c.status,coalesce(m.leads_generated,0),coalesce(m.leads_converted,0),
    coalesce(m.opportunities_generated,0),coalesce(m.revenue_generated,0),
    case when c.actual_spend > 0 then ((coalesce(m.revenue_generated,0)-c.actual_spend)/c.actual_spend)*100 else null end
  from public.crm_campaigns c
  left join lateral (
    select count(l.id)::bigint leads_generated,
      count(l.id) filter(where l.status='converted')::bigint leads_converted,
      count(o.id)::bigint opportunities_generated,
      coalesce(sum(o.amount) filter(where o.currency=c.currency),0) revenue_generated
    from public.crm_leads l
    left join public.crm_opportunities o on o.organisation_id=l.organisation_id and o.id=l.converted_opportunity_id
    where l.organisation_id=c.organisation_id and l.campaign_id=c.id
  ) m on true
  where c.organisation_id=target_organisation_id
  order by c.created_at desc;
end $$;
revoke all on function public.crm_campaign_metrics(uuid) from public,anon;
grant execute on function public.crm_campaign_metrics(uuid) to authenticated;
