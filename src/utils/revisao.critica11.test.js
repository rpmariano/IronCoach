import { describe, it, expect } from 'vitest';
import { birthDateProblem, raceDateProblem, raceGoalProblem, valueProblem } from './plausibleValues';
import { speaksOfPain } from './painText';
import { numberFromText, textFromNumber } from './numberText';

const today = '2026-12-14';

describe('revisão do lote da 11.ª crítica: os limites não recusam casos legítimos', () => {
  it('as calorias de uma ultra vão até 30000', () => {
    expect(valueProblem('calories_kcal', '30000')).toBeNull();
    expect(valueProblem('calories_kcal', '30001')).toMatch(/entre 0 e 30 000/);
  });
  it('um objetivo de 150 horas lê-se', () => {
    expect(raceGoalProblem({ race_distance_km: '330', race_target_time: '150:00:00' })).toBeNull();
  });
  it('110 anos exatos passam; mais um dia, não', () => {
    expect(birthDateProblem('1916-12-14', { today })).toBeNull();
    expect(birthDateProblem('1916-12-13', { today })).toMatch(/demasiado antiga/);
  });
  it('a prova que já passou diz onde se regista', () => {
    expect(raceDateProblem('2026-12-13', { today })).toBe('Esta data já passou. Se já a correste, regista-a em «Registar corrida».');
  });
});

describe('o número escrito em português', () => {
  it.each([
    ['metros', '1.200', '1200'], ['metros', '1 200', '1200'], ['metros', '1\u00a0200', '1200'], ['metros', '12.500', '12500'],
    ['metros', '1200', '1200'], ['metros', '850', '850'], ['metros', '0.500', '0.500'], ['metros', '1.20', '1.20'],
    ['decimal', '1.200', '1.200'], ['decimal', '10,5', '10.5'], ['decimal', '10,', '10'], ['decimal', ',5', '.5'], ['decimal', '-5', '-5'],
    ['decimal', '', ''], ['decimal', '10-5', null], ['decimal', '1 200', null], ['decimal', '1,2,3', null], ['metros', 'alto', null],
  ])('%s: «%s» é %s', (kind, text, value) => expect(numberFromText(kind, text)).toBe(value));
  it('o valor guardado mostra-se com vírgula', () => {
    expect([10.5, '7.25', 0, null, ''].map(textFromNumber)).toEqual(['10,5', '7,25', '0', '', '']);
  });
});

describe('«dar de si» é dor só com uma parte do corpo', () => {
  it.each(['Sentiu o joelho a dar de si', 'O tornozelo deu de si na descida', 'Deu de si no joelho'])('%s', (t) => expect(speaksOfPain(t)).toBe(true));
  it.each(['Os ténis estão a dar de si', 'Deu o melhor de si'])('%s', (t) => expect(speaksOfPain(t)).toBe(false));
});
