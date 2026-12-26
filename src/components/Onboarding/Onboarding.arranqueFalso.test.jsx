import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { useAppStore, withProfileFields, sliceRead } from '../../store';
import { FIRST_DAY_SLICES } from '../../utils/carolWelcome';
import { supabase } from '../../lib/supabase';
import { ToastProvider } from '../shared/ToastProvider';
import Onboarding from './Onboarding';
import { shouldShowOnboarding, shouldSilentlyMarkDone } from '../../utils/onboarding';

/* Revisão de 3d4bf6bc, bloqueador: o arranque de conta nova abria a um atleta com dados e gravava por cima do
   perfil dele. Passos do revisor (guião b5): a app abre com a rede a falhar (perfil, listas e provas); a rede
   volta sem sair da app; o atleta faz o check-in do Início com dor 6. O check-in juntava os campos da
   intervenção a um perfil null (um perfil sem id), as listas estavam vazias, o arranque abria, e no fim o PATCH
   ia para o id real com dietary_restrictions e dietary_notes a null. */
vi.mock('../../lib/supabase', () => ({
  supabase: { from: vi.fn() },
  invokeEdgeFunctionWithTimeout: vi.fn(async () => ({ data: null, error: null })),
}));
vi.mock('../../lib/push', () => ({ ensurePushSubscription: vi.fn(async () => ({ ok: true })) }));
vi.mock('../../utils/trainingPlace', async (orig) => ({ ...(await orig()), searchTrainingPlaces: vi.fn(async () => []) }));

let profileUpdates;
function wireSupabase() {
  profileUpdates = [];
  supabase.from.mockImplementation((table) => {
    if (table === 'profiles') {
      return {
        update: (payload) => { profileUpdates.push(payload); const q = { eq: () => q, select: () => Promise.resolve({ data: [{ id: 'user-1' }], error: null }), then: (r, j) => Promise.resolve({ error: null }).then(r, j) }; return q; },
        // O check-in com o perfil por ler lê o estado da intervenção no servidor (revisão de ed155713): nenhuma.
        select: () => { const q = { eq: () => q, maybeSingle: () => Promise.resolve({ data: { id: 'user-1', coach_intervention_status: null, coach_intervention_reason: null }, error: null }) }; return q; },
      };
    }
    if (table === 'daily_checkins') {
      return { upsert: (row) => ({ select: () => ({ single: () => Promise.resolve({ data: { id: 'c1', ...row }, error: null }) }) }) };
    }
    const q = { select: () => q, eq: () => q, order: () => q, insert: () => q, update: () => q, delete: () => q, single: () => q, maybeSingle: () => q, then: (r, j) => Promise.resolve({ data: [], error: null }).then(r, j) };
    return q;
  });
}

const FALHOU_TUDO = { profile: true, training: true, meals: true, bodyAssessments: true, raceEvents: true, coachPlans: true, coachPlanItems: true };

beforeEach(() => {
  localStorage.clear();
  supabase.from.mockReset();
  wireSupabase();
  // 1. A app abriu com a rede a falhar: sem perfil, listas vazias, tudo falhado, e o carregamento acabou.
  useAppStore.setState({
    profile: null, session: { user: { id: 'user-1' } }, dataPending: false, failedSlices: { ...FALHOU_TUDO },
    runs: [], meals: [], gymSessions: [], bodyAssessments: [], raceEvents: [], coachNotes: [], dailyCheckins: [],
    activeTab: 'home', onboardingOpen: false,
  });
});

const estado = () => { const s = useAppStore.getState(); return { profile: s.profile, runs: s.runs, meals: s.meals, gymSessions: s.gymSessions, bodyAssessments: s.bodyAssessments, raceEvents: s.raceEvents, failedSlices: s.failedSlices }; };

