import React from 'react';
import { render, screen, fireEvent, cleanup, act, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { useAppStore } from '../../store';
import { setDesignV2 } from '../../utils/designV2';
import { dayDraftKey } from '../../utils/formDraftPersistence';
import { ToastProvider } from './ToastProvider';
import GymRegistration from '../Gym/GymRegistration';
import MealRegistration from '../Nutrition/MealRegistration';
import BodyRegistration from '../Body/BodyRegistration';
import RunRegistration from '../Run/RunRegistration';

/* Revisão da 10.ª crítica · «Registar neste dia» abre vazio para esse dia: o rascunho livre, de outro
   dia, não se aplica, não se reescreve e não se apaga. */
vi.mock('../../lib/supabase', () => {
  const q = new Proxy({}, { get: (_, k) => {
    if (k === 'then') return (r, j) => Promise.resolve({ data: [], error: null }).then(r, j);
    if (k === 'maybeSingle' || k === 'single') return async () => ({ data: null, error: null });
    return () => q;
  } });
  return {
    supabase: { from: () => q, rpc: async () => ({ data: null, error: null }), auth: { getSession: vi.fn(async () => ({ data: { session: null } })) } },
    invokeEdgeFunctionWithTimeout: vi.fn(async () => ({ data: null, error: null })),
  };
});

const HOJE = '2026-12-09';
const ONTEM = '2026-12-08';
const FORMS = {
  ginasio: { Form: GymRegistration, base: 'treino-rascunho', data: 'date', campo: 'gr-nome-da-sessao-opcional-ex', rascunho: { name: 'Pernas de hoje', durationStr: '50' }, texto: 'Pernas de hoje' },
  corrida: { Form: RunRegistration, base: 'corrida-rascunho', data: 'runDate', campo: 'rr-nome-da-corrida', rascunho: { runName: 'Volta de hoje' }, texto: 'Volta de hoje' },
  refeicao: { Form: MealRegistration, base: 'refeicao-rascunho', data: 'date', campo: 'mr-observacoes-opcional-ex-big-mac-bi', rascunho: { notes: 'Almoço de hoje' }, texto: 'Almoço de hoje' },
  corpo: { Form: BodyRegistration, base: 'avaliacao-rascunho', data: 'date', campo: 'br-observacoes-opcional-ex-em-jejum-a', rascunho: { notes: 'Pesagem de hoje', metrics: { weight_kg: '70' } }, texto: 'Pesagem de hoje' },
};
const chave = (base) => `ironcoach:u:u1:${base}:nova`;
const abre = (Form, props = {}) => {
  const r = render(<ToastProvider><Form onClose={vi.fn()} {...props} /></ToastProvider>);
  const mao = screen.queryByRole('button', { name: /^Preencher à mão/ });
  if (mao) fireEvent.click(mao);
  return r;
};
const dia = () => document.querySelector('input[type="date"]');

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date(`${HOJE}T10:30:00`));
  window.localStorage.clear();
  useAppStore.setState({
    runs: [], gymSessions: [], meals: [], bodyAssessments: [], raceEvents: [], coachPlans: [], coachPlanItems: [],
    profile: { id: 'u1' }, session: { user: { id: 'u1' } }, planItemPrefill: null, runRacePrefill: null,
  });
  act(() => setDesignV2(true));
});
afterEach(() => { cleanup(); act(() => setDesignV2(false)); vi.useRealTimers(); });

describe.each(Object.entries(FORMS))('registar num dia escolhido: %s', (_, { Form, base, data, campo, rascunho, texto }) => {
  const livre = { ...rascunho, [data]: HOJE };

  it('abre vazio nesse dia, e o rascunho de hoje fica como estava, mesmo depois de escrever', async () => {
    localStorage.setItem(chave(base), JSON.stringify(livre));
    abre(Form, { dateIso: ONTEM });
    expect(dia()).toHaveValue(ONTEM);
    const el = document.getElementById(campo);
    expect(el).not.toHaveValue(texto);
    fireEvent.change(el, { target: { value: 'De ontem' } });
    await act(async () => { await vi.advanceTimersByTimeAsync(700); });
    expect(JSON.parse(localStorage.getItem(chave(base)))).toEqual(livre);
    // O que se escreveu fica no rascunho desse dia, e volta com ele.
    expect(JSON.parse(localStorage.getItem(`${chave(base)}:dia-${ONTEM}`))[data]).toBe(ONTEM);
    cleanup();
    abre(Form, { dateIso: ONTEM });
    expect(document.getElementById(campo)).toHaveValue('De ontem');
  });

  it('o registo livre continua a trazer o rascunho de hoje', () => {
    localStorage.setItem(chave(base), JSON.stringify(livre));
    abre(Form);
    expect(document.getElementById(campo)).toHaveValue(texto);
    expect(dia()).toHaveValue(HOJE);
  });
});

it('um rascunho livre que já era desse dia continua-se nele', () => {
  const k = chave('treino-rascunho');
  localStorage.setItem(k, JSON.stringify({ date: ONTEM, name: 'x' }));
  expect(dayDraftKey(k, ONTEM)).toBe(k);
  expect(dayDraftKey(k, HOJE)).toBe(`${k}:dia-${HOJE}`);
});

describe('Corpo: a hora e as outras medidas', () => {
  const hora = () => document.getElementById('br-hora-da-avaliacao');
  it('um rascunho de outro dia sem hora fica por preencher; o de hoje abre com a de agora', () => {
    localStorage.setItem(chave('avaliacao-rascunho'), JSON.stringify({ date: ONTEM, assessmentTime: '', metrics: { weight_kg: '70' } }));
    abre(BodyRegistration);
    expect(dia()).toHaveValue(ONTEM);
    expect(hora()).toHaveValue('');
    cleanup();
    localStorage.setItem(chave('avaliacao-rascunho'), JSON.stringify({ date: HOJE, assessmentTime: '', metrics: { weight_kg: '70' } }));
    abre(BodyRegistration);
    expect(hora()).toHaveValue('10:30');
  });

  it('um valor impossível nas «Outras medidas» fechadas abre o grupo e leva lá o foco', async () => {
    abre(BodyRegistration);
    fireEvent.change(document.getElementById('br-weight_kg'), { target: { value: '70' } });
    const grupo = screen.getByTestId('body-reg-others');
    fireEvent.click(grupo);
    fireEvent.change(document.getElementById('br-body_fat_pct'), { target: { value: '99' } });
    fireEvent.click(grupo);
    expect(document.getElementById('br-body_fat_pct')).toBeNull();
    fireEvent.click(screen.getAllByRole('button', { name: /^(Guardar|Registar|Analisar)/ }).at(-1));
    await waitFor(() => expect(document.getElementById('br-body_fat_pct')).toHaveFocus());
    expect(grupo).toHaveAttribute('aria-expanded', 'true');
  });
});
