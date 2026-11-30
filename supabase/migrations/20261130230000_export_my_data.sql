-- ============================================================================
-- Exportar os meus dados (M6 da 2.ª auditoria, decisão do Rui, 2026-11-30)
-- ============================================================================
--
-- A Edge Function export-my-data (verify_jwt, só o próprio) chama estas duas
-- funções com o uid do JWT — nunca um id do corpo. As duas são só do service
-- role.
--
--   reserve_data_export(uid) — a quota: no máximo 3 exportações nas últimas 24
--     horas (janela móvel, não o dia de calendário). Reserva ANTES de exportar,
--     com um advisory lock por atleta, para dois pedidos ao mesmo tempo não
--     passarem os dois. Uma exportação que falhe depois conta na mesma.
--
--   export_user_data(uid) — tudo num só jsonb (não há o teto de 1000 linhas do
--     PostgREST num valor único):
--     tables: as tabelas de public com uma FK de uma só coluna `user_id` para
--       auth.users (ou para profiles), geradas AQUI a partir de pg_constraint —
--       uma tabela nova com dados do atleta entra sozinha —, mais o perfil
--       (profiles.id). Ficam de fora as internas, sem valor para o atleta:
--         account_purge_failures  (contagem da purga)
--         ai_request_reservations (reservas do Gemini)
--         ai_usage                (consumo do Gemini — a base da quota)
--         assistant_access_log    (registo técnico dos acessos do assistente)
--         assistant_tokens        (tokens do assistente)
--         data_exports            (esta quota)
--         push_subscriptions      (só segredos: endpoint e chaves do browser)
--       Colunas que nunca saem, em qualquer tabela: as que pelo nome guardam
--       segredos (token, secret, password, hash, p256dh, endpoint, auth), e
--       estas, de admin, internas ou de outro utilizador:
--         profiles.is_admin, profiles.bug_reviewer,
--         profiles.coach_chat_busy_since, profiles.deletion_purging_at,
--         bug_reports.resolved_by (o uid de quem resolveu),
--         unknown_app_image_logs.admin_notes,
--         cup_results.bib_key / standings_key / standings_alt_key (chaves
--         internas de correspondência com as classificações).
--     O TAMANHO: no máximo 5000 linhas por tabela e 500 em app_logs (os mais
--       recentes primeiro, quando a tabela tem created_at). Hoje o maior em
--       produção são 1177 linhas (meal_items) e 499 (app_logs): ninguém é
--       cortado, mas um atleta antigo não rebenta a função. O que se cortar
--       vai em truncated.tables (tabela → total), para a app o dizer.
--     files: os ficheiros da pasta dele (primeiro segmento = uid) nos 7
--       buckets, os mais recentes primeiro, no máximo 2000 (hoje: 581). A
--       função assina-os (7 dias). truncated.files leva o total se passar.
-- ============================================================================

-- 1. A quota --------------------------------------------------------------------

create table if not exists public.data_exports (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references auth.users(id) on delete cascade,
  exported_at timestamptz not null default now()
);

create index if not exists data_exports_user_at_idx on public.data_exports (user_id, exported_at desc);

comment on table public.data_exports is
  'Quando cada atleta exportou os dados (export-my-data): a quota de 3 nas '
  'últimas 24 horas. Só o service role.';

alter table public.data_exports enable row level security;
revoke all on public.data_exports from public, anon, authenticated;

