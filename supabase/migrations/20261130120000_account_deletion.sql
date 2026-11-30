-- ============================================================================
-- Apagar a conta (M6 da 2.ª auditoria, decisão do Rui, 2026-11-30)
-- ============================================================================
--
-- Apaga-se tudo, mas só 14 dias depois do pedido, para dar tempo ao
-- arrependimento.
--
--   1. profiles.deletion_requested_at — quando o atleta pediu. A app NÃO a
--      escreve direto (o guard_profile_privilege_columns guarda-a como guarda o
--      coach_chat_busy_since): só pelas duas RPCs abaixo.
--   2. request_account_deletion() / cancel_account_deletion() — do próprio
--      (auth.uid()), só para authenticated. Nada a anon.
--   3. Três funções só para o service role, usadas pela Edge Function
--      purge-deleted-accounts (que corre uma vez por dia pelo pg_cron):
--        account_deletion_due()        — os perfis com o prazo cumprido;
--        account_storage_objects(uid)  — os ficheiros dele nos 7 buckets;
--        purge_account_rows(uid)       — as linhas que a cascata NÃO apaga
--                                        (ver abaixo), se o prazo ainda se
--                                        cumprir.
--      Depois a função apaga o utilizador em auth.users (admin API), e o
--      resto vai em cascata.
--
-- A CASCATA (verificada em produção a 2026-11-30, pg_constraint):
--   - todas as tabelas de public com user_id têm FK para auth.users; todas
--     com ON DELETE CASCADE (push_subscriptions e water_logs incluídas, e
--     profiles.id) EXCETO estas, com ON DELETE SET NULL — e é por isso que
--     purge_account_rows as apaga antes:
--       ai_usage, app_logs, bug_reports (user_id; e user_email/user_name,
--       descrição e fotos), unknown_app_image_logs.
--     push_subscriptions e water_logs também se apagam explicitamente lá
--     (já têm cascata; fica dito, não custa nada).
--   - app_feature_flags.updated_by e bug_reports.resolved_by (SET NULL) são
--     de admins e não guardam dados do atleta: ficam.
--   - cup_audit_log.actor_uid é só do catálogo das taças (escrito pelo admin),
--     sem FK nem dados do atleta: fica.
--
-- O AGENDAMENTO vai aqui (ao contrário dos outros jobs, criados à mão): o
-- comando lê o CRON_SECRET do vault (vault.decrypted_secrets 'cron_secret'),
-- por isso o segredo não entra no repositório. Corre às 03:47 UTC.
-- ============================================================================

-- 1. A coluna ------------------------------------------------------------------

alter table public.profiles
  add column if not exists deletion_requested_at timestamptz;

comment on column public.profiles.deletion_requested_at is
  'Quando o atleta pediu para apagar a conta. A conta apaga-se 14 dias depois '
  '(purge-deleted-accounts). Só se escreve pelas RPCs request_account_deletion '
  'e cancel_account_deletion — o guard_profile_privilege_columns ignora a '
  'escrita direta da app.';

create index if not exists profiles_deletion_requested_at_idx
  on public.profiles (deletion_requested_at)
  where deletion_requested_at is not null;

-- 2. O guard: a app não a escreve direto -------------------------------------
-- Igual ao de produção (2026-11-30), mais as duas linhas da coluna nova. Como o
-- coach_chat_busy_since: num INSERT fica null, num UPDATE fica a que estava —
-- sem erro, para um upsert do perfil inteiro não falhar.

create or replace function public.guard_profile_privilege_columns()
returns trigger
language plpgsql
set search_path to 'public'
as $function$
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if coalesce(new.is_admin, false) or coalesce(new.bug_reviewer, false) then
      raise exception 'is_admin e bug_reviewer não se definem a partir da app'
        using errcode = '42501';
    end if;
    new.coach_chat_busy_since := null;
    new.deletion_requested_at := null;
  elsif new.is_admin is distinct from old.is_admin
     or new.bug_reviewer is distinct from old.bug_reviewer then
    raise exception 'is_admin e bug_reviewer não se alteram a partir da app'
        using errcode = '42501';
  else
    new.coach_chat_busy_since := old.coach_chat_busy_since;
    new.deletion_requested_at := old.deletion_requested_at;
  end if;
  return new;
end $function$;

-- 3. As RPCs do atleta ---------------------------------------------------------
-- SECURITY DEFINER: o dono não é 'authenticated', por isso o guard deixa-as
-- escrever. Cada uma só toca no perfil de auth.uid().

