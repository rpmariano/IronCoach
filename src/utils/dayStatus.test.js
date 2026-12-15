import { describe, it, expect } from 'vitest';
import { dayStatus, openPlanItems, partialDayText, raceRegistered, findScheduledRace } from './raceDayPhase';
import { heroRaceOf } from './homeV2Focus';

/* O estado de um dia (7.ª crítica, P1): o mesmo na faixa do Início, no dia escolhido, no Calendário
   e nas Provas. Hoje é segunda, 7 de dezembro de 2026, às 20:00 de Lisboa. */

const TODAY = '2026-12-07';
const AGORA = new Date('2026-12-07T20:00:00Z');
const prova = (extra = {}) => ({ id: 'rc', name: 'São Silvestre', date: '2026-12-05', distance_km: 10, status: 'agendada', ...extra });
const st = (iso, opts) => dayStatus(iso, { today: TODAY, agora: AGORA, ...opts });

describe('dayStatus', () => {
  it('uma prova passada sem corrida ligada fica por registar, mesmo com uma corrida nesse dia', () => {
    const runs = [{ id: 'r1', date: '2026-12-05', distance_km: 10, duration_seconds: 2900 }];
    expect(st('2026-12-05', { raceEvents: [prova()], runs })).toMatchObject({ kind: 'prova', state: 'provaPorRegistar' });
  });

  it('com a corrida ligada à prova (race_id), ou concluída, fica registada', () => {
    const runs = [{ id: 'r1', date: '2026-12-06', race_id: 'rc', distance_km: 10, duration_seconds: 2900 }];
    expect(st('2026-12-05', { raceEvents: [prova()], runs }).state).toBe('provaRegistada');
    expect(st('2026-12-05', { raceEvents: [prova({ status: 'concluida' })], runs: [] }).state).toBe('provaRegistada');
    expect(raceRegistered(prova(), runs)).toBe(true);
    expect(raceRegistered(prova(), [])).toBe(false);
  });

  it('a prova de hoje: planeada antes da meta prevista, por registar depois', () => {
    const deHoje = prova({ date: TODAY, start_time: '10:00' });
    expect(dayStatus(TODAY, { today: TODAY, raceEvents: [deHoje], agora: new Date('2026-12-07T09:00:00Z') }).state).toBe('planeado');
    expect(st(TODAY, { raceEvents: [deHoje] }).state).toBe('provaPorRegistar');
  });

  it('uma prova futura é planeada; uma cancelada não conta como prova', () => {
    expect(st('2026-12-20', { raceEvents: [prova({ date: '2026-12-20' })] })).toMatchObject({ kind: 'prova', state: 'planeado' });
    expect(st('2026-12-05', { raceEvents: [prova({ status: 'cancelada' })] }).kind).toBe('livre');
  });

  it('um feito e outro por registar é parcial; com o registo do mesmo tipo, está feito', () => {
    const items = [{ id: 'g', kind: 'ginasio', status: 'pendente' }];
    const runs = [{ id: 'r', date: '2026-12-03', distance_km: 6, duration_seconds: 2000 }];
    expect(st('2026-12-03', { items, runs })).toEqual({ kind: 'corrida', state: 'parcial', race: null, done: 1, total: 2, open: items, planDone: 0, planTotal: 1 }); // 18.ª crítica: a corrida é fora do plano
    expect(partialDayText(st('2026-12-03', { items, runs }), '2026-12-03', TODAY)).toBe('1 de 2 feitos, ginásio por registar');
    expect(partialDayText(st('2026-12-03', { items, runs }), '2026-12-03', '2026-12-03')).toBe('1 de 2 feitos, ginásio por fazer');
    expect(st('2026-12-03', { items, gym: [{ id: 's', date: '2026-12-03' }] })).toEqual({ kind: 'ginasio', state: 'feito', race: null });
    expect(st('2026-12-03', { items })).toEqual({ kind: 'ginasio', state: 'porRegistar', race: null });
  });

  it('uma caminhada não é corrida feita; sem nada, descanso ou livre', () => {
    const walk = [{ id: 'w', date: '2026-12-03', training_type: 'caminhada', distance_km: 4, duration_seconds: 3000 }];
    expect(st('2026-12-03', { items: [], runs: walk }).kind).toBe('livre');
    expect(st('2026-12-03', { items: [{ id: 'd', kind: 'descanso', status: 'pendente' }] }).kind).toBe('descanso');
  });

  it('uma prova só no plano: por registar no dia que passou, planeada antes dele, feita se concluída', () => {
    const items = [{ id: 'p', kind: 'corrida', training_type: 'prova', status: 'pendente' }];
    expect(st('2026-12-05', { items })).toEqual({ kind: 'prova', state: 'porRegistar', race: null });
    expect(st(TODAY, { items }).state).toBe('planeado');
    expect(st('2026-12-20', { items }).state).toBe('planeado');
    expect(st('2026-12-05', { items: [{ ...items[0], status: 'concluido' }] }).state).toBe('feito');
  });

  it('uma prova do plano cancelada na agenda não fica por registar', () => {
    const items = [{ id: 'p', kind: 'corrida', training_type: 'prova', status: 'pendente' }];
    const cancelada = prova({ status: 'cancelada' });
    expect(st('2026-12-05', { items, raceEvents: [cancelada] }).state).toBe('planeado');
    // A cancelada é só a desse dia.
    expect(st('2026-12-04', { items, raceEvents: [cancelada] }).state).toBe('porRegistar');
  });

  it('openPlanItems: cada registo serve um só treino, e uma caminhada não serve uma corrida', () => {
    const D = '2026-12-03';
    const c = (id, over = {}) => ({ id, kind: 'corrida', training_type: 'continuo', status: 'pendente', ...over });
    const run = (id, over = {}) => ({ id, date: D, distance_km: 6, ...over });
    const ids = (ctx) => openPlanItems(D, ctx).map((i) => i.id);
    expect(ids({ items: [c('1'), c('2')], runs: [run('a')] })).toEqual(['2']);
    expect(ids({ items: [c('1')], runs: [run('w', { training_type: 'caminhada' })] })).toEqual(['1']);
    // A corrida que já fechou um treino não fecha o outro, com ou sem a ligação guardada.
    expect(ids({ items: [c('1', { status: 'concluido', completed_run_id: 'a' }), c('2')], runs: [run('a')] })).toEqual(['2']);
    expect(ids({ items: [c('1', { status: 'concluido' }), c('2')], runs: [run('a')] })).toEqual(['2']);
    expect(ids({ items: [c('p', { training_type: 'prova' }), c('x', { status: 'cancelado' })] })).toEqual([]);
  });

  it('feito pelo plano: todos os treinos do dia concluídos', () => {
    const items = [{ id: 'c', kind: 'corrida', status: 'concluido' }, { id: 'g', kind: 'ginasio', status: 'concluido' }];
    expect(st('2026-12-03', { items })).toMatchObject({ kind: 'corrida', state: 'feito' });
    // Num dia que já passou, o que ficou sem registo diz-se, com o tipo dele (8.ª crítica, P2).
    expect(st('2026-12-03', { items: [items[0], { ...items[1], status: 'pendente' }] })).toMatchObject({ kind: 'corrida', state: 'parcial', done: 1, total: 2 });
    expect(st('2099-12-03', { items: [items[0], { ...items[1], status: 'pendente' }] }).state).toBe('parcial');
  });
});

