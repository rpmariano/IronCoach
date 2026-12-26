import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { TODAY, PATTY_RUNS, PATTY_PLAN_ITEMS, PATTY_PLANS, TRAIL, MEIA } from '../test/pattyLoad';
import { loadTopicCandidate, loadTopicMessage, loadTopicSignature, markLoadTopicHandled, wasLoadTopicHandled } from './loadTopic';
import { useAppStore } from '../store';
import useCarolNotices from '../components/BI/useCarolNotices';
import { ToastProvider } from '../components/shared/ToastProvider';

/* Bug #123 (2026-11-17, o Rui: «não seria melhor ser um alerta da Carol e ir ao chat falar com
   ela?»): a carga e o volume deixam de ser um cartão no Início e passam a um assunto dela — uma vez
   por mudança de estado, e sai quando ele fala com ela ou escolhe. */

vi.mock('../lib/supabase', () => ({ supabase: { from: () => ({}) }, invokeEdgeFunctionWithTimeout: vi.fn(), logAppEvent: vi.fn() }));

const RACE = { id: 'meia', name: 'Meia dos Descobrimentos' };

describe('loadTopic — a frase, a assinatura e a marca', () => {
  beforeEach(() => localStorage.clear());

  it('a frase na voz dela, sem números, pelo estado — com a prova concluída que subiu a carga', () => {
    // 2026-11-15 é domingo: «a prova de domingo», sem o género do nome.
    expect(loadTopicMessage({ state: 'carga', race: RACE, acuteFromRace: { raceId: 'tejo', name: 'Corrida do Tejo', date: '2026-11-15', km: 10 } }))
      .toBe('A prova de domingo subiu a tua carga desta semana. Quero falar contigo sobre os próximos dias.');
    expect(loadTopicMessage({ state: 'carga', race: RACE, acuteFromRace: { name: 'Trail da Serra' } }))
      .toBe('A prova «Trail da Serra» subiu a tua carga desta semana. Quero falar contigo sobre os próximos dias.');
    expect(loadTopicMessage({ state: 'carga', race: RACE })).toBe('Nestes 7 dias correste bem mais do que o teu habitual. Quero falar contigo sobre os próximos dias.');
    expect(loadTopicMessage({ state: 'volume', race: RACE })).toBe('Para a prova Meia dos Descobrimentos ainda corres menos do que ela pede. Quero ver contigo como chegar lá.');
    expect(loadTopicMessage({ state: 'conflito', race: RACE })).toMatch(/^Nestes 7 dias .* Quero decidir contigo o que pesa mais\.$/);
    expect(loadTopicMessage({ state: 'perfil', race: RACE, loadAlert: true })).toMatch(/Passaste o limite/);
    // Perfil escolhido dentro do limite, ou tudo bem: não há assunto.
    expect(loadTopicMessage({ state: 'perfil', race: RACE, loadAlert: false })).toBeNull();
    expect(loadTopicMessage({ state: 'ok', race: RACE })).toBeNull();
  });

  it('uma vez por estado: tratado, não volta; um estado novo (ou outra prova concluída) volta', () => {
    const carga = { state: 'carga', race: RACE };
    const sig = loadTopicSignature(carga);
    expect(sig).toBe('load:meia:carga');
    expect(loadTopicCandidate(carga, { userId: 'u1' })).toMatchObject({ signature: sig, raceId: 'meia', state: 'carga' });
    markLoadTopicHandled('u1', sig);
    expect(loadTopicCandidate(carga, { userId: 'u1' })).toBeNull();
    expect(loadTopicCandidate({ ...carga, state: 'conflito' }, { userId: 'u1' })).not.toBeNull();
    // A prova concluída só entra quando é ela a puxar a carga (loadAlert, dev-back 057e3a67).
    expect(loadTopicSignature({ ...carga, loadAlert: true, acuteFromRace: { name: 'Corrida do Tejo' } })).toBe('load:meia:carga:Corrida do Tejo');
    expect(loadTopicSignature({ ...carga, state: 'volume', acuteFromRace: { name: 'Corrida do Tejo' } })).toBe('load:meia:volume');
  });

  it('falado ou dispensado noutro dispositivo (as impressões) também conta', () => {
    const sig = 'load:meia:volume';
    expect(wasLoadTopicHandled('u1', sig, { impressionShown: new Set([`moment:${sig}`]) })).toBe(true);
    expect(wasLoadTopicHandled('u1', sig, { impressionDismissed: new Set([`alert:${sig}`]) })).toBe(true);
    expect(wasLoadTopicHandled('u1', sig, { impressionShown: new Set(), impressionDismissed: new Set() })).toBe(false);
  });
});

