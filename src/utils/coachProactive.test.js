import { describe, it, expect, beforeEach } from 'vitest';
import { pickProactiveTrigger, listProactiveTriggers, pendingRaceBalance, pendingRaceBalanceCandidate, pendingBlockEndAlert, pendingPlanResumeAlert, endingBlock, lastRecordDate, wasProactiveSent, markProactiveSent, dismissProactiveAlert, hasRaceBalance, readRaceBalanceCache, writeRaceBalanceCache, SILENCE_DAYS, RACE_AFTER_DAYS_WITH_RUN, RACE_AFTER_DAYS_WITHOUT_RUN } from './coachProactive';

const NOW = new Date('2026-09-11T09:00:00Z'); // sexta-feira

function data(overrides = {}) {
  return { runs: [], meals: [], gymSessions: [], bodyAssessments: [], raceEvents: [], ...overrides };
}

describe('coachProactive — quando a Carol escreve primeiro (CAROL.md §3 e §7)', () => {
  it('sem registos e sem provas não há nada a dizer', () => {
    expect(pickProactiveTrigger(data(), NOW)).toBeNull();
  });

  it('3 dias sem qualquer registo → "Estás bem?"', () => {
    // Um plano aceite no período, com um treino previsto entretanto, mantém
    // o limiar de SILENCE_DAYS (3 dias) — sem plano nenhum, o limiar sobe
    // para uma semana (revisão de 2026-09-26; ver o describe P.10 abaixo).
    const comPlano = {
      coachPlans: [{ id: 'sp1', status: 'aceite', period_start: '2026-09-01', period_end: '2026-09-30' }],
      coachPlanItems: [{ plan_id: 'sp1', planned_date: '2026-09-09', kind: 'corrida', status: 'pendente' }],
    };
    const c = pickProactiveTrigger(data({ meals: [{ date: '2026-09-08' }], ...comPlano }), NOW);
    expect(c.trigger).toBe('silence');
    expect(c.key).toBe('silence:2026-09-08');
    expect(c.details).toContain('há 3 dias');
  });

  it('um registo de ontem, seja de que módulo for, cala o silêncio', () => {
    expect(pickProactiveTrigger(data({ runs: [{ date: '2026-09-05' }], bodyAssessments: [{ date: '2026-09-10' }] }), NOW)).toBeNull();
    expect(pickProactiveTrigger(data({ gymSessions: [{ date: '2026-09-10' }] }), NOW)).toBeNull();
  });

  it('nunca pergunta "estás bem" a quem ainda não registou nada — isso é o primeiro dia, não silêncio', () => {
    expect(lastRecordDate(data())).toBeNull();
    expect(pickProactiveTrigger(data(), NOW)).toBeNull();
  });

  it('véspera da prova', () => {
    const c = pickProactiveTrigger(data({ raceEvents: [{ id: 'r1', name: 'Meia de Lisboa', date: '2026-09-12', status: 'agendada', distance_km: 21.1 }] }), NOW);
    expect(c.trigger).toBe('race_eve');
    expect(c.key).toBe('race_eve:r1');
    expect(c.details).toContain('Meia de Lisboa');
  });

  it('manhã da prova ganha à véspera de outra e ao silêncio', () => {
    const c = pickProactiveTrigger(data({
      meals: [{ date: '2026-09-01' }],
      raceEvents: [
        { id: 'r2', name: 'Trail da Serra', date: '2026-09-12', status: 'agendada' },
        { id: 'r1', name: 'Corrida do Tejo', date: '2026-09-11', status: 'agendada' },
      ],
    }), NOW);
    expect(c.trigger).toBe('race_morning');
    expect(c.key).toBe('race_morning:r1');
  });

  it('depois da prova SEM corrida registada (1 a 3 dias): pergunta como correu e pede o registo', () => {
    const c = pickProactiveTrigger(data({ raceEvents: [{ id: 'r1', name: 'Corrida do Tejo', date: '2026-09-09', status: 'concluida' }] }), NOW);
    expect(c.trigger).toBe('race_after');
    expect(c.key).toBe('race_after:r1:sem-registo');
    expect(c.details).toContain('há 2 dias');
    expect(c.details).toContain('concluída');
    expect(c.details).toContain('Ainda não tem a corrida registada');
    expect(c.raceOutcome).toBeNull();
    // no próprio dia sem registo não há balanço (a manhã já falou; a prova
    // ainda pode estar a decorrer); 4 dias depois já não é "depois da prova"
    expect(pickProactiveTrigger(data({ raceEvents: [{ id: 'r1', name: 'X', date: '2026-09-11', status: 'concluida' }] }), NOW)).toBeNull();
    expect(pickProactiveTrigger(data({ raceEvents: [{ id: 'r1', name: 'X', date: '2026-09-07', status: 'concluida' }] }), NOW)).toBeNull();
    expect(RACE_AFTER_DAYS_WITHOUT_RUN).toBe(3);
  });

  describe('depois da prova COM a corrida registada — o balanço com veredicto', () => {
    const race = { id: 'r1', name: 'Meia de Lisboa', date: '2026-09-11', status: 'concluida', race_type: 'estrada', distance_km: 21.1, target_time_seconds: 6720 };
    const raceRun = { id: 'run-race', race_id: 'r1', kind: 'competicao', date: '2026-09-11', distance_km: 21.1, duration_seconds: 6822, details: { official_time_seconds: 6822 } };
    const profile = { id: 'u1', experience_level: 'medio' };

    it('dispara no próprio dia da prova, mal a corrida fique ligada, com o veredicto', () => {
      const c = pickProactiveTrigger(data({ raceEvents: [race], runs: [raceRun], profile }), NOW);
      expect(c.trigger).toBe('race_after');
      expect(c.key).toBe('race_after:r1:run-race');
      expect(c.raceId).toBe('r1');
      expect(c.details).toContain('foi hoje');
      expect(c.details).toContain('1:53:42');
      expect(c.raceOutcome).toMatchObject({ race_id: 'r1', name: 'Meia de Lisboa', official_seconds: 6822, target_seconds: 6720, verdict: 'perto', basis: 'objetivo' });
      // a prova de hoje acabou de ser registada: "prova concluída" é nova
      expect(c.raceOutcome.achievements_new).toEqual(['prova_concluida']);
    });

    it('vale 7 dias, e a chave muda com a corrida — o "como correu?" anterior não cala o balanço', () => {
      const later = new Date('2026-09-18T09:00:00Z');
      const c = pickProactiveTrigger(data({ raceEvents: [race], runs: [raceRun], profile }), later);
      expect(c.trigger).toBe('race_after');
      expect(c.details).toContain('há 7 dias');
      expect(pickProactiveTrigger(data({ raceEvents: [race], runs: [raceRun], profile }), new Date('2026-09-19T09:00:00Z'))?.trigger).not.toBe('race_after');
      expect(RACE_AFTER_DAYS_WITH_RUN).toBe(7);
      window.localStorage.clear();
      markProactiveSent('u1', { trigger: 'race_after', key: 'race_after:r1:sem-registo' });
      expect(wasProactiveSent('u1', c)).toBe(false);
    });

    it('a corrida ligada só por data (registos antigos, sem race_id) também conta', () => {
      const c = pickProactiveTrigger(data({ raceEvents: [race], runs: [{ ...raceRun, id: 'old', race_id: undefined }], profile }), NOW);
      expect(c.key).toBe('race_after:r1:old');
    });

    it('a manhã de OUTRA prova continua a ganhar ao balanço', () => {
      const c = pickProactiveTrigger(data({ raceEvents: [{ ...race, date: '2026-09-10' }, { id: 'r2', name: 'Trail', date: '2026-09-11', status: 'agendada' }], runs: [{ ...raceRun, date: '2026-09-10' }], profile }), NOW);
      expect(c.trigger).toBe('race_morning');
    });

    it('pendingRaceBalance: a prova cujo balanço ainda não foi dito, ou null', () => {
      window.localStorage.clear();
      expect(pendingRaceBalance(data({ raceEvents: [race], runs: [raceRun], profile }), NOW)?.id).toBe('r1');
      // sem corrida registada não há balanço pendente (há uma pergunta, que é outra coisa)
      expect(pendingRaceBalance(data({ raceEvents: [{ ...race, date: '2026-09-09' }], profile }), NOW)).toBeNull();
      markProactiveSent('u1', { trigger: 'race_after', key: 'race_after:r1:run-race' });
      expect(pendingRaceBalance(data({ raceEvents: [race], runs: [raceRun], profile }), NOW)).toBeNull();
    });

    it('pendingRaceBalanceCandidate: o candidato completo (details/raceOutcome) por trás de pendingRaceBalance — para o Início forçar o pedido', () => {
      window.localStorage.clear();
      const c = pendingRaceBalanceCandidate(data({ raceEvents: [race], runs: [raceRun], profile }), NOW);
      expect(c.trigger).toBe('race_after');
      expect(c.raceId).toBe('r1');
      expect(c.raceOutcome).toMatchObject({ race_id: 'r1', verdict: 'perto' });
      markProactiveSent('u1', { trigger: 'race_after', key: 'race_after:r1:run-race' });
      expect(pendingRaceBalanceCandidate(data({ raceEvents: [race], runs: [raceRun], profile }), NOW)).toBeNull();
    });

    it('um balanço já feito cala o aviso sem a marca deste dispositivo: a coluna da prova ou a cópia local do hub', () => {
      window.localStorage.clear();
      // Noutro dispositivo (ou pedido pelo Início sem a resposta chegar ao
      // ecrã): o servidor gravou-o na prova.
      expect(pendingRaceBalanceCandidate(data({ raceEvents: [{ ...race, coach_balance: 'Correste bem.' }], runs: [raceRun], profile }), NOW)).toBeNull();
      // Pedido no hub deste dispositivo, antes de a prova recarregar.
      window.localStorage.setItem('ironcoach:balanco:r1', JSON.stringify({ text: 'Correste bem.', suggestions: [] }));
      expect(pendingRaceBalanceCandidate(data({ raceEvents: [race], runs: [raceRun], profile }), NOW)).toBeNull();
      // Uma cópia vazia não conta.
      window.localStorage.setItem('ironcoach:balanco:r1', JSON.stringify({ text: '  ' }));
      expect(pendingRaceBalanceCandidate(data({ raceEvents: [race], runs: [raceRun], profile }), NOW)?.raceId).toBe('r1');
    });

    /* A corrida da prova apagada noutro dispositivo (trigger de 2026-09-28):
       a coluna sai, mas a cópia local deste fica. Só vale enquanto for da
       corrida atual e a prova estiver concluída. */
    it('a cópia local só conta se ainda for da corrida da prova', () => {
      window.localStorage.clear();
      window.localStorage.setItem('ironcoach:balanco:r1', JSON.stringify({ text: 'Correste bem.', runId: 'run-race' }));
      expect(pendingRaceBalanceCandidate(data({ raceEvents: [race], runs: [raceRun], profile }), NOW)).toBeNull();
      expect(hasRaceBalance(race, 'run-race')).toBe(true);
      // Registada outra vez, com outra corrida: é outro balanço, pede-se.
      const nova = { ...raceRun, id: 'run-nova' };
      const c = pendingRaceBalanceCandidate(data({ raceEvents: [race], runs: [nova], profile }), NOW);
      expect(c?.runId).toBe('run-nova');
      expect(readRaceBalanceCache(race, 'run-nova')).toBeNull();
    });

    it('numa prova que voltou a agendada, a cópia local não conta', () => {
      window.localStorage.clear();
      window.localStorage.setItem('ironcoach:balanco:r1', JSON.stringify({ text: 'Correste bem.', runId: 'run-race' }));
      // A corrida foi apagada: a prova já não tem corrida para comparar.
      expect(hasRaceBalance({ ...race, status: 'agendada' }, null)).toBe(false);
      // A coluna do servidor manda sempre.
      expect(hasRaceBalance({ ...race, status: 'agendada', coach_balance: 'Novo.' })).toBe(true);
    });

    it('a chave do balanço é a mesma em qualquer ordem das corridas (desempate pela mais antiga)', () => {
      window.localStorage.clear();
      const velha = { ...raceRun, id: 'run-velha', created_at: '2026-09-11T10:00:00+00:00' };
      const nova = { ...raceRun, id: 'run-nova', created_at: '2026-09-11T12:00:00+00:00' };
      const k1 = pendingRaceBalanceCandidate(data({ raceEvents: [race], runs: [velha, nova], profile }), NOW)?.key;
      const k2 = pendingRaceBalanceCandidate(data({ raceEvents: [race], runs: [nova, velha], profile }), NOW)?.key;
      expect(k1).toBe('race_after:r1:run-velha');
      expect(k2).toBe(k1);
    });

    it('numa prova ainda agendada com a corrida ligada (memórias falhadas a meio), a cópia dessa corrida conta', () => {
      window.localStorage.clear();
      window.localStorage.setItem('ironcoach:balanco:r1', JSON.stringify({ text: 'Correste bem.', runId: 'run-race' }));
      expect(hasRaceBalance({ ...race, status: 'agendada' }, 'run-race')).toBe(true);
      expect(hasRaceBalance({ ...race, status: 'agendada' }, 'outra')).toBe(false);
    });

    it('writeRaceBalanceCache grava a corrida e a hora, e devolve a entrada', () => {
      window.localStorage.clear();
      const entry = writeRaceBalanceCache('r1', { text: 'Correste bem.', runId: 'run-race' });
      expect(entry).toMatchObject({ text: 'Correste bem.', suggestions: [], runId: 'run-race', at: expect.any(String) });
      expect(readRaceBalanceCache(race, 'run-race')).toEqual(entry);
    });

    it('as cópias antigas, sem runId, valem numa prova concluída', () => {
      window.localStorage.clear();
      window.localStorage.setItem('ironcoach:balanco:r1', JSON.stringify({ text: 'Correste bem.' }));
      expect(readRaceBalanceCache(race, 'run-race')?.text).toBe('Correste bem.');
    });

    it('"Dispensar aviso" cala só o aviso do Início — o hub e o chat continuam a poder pedir o balanço', () => {
      window.localStorage.clear();
      const c = pendingRaceBalanceCandidate(data({ raceEvents: [race], runs: [raceRun], profile }), NOW);
      dismissProactiveAlert('u1', c);
      // O aviso sai.
      expect(pendingRaceBalanceCandidate(data({ raceEvents: [race], runs: [raceRun], profile }), NOW)).toBeNull();
      // Mas isto NÃO é o mesmo que markProactiveSent: wasProactiveSent (o
      // que o hub e o chat leem) continua false, achado 2026-09-15 — antes
      // "Dispensar" reutilizava markProactiveSent e calava também os dois.
      expect(wasProactiveSent('u1', c)).toBe(false);
    });

    it('dispensado noutro dispositivo (a impressão alert com a chave do candidato) cala o aviso; outra chave não', () => {
      window.localStorage.clear();
      const dispensado = new Set(['alert:race_after:r1:run-race']);
      expect(pendingRaceBalanceCandidate(data({ raceEvents: [race], runs: [raceRun], profile, impressionDismissed: dispensado }), NOW)).toBeNull();
      // Outra corrida, ou a chave 'balanco' que o chat lê: não é este candidato.
      const outra = new Set(['alert:race_after:r1:sem-registo', 'alert:balanco']);
      expect(pendingRaceBalanceCandidate(data({ raceEvents: [race], runs: [raceRun], profile, impressionDismissed: outra }), NOW)?.raceId).toBe('r1');
      // Sem o conjunto, nada muda.
      expect(pendingRaceBalanceCandidate(data({ raceEvents: [race], runs: [raceRun], profile }), NOW)?.raceId).toBe('r1');
    });
  });

  it('uma prova já concluída não volta a ter véspera nem manhã', () => {
    expect(pickProactiveTrigger(data({ raceEvents: [{ id: 'r1', name: 'X', date: '2026-09-11', status: 'concluida' }] }), NOW)).toBeNull();
  });

  it('o limiar de silêncio é de 3 dias', () => {
    expect(SILENCE_DAYS).toBe(3);
    expect(pickProactiveTrigger(data({ runs: [{ date: '2026-09-09' }] }), NOW)).toBeNull();
  });

  describe('memória do que já foi enviado (por utilizador, neste dispositivo)', () => {
    beforeEach(() => window.localStorage.clear());

    it('a mesma chave não dispara duas vezes; outra chave do mesmo gatilho dispara', () => {
      const c = { trigger: 'silence', key: 'silence:2026-09-08' };
      expect(wasProactiveSent('u1', c)).toBe(false);
      markProactiveSent('u1', c);
      expect(wasProactiveSent('u1', c)).toBe(true);
      expect(wasProactiveSent('u2', c)).toBe(false);
      expect(wasProactiveSent('u1', { trigger: 'silence', key: 'silence:2026-09-20' })).toBe(false);
    });

    it('storage corrompido não rebenta', () => {
      window.localStorage.setItem('ironcoach:carol-proativa:u1', '{nope');
      expect(wasProactiveSent('u1', { trigger: 'silence', key: 'k' })).toBe(false);
      markProactiveSent('u1', { trigger: 'silence', key: 'k' });
      expect(wasProactiveSent('u1', { trigger: 'silence', key: 'k' })).toBe(true);
    });
  });
});

