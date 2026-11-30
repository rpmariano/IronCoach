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
-- 2. O trigger, AFTER DELETE em runs: um balanço feito sobre uma corrida
--    apagada deixa de valer em todo o lado (pedido do Rui, 2026-11-30). Apaga,
--    para cada linha race_after dessa corrida:
--      - a mensagem do carimbo (só uma mensagem da Carol, role 'model', do
--        mesmo atleta);
--      - a nota que o balanço deixou na memória dela (coach_notes, pelo texto
--        do carimbo, payload.note — os balanços desde 2026-11-15);
--      - a linha da chave;
--      - o race_events.coach_balance dessa prova (o que o hub mostra), se for
--        o desta corrida (o mesmo texto da mensagem) ou se a prova ficar sem
--        balanço de outra corrida.
--    Na próxima corrida registada, a Carol faz um balanço novo. Num trigger e
--    não no caminho de apagar da app: apanha todos os caminhos (o registo, o
--    cartão, o admin, o SQL), e na purga de uma conta (a cascata de
--    auth.users) não faz mal — as linhas já vão.
--
-- Os 7 balanços antigos não guardam o texto da nota no carimbo (só os 4 novos
-- o têm, e as 4 notas existem): a nota desses fica. A mensagem e o
-- coach_balance saem, pelo carimbo que o passo 1 lhes dá.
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
declare
  r         record;
  v_content text;
begin
  for r in
    select l.key,
           split_part(l.key, ':', 2) as race_id,
           l.payload ->> 'message_id' as message_id,
           l.payload ->> 'note' as note
      from public.coach_proactive_log l
     where l.user_id = old.user_id
       and l.trigger = 'race_after'
       and split_part(l.key, ':', 3) = old.id::text
  loop
    -- A mensagem do chat (e o texto dela, para reconhecer o coach_balance).
    v_content := null;
    delete from public.coach_messages m
     where m.user_id = old.user_id
       and m.role = 'model'
       and m.id::text = r.message_id
    returning m.content into v_content;

    -- A nota que o balanço deixou na memória dela (o carimbo guarda o texto):
    -- só uma, só escrita pela Carol (source 'coach', o que runSaveCoachNote
    -- grava) — uma nota igual escrita pelo atleta fica.
    if coalesce(r.note, '') <> '' then
      delete from public.coach_notes
       where id = (select n.id
                     from public.coach_notes n
                    where n.user_id = old.user_id
                      and n.source = 'coach'
                      and n.note = r.note
                    order by n.created_at desc
                    limit 1);
    end if;

    delete from public.coach_proactive_log
     where user_id = old.user_id
       and key = r.key;

    -- O balanço guardado na prova (o hub lê-o daqui): sai se for o desta
    -- corrida (o mesmo texto da mensagem), ou se a prova já não tiver nenhum
    -- balanço de outra corrida. Na próxima corrida registada, a Carol faz outro.
    update public.race_events e
       set coach_balance = null,
           coach_balance_at = null
     where e.id::text = r.race_id
       and e.user_id = old.user_id
       and e.coach_balance is not null
       and ((v_content is not null and e.coach_balance = v_content)
            or not exists (select 1 from public.coach_proactive_log l2
                            where l2.user_id = old.user_id
                              and l2.trigger = 'race_after'
                              and split_part(l2.key, ':', 2) = r.race_id
                              and split_part(l2.key, ':', 3) ~ '^[0-9a-f-]{36}$'));
  end loop;

  return old;
end $$;

revoke all on function public.delete_race_balance_on_run_delete() from public, anon, authenticated;

drop trigger if exists delete_race_balance_on_run_delete on public.runs;
create trigger delete_race_balance_on_run_delete
  after delete on public.runs
  for each row execute function public.delete_race_balance_on_run_delete();
