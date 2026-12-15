import React from 'react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen, fireEvent, cleanup, act, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { useAppStore } from '../../store';
import { setDesignV2 } from '../../utils/designV2';
import { ToastProvider, useToast } from './ToastProvider';
import UnsavedChangesModal from './UnsavedChangesModal';
import Layout from '../Layout/Layout';
import Perfil from '../Perfil/Perfil';
import RunAgenda from '../Run/RunAgenda';
import RunRegistration from '../Run/RunRegistration';
import BodyRegistration from '../Body/BodyRegistration';
import GymRegistration from '../Gym/GymRegistration';
import MealRegistration from '../Nutrition/MealRegistration';
import CoachMemoryCard from '../Perfil/CoachMemoryCard';
import { FieldInput } from './registration/Field';

/* 18.ª crítica (cobertura total): os P1 e os temas transversais. */
vi.mock('./ReportIssueButton', () => ({ default: () => null }));
vi.mock('./BugNotificationsHandler', () => ({ default: () => null }));
vi.mock('../../utils/firstRecord', () => ({ firstRecordMoment: () => null }));
const mocks = vi.hoisted(() => ({ invoke: vi.fn(), write: vi.fn() }));
vi.mock('../../lib/supabase', () => {
  const falha = { data: null, error: { message: 'Failed to fetch' } };
  const q = (escrita = false) => {
    const o = {};
    for (const m of ['select', 'eq', 'order', 'limit', 'gte', 'lte', 'in', 'is', 'not', 'neq']) o[m] = () => o;
    for (const m of ['single', 'maybeSingle']) o[m] = async () => (escrita ? falha : { data: null, error: null });
    for (const m of ['update', 'insert', 'upsert', 'delete']) o[m] = (...a) => { mocks.write(m, ...a); return q(true); };
    o.then = (r, j) => Promise.resolve(escrita ? falha : { data: [], error: null }).then(r, j);
    return o;
  };
  return {
    supabase: { from: () => q(), rpc: async () => ({ data: [], error: null }), auth: { getSession: async () => ({ data: { session: null } }) }, storage: { from: () => ({ list: async () => ({ data: [] }) }) } },
    invokeEdgeFunctionWithTimeout: (...a) => mocks.invoke(...a),
  };
});

beforeEach(() => {
  window.localStorage.clear();
  mocks.invoke.mockReset().mockResolvedValue({ data: null, error: 'Falhou.' });
  mocks.write.mockReset();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  useAppStore.setState({
    profile: { id: 'u1', display_name: 'Atleta', gender: 'M', height_cm: 180, weight_kg: 81 }, session: { user: { id: 'u1', email: 'a@b.pt' } },
    runs: [], meals: [], gymSessions: [], bodyAssessments: [], raceEvents: [], coachPlans: [], coachPlanItems: [], shoes: [], coachNotes: [], pantryFoods: [],
    activeTab: 'home', openCreationMode: null, navGuard: null, editingRaceId: null, editingRunId: null, planItemPrefill: null, runRacePrefill: null,
  });
  act(() => setDesignV2(true));
});
afterEach(() => { cleanup(); act(() => setDesignV2(false)); vi.restoreAllMocks(); vi.useRealTimers(); });

const monta = (ui) => render(<ToastProvider>{ui}</ToastProvider>);
const el = (id) => document.getElementById(id);
const escreve = (e, value) => fireEvent.change(e, { target: { value } });
const css = (p) => readFileSync(resolve(process.cwd(), p), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

describe('P1 · Memória: cores do tema, legíveis nos três', () => {
  it('«escrito por ti» e o texto da nota usam --v2-ink2/--v2-ink, sem cores fixas', () => {
    useAppStore.setState({ coachNotes: [{ id: 'n1', category: 'outro', note: 'Gosto de correr cedo', source: 'atleta' }], reloadCoachNotes: vi.fn() });
    monta(<CoachMemoryCard />);
    const quem = screen.getByText('escrito por ti');
    const nota = screen.getByText('Gosto de correr cedo');
    expect(quem.getAttribute('style') || '').not.toMatch(/rgb/);
    expect(nota.getAttribute('style') || '').not.toMatch(/rgb/);
    const c = css('src/styles/v2-perfil.css');
    expect(c).toMatch(new RegExp(`\\.${quem.className.split(' ')[0]} \\{[^}]*color: var\\(--v2-ink2\\)`));
    expect(c).toMatch(new RegExp(`\\.${nota.className.split(' ')[0]} \\{[^}]*color: var\\(--v2-ink\\)`));
  });
});
