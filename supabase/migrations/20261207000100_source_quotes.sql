begin;
alter table public.goodtake_source_reviews
  add column quotes text[] not null default '{}'::text[]
  check (cardinality(quotes) <= 5 and array_position(quotes, null) is null
    and octet_length(quotes::text) <= 5000);
commit;