describe('o aviso "O bloco está a acabar" (ação P.11)', () => {
  // Sexta, 11: um bloco sem prova que acaba no domingo, 13, sem outro a seguir.
  const bloco = {
    coachPlans: [{ id: 'b1', status: 'aceite', period_start: '2026-08-17', period_end: '2026-09-13' }],
    coachPlanItems: [{ id: 'i1', plan_id: 'b1', planned_date: '2026-09-12', kind: 'corrida', status: 'pendente' }],
    profile: { id: 'u1' },
  };

  beforeEach(() => window.localStorage.clear());

  it('o candidato é o do chat e da notificação, e o "quando" por extenso', () => {
    const b = pendingBlockEndAlert(bloco, NOW);
    expect(b.candidate).toEqual({
      trigger: 'block_end',
      key: 'block_end:b1',
      details: 'O bloco de treino acaba daqui a 2 dias (2026-09-13) e não há outro a seguir.',
    });
    expect(b.when).toBe('daqui a 2 dias');
    // O mesmo objeto que a lista do chat usa.
    expect(endingBlock(bloco, '2026-09-11').candidate).toEqual(b.candidate);
    expect(endingBlock(bloco, '2026-09-13').when).toBe('hoje');
    expect(endingBlock(bloco, '2026-09-12').when).toBe('amanhã');
  });

  it('um plano só de refeições não é um bloco', () => {
    expect(pendingBlockEndAlert({ ...bloco, coachPlanItems: [{ id: 'i1', plan_id: 'b1', planned_date: '2026-09-12', kind: 'refeicao' }] }, NOW)).toBeNull();
  });

  it('cala-se quando a conversa já aconteceu, ou quando foi dispensado — aqui ou noutro dispositivo', () => {
    const { candidate } = pendingBlockEndAlert(bloco, NOW);
    markProactiveSent('u1', candidate);
    expect(pendingBlockEndAlert(bloco, NOW)).toBeNull();

    window.localStorage.clear();
    dismissProactiveAlert('u1', candidate);
    expect(pendingBlockEndAlert(bloco, NOW)).toBeNull();

    window.localStorage.clear();
    expect(pendingBlockEndAlert({ ...bloco, impressionDismissed: new Set(['alert:block_end:b1']) }, NOW)).toBeNull();
  });
});

