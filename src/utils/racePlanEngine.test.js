import { describe, it, expect } from 'vitest';
import {
  getRecommendedPrepWeeks,
  getRecoveryDaysAfterRace,
  getTaperWeeks,
  calculateEquivalentFlatKm,
  calculateRaceTrainingPlan,
  formatDatePTShort,
  formatDateDayMonth,
  longoRecenteKm,
} from './racePlanEngine';
import { computeRaceEve } from '@formulas/raceEve.ts';

describe('racePlanEngine — Duração recomendada & conversões', () => {
  it('retorna as semanas mínimas corretas por distância e nível', () => {
    expect(getRecommendedPrepWeeks(5, 'iniciante')).toBe(6);
    expect(getRecommendedPrepWeeks(10, 'iniciante')).toBe(10);
    expect(getRecommendedPrepWeeks(21.1, 'iniciante')).toBe(16);
    expect(getRecommendedPrepWeeks(42.2, 'iniciante')).toBe(24);

    expect(getRecommendedPrepWeeks(10, 'avancado')).toBe(4);
    expect(getRecommendedPrepWeeks(42.2, 'avancado')).toBe(12);
  });

  it('calcula os dias de recuperação pós-prova de acordo com Bloco 2.3 #2, por inteiro sensível ao nível (Fase C)', () => {
    // Fase C passou a usar a tabela completa da doutrina (4 níveis, limite
    // superior de cada gama) em vez de só distinguir "avançado" do resto —
    // iniciante numa meia/maratona precisa de bem mais dias do que médio,
    // por exemplo, e a simplificação anterior tratava os dois na mesma.
    expect(getRecoveryDaysAfterRace(10, 'iniciante')).toBe(7);
    expect(getRecoveryDaysAfterRace(21.1, 'iniciante')).toBe(21);
    expect(getRecoveryDaysAfterRace(42.2, 'iniciante')).toBe(35);
    expect(getRecoveryDaysAfterRace(42.2, 'medio')).toBe(21);
    // Avançado + Maratona: conflito na doutrina (10-14 dias Pfitzinger/
    // Canova vs. 26 dias Daniels/Galloway) — decisão do utilizador: 26,
    // o mais conservador.
    expect(getRecoveryDaysAfterRace(42.2, 'avancado')).toBe(26);
  });

  it('calcula o taper de acordo com a prioridade A/B/C, por inteiro sensível ao nível (Fase C)', () => {
    // A-race: taper longo, e agora sensível ao nível — Fase C passou a usar
    // a tabela completa da doutrina (Bloco 2.3 #1) em vez de um valor flat
    // por distância. Iniciante numa maratona: 10-14 dias (limite superior
    // 14 → 2 semanas), mais curto que básico/médio/avançado (14-21 dias →
    // 3 semanas) — antes disto a app dava sempre 3 semanas a toda a gente.
    expect(getTaperWeeks(10, 'a', 'iniciante')).toBe(1);
    expect(getTaperWeeks(21.1, 'a', 'iniciante')).toBe(2);
    expect(getTaperWeeks(42.2, 'a', 'iniciante')).toBe(2);
    expect(getTaperWeeks(42.2, 'a', 'basico')).toBe(3);
    expect(getTaperWeeks(42.2, 'a', 'avancado')).toBe(3);

    // B-race / C-race: taper curto (1 semana), independente do nível
    expect(getTaperWeeks(42.2, 'b', 'iniciante')).toBe(1);
    expect(getTaperWeeks(42.2, 'c', 'iniciante')).toBe(1);
  });

  it('calcula distância equivalente em trail (fator 100m D+ = 1km plano)', () => {
    expect(calculateEquivalentFlatKm(20, 1000, 'trail')).toBe(30);
    expect(calculateEquivalentFlatKm(10, null, 'trail')).toBe(10);
    expect(calculateEquivalentFlatKm(10, 500, 'estrada')).toBe(10); // estrada ignora D+
  });
});

