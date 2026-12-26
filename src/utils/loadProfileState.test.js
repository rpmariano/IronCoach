import { describe, it, expect } from 'vitest';
import {
  conflictNumbersText,
  conflictOptionTexts,
  filterLoadInsights,
  loadProfileUpdate,
  loadStateFor,
  profileLimitText,
  revertNoteText,
} from './loadProfileState';

/* Perfil de carga por prova (2026-11-09). A Patty recebeu no mesmo dia «estás a esforçar-te
   demasiado» (ACWR 1,31) e «fazes poucos km para a meia» (19 km/semana contra 35). Os dados são os
   dela a 9 nov (src/test/pattyLoad.js). */
import { TODAY, PATTY_RUNS, PATTY_PLAN_ITEMS, PATTY_PLANS, TRAIL, MEIA } from '../test/pattyLoad';

// Mais 8 km hoje: os 7 dias passam o limite do Prudente (28,4).
const R_EXTRA = { date: TODAY, distance_km: 8, training_type: 'continuo', kind: 'treino', effort_rpe: 5, duration_seconds: 2720 };

const stateWith = (races, today = TODAY) => loadStateFor({ raceEvents: races, runs: PATTY_RUNS, coachPlans: PATTY_PLANS, coachPlanItems: PATTY_PLAN_ITEMS, profile: null, todayISO: today });

const ACWR = { id: 'acwr_caution', severity: 'warning' };
const VOLUME = { id: 'race_volume', severity: 'warning', raceId: 'meia' };
const OTHER = { id: 'bf_low', severity: 'critical' };

describe('loadStateFor — a Patty a 9 nov', () => {
  it('conflito: um só estado, com os números do cartão', () => {
    const s = stateWith([TRAIL, MEIA]);
    expect(s.state).toBe('conflito');
    expect(s.race).toEqual({ id: 'meia', name: 'Meia dos Descobrimentos', date: '2026-11-29' });
    expect([s.acuteKm, s.ratio, s.currentWeeklyKm, s.recommendedWeeklyKm]).toEqual([23.1, 1.31, 19.1, 35]);
    expect(s.limits).toEqual({ prudente: 28.4, mais_volume: 30.8 });
    expect(conflictNumbersText(s)).toBe('Últimos 7 dias: 23,1 km (1,31× o habitual) · corres 19,1 km/semana; a prova pede 35.');
    expect(conflictOptionTexts(s)).toEqual({
      prudente: 'A semana fica até 28,4 km; a prova é para completar.',
      mais_volume: 'Até 30,8 km, mais perto do que a prova pede, com mais risco. Volta sozinho a Prudente se aparecer dor, corridas fáceis muito duras duas vezes seguidas ou recuperação muito baixa.',
    });
  });

  it('só os itens dos planos aceites contam', () => {
    const proposto = loadStateFor({ raceEvents: [MEIA], runs: PATTY_RUNS, coachPlans: [{ id: 'p2', status: 'proposto' }], coachPlanItems: PATTY_PLAN_ITEMS, todayISO: TODAY });
    expect(proposto.projectedWeeklyKm).not.toBe(stateWith([MEIA]).projectedWeeklyKm);
  });

  it('um plano que não chega à prova: as semanas por planear não dão «abaixo» — nem conflito, nem aviso de volume', () => {
    const curto = [{ id: 'p2', status: 'aceite', period_end: '2026-11-15' }];
    const items = PATTY_PLAN_ITEMS.filter((i) => i.planned_date <= '2026-11-15');
    const s = loadStateFor({ raceEvents: [TRAIL, MEIA], runs: PATTY_RUNS, coachPlans: curto, coachPlanItems: items, todayISO: TODAY });
    expect(s.volumeBelow).toBe(false);
    expect(s.state).not.toBe('conflito');
    expect(s.state).toBe('carga');
    // Bug #123: a carga é um assunto da Carol (utils/loadTopic.js) — o aviso de ACWR funde-se nele.
    expect(filterLoadInsights([ACWR, VOLUME], s).map((i) => i.id)).toEqual([]);
  });

  it('sem a migration (as provas chegam sem load_profile): tudo Prudente, por escolher', () => {
    const s = stateWith([{ ...MEIA }]);
    expect([s.profile, s.chosen, s.safeLimitKm]).toEqual(['prudente', false, 28.4]);
  });

  it('perfil escolhido: sem conflito, só o limite dele', () => {
    const mais = stateWith([TRAIL, { ...MEIA, load_profile: 'mais_volume', load_profile_at: '2026-11-09T12:00:00Z' }]);
    expect([mais.state, mais.profile, mais.safeLimitKm, mais.loadAlert]).toEqual(['perfil', 'mais_volume', 30.8, false]);
    expect(profileLimitText(mais)).toBe('Mais volume · até 30,8 km nestes 7 dias (corridos: 23,1).');
    const prud = stateWith([{ ...MEIA, load_profile: 'prudente', load_profile_at: '2026-11-09T12:00:00Z' }]);
    // 510e6310: com o perfil escolhido (também Prudente), a carga só avisa acima do limite dele.
    expect([prud.state, prud.loadAlert]).toEqual(['perfil', false]);
    const prudAcima = loadStateFor({ raceEvents: [{ ...MEIA, load_profile_at: '2026-11-09T12:00:00Z' }], runs: [...PATTY_RUNS, R_EXTRA], coachPlans: PATTY_PLANS, coachPlanItems: PATTY_PLAN_ITEMS, todayISO: TODAY });
    expect([prudAcima.state, prudAcima.loadAlert]).toEqual(['perfil', true]);
    expect(profileLimitText(prud)).toBe('Prudente · até 28,4 km nestes 7 dias (corridos: 23,1).');
  });

  it('voltou sozinho a Prudente: a nota com a razão nos 7 dias a seguir, depois não', () => {
    const race = { ...MEIA, load_profile: 'prudente', load_profile_at: '2026-11-05T10:00:00Z', load_profile_reverted_at: '2026-11-08T07:00:00Z', load_profile_revert_reason: 'dor' };
    const s = stateWith([race]);
    expect(s.state).toBe('perfil');
    expect(revertNoteText(s, TODAY)).toBe('Voltou sozinho a Prudente em 8 nov (uma dor registada), por segurança. Podes voltar a escolher Mais volume quando o sinal passar.');
    expect(revertNoteText(s, '2026-11-15')).toMatch(/^Voltou sozinho/);
    expect(revertNoteText(s, '2026-11-16')).toBeNull();
    expect(revertNoteText(stateWith([{ ...race, load_profile_revert_reason: null }]), TODAY)).toBe('Voltou sozinho a Prudente em 8 nov, por segurança. Podes voltar a escolher Mais volume quando o sinal passar.');
    // Escolheu Mais volume outra vez: a nota sai.
    expect(revertNoteText({ ...s, profile: 'mais_volume' }, TODAY)).toBeNull();
  });
});