describe('o arranque falso depois de uma falha de rede', () => {
  it('os passos do revisor até ao pedido: o check-in com dor 6 não cria perfil, o arranque não abre, e nada grava por cima do perfil', async () => {
    // 2. A rede volta (o mock responde) e 3. o check-in com dor 6.
    let r;
    await act(async () => { r = await useAppStore.getState().saveDailyCheckin({ sleep: 3, energy: 3, stress: 3, pain: 6 }); });
    expect(r.ok).toBe(true);
    // A intervenção foi aberta no servidor, mas sem perfil lido o store não inventa um.
    expect(profileUpdates).toEqual([expect.objectContaining({ coach_intervention_status: 'needed' })]);
    expect(useAppStore.getState().profile).toBeNull();

    // A porta do arranque, como no App: só abre se shouldShowOnboarding disser que sim.
    const precisa = shouldShowOnboarding(estado());
    expect(precisa).toBe(false);
    if (precisa) {
      render(<ToastProvider><Onboarding onDone={() => {}} /></ToastProvider>);
      for (let i = 0; i < 15 && screen.queryByTestId('onboarding'); i += 1) {
        const nomes = ['Vamos a isso', 'Ainda não tenho prova marcada', 'Ver o Início primeiro', 'Saltar', 'Continuar'];
        const b = nomes.map((n) => screen.queryByRole('button', { name: n })).find(Boolean);
        if (!b) break;
        fireEvent.click(b);
        await act(async () => { await new Promise((res) => setTimeout(res, 20)); });
      }
    }
    await act(async () => { await new Promise((res) => setTimeout(res, 50)); });
    // Nenhum pedido do arranque: nem a marca, nem as restrições a null.
    expect(profileUpdates.some((u) => 'onboarding_done' in u || 'dietary_restrictions' in u || 'dietary_notes' in u)).toBe(false);
  });

  it('a regra: sem perfil com id, ou com uma lista do primeiro dia falhada, nem arranque nem marca em silêncio', () => {
    const vazio = { runs: [], meals: [], gymSessions: [], bodyAssessments: [], raceEvents: [] };
    expect(shouldShowOnboarding({ ...vazio, profile: { coach_intervention_status: 'needed' } })).toBe(false);
    expect(shouldShowOnboarding({ ...vazio, profile: { id: 'user-1' }, failedSlices: { raceEvents: true } })).toBe(false);
    expect(shouldSilentlyMarkDone({ ...vazio, runs: [{ id: 'r' }], profile: { coach_intervention_status: 'needed' } })).toBe(false);
    expect(shouldSilentlyMarkDone({ ...vazio, runs: [{ id: 'r' }], profile: { id: 'user-1' }, failedSlices: { meals: true } })).toBe(false);
    // O contrário: conta nova a sério, tudo lido, abre; com dados, marca em silêncio. Uma fatia de fora (água) não conta.
    expect(shouldShowOnboarding({ ...vazio, profile: { id: 'user-1' }, failedSlices: { waterLogs: true } })).toBe(true);
    expect(shouldSilentlyMarkDone({ ...vazio, runs: [{ id: 'r' }], profile: { id: 'user-1' } })).toBe(true);
  });

  /* Revisão de ed155713: com as listas presas, o fim do prazo (45 s) abria o arranque a quem tem dados. Só abre com as
     listas do primeiro dia chegadas mesmo (sliceRead). Uma lida e com a releitura falhada conta como lida. */
  it('a regra estrita: só abre com as listas do primeiro dia chegadas; lidas antes, uma releitura falhada não tira', () => {
    const vazio = { runs: [], meals: [], gymSessions: [], bodyAssessments: [], raceEvents: [] };
    expect(shouldShowOnboarding({ ...vazio, profile: { id: 'user-1' }, firstDayRead: false })).toBe(false);
    expect(shouldShowOnboarding({ ...vazio, profile: { id: 'user-1' }, firstDayRead: true })).toBe(true);
    const presas = { dataPending: false, loadedSlices: { profile: true }, failedSlices: {}, readSlices: { profile: true } };
    expect(sliceRead(presas, FIRST_DAY_SLICES)).toBe(false);
    const lidas = Object.fromEntries(FIRST_DAY_SLICES.map((k) => [k, true]));
    expect(sliceRead({ ...presas, readSlices: lidas, failedSlices: { meals: true } }, FIRST_DAY_SLICES)).toBe(true);
    expect(shouldShowOnboarding({ ...vazio, profile: { id: 'user-1' }, failedSlices: { meals: true }, readSlices: lidas, firstDayRead: true })).toBe(true);
  });

  it('no store, nunca se juntam campos a um perfil sem id', () => {
    expect(withProfileFields(null, { a: 1 })).toBeNull();
    expect(withProfileFields({ coach_intervention_status: 'x' }, { a: 1 })).toEqual({ coach_intervention_status: 'x' });
    expect(withProfileFields({ id: 'u', b: 2 }, { a: 1 })).toEqual({ id: 'u', b: 2, a: 1 });
  });

  it('o primeiro arranque não manda null nas restrições que não leu', async () => {
    useAppStore.setState({ profile: { id: 'user-1', dietary_restrictions: null }, failedSlices: {} });
    const onDone = vi.fn();
    render(<ToastProvider><Onboarding onDone={onDone} /></ToastProvider>);
    for (let i = 0; i < 15 && !onDone.mock.calls.length; i += 1) {
      const nomes = ['Vamos a isso', 'Ainda não tenho prova marcada', 'Ver o Início primeiro', 'Saltar', 'Continuar'];
      const b = nomes.map((n) => screen.queryByRole('button', { name: n })).find(Boolean);
      if (!b) break;
      fireEvent.click(b);
      await act(async () => { await new Promise((res) => setTimeout(res, 20)); });
    }
    await waitFor(() => expect(profileUpdates.some((u) => u.onboarding_done === true)).toBe(true));
    const pedido = profileUpdates.find((u) => u.onboarding_done === true);
    expect('dietary_restrictions' in pedido).toBe(false);
    expect('dietary_notes' in pedido).toBe(false);
  });

  /* Revisão de ed155713: o primeiro arranque também semeia do perfil lido; tirada uma restrição ou a nota já lidas, o
     PATCH ia sem elas e a base ficava com ["vegetariano"]. Vai null, também ao repetir depois de uma gravação falhada. */
  it('primeiro arranque com restrição e nota lidas, tiradas: vão null, também no repetir depois de uma falha', async () => {
    let falhar = true;
    supabase.from.mockImplementation((table) => {
      if (table === 'profiles') {
        return { update: (payload) => { profileUpdates.push(payload); const erro = falhar ? new Error('rede') : null; falhar = false; const q = { eq: () => q, select: () => Promise.resolve({ data: erro ? null : [{ id: 'user-1' }], error: erro }), then: (r, j) => Promise.resolve({ error: erro }).then(r, j) }; return q; } };
      }
      const q = { select: () => q, eq: () => q, order: () => q, insert: () => q, update: () => q, delete: () => q, single: () => q, maybeSingle: () => q, then: (r, j) => Promise.resolve({ data: [], error: null }).then(r, j) };
      return q;
    });
    useAppStore.setState({ profile: { id: 'user-1', display_name: 'Rui', dietary_restrictions: ['vegetariano'], dietary_notes: 'Sem lactose' }, failedSlices: {} });
    const onDone = vi.fn();
    render(<ToastProvider><Onboarding onDone={onDone} /></ToastProvider>);
    let tirou = false;
    const andar = async () => {
      for (let i = 0; i < 15 && !onDone.mock.calls.length; i += 1) {
        const notas = screen.queryByLabelText(/Mais alguma coisa\?/);
        if (notas && !tirou) {
          tirou = true;
          screen.getByTestId('onboarding').querySelectorAll('[aria-pressed="true"]').forEach((b) => fireEvent.click(b));
          fireEvent.change(notas, { target: { value: '' } });
        }
        const nomes = ['Vamos a isso', 'Ainda não tenho prova marcada', 'Ver o Início primeiro', 'Saltar', 'Continuar'];
        const b = nomes.map((n) => screen.queryByRole('button', { name: n })).find(Boolean);
        if (!b) break;
        const fim = b.textContent === 'Ver o Início primeiro';
        fireEvent.click(b);
        await act(async () => { await new Promise((res) => setTimeout(res, 20)); });
        if (fim) break;
      }
    };
    await andar();
    expect(tirou).toBe(true);
    await waitFor(() => expect(profileUpdates.length).toBeGreaterThan(0));
    await act(async () => { await new Promise((res) => setTimeout(res, 50)); });
    const antes = profileUpdates.length;
    profileUpdates.forEach((u) => expect(u).toMatchObject({ dietary_restrictions: null, dietary_notes: null }));
    // A gravação falhou: o fim repete-se e manda o mesmo.
    fireEvent.click(screen.getByRole('button', { name: 'Ver o Início primeiro' }));
    await waitFor(() => expect(profileUpdates.length).toBeGreaterThan(antes));
    expect(profileUpdates.at(-1)).toMatchObject({ dietary_restrictions: null, dietary_notes: null });
  });

  /* Revisão de 53b6b62d: marcada uma restrição, o fim manda-a e a resposta perde-se (o servidor pode tê-la gravado);
     volta atrás, tira-a e acaba: o segundo pedido ia sem o campo, e a restrição ficava na base. Vai null. */
  it('mandada numa tentativa sem resposta e tirada depois: o pedido seguinte leva-a a null', async () => {
    let falhar = true;
    supabase.from.mockImplementation((table) => {
      if (table === 'profiles') {
        return { update: (payload) => { profileUpdates.push(payload); const erro = falhar ? new Error('rede') : null; const q = { eq: () => q, select: () => Promise.resolve({ data: erro ? null : [{ id: 'user-1' }], error: erro }), then: (r, j) => Promise.resolve({ error: erro }).then(r, j) }; return q; } };
      }
      const q = { select: () => q, eq: () => q, order: () => q, insert: () => q, update: () => q, delete: () => q, single: () => q, maybeSingle: () => q, then: (r, j) => Promise.resolve({ data: [], error: null }).then(r, j) };
      return q;
    });
    useAppStore.setState({ profile: { id: 'user-1', display_name: 'Rui' }, failedSlices: {} });
    const onDone = vi.fn();
    render(<ToastProvider><Onboarding onDone={onDone} /></ToastProvider>);
    const passo = async (b) => { fireEvent.click(b); await act(async () => { await new Promise((res) => setTimeout(res, 20)); }); };
    const nomes = ['Vamos a isso', 'Ainda não tenho prova marcada', 'Ver o Início primeiro', 'Saltar', 'Continuar'];
    let marcou = false;
    for (let i = 0; i < 15; i += 1) {
      const notas = screen.queryByLabelText(/Mais alguma coisa\?/);
      if (notas && !marcou) {
        marcou = true;
        fireEvent.click(screen.getByRole('button', { name: /^Vegetariano/ }));
        fireEvent.change(notas, { target: { value: 'Sem lactose' } });
      }
      const b = nomes.map((n) => screen.queryByRole('button', { name: n })).find(Boolean);
      if (!b) break;
      const fim = b.textContent === 'Ver o Início primeiro';
      await passo(b);
      if (fim) break;
    }
    expect(marcou).toBe(true);
    await waitFor(() => expect(profileUpdates.length).toBeGreaterThan(0));
    await act(async () => { await new Promise((res) => setTimeout(res, 50)); });
    expect(profileUpdates[0]).toMatchObject({ dietary_restrictions: ['vegetariano'], dietary_notes: 'Sem lactose' });
    falhar = false;
    // Volta atrás até às restrições, tira-as e acaba.
    for (let i = 0; i < 10 && !screen.queryByLabelText(/Mais alguma coisa\?/); i += 1) {
      await passo(screen.getByRole('button', { name: /Voltar|Anterior/ }));
    }
    screen.getByTestId('onboarding').querySelectorAll('[aria-pressed="true"]').forEach((b) => fireEvent.click(b));
    fireEvent.change(screen.getByLabelText(/Mais alguma coisa\?/), { target: { value: '' } });
    const antes = profileUpdates.length;
    for (let i = 0; i < 10 && profileUpdates.length === antes; i += 1) {
      const b = nomes.map((n) => screen.queryByRole('button', { name: n })).find(Boolean);
      if (!b) break;
      await passo(b);
    }
    await waitFor(() => expect(profileUpdates.length).toBeGreaterThan(antes));
    expect(profileUpdates.at(-1)).toMatchObject({ dietary_restrictions: null, dietary_notes: null });
  });

  it('o contrário: sem tentativa falhada, o que nunca se mandou nem se leu não vai', async () => {
    supabase.from.mockImplementation((table) => {
      if (table === 'profiles') {
        return { update: (payload) => { profileUpdates.push(payload); const q = { eq: () => q, select: () => Promise.resolve({ data: [{ id: 'user-1' }], error: null }), then: (r, j) => Promise.resolve({ error: null }).then(r, j) }; return q; } };
      }
      const q = { select: () => q, eq: () => q, order: () => q, insert: () => q, update: () => q, delete: () => q, single: () => q, maybeSingle: () => q, then: (r, j) => Promise.resolve({ data: [], error: null }).then(r, j) };
      return q;
    });
    useAppStore.setState({ profile: { id: 'user-1', display_name: 'Rui' }, failedSlices: {} });
    const onDone = vi.fn();
    render(<ToastProvider><Onboarding onDone={onDone} /></ToastProvider>);
    const nomes = ['Vamos a isso', 'Ainda não tenho prova marcada', 'Ver o Início primeiro', 'Saltar', 'Continuar'];
    for (let i = 0; i < 15 && !profileUpdates.length; i += 1) {
      const b = nomes.map((n) => screen.queryByRole('button', { name: n })).find(Boolean);
      if (!b) break;
      fireEvent.click(b);
      await act(async () => { await new Promise((res) => setTimeout(res, 20)); });
    }
    await waitFor(() => expect(profileUpdates.length).toBeGreaterThan(0));
    expect('dietary_restrictions' in profileUpdates.at(-1)).toBe(false);
    expect('dietary_notes' in profileUpdates.at(-1)).toBe(false);
  });
});