describe('racePlanEngine — calculateRaceTrainingPlan', () => {
  const sampleRace = {
    id: 'race-10k',
    name: 'Corrida do Tejo',
    date: '2026-10-15',
    distance_km: 10,
    race_type: 'estrada',
    race_priority: 'a',
    experience_level: 'medio',
    target_time: '50:00',
    target_pace_seconds_per_km: 300,
  };

  it('calcula corretamente o macrociclo, datas e contadores antes do início', () => {
    // 6 semanas antes de 2026-10-15 é ~2026-09-03
    const today = '2026-08-01';
    const plan = calculateRaceTrainingPlan({
      race: sampleRace,
      profile: { experience_level: 'medio' },
      runs: [],
      todayISO: today,
    });

    expect(plan.totalWeeks).toBe(6);
    expect(plan.daysToRace).toBe(75);
    expect(plan.daysToStart).toBeGreaterThan(0);
    expect(plan.trainingStatus).toBe('not_started');
    expect(plan.progressPercentage).toBe(0);
    expect(plan.phases).toHaveLength(5);
  });

  it('calcula corretamente o progresso e a fase ativa quando em treino', () => {
    // Prova a 10 de Outubro de 2026 (total 6 semanas de plano = início 29 de Agosto)
    // Hoje = 15 de Setembro de 2026 (~semana 3)
    const today = '2026-09-15';
    const plan = calculateRaceTrainingPlan({
      race: { ...sampleRace, date: '2026-10-10' },
      profile: { experience_level: 'medio' },
      runs: [
        { date: '2026-09-01', distance_km: 8, duration_seconds: 2400, training_type: 'continuo', effort_rpe: 3 },
        { date: '2026-09-05', distance_km: 10, duration_seconds: 3000, training_type: 'longo' },
        { date: '2026-09-10', distance_km: 6, duration_seconds: 1800, training_type: 'recuperacao' },
      ],
      todayISO: today,
    });

    expect(plan.trainingStatus).toBe('in_progress');
    expect(plan.currentWeek).toBeGreaterThanOrEqual(1);
    expect(plan.progressPercentage).toBeGreaterThan(0);
    expect(plan.currentPhase).toBeDefined();
    expect(plan.phases.some(p => p.state === 'active')).toBe(true);
  });

  it('avalia o desempenho da Carol proporcionalmente ao cumprimento do volume alvo e disciplina', () => {
    // Prova a 15 de Dezembro de 2026 (8 semanas à frente de hoje = 20 de Outubro)
    // 6 semanas de plano = início a 3 de Novembro
    // Fase Base (2 semanas): 3 de Novembro a 16 de Novembro (alvo: 35 km/sem * 2 = 70 km)
    // Atleta com 65 km realizados e 80% em Z1/Z2
    const today = '2026-11-20';
    // Vocabulário REAL de training_type (continuo/longo/recuperacao/
    // intervalos/fartlek/trail). Até 2026-08-26 esta fixture usava 'facil' e
    // 'regenerativo', valores que nunca existiram na base de dados — o teste
    // passava porque exercitava o mesmo vocabulário fantasma que o bug de
    // classificação Z1/Z2 procurava (specs/formulas-checklist.md Fase F).
    // 4 de 5 corridas em Z1/Z2 = 80%, como o comentário acima já dizia.
    const runs = [
      { date: '2026-11-04', distance_km: 10, duration_seconds: 3000, training_type: 'recuperacao' },
      { date: '2026-11-06', distance_km: 15, duration_seconds: 4500, training_type: 'longo' },
      { date: '2026-11-09', distance_km: 10, duration_seconds: 3000, training_type: 'continuo', effort_rpe: 3 },
      { date: '2026-11-11', distance_km: 10, duration_seconds: 3000, training_type: 'intervalos', effort_rpe: 8 },
      { date: '2026-11-14', distance_km: 20, duration_seconds: 6000, training_type: 'longo' },
    ];

    const plan = calculateRaceTrainingPlan({
      race: { ...sampleRace, date: '2026-12-15' },
      profile: { experience_level: 'medio' },
      runs,
      todayISO: today,
    });

    const basePhase = plan.phases.find(p => p.id === 'base');
    expect(basePhase.evaluation).toBeDefined();
    expect(basePhase.evaluation.metrics.runsCount).toBe(5);
    expect(basePhase.evaluation.metrics.totalKm).toBe(65);
    expect(basePhase.evaluation.score).toBeGreaterThanOrEqual(85);
    expect(basePhase.evaluation.stars).toBeGreaterThanOrEqual(4);
    // A base já acabou: fala no passado (segunda revisão pré-deploy de 2026-09-25).
    expect(basePhase.evaluation.summary).toContain('A base foi bem feita: 5 corridas, 65 de 70 km');
  });

  it('penaliza o score da fase quando o volume está muito abaixo do alvo e a prova tem tempo insuficiente', () => {
    // Prova a 2 semanas da data atual com volume insuficiente
    const today = '2026-09-20';
    const runs = [
      { date: '2026-09-02', distance_km: 5, duration_seconds: 1500, training_type: 'continuo', effort_rpe: 3 },
    ];

    const plan = calculateRaceTrainingPlan({
      race: { ...sampleRace, date: '2026-10-05' },
      profile: { experience_level: 'medio' },
      runs,
      todayISO: today,
    });

    const basePhase = plan.phases.find(p => p.id === 'base');
    expect(basePhase.evaluation.score).toBeLessThan(70);
    expect(basePhase.evaluation.gradeLabel).toMatch(/Abaixo do Alvo|Ajuste Recomendado/);
    expect(basePhase.evaluation.summary).toContain('A base ficou com pouco volume: 5 de 70 km');
  });

  it('BUG CORRIGIDO (2026-08-29) — prova registada a poucos dias da corrida não fabrica fases "concluídas" nem esconde o alerta de tempo insuficiente', () => {
    // Caso real relatado: 10 km, medio, corrida a 17 dias, prova criada no
    // próprio dia (created_at = hoje). Antes da correção: planStartDate era
    // sempre contado para trás a partir da prova (raceDate − totalWeeks×7),
    // ignorando quando a prova foi de facto registada — as fases Base e
    // Construção caíam inteiramente no passado face a "hoje" e ficavam
    // "completed" com 0 corridas (nota fixa de 40, "Sem Registos"), e a
    // viabilidade era avaliada contra totalWeeks (6) em vez das ~2 semanas
    // reais disponíveis, escondendo 'tempo_insuficiente'.
    const race = {
      id: 'race-comprimida',
      name: 'Corrida do Tejo',
      date: '2026-09-13',
      distance_km: '10',
      race_type: 'estrada',
      elevation_gain_m: null,
      experience_level: 'medio',
      race_priority: 'a',
      created_at: '2026-08-27 11:14:16.834118+00',
    };
    const plan = calculateRaceTrainingPlan({
      race,
      profile: {},
      runs: [],
      todayISO: '2026-08-27',
    });

    expect(plan.totalWeeks).toBe(6);
    expect(plan.isCompressed).toBe(true);
    expect(plan.effectiveStartDate).toBe('2026-08-27');
    expect(plan.effectiveWeeksAvailable).toBe(2);

    // A preparação "ideal" continua a apontar para 2026-08-02 (referência
    // teórica), mas onde estamos agora é medido a partir do início efetivo.
    expect(plan.planStartDate).toBe('2026-08-02');
    expect(plan.trainingStatus).toBe('in_progress');
    expect(plan.progressPercentage).toBe(0);

    // Nenhuma fase antes do início efetivo pode fingir ter sido cumprida.
    const base = plan.phases.find(p => p.id === 'base');
    const build = plan.phases.find(p => p.id === 'build');
    expect(base.state).toBe('skipped');
    expect(build.state).toBe('skipped');
    expect(base.evaluation.score).toBeNull();
    expect(base.evaluation.gradeLabel).toBe('Não Realizada');

    // O alerta que a preparação recomendada (6 semanas) não cabe no tempo
    // real disponível (2 semanas) volta a aparecer.
    expect(plan.viability.flags).toContain('tempo_insuficiente');
    expect(plan.readinessLevel).toBe('red');
  });

  it('BUG CORRIGIDO (2026-08-30) — sem uma corrida registada na fase ativa, a Carol não presume um histórico/rácio 80-20 que não existe', () => {
    // Mesmo caso comprimido do teste anterior, mas sem corridas nenhumas
    // registadas: o texto genérico ("Continua a proteger o rácio 80/20...")
    // presumia treino já feito mesmo com plan.currentPhase.evaluation a
    // mostrar "Sem Registos" — contradição relatada pelo utilizador.
    const race = {
      id: 'race-comprimida-sem-runs',
      name: 'Corrida do Tejo',
      date: '2026-09-13',
      distance_km: '10',
      race_type: 'estrada',
      elevation_gain_m: null,
      experience_level: 'medio',
      race_priority: 'a',
      created_at: '2026-08-30 10:14:44.086064+00',
    };
    const plan = calculateRaceTrainingPlan({ race, profile: {}, runs: [], todayISO: '2026-08-30' });

    expect(plan.currentPhase.evaluation.metrics.runsCount).toBe(0);
    expect(plan.carolAnalysis.overviewText).not.toMatch(/oito em cada dez treinos/);
    expect(plan.carolAnalysis.overviewText).toMatch(/ainda não tenho nenhuma corrida tua registada/);
    expect(plan.carolAnalysis.overviewText).toMatch(/o ciclo ficou comprimido/);
    // O artigo pela fase (revisão pré-deploy de 2026-09-25): "no Polimento".
    expect(plan.carolAnalysis.overviewText).toMatch(/^Estás no Polimento \(taper\), semana /);

    // Com corridas na fase ativa, mantém o texto original (com dado real a citar).
    const withRuns = calculateRaceTrainingPlan({
      race,
      profile: {},
      runs: [{ date: '2026-08-30', distance_km: 5, duration_seconds: 1500, training_type: 'continuo', effort_rpe: 5 }],
      todayISO: '2026-08-30',
    });
    // No polimento a carga desce: o parecer já não diz que sobe.
    // O parecer do polimento não repete o cartão da fase (quarta revisão).
    // Os dias de polimento desta prova (prioridade A), não uma frase genérica.
    expect(withRuns.carolAnalysis.overviewText).toMatch(/É a tua prova principal: (estás nos últimos|o polimento a sério são os últimos) \d+ dias/);
    expect(withRuns.carolAnalysis.overviewText).not.toMatch(/pernas frescas/);
    expect(withRuns.carolAnalysis.overviewText).not.toMatch(/a carga sobe/);
  });

  it('lida graciosamente com provas no passado (concluídas)', () => {
    const today = '2026-11-01';
    const plan = calculateRaceTrainingPlan({
      race: sampleRace, // 2026-10-15
      profile: { experience_level: 'medio' },
      runs: [],
      todayISO: today,
    });

    expect(plan.trainingStatus).toBe('completed');
    expect(plan.daysToRace).toBeLessThan(0);
    expect(plan.progressPercentage).toBe(100);
    expect(plan.carolAnalysis.overviewText).toContain('A prova já foi');
  });
});