describe('useCarolNotices — o aviso da carga no lugar do cartão', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${TODAY}T12:00:00`));
    useAppStore.setState({
      session: { user: { id: 'u1' } }, profile: { id: 'u1', experience_level: 'basico' },
      raceEvents: [TRAIL, MEIA], runs: PATTY_RUNS, coachPlans: PATTY_PLANS, coachPlanItems: PATTY_PLAN_ITEMS,
      impressionShown: new Set(), impressionDismissed: new Set(), coachIntent: null, activeTab: 'home',
    });
  });
  afterEach(() => vi.useRealTimers());

  it('a Patty em conflito: um aviso dela; os avisos de ACWR e de volume não aparecem soltos; «Falar» abre o chat com o assunto', () => {
    const wrapper = ({ children }) => <ToastProvider>{children}</ToastProvider>;
    const { result } = renderHook(() => useCarolNotices(), { wrapper });
    const alert = result.current.alerts.find((a) => a.id === 'carga');
    expect(alert).toBeDefined();
    expect(alert.title).toBe('A tua carga de corrida');
    expect(alert.message).toMatch(/Quero decidir contigo o que pesa mais\./);
    expect(result.current.insights.filter((i) => i.id.startsWith('acwr_') || i.id.startsWith('race_volume'))).toEqual([]);

    act(() => { alert.onTalk(); });
    expect(useAppStore.getState().coachIntent).toEqual({ kind: 'load_topic', raceId: 'meia', state: 'conflito', signature: 'load:meia:conflito' });
    expect(useAppStore.getState().activeTab).toBe('coach');
  });

  it('«Dispensar» cala este estado; só se grava quando o «Anular» deixa de estar à mão (17.ª crítica, P2)', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(`${TODAY}T12:00:00`));
    const dispensado = vi.fn();
    useAppStore.setState({ logImpressionDismissed: dispensado });
    const wrapper = ({ children }) => <ToastProvider>{children}</ToastProvider>;
    const { result, rerender } = renderHook(() => useCarolNotices(), { wrapper });
    act(() => { result.current.alerts.find((a) => a.id === 'carga').onDismiss(); });
    rerender();
    expect(result.current.alerts.find((a) => a.id === 'carga')).toBeUndefined();
    expect(dispensado).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(12000); });
    rerender();
    expect(dispensado).toHaveBeenCalledWith(expect.objectContaining({ kind: 'alert', key: 'load:meia:conflito' }));
    expect(result.current.alerts.find((a) => a.id === 'carga')).toBeUndefined();
  });

  it('«Anular» repõe o aviso da carga, sem o gravar', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(`${TODAY}T12:00:00`));
    const dispensado = vi.fn();
    useAppStore.setState({ logImpressionDismissed: dispensado });
    const { fireEvent } = await import('@testing-library/react');
    const wrapper = ({ children }) => <ToastProvider>{children}</ToastProvider>;
    const { result, rerender } = renderHook(() => useCarolNotices(), { wrapper });
    act(() => { result.current.alerts.find((a) => a.id === 'carga').onDismiss(); });
    fireEvent.click([...document.querySelectorAll('button')].find((b) => b.textContent === 'Anular'));
    rerender();
    expect(result.current.alerts.find((a) => a.id === 'carga')).toBeDefined();
    act(() => { vi.advanceTimersByTime(12000); });
    expect(dispensado).not.toHaveBeenCalled();
  });
});
