import React from 'react';
import { render, screen, fireEvent, waitFor, act, cleanup } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { useAppStore } from '../../store';
import { setDesignV2 } from '../../utils/designV2';
import { todayISO, addDaysISO } from '../../lib/utils';
import { ToastProvider } from './ToastProvider';
import Perfil from '../Perfil/Perfil';
import RunAgenda from '../Run/RunAgenda';
import RunRegistration from '../Run/RunRegistration';
import MealRegistration from '../Nutrition/MealRegistration';

/* 10.ª crítica, P2 · o foco depois de uma gravação que falhou, e o erro antigo que sai da barra. */
const mocks = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('../../lib/supabase', () => {
  const falha = { data: null, error: { message: 'rede' } };
  const q = (escrita = false) => {
    const o = {};
    for (const m of ['select', 'eq', 'order', 'limit', 'gte', 'lte', 'in', 'is', 'not', 'neq']) o[m] = () => o;
    for (const m of ['single', 'maybeSingle']) o[m] = async () => (escrita ? falha : { data: null, error: null });
    for (const m of ['update', 'insert', 'upsert', 'delete']) o[m] = () => q(true);
    o.then = (r, j) => Promise.resolve(escrita ? falha : { data: [], error: null }).then(r, j);
    return o;
  };
  return {
    supabase: { from: () => q(), rpc: async () => ({ data: null, error: null }), auth: { getSession: async () => ({ data: { session: null } }) }, storage: { from: () => ({ list: async () => ({ data: [] }) }) } },
    invokeEdgeFunctionWithTimeout: mocks.invoke,
  };
});

beforeEach(() => {
  window.localStorage.clear();
  mocks.invoke.mockReset();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  useAppStore.setState({
    profile: { id: 'u1', display_name: 'Atleta', gender: 'M', height_cm: 180, weight_kg: 81 }, session: { user: { id: 'u1', email: 'a@b.pt' } },
    runs: [], meals: [], gymSessions: [], bodyAssessments: [], raceEvents: [], coachPlans: [], coachPlanItems: [], shoes: [], coachNotes: [],
    navGuard: null, editingRaceId: null, editingRunId: null, planItemPrefill: null, runRacePrefill: null, pantryFoods: [],
  });
  act(() => setDesignV2(true));
});
afterEach(() => { cleanup(); act(() => setDesignV2(false)); vi.restoreAllMocks(); });

// Como no browser: o botão que se desativa ao gravar larga o foco.
const tocarEPerderOFoco = (b) => { b.focus(); fireEvent.click(b); b.blur(); };

describe('o foco depois de falhar', () => {
  it('Perfil: volta ao «Guardar alterações»', async () => {
    render(<ToastProvider><Perfil /></ToastProvider>);
    fireEvent.change(document.getElementById('perfil-altura'), { target: { value: '181' } });
    const guardar = document.getElementById('perfil-guardar');
    tocarEPerderOFoco(guardar);
    await screen.findByText(/as alterações não ficaram guardadas/);
    await waitFor(() => expect(guardar).toHaveFocus());
  });

  it('Prova: volta ao «Guardar prova»', async () => {
    const r = { id: 'r1', date: addDaysISO(todayISO(), 30), name: 'Corrida do Tejo', location: 'Lisboa', race_type: 'estrada', distance_km: 10, experience_level: 'medio', race_priority: 'a', target_time: '55:00', target_time_seconds: 3300, target_pace_seconds_per_km: 330, status: 'planeada' };
    useAppStore.setState({ raceEvents: [r], editingRaceId: 'r1' });
    render(<ToastProvider><RunAgenda onClose={() => {}} /></ToastProvider>);
    fireEvent.change(screen.getByDisplayValue('Corrida do Tejo'), { target: { value: 'Corrida do Douro' } });
    await waitFor(() => expect(document.activeElement.tagName).toBe('H1')); // o foco ao abrir
    const guardar = document.getElementById('ra-guardar');
    tocarEPerderOFoco(guardar);
    await screen.findByText(/a prova não ficou guardada/);
    await waitFor(() => expect(guardar).toHaveFocus());
  });

  it('Refeição: adicionar um alimento pelo «+» do teclado volta ao nome', () => {
    render(<MealRegistration onClose={() => {}} />);
    fireEvent.click(screen.getByTestId('meal-reg-manual'));
    const nome = screen.getByLabelText('Nome do alimento a adicionar');
    fireEvent.change(nome, { target: { value: 'arroz' } });
    const mais = screen.getByRole('button', { name: 'Adicionar alimento' });
    mais.focus();
    fireEvent.click(mais);
    expect(nome).toHaveFocus();
  });
});

describe('a Corrida', () => {
  it('o erro de uma gravação antiga sai quando se mexe no formulário', async () => {
    mocks.invoke.mockResolvedValue({ data: null, error: { message: 'rede' } });
    render(<RunRegistration onClose={() => {}} />);
    const mao = screen.queryByTestId('v2-reg-manual');
    if (mao) fireEvent.click(mao);
    fireEvent.change(document.getElementById('rr-distancia'), { target: { value: '8' } });
    fireEvent.change(document.getElementById('rr-duracao'), { target: { value: '48:00' } });
    fireEvent.change(document.getElementById('rr-tipo-de-treino'), { target: { value: 'continuo' } });
    fireEvent.click(screen.getByTestId('v2-runreg-save'));
    await screen.findByRole('button', { name: /Tentar de novo/ });
    fireEvent.change(document.getElementById('rr-distancia'), { target: { value: '9' } });
    await waitFor(() => expect(screen.queryByRole('button', { name: /Tentar de novo/ })).toBeNull());
  });
});
