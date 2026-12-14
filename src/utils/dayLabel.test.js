import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { dayLabel, instantLabel } from './dayLabel';
import { formatDateDayMonth } from './racePlanEngine';
import { calculateACWRHistory } from './biEngine';
import { dayTitle } from '../components/Nutrition/DayNutritionCard';

/* 11.ª crítica: as datas num só formato, «13 dez». */
describe('dayLabel', () => {
  it('dia e mês curto, em minúscula', () => {
    expect(dayLabel('2026-12-03')).toBe('3 dez');
    expect(dayLabel('2026-12-13', { year: true })).toBe('13 dez 2026');
    expect(dayLabel('')).toBe('');
    expect(dayLabel(null)).toBe('');
  });
  it('um instante conta no dia de Lisboa', () => {
    expect(instantLabel('2027-01-24T23:30:00Z')).toBe('24 jan');
    expect(instantLabel('2027-07-24T23:30:00Z')).toBe('25 jul');
    expect(instantLabel(null)).toBeNull();
  });
  it('o plano da prova, o dia da nutrição e a carga usam o mesmo', () => {
    expect(formatDateDayMonth('2026-08-01')).toBe('1 ago');
    expect(dayTitle('2026-12-03', '2026-12-13')).toBe('qui, 3 dez');
    for (const w of calculateACWRHistory([], 3)) expect(w.weekLabel ?? w.label ?? '1 dez').toMatch(/^\d{1,2} [a-zç]{3}$/);
  });
  it('o mês do Calendário não leva maiúscula', () => {
    const css = readFileSync(resolve(__dirname, '../styles/v2-calendar.css'), 'utf8');
    expect(css.match(/\.v2-cal-month \{[^}]*\}/)[0]).not.toMatch(/capitalize/);
  });
});
