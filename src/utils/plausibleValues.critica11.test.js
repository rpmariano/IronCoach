import { describe, it, expect } from 'vitest';
import {
  birthDateProblem, goalDateProblem, heartRateOrderProblem, paceProblem, profileValueProblems, raceDateProblem, recordDateProblem, valueProblem,
} from './plausibleValues';
import { tableSaveFailureText } from './saveFailure';

const today = '2026-12-14';

describe('11.ª crítica: as datas, por tipo', () => {
  it('registo: nem futura, nem antiga demais; a que já estava gravada não trava', () => {
    expect(recordDateProblem('2026-12-14', { today })).toBeNull();
    expect(recordDateProblem('2026-12-15', { today })).toMatch(/ainda não chegou/);
    expect(recordDateProblem('1900-01-01', { today })).toMatch(/demasiado antiga/);
    expect(recordDateProblem('1999-01-01', { today, saved: '1999-01-01' })).toBeNull();
    expect(recordDateProblem('', { today })).toBe('Indica a data.');
  });
  it('nascimento: 1800 e menos de 13 anos não servem', () => {
    expect(birthDateProblem('1800-01-01', { today })).toMatch(/demasiado antiga/);
    expect(birthDateProblem('2013-12-14', { today })).toBeNull();
    expect(birthDateProblem('2013-12-15', { today })).toMatch(/13 anos/);
    expect(birthDateProblem('2030-01-01', { today })).toMatch(/ainda não chegou/);
  });
  it('prova: nova não passada; uma já passada pode corrigir-se', () => {
    expect(raceDateProblem('2020-05-01', { today })).toMatch(/já passou/);
    expect(raceDateProblem('2026-12-14', { today })).toBeNull();
    expect(raceDateProblem('2031-01-01', { today })).toMatch(/demasiado longe/);
    expect(raceDateProblem('2025-05-02', { today, saved: '2025-05-01' })).toBeNull();
    expect(raceDateProblem('2025-05-02', { today, saved: '2027-05-01' })).toMatch(/já passou/);
  });
  it('data-alvo: entre duas semanas e dois anos', () => {
    expect(goalDateProblem('2026-01-01', { today })).toMatch(/já passou/);
    expect(goalDateProblem('2026-12-20', { today })).toMatch(/duas semanas/);
    expect(goalDateProblem('2027-03-01', { today })).toBeNull();
  });
});

describe('11.ª crítica: os valores', () => {
  it.each([
    ['heart_rate_bpm', '999'], ['cadence_spm', '-5'], ['calories_kcal', '9999999'], ['elevation_m', '-100'], ['vo2_max', '500'],
    ['warmup_min', '-30'], ['goal_weight_kg', 9999], ['goal_body_fat_pct', 150], ['goal_muscle_mass_kg', -20], ['calorie_goal', -500], ['protein_goal', 99999],
  ])('%s = %s não serve, e o já gravado não trava', (key, v) => {
    expect(valueProblem(key, v)).toMatch(/entre/);
    expect(valueProblem(key, v, v)).toBeNull();
    expect(valueProblem(key, '')).toBeNull();
  });
  it('o ritmo máximo lê-se', () => {
    expect(paceProblem('banana')).toMatch(/4:15/);
    expect(paceProblem('4:15')).toBeNull();
    expect(paceProblem('0:20')).toMatch(/4:15/);
    expect(paceProblem('')).toBeNull();
  });
  it('a FC máxima não fica abaixo da média', () => {
    expect(heartRateOrderProblem('160', '150')).toBe('A FC máxima (150 bpm) não pode ser menor do que a média (160 bpm).');
    expect(heartRateOrderProblem('150', '160')).toBeNull();
    expect(heartRateOrderProblem('150', '')).toBeNull();
  });
  it('o perfil junta tudo numa só conta', () => {
    expect(Object.keys(profileValueProblems({ height_cm: 5, weight_kg: 900, birth_date: '1800-01-01', resting_hr_bpm: 300 }))).toEqual(['height_cm', 'weight_kg', 'birth_date', 'resting_hr_bpm']);
    expect(profileValueProblems({ resting_hr_bpm: 130 }, { resting_hr_bpm: 130 })).toEqual({});
  });
});

it('a falha de uma gravação direta diz a causa e o que não ficou guardado', () => {
  expect(tableSaveFailureText(new Error('Failed to fetch'), 'a prova não ficou guardada')).toBe('Estás sem rede: a prova não ficou guardada. Tenta de novo quando ela voltar.');
  expect(tableSaveFailureText({ message: 'JWT expired' }, 'a prova não ficou guardada')).toMatch(/^A tua sessão expirou/);
  expect(tableSaveFailureText({ code: '23514', message: 'violates check constraint' }, 'a prova não ficou guardada')).toMatch(/^O servidor não aceitou: a prova/);
  // Sem código da base de dados não se sabe se foi o servidor.
  expect(tableSaveFailureText(new Error('x is not iterable'), 'a prova não ficou guardada')).toBe('Não consegui guardar: a prova não ficou guardada. Tenta de novo daqui a pouco.');
});

/* Bloco C, formatos: o ritmo máximo lê-se como os outros campos de ritmo (e como o parsePaceToSeconds que o grava). */
describe('paceProblem: as formas do ritmo', () => {
  it.each(['4.15', "4'15\"", '4m15', '4:15 /km', '4,15'])('«%s» lê-se', (t) => {
    expect(paceProblem(t)).toBeNull();
  });
  it('o caminho contrário: «banana», «5:99» e «0:20» continuam a dizer como escrever', () => {
    for (const t of ['banana', '5:99', '0:20']) expect(paceProblem(t)).toMatch(/4:15/);
  });
});

/* Revisão da ligação ao plano, 4: no ritmo máximo da corrida, «4.5» e «4:5» não se leem (4:05, 4:30 ou 4:50?). */
describe('paceProblem: o que não se sabe ler', () => {
  it.each(['4.5', '4:5', '4,5', '4:5 /km'])('«%s» diz como escrever', (t) => {
    expect(paceProblem(t)).toBe('Escreve o ritmo em minutos e segundos, por exemplo 4:15.');
  });
  it.each(['4', '4:50', '4.15', '4:05'])('o contrário: «%s» lê-se', (t) => {
    expect(paceProblem(t)).toBeNull();
  });
});
