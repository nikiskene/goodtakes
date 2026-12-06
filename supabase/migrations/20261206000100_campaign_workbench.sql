begin;

alter table public.goodtake_campaigns add column strategy jsonb not null default '{}'::jsonb
  check (jsonb_typeof(strategy) = 'object' and octet_length(strategy::text) <= 16000);
grant insert (strategy), update (strategy) on public.goodtake_campaigns to authenticated;

do $$
declare channel_constraint text;
begin
  select conname into strict channel_constraint from pg_constraint
  where conrelid = 'public.goodtake_campaigns'::regclass
    and contype = 'c' and pg_get_constraintdef(oid) like '%cardinality(channels)%';
  execute format('alter table public.goodtake_campaigns drop constraint %I', channel_constraint);
end;
$$;
alter table public.goodtake_campaigns add constraint goodtake_campaign_channels_check check (
  cardinality(channels) between 1 and 9 and array_position(channels, null) is null
  and channels <@ array['LinkedIn', 'Instagram', 'Substack', 'Facebook', 'Newsletter', 'WhatsApp', 'YouTube', 'Other']
);

create table public.goodtake_source_reviews (
  campaign_id uuid not null references public.goodtake_campaigns(id) on delete cascade,
  object_name text not null check (char_length(object_name) between 1 and 200 and position('/' in object_name) = 0),
  location text not null default '' check (char_length(location) <= 160),
  speaker text not null default '' check (char_length(speaker) <= 160),
  relevance text not null default 'unreviewed' check (relevance in ('unreviewed', 'include', 'exclude')),
  summary text not null default '' check (char_length(summary) <= 2000),
  primary key (campaign_id, object_name)
);

create table public.goodtake_creative_batches (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.goodtake_campaigns(id) on delete cascade,
  created_at timestamptz not null default now(),
  batch jsonb not null check (jsonb_typeof(batch) = 'object' and octet_length(batch::text) <= 240000)
);
create index goodtake_creative_batches_campaign_idx on public.goodtake_creative_batches(campaign_id, created_at desc);

alter table public.goodtake_source_reviews enable row level security;
alter table public.goodtake_creative_batches enable row level security;
revoke all on public.goodtake_source_reviews, public.goodtake_creative_batches from public, anon, authenticated;
grant select, insert, update on public.goodtake_source_reviews to authenticated;
grant select, insert on public.goodtake_creative_batches to authenticated;

create policy goodtake_review_campaign_sources on public.goodtake_source_reviews
  for all to authenticated
  using (campaign_id in (select id from public.goodtake_campaigns))
  with check (campaign_id in (select id from public.goodtake_campaigns));

create policy goodtake_read_creative_batches on public.goodtake_creative_batches
  for select to authenticated using (campaign_id in (select id from public.goodtake_campaigns));
create policy goodtake_save_creative_batches on public.goodtake_creative_batches
  for insert to authenticated with check (campaign_id in (select id from public.goodtake_campaigns));

commit;
