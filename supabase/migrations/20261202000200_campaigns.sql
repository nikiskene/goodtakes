begin;

create table public.goodtake_campaigns (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.goodtake_workspaces(id) on delete cascade,
  created_at timestamptz not null default now(),
  name text not null check (char_length(btrim(name)) between 1 and 120),
  description text not null default '' check (char_length(description) <= 10000),
  goal text not null default '' check (char_length(goal) <= 2000),
  channels text[] not null check (
    cardinality(channels) between 1 and 6
    and array_position(channels, null) is null
    and channels <@ array['LinkedIn', 'Instagram', 'Substack', 'Facebook', 'YouTube', 'Other']
  ),
  notes text not null default '' check (char_length(notes) <= 50000),
  unique (workspace_id, id)
);

alter table public.goodtake_campaigns enable row level security;
revoke all on public.goodtake_campaigns from public, anon, authenticated;
grant select on public.goodtake_campaigns to authenticated;
grant insert (workspace_id, name, description, goal, channels, notes)
  on public.goodtake_campaigns to authenticated;
grant update (name, description, goal, channels, notes) on public.goodtake_campaigns to authenticated;

create policy goodtake_read_campaigns on public.goodtake_campaigns
  for select to authenticated using (
    workspace_id in (select workspace_id from public.goodtake_workspace_members)
  );
create policy goodtake_create_campaigns on public.goodtake_campaigns
  for insert to authenticated with check (
    workspace_id in (select workspace_id from public.goodtake_workspace_members)
  );
create policy goodtake_edit_campaigns on public.goodtake_campaigns
  for update to authenticated using (
    workspace_id in (select workspace_id from public.goodtake_workspace_members)
  ) with check (
    workspace_id in (select workspace_id from public.goodtake_workspace_members)
  );

alter table public.goodtake_calendar_drafts
  add column campaign_id uuid,
  add column has_video boolean not null default true,
  add foreign key (workspace_id, campaign_id) references public.goodtake_campaigns(workspace_id, id);
create index goodtake_campaign_drafts_idx on public.goodtake_calendar_drafts (workspace_id, campaign_id, planned_date);
grant insert (campaign_id, has_video) on public.goodtake_calendar_drafts to authenticated;

drop policy goodtake_read_member_drafts on public.goodtake_calendar_drafts;
create policy goodtake_read_member_drafts on public.goodtake_calendar_drafts
  for select to authenticated using (
    workspace_id in (select workspace_id from public.goodtake_workspace_members)
    and (uploaded or not has_video or created_by = (select auth.uid()))
  );

drop policy goodtake_update_member_drafts on public.goodtake_calendar_drafts;
create policy goodtake_update_member_drafts on public.goodtake_calendar_drafts
  for update to authenticated using (
    workspace_id in (select workspace_id from public.goodtake_workspace_members)
    and (uploaded or not has_video or created_by = (select auth.uid()))
  ) with check (
    workspace_id in (select workspace_id from public.goodtake_workspace_members)
    and (uploaded or not has_video or created_by = (select auth.uid()))
  );

alter policy goodtake_insert_calendar_media on storage.objects with check (
  bucket_id = 'goodtake-calendar-media' and exists (
    select 1 from public.goodtake_calendar_drafts as draft
    where draft.media_path = storage.objects.name
      and draft.created_by = (select auth.uid()) and draft.has_video and not draft.uploaded
  )
);

-- Raw campaign material is opt-in. The browser only downloads a recording when it is opened.
insert into storage.buckets (id, name, public, file_size_limit)
values ('goodtake-campaign-sources', 'goodtake-campaign-sources', false, 52428800);

create policy goodtake_read_campaign_sources on storage.objects
  for select to authenticated using (
    bucket_id = 'goodtake-campaign-sources' and exists (
      select 1 from public.goodtake_campaigns as campaign
      where campaign.id::text = (storage.foldername(storage.objects.name))[1]
    )
  );

create policy goodtake_upload_campaign_sources on storage.objects
  for insert to authenticated with check (
    bucket_id = 'goodtake-campaign-sources'
    and cardinality(storage.foldername(name)) = 1
    and exists (
      select 1 from public.goodtake_campaigns as campaign
      where campaign.id::text = (storage.foldername(storage.objects.name))[1]
    )
  );

commit;