describe('filterLoadInsights — a carga e o volume nunca juntos', () => {
  const all = [ACWR, VOLUME, OTHER];
  it('conflito: nem um nem outro (o cartão diz tudo)', () => {
    expect(filterLoadInsights(all, stateWith([TRAIL, MEIA])).map((i) => i.id)).toEqual(['bf_low']);
  });
  it('perfil escolhido abaixo do limite: nenhum; Prudente acima do limite: só a carga', () => {
    const mais = stateWith([{ ...MEIA, load_profile: 'mais_volume', load_profile_at: '2026-11-09T12:00:00Z' }]);
    expect(filterLoadInsights(all, mais).map((i) => i.id)).toEqual(['bf_low']);
    const prud = stateWith([{ ...MEIA, load_profile_at: '2026-11-09T12:00:00Z' }]);
    expect(filterLoadInsights(all, prud).map((i) => i.id)).toEqual(['bf_low']);
    const acima = loadStateFor({ raceEvents: [{ ...MEIA, load_profile_at: '2026-11-09T12:00:00Z' }], runs: [...PATTY_RUNS, R_EXTRA], coachPlans: PATTY_PLANS, coachPlanItems: PATTY_PLAN_ITEMS, todayISO: TODAY });
    // Bug #123: acima do limite, a carga é o assunto da Carol — o ACWR não aparece solto.
    expect(filterLoadInsights(all, acima).map((i) => i.id)).toEqual(['bf_low']);
  });
  it('a 13 nov, sem carga a mais: o volume é o assunto da Carol — nenhum aviso solto (#123)', () => {
    const s = stateWith([TRAIL, MEIA], '2026-11-13');
    expect(s.state).toBe('volume');
    expect(filterLoadInsights(all, s).map((i) => i.id)).toEqual(['bf_low']);
  });
  it('bug #123: nas duas semanas antes da prova (taper), o «volume insuficiente» não aparece', () => {
    const s = stateWith([TRAIL, MEIA], '2026-11-17');
    expect(s.taper).toBe(true);
    expect(filterLoadInsights(all, s).map((i) => i.id).includes('race_volume')).toBe(false);
    expect(filterLoadInsights([VOLUME, OTHER], { ...s, state: 'ok', loadAlert: false }).map((i) => i.id)).toEqual(['bf_low']);
  });
  it('sem prova que mande, nada muda; o volume de outra prova também não', () => {
    expect(filterLoadInsights(all, stateWith([]))).toEqual(all);
    expect(filterLoadInsights([{ ...VOLUME, raceId: 'trail' }], stateWith([TRAIL, MEIA])).map((i) => i.id)).toEqual(['race_volume']);
  });
});

