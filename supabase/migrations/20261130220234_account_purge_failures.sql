-- ============================================================================
-- Apagar a conta: a conta presa na purga (revisão do e207034a, 2026-11-30)
-- ============================================================================
--
-- Depois de 20261130220214_account_deletion.sql. Uma conta RECLAMADA que falha
-- a purga volta no dia seguinte (claim_account_deletion retoma-a). Se falhar em
-- 3 dias diferentes (não têm de ser seguidos: um dia sem execução não apaga a
-- contagem), a Edge Function purge-deleted-accounts grava em app_logs um
-- registo de nível error, com o marcador 'purge_deleted_accounts_stuck' e só a
-- contagem — sem ids, emails ou nomes —, para o Admin ver.
--
-- Os dias contam-se aqui: uma linha por conta reclamada que falhou, com quantos
-- DIAS diferentes falhou (duas execuções no mesmo dia contam uma vez). A linha
-- vai com a conta (ON DELETE CASCADE de auth.users) quando a purga acaba.
-- Numa tabela à parte e não em profiles: assim o guard do perfil não muda.
-- Só o service role lhe toca (RLS ligado, sem políticas, sem grants).
-- ============================================================================

create table if not exists public.account_purge_failures (
  user_id        uuid primary key references auth.users(id) on delete cascade,
  failed_days    integer not null default 1 check (failed_days >= 1),
  last_failed_on date not null default current_date
);

comment on table public.account_purge_failures is
  'Contas reclamadas pela purga (purge-deleted-accounts) que falharam: em quantos '
  'dias diferentes. Com 3 ou mais, a purga avisa o Admin em app_logs '
  '(purge_deleted_accounts_stuck). Só o service role.';

alter table public.account_purge_failures enable row level security;
revoke all on public.account_purge_failures from public, anon, authenticated;

-- Regista a falha de hoje de uma conta reclamada e devolve em quantos dias
-- diferentes já falhou.
create or replace function public.record_account_purge_failure(p_user uuid)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_days integer;
begin
  insert into public.account_purge_failures as f (user_id, failed_days, last_failed_on)
  values (p_user, 1, current_date)
  on conflict (user_id) do update
     set failed_days = f.failed_days + case when f.last_failed_on < current_date then 1 else 0 end,
         last_failed_on = current_date
  returning failed_days into v_days;
  return v_days;
end $$;

revoke all on function public.record_account_purge_failure(uuid) from public, anon, authenticated;
grant execute on function public.record_account_purge_failure(uuid) to service_role;
