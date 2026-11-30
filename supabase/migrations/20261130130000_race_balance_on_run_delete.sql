-- ============================================================================
-- Apagar a corrida de uma prova apaga o balanço dela no chat
-- (decisão do Rui, 2026-11-30: apagar, não anotar)
-- ============================================================================
--
-- A LIGAÇÃO: o balanço da prova fica no coach_proactive_log com a chave
-- race_after:<prova>:<corrida> e, desde 2026-11-15, o carimbo
-- payload.message_id (a mensagem da Carol em coach_messages — coach-chat,
-- RaceAfterStamp). A corrida está na própria chave; a mensagem, no carimbo.
-- coach_messages não tem metadados: sem o carimbo não há ligação.
--
-- 1. Os balanços de antes do carimbo (7 em produção a 2026-11-30, todos com a
--    corrida ainda registada) ganham o message_id UMA vez, aqui: o texto do
--    balanço ficou em race_events.coach_balance, e a mensagem é a que tem
--    exatamente esse texto — só quando é UMA mensagem e a prova tem UMA linha
--    race_after (com duas corridas na mesma prova, o coach_balance é só o da
--    última e não se sabe de qual é). Nos 7 de produção as duas condições
--    batem; o que não bater fica sem carimbo, e o trigger não lhe toca.
--
-- 2. O trigger, AFTER DELETE em runs: apaga a mensagem do carimbo (só uma
--    mensagem da Carol, role 'model', do mesmo atleta) e a linha da chave
--    dessa corrida. Num trigger e não no caminho de apagar da app: apanha
--    todos os caminhos (o registo, o cartão, o admin, o SQL), e na purga de
--    uma conta (a cascata de auth.users) não faz mal — as linhas já vão.
--
-- Fica como está, de propósito: a nota que o balanço deixou na memória dela
-- (coach_notes, payload.note) e race_events.coach_balance — a decisão foi
-- sobre as mensagens do chat.
-- ============================================================================

-- 1. O carimbo dos balanços antigos -------------------------------------------

update public.coach_proactive_log l
   set payload = coalesce(l.payload, '{}'::jsonb) || jsonb_build_object('message_id', m.id::text)
  from public.race_events e, public.coach_messages m
 where l.trigger = 'race_after'
   and coalesce(l.payload ->> 'message_id', '') = ''
   and e.id::text = split_part(l.key, ':', 2)
   and e.user_id = l.user_id
   and coalesce(e.coach_balance, '') <> ''
   and m.user_id = l.user_id
   and m.role = 'model'
   and m.content = e.coach_balance
   and (select count(*) from public.coach_messages m2
         where m2.user_id = l.user_id and m2.role = 'model' and m2.content = e.coach_balance) = 1
   and not exists (select 1 from public.coach_proactive_log l2
                    where l2.user_id = l.user_id and l2.trigger = 'race_after'
                      and split_part(l2.key, ':', 2) = split_part(l.key, ':', 2)
                      and l2.key <> l.key);

-- 2. O trigger ----------------------------------------------------------------

create or replace function public.delete_race_balance_on_run_delete()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  delete from public.coach_messages m
   using public.coach_proactive_log l
   where l.user_id = old.user_id
     and l.trigger = 'race_after'
     and split_part(l.key, ':', 3) = old.id::text
     and m.user_id = old.user_id
     and m.role = 'model'
     and m.id::text = l.payload ->> 'message_id';

  delete from public.coach_proactive_log
   where user_id = old.user_id
     and trigger = 'race_after'
     and split_part(key, ':', 3) = old.id::text;

  return old;
end $$;

revoke all on function public.delete_race_balance_on_run_delete() from public, anon, authenticated;

drop trigger if exists delete_race_balance_on_run_delete on public.runs;
create trigger delete_race_balance_on_run_delete
  after delete on public.runs
  for each row execute function public.delete_race_balance_on_run_delete();