describe('racePlanEngine — frases que olham para o contexto (revisão de 2026-09-26)', () => {
  const race = {
    id: 'race-10k',
    name: 'Corrida do Tejo',
    date: '2026-10-15',
    distance_km: 10,
    race_type: 'estrada',
    race_priority: 'a',
    experience_level: 'medio',
  };
  const plano = (overrides = {}, extra = {}) => calculateRaceTrainingPlan({
    race: { ...race, ...overrides },
    profile: { experience_level: 'medio' },
    runs: [],
    ...extra,
  });

  it('prova há 3 dias sem corrida ligada: sem nota, «Por registar», e pede o registo', () => {
    const plan = plano({}, { todayISO: '2026-10-18' });
    const fase = plan.phases.find((p) => p.id === 'race_recovery');
    expect(fase.evaluation.score).toBeNull();
    expect(fase.evaluation.stars).toBe(0);
    expect(fase.evaluation.gradeLabel).toBe('Por registar');
    // É o que faz o cartão da agenda mostrar "Por registar" sem nota.
    expect(fase.evaluation.awaitingRecord).toBe(true);
    expect(fase.evaluation.metrics.runsCount).toBe(0);
    expect(fase.evaluation.summary).toBe('A prova já passou e não a tenho registada. Regista-a, ou diz-me o que aconteceu.');
    expect(plan.currentPhase.evaluation.summary).not.toMatch(/95|Concluída/);
  });

  it('prova há 3 dias com a corrida ligada (race_id): mantém a avaliação', () => {
    const plan = plano({}, {
      todayISO: '2026-10-18',
      runs: [{ date: '2026-10-15', distance_km: 10, duration_seconds: 2950, kind: 'competicao', race_id: 'race-10k' }],
    });
    const fase = plan.phases.find((p) => p.id === 'race_recovery');
    expect(fase.evaluation.score).toBe(95);
    expect(fase.evaluation.gradeLabel).toBe('Concluída');
    expect(fase.evaluation.awaitingRecord).toBe(false);
    expect(fase.evaluation.metrics.runsCount).toBe(1);
    expect(fase.evaluation.summary).toMatch(/^A prova já foi/);
  });

  it('prova fechada com «Marcar como concluída», sem corrida: sem nota, e sem voltar a pedir o que já disse', () => {
    const plan = plano({ status: 'concluida' }, { todayISO: '2026-10-18' });
    const fase = plan.phases.find((p) => p.id === 'race_recovery');
    expect(fase.evaluation.score).toBeNull();
    expect(fase.evaluation.stars).toBe(0);
    expect(fase.evaluation.gradeLabel).toBe('Concluída');
    expect(fase.evaluation.awaitingRecord).toBe(false);
    expect(fase.evaluation.metrics.runsCount).toBe(0);
    expect(fase.evaluation.summary).toBe('Ficou concluída sem a corrida registada, por isso fica sem nota. Se ainda a quiseres registar, vais a tempo.');
    expect(fase.evaluation.summary).not.toMatch(/diz-me o que aconteceu/);
  });

  it('prova amanhã: só um trote curto, sem «uma ou duas corridas curtas»', () => {
    const text = plano({}, { todayISO: '2026-10-14' }).carolAnalysis.overviewText;
    expect(text).toBe('A prova é amanhã. Hoje, no máximo 15 a 20 minutos muito fáceis.');
    // Também numa prova C: a véspera é a véspera.
    expect(plano({ race_priority: 'c' }, { todayISO: '2026-10-14' }).carolAnalysis.overviewText)
      .toBe('A prova é amanhã. Hoje, no máximo 15 a 20 minutos muito fáceis.');
  });

  it('prova B ou C na semana: prova de preparação, sem semana de polimento', () => {
    for (const prioridade of ['b', 'c']) {
      const text = plano({ race_priority: prioridade }, { todayISO: '2026-10-11' }).carolAnalysis.overviewText;
      expect(text).toBe('Faltam 4 dias. É uma prova de preparação: corre-a como treino de qualidade; o resto da semana é o do plano.');
      expect(text).not.toMatch(/já não se ganha forma|hidratos/);
    }
  });

  it('prova A na semana: hidratos só acima de 90 minutos previstos', () => {
    const semana = (overrides) => plano(overrides, { todayISO: '2026-10-11' }).carolAnalysis.overviewText;
    // 5 km, sem objetivo nem corridas: curta demais para carga de hidratos.
    const cinco = semana({ distance_km: 5 });
    expect(cinco).toBe('Faltam 4 dias: esta semana já não se ganha forma, só se perde se exagerares. Uma ou duas corridas curtas com umas acelerações; o resto é descansar.');
    // 10 km com objetivo de 50 minutos.
    expect(semana({ target_time_seconds: 3000 })).not.toMatch(/hidratos/);
    // Maratona com objetivo de 3:30:00.
    expect(semana({ distance_km: 42.195, target_time_seconds: 12600 })).toMatch(/o resto é descansar e comer hidratos com regularidade\.$/);
    // Meia com objetivo de 1:25:00: abaixo dos 90 minutos, sem carga.
    expect(semana({ distance_km: 21.0975, target_time_seconds: 5100 })).not.toMatch(/hidratos/);
    // Meia sem objetivo: a régua da véspera cai na distância.
    expect(semana({ distance_km: 21.0975 })).toMatch(/comer hidratos/);
  });

  it('prova A na semana: os hidratos dizem o mesmo que o cartão da véspera no Início', () => {
    // As entradas do CarolCard (buildEve): o objetivo em segundos, senão a
    // distância — nunca a previsão do treino. Uma meia sem objetivo com uma
    // previsão de 1:25 e um 10 km lento sem objetivo decidiam ao contrário
    // do cartão.
    const rapido = [{ date: '2026-10-01', distance_km: 21.1, duration_seconds: 5100, training_type: 'continuo', effort_rpe: 7 }];
    const lento = [{ date: '2026-10-01', distance_km: 10, duration_seconds: 5700, training_type: 'continuo', effort_rpe: 4 }];
    const casos = [
      { race: { distance_km: 21.0975 }, runs: rapido },
      { race: { distance_km: 10 }, runs: lento },
      { race: { distance_km: 10, target_time_seconds: 6000 }, runs: [] },
      { race: { distance_km: 42.195, target_time: '3:30:00' }, runs: [] },
      { race: { distance_km: 5 }, runs: lento },
    ];
    for (const { race: overrides, runs } of casos) {
      const text = plano(overrides, { todayISO: '2026-10-11', runs }).carolAnalysis.overviewText;
      const { longRace } = computeRaceEve({
        plannedFinishSeconds: Number(overrides.target_time_seconds) > 0 ? Number(overrides.target_time_seconds) : null,
        distanceKm: overrides.distance_km,
      });
      expect(/comer hidratos/.test(text)).toBe(longRace);
    }
  });

  describe('antes do ciclo começar', () => {
    const hoje = '2026-08-01';
    const planoAceite = { id: 'p1', status: 'aceite', period_start: '2026-07-27', period_end: '2026-08-09' };
    const intervalos = { id: 'i1', plan_id: 'p1', kind: 'corrida', training_type: 'intervalos', planned_date: '2026-08-02', status: 'pendente' };

    it('com um plano de treino aceite em vigor: segue o plano, sem o conselho genérico', () => {
      const text = plano({}, { todayISO: hoje, coachPlans: [planoAceite], coachPlanItems: [intervalos] }).carolAnalysis.overviewText;
      expect(text).toMatch(/^Faltam \d+ dias para começarmos o ciclo de 6 semanas\. Até lá, segue o plano que acordámos\.$/);
      expect(text).not.toMatch(/Z1\/Z2|a conversar|ginásio/);
    });

    it('sem plano aceite, com um plano só proposto, já acabado ou só de refeições: o conselho genérico', () => {
      const casos = [
        { coachPlans: [], coachPlanItems: [] },
        { coachPlans: [{ ...planoAceite, status: 'proposto' }], coachPlanItems: [intervalos] },
        { coachPlans: [{ ...planoAceite, period_start: '2026-07-13', period_end: '2026-07-26' }], coachPlanItems: [intervalos] },
        { coachPlans: [planoAceite], coachPlanItems: [{ id: 'i2', plan_id: 'p1', kind: 'descanso', planned_date: '2026-08-02', meal_suggestion: 'Arroz' }] },
      ];
      for (const extra of casos) {
        const text = plano({}, { todayISO: hoje, ...extra }).carolAnalysis.overviewText;
        expect(text).toMatch(/Até lá, corrida fácil, a conversar, com regularidade e força no ginásio/);
      }
    });
  });
});

