import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

/* Os «Percebi» da energia e da carga guardados antes de haver dia: contam como calados 3 dias antes da atualização, e esse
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
      insightSilences: { energia: { level: 'ea_low', since: '2026-12-23', pressed: 'ea_low', old: true } },
    };
    expect(await abrir('2026-12-26')).toEqual(espera);
    expect(await abrir('2026-12-29')).toEqual(espera);
  }, 60000);

  const CHAVES = { ironcoach_insight_states: 'insightStates', ironcoach_insight_silences: 'insightSilences', ironcoach_insight_snoozes: 'insightSnoozes', ironcoach_dismissed_interventions: 'dismissedInterventions' };
  it.each(['{"ea_low":"unders', 'null', '[]', '"x"'])('com o que está guardado estragado (%s), a app arranca e as chaves ficam vazias', async (texto) => {
    Object.keys(CHAVES).forEach((k) => window.localStorage.setItem(k, texto));
    vi.resetModules();
    const estado = (await import('./index')).useAppStore.getState();
    Object.values(CHAVES).forEach((campo) => expect(estado[campo], campo).toEqual({}));
  }, 60000);

  it('com o localStorage bloqueado pelo browser, a app arranca', async () => {
    const guardado = Object.getOwnPropertyDescriptor(window, 'localStorage');
    Object.defineProperty(window, 'localStorage', { configurable: true, get() { throw new DOMException('bloqueado', 'SecurityError'); } });
    try {
      vi.resetModules();
      const estado = (await import('./index')).useAppStore.getState();
      Object.values(CHAVES).forEach((campo) => expect(estado[campo], campo).toEqual({}));
      expect(estado.featureFlags).toBeTruthy();
    } finally {
      if (guardado) Object.defineProperty(window, 'localStorage', guardado); else delete window.localStorage;
    }
  }, 60000);

  it('uma chave estragada não leva as outras', async () => {
    window.localStorage.setItem('ironcoach_insight_states', '{"bf_l');
    const energia = { level: 'ea_low', since: '2026-12-20', pressed: 'ea_low' };
    window.localStorage.setItem('ironcoach_insight_silences', JSON.stringify({ energia }));
    expect(await abrir('2026-12-26')).toEqual({ insightStates: {}, insightSilences: { energia } });
  }, 60000);
});
