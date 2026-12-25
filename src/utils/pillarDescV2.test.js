import { describe, it, expect } from 'vitest';
import { pillarDescV2 } from './raceReadinessV2';

/* O pilar da energia na app sem «EA», «Subótima» nem «RED-S» (bloco C, textos aprovados a 2026-12-25). */
describe('pillarDescV2', () => {
  const p = (score, desc) => ({ key: 'ea', hasData: true, score, desc });
  const periodo = 'nos 5 dias com registo completo dos últimos 7';
  it.each([
    [100, `EA de 46,2 kcal/kg ${periodo}. Energia adequada para o treino.`, `Disponibilidade energética: 46,2 kcal/kg ${periodo}. Energia adequada para o treino.`],
    [60, `EA de 38,0 kcal/kg ${periodo}. Subótima — come mais para sustentar o volume.`, `Disponibilidade energética: 38,0 kcal/kg ${periodo}. Abaixo do ideal: come mais para sustentar o volume.`],
    [10, `EA de 25,0 kcal/kg ${periodo}. Crítico — risco de RED-S. Aumenta a ingestão.`, `Disponibilidade energética: 25,0 kcal/kg ${periodo}. Muito baixa, com risco para a saúde: come mais.`],
    [0, `EA de -3,1 kcal/kg ${periodo}. Crítico — risco de RED-S. Aumenta a ingestão.`, `Disponibilidade energética: -3,1 kcal/kg ${periodo}. Muito baixa, com risco para a saúde: come mais.`],
  ])('score %s: o número e o período ficam, sem jargão', (score, desc, esperado) => {
    const t = pillarDescV2(p(score, desc));
    expect(t).toBe(esperado);
    expect(t).not.toMatch(/\bEA\b|Subótima|RED-S|—/);
  });
  it('o contrário: sem dados, outro pilar ou um texto noutro formato, fica como vem', () => {
    expect(pillarDescV2({ key: 'ea', hasData: false, score: 0, desc: 'Sem dados nutricionais suficientes.' })).toBe('Sem dados nutricionais suficientes.');
    expect(pillarDescV2({ key: 'acwr', hasData: true, score: 80, desc: 'Carga ok.' })).toBe('Carga ok.');
    expect(pillarDescV2(p(60, 'Outro texto.'))).toBe('Outro texto.');
  });
});