describe('P.10 — o treino de ontem e o silêncio com check-ins, no chat', () => {
  // NOW é sexta, 2026-09-11: não há balanço da semana.
  const plano = {
    coachPlans: [{ id: 'p1', status: 'aceite', race_id: null, period_start: '2026-09-01', period_end: '2026-09-30' }],
    coachPlanItems: [{ plan_id: 'p1', planned_date: '2026-09-10', kind: 'corrida', status: 'pendente', training_type: 'longo', target_distance_km: 16, created_at: '2026-09-01T10:00:00Z' }],
  };

  it('o treino de ontem por registar vai para o chat com o que o plano pedia', () => {
    const list = listProactiveTriggers(data({ ...plano, meals: [{ date: '2026-09-11' }] }), NOW);
    expect(list).toEqual([{
      trigger: 'missed_workout',
      key: 'missed_workout:2026-09-10',
      details: 'Treino de ontem (2026-09-10) por registar: corrida (longo, 16 km).',
    }]);
  });

  it('antes das 6h não pergunta pelo treino de ontem — ainda é o dia que o atleta está a viver', () => {
    const madrugada = new Date(2026, 8, 11, 0, 30);
    const cedo = listProactiveTriggers(data({ ...plano, meals: [{ date: '2026-09-11' }] }), madrugada);
    expect(cedo.some((c) => c.trigger === 'missed_workout')).toBe(false);
    const seisHoras = listProactiveTriggers(data({ ...plano, meals: [{ date: '2026-09-11' }] }), new Date(2026, 8, 11, 6, 0));
    expect(seisHoras.some((c) => c.trigger === 'missed_workout')).toBe(true);
  });

  // Revisão pré-deploy de 2026-09-25: à terça o balanço da semana tapava o
  // treino de segunda, que à quarta já era de anteontem.
  it('à terça, o treino de segunda entra a seguir ao balanço; à segunda, o de domingo é do balanço', () => {
    const terca = new Date('2026-09-15T09:00:00Z');
    const segunda = new Date('2026-09-14T09:00:00Z');
    const semana = { meals: [{ date: '2026-09-09' }, { date: '2026-09-14' }] };
    const item = (planned_date) => ({ coachPlanItems: [{ ...plano.coachPlanItems[0], planned_date }] });

    const naTerca = listProactiveTriggers(data({ ...plano, ...item('2026-09-14'), ...semana }), terca);
    expect(naTerca.map((c) => c.key)).toEqual(['week_review:2026-09-07', 'missed_workout:2026-09-14']);

    const naSegunda = listProactiveTriggers(data({ ...plano, ...item('2026-09-13'), meals: [{ date: '2026-09-09' }, { date: '2026-09-13' }] }), segunda);
    expect(naSegunda.map((c) => c.key)).toEqual(['week_review:2026-09-07']);
  });

  it('com uma sessão de ginásio registada ontem, o treino conta como feito', () => {
    const list = listProactiveTriggers(data({ ...plano, meals: [{ date: '2026-09-11' }], gymSessions: [{ date: '2026-09-10' }] }), NOW);
    expect(list.some((c) => c.trigger === 'missed_workout')).toBe(false);
  });

  // Sem plano nenhum passado (o caso destes testes), o limiar do silêncio é
  // SILENCE_DAYS_SEM_PLANO (7 dias): um plano no período que cobre a janela
  // conta os treinos previstos; sem ele, não se sabe se o período foi de
  // descanso decidido, e o "Estás bem?" espera mais (revisão de 2026-09-26).
  it('com check-in depois do último registo, o silêncio diz ao chat que faltam os treinos', () => {
    const c = listProactiveTriggers(data({
      meals: [{ date: '2026-09-04' }], runs: [{ id: 'r', date: '2026-09-01' }], dailyCheckins: [{ date: '2026-09-10' }],
    }), NOW).find((x) => x.trigger === 'silence');
    expect(c.key).toBe('silence:2026-09-04');
    expect(c.details).toBe('Último registo: 2026-09-04 (há 7 dias). Fez check-in depois disso (último: 2026-09-10): está por cá, faltam os treinos — o último treino foi há 10 dias.');
    expect(c.details.length).toBeLessThanOrEqual(300);
  });

  it('sem check-in depois do último registo, o silêncio de sempre', () => {
    const c = listProactiveTriggers(data({ meals: [{ date: '2026-09-04' }], dailyCheckins: [{ date: '2026-09-04' }] }), NOW).find((x) => x.trigger === 'silence');
    expect(c.details).toBe('Último registo: 2026-09-04 (há 7 dias).');
  });
});

