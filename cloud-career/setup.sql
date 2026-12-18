begin;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('football-careers', 'football-careers', false, 50000000, array['application/octet-stream'])
on conflict (id) do update set public=false, file_size_limit=50000000,
  allowed_mime_types=array['application/octet-stream'];

create table if not exists public.football_career_head (
  user_id uuid primary key references auth.users(id) on delete cascade,
  revision uuid not null,
  previous uuid,
  checksum text not null check (checksum ~ '^[0-9a-f]{64}$'),
  updated_at timestamptz not null default now()
);
alter table public.football_career_head enable row level security;
revoke all on public.football_career_head from public, anon, authenticated;
grant select on public.football_career_head to authenticated;
drop policy if exists football_head_read on public.football_career_head;
create policy football_head_read on public.football_career_head for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists football_career_read on storage.objects;
create policy football_career_read on storage.objects for select to authenticated
  using (bucket_id='football-careers' and (storage.foldername(name))[1]=(select auth.uid())::text);
drop policy if exists football_career_upload on storage.objects;
create policy football_career_upload on storage.objects for insert to authenticated
  with check (bucket_id='football-careers' and name ~ ('^'||(select auth.uid())::text||'/[0-9a-f-]{36}[.]gz$'));
drop policy if exists football_career_cleanup on storage.objects;
create policy football_career_cleanup on storage.objects for delete to authenticated
  using (bucket_id='football-careers' and (storage.foldername(name))[1]=(select auth.uid())::text
    and not exists (select 1 from public.football_career_head h where h.user_id=(select auth.uid())
      and storage.filename(name) in (h.revision::text||'.gz', h.previous::text||'.gz')));

create or replace function public.commit_football_career(p_expected uuid, p_revision uuid, p_checksum text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  old public.football_career_head%rowtype;
begin
  if uid is null or p_revision is null or p_checksum is null or p_checksum !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid career commit';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(uid::text,0));
  select * into old from public.football_career_head where user_id=uid;
  if old.revision = p_revision and old.checksum = p_checksum then
    return jsonb_build_object('ok',true);
  end if;
  if old.revision is distinct from p_expected then
    return jsonb_build_object('ok',false);
  end if;
  if p_revision = old.previous or not exists (select 1 from storage.objects where bucket_id='football-careers'
      and name=uid::text||'/'||p_revision::text||'.gz' and owner_id=uid::text) then
    raise exception 'Career object is unavailable';
  end if;
  insert into public.football_career_head (user_id,revision,previous,checksum)
    values (uid,p_revision,old.revision,p_checksum)
  on conflict (user_id) do update set revision=excluded.revision, previous=excluded.previous,
    checksum=excluded.checksum, updated_at=now();
  return jsonb_build_object('ok',true,'prune',old.previous);
end $$;
revoke all on function public.commit_football_career(uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.commit_football_career(uuid,uuid,text) to authenticated;
notify pgrst, 'reload schema';
commit;
