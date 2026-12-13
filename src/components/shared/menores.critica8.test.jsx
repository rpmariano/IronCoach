import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { formaRange } from '../BI/RacePredictionChart';
import { cargaLabel } from '../Dashboard/OverviewDashboard';
import { splitShortLabel } from '../Run/RaceHubV2';
import { EXEMPLOS_MEMORIAS } from '../Onboarding/OnboardingSteps';

/* Os pontos menores da 8.ª crítica do impeccable (2026-12-12). */
describe('8.ª crítica · menores', () => {
  it('o eixo da forma abre pelo menos 6 pontos; com mais amplitude fica como o Chart.js o faz', () => {
    const { min, max } = formaRange([34.5, 34.9]);
    expect(max - min).toBeGreaterThanOrEqual(6);
    expect(min).toBeLessThanOrEqual(34.5);
    expect(max).toBeGreaterThanOrEqual(34.9);
    for (const v of [[30.2, 36.1], [30.9, 36.8], [29.1, 35]]) {
      const r = formaRange(v);
      expect(r.min).toBeLessThanOrEqual(v[0]);
      expect(r.max).toBeGreaterThanOrEqual(v[1]);
    }
    expect(formaRange([30, 40])).toEqual({});
    expect(formaRange([])).toEqual({});
  });

  it('a carga lê-se como uma frase', () => {
    expect(cargaLabel('Carga', 'Atenção')).toBe('Carga: atenção');
    expect(cargaLabel('Carga', 'Ideal')).toBe('Carga: ideal');
    expect(cargaLabel('Carga', 'Carga baixa')).toBe('Carga baixa');
    expect(cargaLabel('Carga', 'Sem dados')).toBe('Sem dados');
  });

  it('no hub, o ritmo dos parciais é o do plano', () => {
    expect(splitShortLabel({ instruction: 'Ritmo alvo: mantém.' })).toBe('Ritmo do plano');
  });

  it('os exemplos de memória têm um ícone, sem emojis no texto', () => {
    for (const ex of EXEMPLOS_MEMORIAS) {
      expect(ex.icon).toBeTruthy();
      expect(ex.label).not.toMatch(/\p{Extended_Pictographic}/u);
    }
  });

  it('a conversa da Carol enche o ecrã entre o cabeçalho e a barra', () => {
    const css = readFileSync(resolve(__dirname, '../../styles/globals.css'), 'utf8');
    expect(css).toMatch(/\.coach-screen \{ min-height: calc\(100dvh - var\(--header-h\)/);
  });
});