/* Revisão de 2026-09-26: a orientação da fase (phaseGuidance) recebe do
   motor o nível DECLARADO, as semanas de base feitas, o plano aceite da
   prova e a semana mais leve. Sem isto, três das quatro correções dela
   nunca chegavam ao ecrã. */
describe('calculateRaceTrainingPlan — o que a orientação da fase recebe', () => {
  const dia = (n) => new Date(Date.UTC(2026, 8, 26) + n * 86400000).toISOString().slice(0, 10);
  const HOJE = dia(0);
  const corridas = Array.from({ length: 6 }, (_, i) => ({ id: `c${i}`, date: dia(-i * 3), distance_km: 8, duration_seconds: 2700, kind: 'treino' }));
  const parecer = (race, extra = {}) => calculateRaceTrainingPlan({
    race: { id: 'r1', name: 'Prova', race_type: 'estrada', race_priority: 'a', created_at: '2026-01-01T00:00:00Z', ...race },
    profile: {}, runs: corridas, todayISO: HOJE, ...extra,
  });

  it('sem nível declarado, não diz "no teu nível" nem dá os limites do iniciante como se fossem dele', () => {
    const plano = parecer({ date: dia(40), distance_km: 10, experience_level: null });
    const texto = plano.carolAnalysis.overviewText;
    expect(texto).toMatch(/^Estás /);
    expect(texto).toMatch(/Diz-me há quanto tempo corres e afino isto\./);
    expect(texto).not.toMatch(/teu nível|2 a 3 km por semana/);
    // Com o nível declarado, a pergunta não aparece.
    const declarado = parecer({ date: dia(40), distance_km: 10, experience_level: 'iniciante' }).carolAnalysis.overviewText;
    expect(declarado).not.toMatch(/Diz-me há quanto tempo corres/);
  });

  it('um ultra de iniciante com o plano dela aceite: aviso, não recusa', () => {
    const race = { date: dia(60), distance_km: 60, experience_level: 'iniciante' };
    const recusa = parecer(race).carolAnalysis.overviewText;
    expect(recusa).toMatch(/Um ultra é desaconselhado no teu nível/);
    const comPlano = parecer(race, {
      coachPlans: [{ id: 'p1', status: 'aceite', race_id: 'r1', period_start: dia(-10), period_end: dia(60) }],
      coachPlanItems: [{ plan_id: 'p1', kind: 'corrida', planned_date: dia(1), status: 'pendente' }],
    }).carolAnalysis.overviewText;
    expect(comPlano).toMatch(/Continuo a achar que um ultra é cedo para ti/);
    expect(comPlano).not.toMatch(/não o preparo contigo/);
  });

  it('básico já na construção, com seis semanas de base feitas: entram os intervalos no fim da fase', () => {
    // Procura-se a data da prova que põe hoje na construção, e confirma-se
    // pelo próprio plano que a base teve seis ou mais semanas.
    let texto = null;
    for (let d = 20; d <= 200 && !texto; d++) {
      const plano = parecer({ date: dia(d), distance_km: 42.195, experience_level: 'basico' });
      const base = plano.phases.find((p) => p.id === 'base');
      if (plano.currentPhase?.id === 'build' && base && base.weeksCount >= 6 && plano.effectiveStartDate <= base.startDate) {
        texto = plano.carolAnalysis.overviewText;
      }
    }
    expect(texto).toMatch(/Com a base que fizeste, entram as subidas, o fartlek e o limiar, e no fim da fase os intervalos\./);
  });
});

// Revisão 2 da 19.ª, médio 7: uma prova não é um longo de treino.
describe('longoRecenteKm', () => {
  it('não conta provas (ligadas a uma prova ou de competição) nem caminhadas', () => {
    const runs = [
      { date: '2026-12-01', distance_km: 42.2, race_id: 'r1' },
      { date: '2026-12-05', distance_km: 21.1, kind: 'competicao' },
      { date: '2026-12-08', distance_km: 25, training_type: 'caminhada' },
      { date: '2026-12-10', distance_km: 16 },
    ];
    expect(longoRecenteKm(runs, '2026-12-22')).toBe(16);
  });
});
