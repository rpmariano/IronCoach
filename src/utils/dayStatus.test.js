import { describe, it, expect } from 'vitest';
import { dayStatus, raceRegistered } from './raceDayPhase';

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

  it('o que foi feito ganha ao planeado: o plano dizia ginásio, a corrida registada manda', () => {
    const items = [{ id: 'g', kind: 'ginasio', status: 'pendente' }];
    const runs = [{ id: 'r', date: '2026-12-03', distance_km: 6, duration_seconds: 2000 }];
    expect(st('2026-12-03', { items, runs })).toEqual({ kind: 'corrida', state: 'feito', race: null });
    expect(st('2026-12-03', { items, gym: [{ id: 's', date: '2026-12-03' }] })).toEqual({ kind: 'ginasio', state: 'feito', race: null });
    expect(st('2026-12-03', { items })).toEqual({ kind: 'ginasio', state: 'planeado', race: null });
  });

  it('uma caminhada não é corrida feita; sem nada, descanso ou livre', () => {
    const walk = [{ id: 'w', date: '2026-12-03', training_type: 'caminhada', distance_km: 4, duration_seconds: 3000 }];
    expect(st('2026-12-03', { items: [], runs: walk }).kind).toBe('livre');
    expect(st('2026-12-03', { items: [{ id: 'd', kind: 'descanso', status: 'pendente' }] }).kind).toBe('descanso');
  });

  it('feito pelo plano: todos os treinos do dia concluídos', () => {
    const items = [{ id: 'c', kind: 'corrida', status: 'concluido' }, { id: 'g', kind: 'ginasio', status: 'concluido' }];
    expect(st('2026-12-03', { items })).toMatchObject({ kind: 'corrida', state: 'feito' });
    expect(st('2026-12-03', { items: [items[0], { ...items[1], status: 'pendente' }] }).state).toBe('planeado');
  });
});
