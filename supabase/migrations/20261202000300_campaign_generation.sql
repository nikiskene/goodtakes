begin;

grant insert (post_copy, destination) on public.goodtake_calendar_drafts to authenticated;

create table public.goodtake_generation_usage (
  workspace_id uuid not null references public.goodtake_workspaces(id) on delete cascade,
  usage_day date not null,
  runs integer not null check (runs between 1 and 12),
  primary key (workspace_id, usage_day)
);
alter table public.goodtake_generation_usage enable row level security;
revoke all on public.goodtake_generation_usage from public, anon, authenticated;

create function public.goodtake_claim_campaign_generation(campaign uuid)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
  target_workspace uuid;
begin
  select c.workspace_id into target_workspace
  from public.goodtake_campaigns as c
  join public.goodtake_workspace_members as m on m.workspace_id = c.workspace_id
  where c.id = campaign and m.user_id = auth.uid();
  if not found then return false; end if;

  insert into public.goodtake_generation_usage (workspace_id, usage_day, runs)
  values (target_workspace, (now() at time zone 'UTC')::date, 1)
  on conflict (workspace_id, usage_day)
  do update set runs = goodtake_generation_usage.runs + 1
  where goodtake_generation_usage.runs < 12;
  return found;
end;
$$;
revoke all on function public.goodtake_claim_campaign_generation(uuid) from public, anon, authenticated;
grant execute on function public.goodtake_claim_campaign_generation(uuid) to authenticated;

commit;