describe('loadProfileUpdate', () => {
  it('o update da secção 3: o perfil, a hora e a volta sozinha limpa', () => {
    expect(loadProfileUpdate('mais_volume', '2026-11-09T12:00:00.000Z')).toEqual({
      load_profile: 'mais_volume', load_profile_at: '2026-11-09T12:00:00.000Z', load_profile_reverted_at: null, load_profile_revert_reason: null,
    });
    expect(loadProfileUpdate('qualquer').load_profile).toBe('prudente');
  });
});

describe('detectCoachInsights com os dados da Patty a 9 nov', () => {
  it('antes eram os dois avisos; em conflito, nenhum — e com Prudente escolhido abaixo do limite, nenhum', async () => {
    const { vi } = await import('vitest');
    const { detectCoachInsights } = await import('./biEngine');
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${TODAY}T12:00:00`));
    try {
      const data = (races) => ({ runs: PATTY_RUNS, raceEvents: races, coachPlans: PATTY_PLANS, coachPlanItems: PATTY_PLAN_ITEMS });
      const ids = (races) => detectCoachInsights(data(races), { experience_level: 'basico' }).map((i) => i.id);
      const conflito = ids([TRAIL, MEIA]);
      expect(conflito.filter((id) => id.startsWith('acwr_') || id.startsWith('race_volume'))).toEqual([]);
      const prudente = ids([TRAIL, { ...MEIA, load_profile_at: '2026-11-09T09:00:00Z' }]);
      expect(prudente.filter((id) => id.startsWith('acwr_') || id.startsWith('race_volume'))).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });
});

/* Bug #123 (2026-11-17): a frase do que é e porquê agora, em cada estado. */
import { loadSentence, volumeSentence, whatSentences } from './loadProfileState';

describe('whatSentences — o que é, sem jargão', () => {
  const base = { acuteKm: 26.6, ratio: 26.6 / 17, race: { id: 'meia', name: 'Meia dos Descobrimentos' }, recommendedWeeklyKm: 35, currentWeeklyKm: 19.1 };

  it('carga com a prova concluída a puxar (acuteFromRace)', () => {
    const s = { ...base, state: 'carga', acuteFromRace: { name: 'Corrida do Tejo', km: 10 } };
    expect(whatSentences(s)).toEqual(['Carga: comparo os teus últimos 7 dias (26,6 km) com o teu habitual (~17 km). A prova «Corrida do Tejo» (10 km) subiu a conta: esta semana, mais leve.']);
  });

  it('carga sem prova: subiu depressa; sem histórico, só os km', () => {
    expect(loadSentence({ ...base, state: 'carga' })).toMatch(/Subiu depressa: esta semana, mais leve\.$/);
    expect(loadSentence({ ...base, ratio: null })).toBe('Carga: nos últimos 7 dias correste 26,6 km. Subiu depressa: esta semana, mais leve.');
  });

  it('volume, conflito (começa pela carga) e perfil (a que pesa)', () => {
    expect(volumeSentence(base)).toBe('Volume: para a Meia dos Descobrimentos, o ideal são ~35 km/semana; corres 19.');
    expect(whatSentences({ ...base, state: 'volume' })).toEqual([volumeSentence(base)]);
    const conflito = whatSentences({ ...base, state: 'conflito' });
    expect(conflito).toHaveLength(2);
    expect(conflito[0]).toMatch(/^Carga:/);
    expect(whatSentences({ ...base, state: 'perfil', loadAlert: true })[0]).toMatch(/^Carga:/);
    expect(whatSentences({ ...base, state: 'perfil', volumeBelow: true })[0]).toMatch(/^Volume:/);
    expect(whatSentences({ ...base, state: 'perfil' })[0]).toBe('O perfil de carga diz quanto podes correr por semana até à Meia dos Descobrimentos, sem subir depressa demais.');
    expect(whatSentences({ ...base, state: 'ok' })).toEqual([]);
  });
});
