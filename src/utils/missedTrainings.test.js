import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { detectCoachInsights } from './biEngine';
import { detectPlanDivergence } from './planDivergence';
import { dayStatus, raceOfDay } from './raceDayPhase';
import { buildPlanDays } from '../components/Home/WeeklyPlanCard';

/* «Tens N treinos por registar das últimas 2 semanas» (2026-12-13): procurava planos 'ativo', um estado
   que a base de dados não tem, e nunca aparecia. */
const TODAY = '2026-12-13';
const plano = (status = 'aceite', extra = {}) => ({ id: 'p1', status, period_start: '2026-11-23', period_end: '2026-12-27', ...extra });
const item = (dia, extra = {}) => ({ id: `i-${dia}-${extra.kind || 'corrida'}`, plan_id: 'p1', planned_date: dia, kind: 'corrida', training_type: 'continuo', status: 'pendente', ...extra });
const TRES = [item('2026-12-02'), item('2026-12-04', { kind: 'ginasio', training_type: null }), item('2026-12-08')];
const aviso = (dados) => detectCoachInsights({ runs: [], gymSessions: [], raceEvents: [], coachPlans: [plano()], coachPlanItems: TRES, ...dados }, {})
  .find((i) => i.id === 'low_adherence');

describe('o aviso da adesão ao plano', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 11, 13, 12)); });
  afterEach(() => vi.useRealTimers());

  it('três por registar num plano aceite: aparece, com a conta e a frase de sempre', () => {
    const a = aviso();
    expect(a).toMatchObject({ value: 3, severity: 'warning', module: 'coach' });
    expect(a.message).toMatch(/^Tens 3 treinos por registar das últimas 2 semanas\. /);
  });

  it('com dois, não; nem num plano proposto, recusado ou já acabado', () => {
    expect(aviso({ coachPlanItems: TRES.slice(0, 2) })).toBeUndefined();
    expect(aviso({ coachPlans: [plano('proposto')] })).toBeUndefined();
    expect(aviso({ coachPlans: [plano('recusado')] })).toBeUndefined();
    expect(aviso({ coachPlans: [plano('aceite', { period_end: '2026-12-12' })] })).toBeUndefined();
  });

  it('não contam: o dia de uma prova, a prova do plano, o descanso, um cancelado, hoje e o que tem mais de 14 dias', () => {
    const provas = [{ id: 'r1', date: '2026-12-08', status: 'agendada' }];
    expect(aviso({ raceEvents: provas })).toBeUndefined();
    const fora = [
      item('2026-12-05', { training_type: 'prova' }), item('2026-12-06', { kind: 'descanso', training_type: null }),
      item('2026-12-07', { status: 'cancelado' }), item(TODAY), item('2026-11-28'),
    ];
    expect(aviso({ coachPlanItems: [...TRES, ...fora] }).value).toBe(3);
  });

  it('uma prova cancelada não tira o treino desse dia da conta', () => {
    expect(aviso({ raceEvents: [{ id: 'r1', date: '2026-12-08', status: 'cancelada' }] }).value).toBe(3);
  });

  it('um dia com registo não conta, nem os treinos de antes da última reescrita do plano', () => {
    expect(aviso({ runs: [{ id: 'c', date: '2026-12-08', distance_km: 5 }] })).toBeUndefined();
    const reescrito = [...TRES, item('2026-12-20', { created_at: '2026-12-07T10:00:00Z' })];
    expect(aviso({ coachPlanItems: reescrito })).toBeUndefined();
  });

  // A proposta tem 5 dias, o plano começa há 4 e foi aceite hoje: nenhum desses treinos é uma falta.
  it('juntar refeições ao plano não apaga as faltas; ajustar o treino sim', () => {
    const refeicao = item('2026-12-20', { kind: 'descanso', categories: ['so-refeicoes'], created_at: '2026-12-12T10:00:00Z' });
    expect(aviso({ coachPlanItems: [...TRES, refeicao] })?.value).toBe(3);
    expect(aviso({ coachPlanItems: [...TRES, item('2026-12-20', { created_at: '2026-12-12T10:00:00Z' })] })).toBeUndefined();
  });

  it('um plano aceite hoje não traz faltas dos dias em que ainda era proposta, nem na adesão nem no ajuste', () => {
    const coachPlanItems = ['2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12'].map((d) => item(d, { created_at: '2026-12-08T10:00:00Z' }));
    const com = (accepted_at) => ({ coachPlans: [plano('aceite', { accepted_at })], coachPlanItems });
    const falhadas = (d) => detectPlanDivergence({ ...d, today: TODAY }).reasons.filter((r) => r.key === 'sessoes_falhadas').length;
    expect(aviso(com('2026-12-13T09:00:00Z'))).toBeUndefined();
    expect(falhadas(com('2026-12-13T09:00:00Z'))).toBe(0);
    // Aceite no dia 10: contam desse dia em diante, com ele.
    expect(aviso(com('2026-12-10T12:00:00Z')).value).toBe(3);
    expect(falhadas(com('2026-12-10T12:00:00Z'))).toBe(1);
    // Um plano antigo, sem a data gravada: fica a regra da reescrita.
    expect(aviso(com(null)).value).toBe(4);
  });

  it('o número é o dos dias «por registar» do Início no mesmo cenário', () => {
    const items = [...TRES, item('2026-12-10'), item('2026-12-11', { training_type: 'longo' })];
    const raceEvents = [{ id: 'r1', name: 'Prova', date: '2026-12-10', status: 'agendada' }];
    const runs = [{ id: 'c', date: '2026-12-11', distance_km: 12 }];
    const porRegistar = buildPlanDays(items, '2026-11-29', 14, { plans: [plano()], today: TODAY })
      .filter((d) => dayStatus(d.dateISO, { items: d.items, runs, gym: [], raceEvents, race: raceOfDay(raceEvents, d.dateISO), today: TODAY }).state === 'porRegistar');
    expect(aviso({ coachPlanItems: items, raceEvents, runs }).value).toBe(porRegistar.length);
    expect(porRegistar).toHaveLength(3);
  });
});
