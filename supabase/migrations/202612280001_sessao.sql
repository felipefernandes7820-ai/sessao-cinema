-- Execute no SQL Editor de um projeto Supabase novo ou aplique com supabase db push.
create schema if not exists sessao_private;
revoke all on schema sessao_private from public, anon, authenticated;

create table if not exists public.sessao_records (
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('movies','covers','sessions','lists')),
  entity_id text not null check (length(entity_id) between 1 and 128),
  payload jsonb,
  version bigint not null check (version > 0),
  deleted boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, kind, entity_id),
  check ((deleted and payload is null) or
    (not deleted and jsonb_typeof(payload) = 'object' and payload->>'id' = entity_id))
);
alter table public.sessao_records enable row level security;
revoke all on public.sessao_records from anon, authenticated;
grant select on public.sessao_records to authenticated;
drop policy if exists "read own records" on public.sessao_records;
create policy "read own records" on public.sessao_records
  for select to authenticated using ((select auth.uid()) = user_id);

-- Gravações passam por uma transação serializada por usuário. Versões antigas
-- são recusadas, inclusive para exclusões, que permanecem como tombstones.
create or replace function public.sessao_apply_changes(changes jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
  item jsonb;
  k text;
  eid text;
  expected bigint;
  actual bigint;
  p jsonb;
begin
  if owner_id is null then raise exception 'Autenticação necessária'; end if;
  if jsonb_typeof(changes) is distinct from 'array'
     or jsonb_array_length(changes) > 100 then raise exception 'Lote inválido'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(owner_id::text, 0));
  if exists (
    select 1 from jsonb_array_elements(changes) x
    group by x->>'kind', x->>'id' having count(*) > 1
  ) then raise exception 'Registro duplicado no lote'; end if;
  for item in select value from jsonb_array_elements(changes) loop
    k := item->>'kind'; eid := item->>'id'; p := item->'payload';
    if k is null or k not in ('movies','covers','sessions','lists')
       or eid is null or length(eid) not between 1 and 128
       or coalesce(item->>'expected_version','') !~ '^[0-9]+$'
       or not (item ? 'payload') then raise exception 'Registro inválido'; end if;
    expected := (item->>'expected_version')::bigint;
    if p <> 'null'::jsonb and (
      jsonb_typeof(p) is distinct from 'object' or p->>'id' is distinct from eid
      or pg_column_size(p) > 6000000
      or (k = 'lists' and jsonb_typeof(p->'movieIds') is distinct from 'array')
      or (k = 'sessions' and coalesce(p->>'movieId','') = '')
    ) then raise exception 'Conteúdo inválido'; end if;
    select r.version into actual from public.sessao_records r
      where r.user_id = owner_id and r.kind = k and r.entity_id = eid;
    if coalesce(actual, 0) <> expected then
      return jsonb_build_object('ok', false);
    end if;
  end loop;
  for item in select value from jsonb_array_elements(changes) loop
    k := item->>'kind'; eid := item->>'id'; p := item->'payload';
    expected := (item->>'expected_version')::bigint;
    insert into public.sessao_records(user_id,kind,entity_id,payload,version,deleted)
      values(owner_id,k,eid,nullif(p,'null'::jsonb),expected+1,p='null'::jsonb)
      on conflict (user_id,kind,entity_id) do update set
        payload=excluded.payload, version=excluded.version, deleted=excluded.deleted, updated_at=now();
  end loop;
  -- As relações são verificadas depois do lote inteiro. Uma exceção reverte o lote.
  if exists (
    select 1 from public.sessao_records child
    where child.user_id=owner_id and not child.deleted and child.kind in ('covers','sessions')
      and not exists (
        select 1 from public.sessao_records movie
        where movie.user_id=owner_id and movie.kind='movies' and not movie.deleted
          and movie.entity_id=case when child.kind='covers' then child.entity_id else child.payload->>'movieId' end
      )
  ) or exists (
    select 1 from public.sessao_records l
      cross join lateral jsonb_array_elements_text(l.payload->'movieIds') as ref(id)
    where l.user_id=owner_id and l.kind='lists' and not l.deleted
      and not exists (
        select 1 from public.sessao_records movie
        where movie.user_id=owner_id and movie.kind='movies' and not movie.deleted and movie.entity_id=ref.id
      )
  ) then raise exception 'Referência a filme inexistente'; end if;
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.sessao_apply_changes(jsonb) from public, anon;
grant execute on function public.sessao_apply_changes(jsonb) to authenticated;

-- Limite por conta para o proxy TMDB. A tabela não é exposta pela API.
create table if not exists sessao_private.tmdb_quota (
  user_id uuid primary key references auth.users(id) on delete cascade,
  minute_start timestamptz not null,
  requests integer not null
);
alter table sessao_private.tmdb_quota enable row level security;
revoke all on sessao_private.tmdb_quota from public, anon, authenticated;
create or replace function public.sessao_consume_tmdb_quota()
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
  bucket timestamptz := date_trunc('minute', now());
  n integer;
begin
  if owner_id is null then return false; end if;
  insert into sessao_private.tmdb_quota(user_id,minute_start,requests)
    values(owner_id,bucket,1)
    on conflict (user_id) do update set
      minute_start=excluded.minute_start,
      requests=case when tmdb_quota.minute_start=excluded.minute_start
        then tmdb_quota.requests+1 else 1 end
    returning requests into n;
  return n <= 240;
end;
$$;
revoke all on function public.sessao_consume_tmdb_quota() from public, anon;
grant execute on function public.sessao_consume_tmdb_quota() to authenticated;
