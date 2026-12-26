import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

/* Os «Percebi» da energia e da carga guardados antes de haver dia: contam como calados no dia da atualização, e esse
   dia não anda a cada abertura da app (senão nunca passavam os 7 dias). */
describe('ao abrir a app com um «Percebi» antigo', () => {
  beforeEach(() => { vi.resetModules(); vi.useFakeTimers({ toFake: ['Date'] }); window.localStorage.clear(); });
  afterEach(() => { vi.useRealTimers(); window.localStorage.clear(); });
  const abrir = async (dia) => {
    vi.setSystemTime(new Date(`${dia}T10:00:00Z`)); vi.resetModules();
    const { useAppStore } = await import('./index');
    const { insightStates, insightSilences } = useAppStore.getState();
    return { insightStates, insightSilences };
  };
  it('fica com o dia da primeira abertura, e os outros avisos ficam como estavam', async () => {
    window.localStorage.setItem('ironcoach_insight_states', JSON.stringify({ ea_low: 'understood', bf_low: 'understood', acwr_danger: 'ignored' }));
    const espera = {
      insightStates: { bf_low: 'understood', acwr_danger: 'ignored' },
      insightSilences: { energia: { level: 'ea_low', since: '2026-12-26', pressed: 'ea_low' } },
    };
    expect(await abrir('2026-12-26')).toEqual(espera);
    expect(await abrir('2026-12-29')).toEqual(espera);
  }, 60000);
});
