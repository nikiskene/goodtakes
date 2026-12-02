begin;

create table public.goodtake_workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 100)
);

create table public.goodtake_workspace_members (
  workspace_id uuid not null references public.goodtake_workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('admin', 'member')),
  primary key (workspace_id, user_id)
);
create index goodtake_workspace_members_user_idx
  on public.goodtake_workspace_members (user_id);

create table public.goodtake_calendar_drafts (
  id uuid primary key,
  workspace_id uuid not null references public.goodtake_workspaces(id) on delete cascade,
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  title text not null check (char_length(btrim(title)) between 1 and 160),
  captions text not null default '' check (char_length(captions) <= 50000),
  post_copy text not null default '' check (char_length(post_copy) <= 50000),
  destination text not null default '' check (char_length(destination) <= 120),
  planned_date date,
  uploaded boolean not null default false,
  media_path text generated always as (workspace_id::text || '/' || id::text || '.mp4') stored unique
);
create index goodtake_calendar_drafts_workspace_date_idx
  on public.goodtake_calendar_drafts (workspace_id, planned_date, created_at);

alter table public.goodtake_workspaces enable row level security;
alter table public.goodtake_workspace_members enable row level security;
alter table public.goodtake_calendar_drafts enable row level security;

revoke all on public.goodtake_workspaces, public.goodtake_workspace_members,
  public.goodtake_calendar_drafts from public, anon, authenticated;
grant select on public.goodtake_workspaces, public.goodtake_workspace_members,
  public.goodtake_calendar_drafts to authenticated;
grant insert (id, workspace_id, title, captions) on public.goodtake_calendar_drafts to authenticated;
grant update (title, post_copy, destination, planned_date, uploaded)
  on public.goodtake_calendar_drafts to authenticated;

create policy goodtake_read_own_memberships on public.goodtake_workspace_members
  for select to authenticated using (user_id = (select auth.uid()));

create policy goodtake_read_member_workspaces on public.goodtake_workspaces
  for select to authenticated using (
    id in (select workspace_id from public.goodtake_workspace_members)
  );

create policy goodtake_read_member_drafts on public.goodtake_calendar_drafts
  for select to authenticated using (
    workspace_id in (select workspace_id from public.goodtake_workspace_members)
    and (uploaded or created_by = (select auth.uid()))
  );

create policy goodtake_insert_member_drafts on public.goodtake_calendar_drafts
  for insert to authenticated with check (
    created_by = (select auth.uid()) and not uploaded
    and workspace_id in (select workspace_id from public.goodtake_workspace_members)
  );

create policy goodtake_update_member_drafts on public.goodtake_calendar_drafts
  for update to authenticated using (
    workspace_id in (select workspace_id from public.goodtake_workspace_members)
    and (uploaded or created_by = (select auth.uid()))
  ) with check (
    workspace_id in (select workspace_id from public.goodtake_workspace_members)
    and (uploaded or created_by = (select auth.uid()))
  );

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('goodtake-calendar-media', 'goodtake-calendar-media', false, 52428800, array['video/mp4']);

create policy goodtake_read_calendar_media on storage.objects
  for select to authenticated using (
    bucket_id = 'goodtake-calendar-media'
    and exists (
      select 1 from public.goodtake_calendar_drafts as draft
      where draft.media_path = storage.objects.name
    )
  );

create policy goodtake_insert_calendar_media on storage.objects
  for insert to authenticated with check (
    bucket_id = 'goodtake-calendar-media'
    and exists (
      select 1 from public.goodtake_calendar_drafts as draft
      where draft.media_path = storage.objects.name
        and draft.created_by = (select auth.uid()) and not draft.uploaded
    )
  );

-- Allow a retry if Storage accepted an upload but the client did not receive confirmation.
create policy goodtake_retry_calendar_media on storage.objects
  for update to authenticated using (
    bucket_id = 'goodtake-calendar-media'
    and exists (
      select 1 from public.goodtake_calendar_drafts as draft
      where draft.media_path = storage.objects.name
        and draft.created_by = (select auth.uid()) and not draft.uploaded
    )
  ) with check (
    bucket_id = 'goodtake-calendar-media'
    and exists (
      select 1 from public.goodtake_calendar_drafts as draft
      where draft.media_path = storage.objects.name
        and draft.created_by = (select auth.uid()) and not draft.uploaded
    )
  );

create function public.goodtake_confirm_calendar_upload()
returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  if old.uploaded and not new.uploaded then
    raise exception 'An uploaded reel cannot be changed back to pending';
  end if;
  if new.uploaded and not old.uploaded and not exists (
    select 1 from storage.objects
    where bucket_id = 'goodtake-calendar-media' and name = old.media_path
  ) then
    raise exception 'Upload the reel before marking the draft ready';
  end if;
  return new;
end;
$$;

revoke all on function public.goodtake_confirm_calendar_upload() from public, anon, authenticated;
create trigger goodtake_confirm_calendar_upload
  before update of uploaded on public.goodtake_calendar_drafts
  for each row execute function public.goodtake_confirm_calendar_upload();

-- Provision a separate private workspace for each existing GoodTake owner.
with owners as materialized (
  select user_id, gen_random_uuid() as workspace_id
  from public.goodtake_account_roles
  where role = 'owner'
), workspaces as (
  insert into public.goodtake_workspaces (id, name)
  select workspace_id, 'Marketing' from owners
  returning id
)
insert into public.goodtake_workspace_members (workspace_id, user_id, role)
select workspaces.id, owners.user_id, 'admin'
from workspaces join owners on owners.workspace_id = workspaces.id;

commit;