-- Grava o pedido (se ainda não havia) e devolve QUANDO a conta vai ser apagada:
-- o pedido + 14 dias. Pedir outra vez devolve a mesma data.
create or replace function public.request_account_deletion()
returns timestamptz
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_at  timestamptz;
begin
  if v_uid is null then
    raise exception 'sem sessão' using errcode = '42501';
  end if;
  update public.profiles
     set deletion_requested_at = coalesce(deletion_requested_at, now())
   where id = v_uid
  returning deletion_requested_at into v_at;
  if v_at is null then
    raise exception 'perfil não encontrado' using errcode = 'P0002';
  end if;
  return v_at + interval '14 days';
end $$;

-- Cancela o pedido do próprio. Sem pedido, não faz nada.
create or replace function public.cancel_account_deletion()
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'sem sessão' using errcode = '42501';
  end if;
  update public.profiles
     set deletion_requested_at = null
   where id = v_uid
     and deletion_requested_at is not null;
end $$;

revoke all on function public.request_account_deletion() from public, anon;
revoke all on function public.cancel_account_deletion() from public, anon;
grant execute on function public.request_account_deletion() to authenticated;
grant execute on function public.cancel_account_deletion() to authenticated;

-- 4. A purga: só o service role -----------------------------------------------

-- Os perfis com o prazo cumprido (pedido há 14 dias ou mais), os mais antigos
-- primeiro. 50 por dia chegam e sobram; os outros ficam para o dia seguinte.
create or replace function public.account_deletion_due()
returns setof uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select p.id
    from public.profiles p
   where p.deletion_requested_at is not null
     and p.deletion_requested_at <= now() - interval '14 days'
   order by p.deletion_requested_at
   limit 50
$$;

-- Os ficheiros do atleta nos 7 buckets: a pasta dele (o primeiro segmento do
-- caminho é o uid — as políticas de storage escrevem assim) ou os que ele
-- carregou. O storage não deixa apagar por SQL: a Edge Function apaga-os pela
-- API do storage com estes caminhos.
create or replace function public.account_storage_objects(p_user uuid)
returns table (bucket_id text, name text)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select o.bucket_id, o.name
    from storage.objects o
   where o.bucket_id in (
           'body-photos', 'bug-report-photos', 'gym-photos', 'meal-photos',
           'race-memories', 'run-photos', 'unknown-app-photos'
         )
     and ((storage.foldername(o.name))[1] = p_user::text
          or o.owner = p_user
          or o.owner_id = p_user::text)
$$;

-- As linhas que a cascata de auth.users NÃO apaga (ON DELETE SET NULL) e que
-- guardam dados do atleta, mais as duas sem nada a ganhar em esperar.
-- Volta a confirmar o prazo, com o perfil trancado: se ele cancelou entretanto,
-- devolve false e não apaga nada. Idempotente: correr duas vezes não faz mal.
create or replace function public.purge_account_rows(p_user uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_email text;
begin
  perform 1
     from public.profiles
    where id = p_user
      and deletion_requested_at is not null
      and deletion_requested_at <= now() - interval '14 days'
      for update;
  if not found then
    return false;
  end if;

  select u.email into v_email from auth.users u where u.id = p_user;

  delete from public.push_subscriptions where user_id = p_user;
  delete from public.water_logs where user_id = p_user;
  -- ai_usage.app_log_id não tem FK: a ordem não importa.
  delete from public.ai_usage where user_id = p_user;
  delete from public.app_logs where user_id = p_user;
  delete from public.unknown_app_image_logs where user_id = p_user;
  -- Os bugs dele: pelo user_id, e pelo email (um relatório antigo cujo
  -- user_id já ficou null guarda o email e o nome).
  delete from public.bug_reports
   where user_id = p_user
      or (v_email is not null and lower(user_email) = lower(v_email));
  return true;
end $$;

revoke all on function public.account_deletion_due() from public, anon, authenticated;
revoke all on function public.account_storage_objects(uuid) from public, anon, authenticated;
revoke all on function public.purge_account_rows(uuid) from public, anon, authenticated;
grant execute on function public.account_deletion_due() to service_role;
grant execute on function public.account_storage_objects(uuid) to service_role;
grant execute on function public.purge_account_rows(uuid) to service_role;

-- 5. O agendamento: todos os dias às 03:47 UTC --------------------------------
-- O mesmo comando dos outros jobs (x-cron-secret do vault). cron.schedule com
-- o mesmo nome substitui o job: reaplicar não o duplica.

select cron.schedule(
  'purge-deleted-accounts',
  '47 3 * * *',
  $cron$
  select net.http_post(
    url := 'https://roxfzsiciizkevopgpnl.supabase.co/functions/v1/purge-deleted-accounts',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
  $cron$
);