// Revisão pré-deploy de 8b78ed08: com a corrida ligada, a prova conta como feita também no herói e na
// prova por correr (findScheduledRace), como no estado do dia.
describe('a prova com a corrida ligada conta como feita em todo o lado', () => {
  const PROVA = { id: 'rc', name: 'Corrida do Tejo', date: '2026-12-13', distance_km: 10, status: 'agendada' };
  const LIGADA = [{ id: 'r9', date: '2026-12-13', race_id: 'rc', distance_km: 10, duration_seconds: 2900 }];
  it('findScheduledRace: sem corridas encontra-a; com a ligada, não', () => {
    expect(findScheduledRace([PROVA], '2026-12-13')?.id).toBe('rc');
    expect(findScheduledRace([PROVA], '2026-12-13', LIGADA)).toBeNull();
  });
  it('uma cancelada não é a prova por correr nem o herói', () => {
    const CANC = { ...PROVA, status: 'cancelada' };
    expect(findScheduledRace([CANC], '2026-12-13')).toBeNull();
    expect(heroRaceOf({ raceEvents: [CANC], today: '2026-12-13' })).toBeNull();
  });
  it('heroRaceOf: com a ligada, já não é o herói', () => {
    expect(heroRaceOf({ raceEvents: [PROVA], today: '2026-12-13' })?.id).toBe('rc');
    expect(heroRaceOf({ raceEvents: [PROVA], today: '2026-12-13', runs: LIGADA })).toBeNull();
  });
});