create or replace function public.reserve_data_export(p_user uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_n integer;
begin
  perform pg_advisory_xact_lock(hashtextextended('data_export:' || p_user::text, 0));
  select count(*) into v_n
    from public.data_exports
   where user_id = p_user
     and exported_at > now() - interval '24 hours';
  if v_n >= 3 then
    return false;
  end if;
  insert into public.data_exports (user_id) values (p_user);
  return true;
end $$;

-- 2. Os dados -------------------------------------------------------------------

create or replace function public.export_user_data(p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  c_skip_tables  constant text[] := array[
    'account_purge_failures', 'ai_request_reservations', 'ai_usage',
    'assistant_access_log', 'assistant_tokens', 'data_exports', 'push_subscriptions'
  ];
  c_skip_columns constant text[] := array[
    'profiles.is_admin', 'profiles.bug_reviewer', 'profiles.coach_chat_busy_since',
    'profiles.deletion_purging_at', 'bug_reports.resolved_by',
    'unknown_app_image_logs.admin_notes', 'cup_results.bib_key',
    'cup_results.standings_key', 'cup_results.standings_alt_key'
  ];
  c_buckets      constant text[] := array[
    'body-photos', 'bug-report-photos', 'gym-photos', 'meal-photos',
    'race-memories', 'run-photos', 'unknown-app-photos'
  ];
  c_max_rows      constant integer := 5000;
  c_max_app_logs  constant integer := 500;
  c_max_files     constant integer := 2000;
  r           record;
  v_rel       regclass;
  v_drop      text[];
  v_limit     integer;
  v_order     text;
  v_total     bigint;
  v_rows      jsonb;
  v_tables    jsonb := '{}'::jsonb;
  v_truncated jsonb := '{}'::jsonb;
  v_files     jsonb;
  v_files_n   bigint;
begin
  for r in
    select distinct cl.relname::text as tbl, a.attname::text as col
      from pg_constraint c
      join pg_class cl on cl.oid = c.conrelid
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
     where c.contype = 'f'
       and cl.relnamespace = 'public'::regnamespace
       and cardinality(c.conkey) = 1
       and (
             (c.confrelid in ('auth.users'::regclass, 'public.profiles'::regclass) and a.attname = 'user_id')
          or (cl.relname = 'profiles' and a.attname = 'id' and c.confrelid = 'auth.users'::regclass)
           )
       and cl.relname <> all (c_skip_tables)
     order by 1
  loop
    v_rel := format('public.%I', r.tbl)::regclass;

    select coalesce(array_agg(at.attname::text), '{}')
      into v_drop
      from pg_attribute at
     where at.attrelid = v_rel
       and at.attnum > 0
       and not at.attisdropped
       and (at.attname ~ '(token|secret|password|hash|p256dh|endpoint)'
            or at.attname = 'auth'
            or (r.tbl || '.' || at.attname) = any (c_skip_columns));

    v_limit := case when r.tbl = 'app_logs' then c_max_app_logs else c_max_rows end;
    v_order := case
      when exists (select 1 from pg_attribute at where at.attrelid = v_rel and at.attname = 'created_at' and not at.attisdropped)
      then 'order by created_at desc nulls last'
      else ''
    end;

    execute format('select count(*) from public.%I where %I = $1', r.tbl, r.col)
       into v_total using p_user;
    execute format(
      'select coalesce(jsonb_agg(to_jsonb(t) - $2), ''[]''::jsonb) from (select * from public.%I where %I = $1 %s limit %s) t',
      r.tbl, r.col, v_order, v_limit)
       into v_rows using p_user, v_drop;

    v_tables := v_tables || jsonb_build_object(r.tbl, v_rows);
    if v_total > v_limit then
      v_truncated := v_truncated || jsonb_build_object(r.tbl, v_total);
    end if;
  end loop;

  select count(*) into v_files_n
    from storage.objects o
   where o.bucket_id = any (c_buckets)
     and (storage.foldername(o.name))[1] = p_user::text;

  select coalesce(jsonb_agg(jsonb_build_object('bucket', f.bucket_id, 'path', f.name)), '[]'::jsonb)
    into v_files
    from (select o.bucket_id, o.name
            from storage.objects o
           where o.bucket_id = any (c_buckets)
             and (storage.foldername(o.name))[1] = p_user::text
           order by o.created_at desc nulls last
           limit c_max_files) f;

  return jsonb_build_object(
    'tables', v_tables,
    'files', v_files,
    'truncated', jsonb_build_object(
      'tables', v_truncated,
      'files', case when v_files_n > c_max_files then to_jsonb(v_files_n) else 'null'::jsonb end
    )
  );
end $$;

revoke all on function public.reserve_data_export(uuid) from public, anon, authenticated;
revoke all on function public.export_user_data(uuid) from public, anon, authenticated;
grant execute on function public.reserve_data_export(uuid) to service_role;
grant execute on function public.export_user_data(uuid) to service_role;