/* "Falta o resto do teu plano" (plan_resume): a Carol retoma um plano partido que
   ficou a meio. A régua é a do servidor (@formulas/planResume.ts). */
describe('pendingPlanResumeAlert — plano partido que ficou a meio', () => {
  const MSG_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const KEY = `plan_resume:${MSG_ID}`;
  const CONT = { from: '2026-11-02', to: '2026-11-08', part: 2, of: 5, until: '2026-11-29' };
  const AGORA = new Date('2026-11-02T14:00:00Z');
  const mensagem = (over = {}) => ({ id: MSG_ID, role: 'model', content: 'Aqui tens a semana 1.', created_at: '2026-10-25T20:43:22Z', plan_continuation: CONT, ...over });
  const plano = { id: 'p1', status: 'aceite', race_id: 'meia', period_start: '2026-10-26', period_end: '2026-11-29' };
  const itens = [26, 28, 30].map((d, i) => ({ id: `i${i}`, plan_id: 'p1', kind: 'corrida', planned_date: `2026-10-${d}` }));
  const base = (over = {}) => ({
    coachPlans: [plano], coachPlanItems: itens, coachMessages: [mensagem()],
    raceEvents: [{ id: 'meia', name: 'Meia de Lisboa', date: '2026-11-29', status: 'agendada' }],
    profile: { id: 'u1' }, ...over,
  });

  beforeEach(() => window.localStorage.clear());

  it('parte 1 aceite, a 2 nunca pedida: devolve o candidato com a chave da mensagem e os factos', () => {
    const a = pendingPlanResumeAlert(base(), AGORA);
    expect(a.candidate).toMatchObject({ trigger: 'plan_resume', key: KEY });
    expect(a).toMatchObject({ applied: true, acceptedFrom: '2026-10-26', acceptedTo: '2026-11-01', nextFrom: '2026-11-02', nextTo: '2026-11-08', until: '2026-11-08', part: 2, of: 2, raceName: null });
  });

  it('sem nada aceite antes da quebra: applied false (a semana anterior vem na mesma, para o texto)', () => {
    const a = pendingPlanResumeAlert(base({ coachPlans: [], coachPlanItems: [] }), AGORA);
    expect(a).toMatchObject({ applied: false, acceptedFrom: '2026-10-26', acceptedTo: '2026-11-01' });
    expect(a.candidate.key).toBe(KEY);
  });

  it('a parte 3 em diante de uma cadeia antiga não se retoma', () => {
    const c3 = { from: '2026-11-09', to: '2026-11-15', part: 3, of: 5, until: '2026-11-29' };
    expect(pendingPlanResumeAlert(base({ coachMessages: [mensagem({ plan_continuation: c3 })] }), AGORA)).toBeNull();
  });

  it('a prova dá o nome se a semana que falta acaba no dia dela; sem prova nesse dia, null', () => {
    const perto = [{ id: 'meia', name: 'Meia de Lisboa', date: '2026-11-08', status: 'agendada' }];
    expect(pendingPlanResumeAlert(base({ raceEvents: perto }), AGORA).raceName).toBe('Meia de Lisboa');
    expect(pendingPlanResumeAlert(base({ raceEvents: [] }), AGORA).raceName).toBeNull();
  });

  it.each([
    ['sem mensagem com plan_continuation', { coachMessages: [mensagem({ plan_continuation: null })] }],
    ['uma proposta de treino pendente (a cadeia está viva)', { coachPlans: [plano, { id: 'p2', status: 'proposto' }], coachPlanItems: [...itens, { id: 'x', plan_id: 'p2', kind: 'corrida', planned_date: '2026-11-03' }] }],
    ['já há treinos aceites na semana prometida', { coachPlanItems: [...itens, { id: 'y', plan_id: 'p1', kind: 'corrida', planned_date: '2026-11-04' }] }],
    ['ele pediu entretanto outro plano', { coachMessages: [mensagem(), { id: '1793000000000', role: 'user', content: 'Faz-me um plano novo para a semana', created_at: '2026-10-25T21:00:00Z' }] }],
  ])('%s: nada', (_nome, over) => {
    expect(pendingPlanResumeAlert(base(over), AGORA)).toBeNull();
  });

  it('passaram menos de 2 h, ou mais de 3 dias do início da parte, ou o plano já acabou: nada', () => {
    expect(pendingPlanResumeAlert(base({ coachMessages: [mensagem({ created_at: '2026-11-02T13:00:00Z' })] }), AGORA)).toBeNull();
    expect(pendingPlanResumeAlert(base(), new Date('2026-11-06T10:00:00Z'))).toBeNull();
    expect(pendingPlanResumeAlert(base({ coachMessages: [mensagem({ plan_continuation: { ...CONT, until: '2026-11-01' } })] }), AGORA)).toBeNull();
  });

  it('B1: um plano criado depois da mensagem (qualquer estado), ou a cadeia recusada: nada', () => {
    const depois = { id: 'novo', status: 'recusado', created_at: '2026-10-26T10:00:00Z' };
    expect(pendingPlanResumeAlert(base({ coachPlans: [plano, depois] }), AGORA)).toBeNull();
    // O plano que a própria mensagem propôs (criado no mesmo turno), recusado.
    const propria = { id: 'parte1', status: 'recusado', created_at: '2026-10-25T20:42:00Z' };
    expect(pendingPlanResumeAlert(base({ coachPlans: [plano, propria] }), AGORA)).toBeNull();
    // Aceite, o plano da própria mensagem não impede a retoma.
    expect(pendingPlanResumeAlert(base({ coachPlans: [plano, { ...propria, status: 'aceite' }] }), AGORA)).not.toBeNull();
  });

  it('B2: um dia de descanso ou um treino cancelado na semana prometida não contam como calendário', () => {
    const extra = [
      { id: 'd', plan_id: 'p1', kind: 'descanso', planned_date: '2026-11-03', status: 'pendente' },
      { id: 'c', plan_id: 'p1', kind: 'corrida', planned_date: '2026-11-04', status: 'cancelado' },
    ];
    expect(pendingPlanResumeAlert(base({ coachPlanItems: [...itens, ...extra] }), AGORA)).not.toBeNull();
  });

  it('os chips da própria retoma não contam como pedido de plano; uma prova já concluída não dá o nome', () => {
    const chip = (content) => ({ id: '1793000000001', role: 'user', content, created_at: '2026-10-25T21:00:00Z' });
    expect(pendingPlanResumeAlert(base({ coachMessages: [mensagem(), chip('Manda a próxima semana')] }), AGORA)).not.toBeNull();
    expect(pendingPlanResumeAlert(base({ coachMessages: [mensagem(), chip('Agora não')] }), AGORA)).not.toBeNull();
    const concluida = [{ id: 'meia', name: 'Meia de Lisboa', date: '2026-11-29', status: 'concluida' }];
    expect(pendingPlanResumeAlert(base({ raceEvents: concluida }), AGORA).raceName).toBeNull();
  });

  it('já falámos neste dispositivo, ou o aviso foi dispensado: nada', () => {
    const a = pendingPlanResumeAlert(base(), AGORA);
    markProactiveSent('u1', a.candidate);
    expect(pendingPlanResumeAlert(base(), AGORA)).toBeNull();
    window.localStorage.clear();
    dismissProactiveAlert('u1', a.candidate);
    expect(pendingPlanResumeAlert(base(), AGORA)).toBeNull();
    window.localStorage.clear();
    expect(pendingPlanResumeAlert(base({ impressionDismissed: new Set([`alert:${KEY}`]) }), AGORA)).toBeNull();
  });
});
