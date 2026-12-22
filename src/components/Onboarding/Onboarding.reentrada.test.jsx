import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { addDaysISO, todayISO } from '../../lib/utils';
import { useAppStore } from '../../store';
import { supabase } from '../../lib/supabase';
import { ToastProvider } from '../shared/ToastProvider';
import Onboarding from './Onboarding';
import { shouldShowOnboarding, shouldSilentlyMarkDone, onboardingLocalKey } from '../../utils/onboarding';

/* A tabela completa da reentrada (revisão 2 da 19.ª, grave 1): a tabela está em Onboarding.jsx, por cima de
   mergeNotes. Cada linha dela tem aqui um caso. */
// Mesmo padrão de mock de RunAgenda.test.jsx/Coach.test.jsx: supabase.from é
// um vi.fn() reconfigurável, para se poder inspecionar o que cada tabela
// recebeu.
vi.mock('../../lib/supabase', () => ({
  supabase: { from: vi.fn() },
  invokeEdgeFunctionWithTimeout: vi.fn(),
}));
// Ligar as notificações subscreve o push (18.ª crítica): aqui o browser deixa.
vi.mock('../../lib/push', () => ({ ensurePushSubscription: vi.fn(async () => ({ ok: true })) }));
// A cidade escrita procura-se ao gravar (18.ª crítica): sem rede nos testes.
vi.mock('../../utils/trainingPlace', async (orig) => ({
  ...(await orig()),
  searchTrainingPlaces: vi.fn(async () => [{ id: 1, label: 'Lisboa', lat: 38.72, lon: -9.14, altitudeM: 60 }]),
}));

let profileUpdates;
let coachNoteInserts;
let raceInserts;
let coachNoteUpdates;
let coachNoteDeletes;
let raceUpdates;

function wireSupabase({ profilesError = null, raceError = null, noteError = null } = {}) {
  profileUpdates = [];
  coachNoteInserts = [];
  raceInserts = [];
  coachNoteUpdates = [];
  coachNoteDeletes = [];
  raceUpdates = [];
  supabase.from.mockImplementation((table) => {
    if (table === 'profiles') {
      return {
        update: (payload) => {
          profileUpdates.push(payload);
          // A coluna em falta (42703) só recusa o pedido que a leva; o repetido sem ela passa.
          const erro = profilesError && (profilesError.code !== '42703' || 'onboarding_done' in payload) ? profilesError : null;
          return { eq: () => Promise.resolve({ error: erro }) };
        },
      };
    }
    if (table === 'coach_notes') {
      return {
        insert: (row) => { coachNoteInserts.push(row); return Promise.resolve({ error: noteError }); },
        update: (patch) => ({ eq: (_c, id) => { coachNoteUpdates.push({ id, ...patch }); return Promise.resolve({ error: noteError }); } }),
        delete: () => {
          const q = { eq: (c, v) => { if (c === 'id') coachNoteDeletes.push(v); return q; }, then: (r) => Promise.resolve({ error: noteError }).then(r) };
          return q;
        },
        select: () => ({ eq: () => ({ order: () => Promise.resolve({ data: [], error: null }) }) }),
      };
    }
    if (table === 'race_events') {
      return {
        update: (patch) => {
          const q = {
            eq: (c, v) => { if (c === 'id') raceUpdates.push({ id: v, ...patch }); return q; },
            select: () => ({ single: () => Promise.resolve({ data: { id: raceUpdates.at(-1)?.id, ...patch }, error: null }) }),
          };
          return q;
        },
        insert: (row) => {
          raceInserts.push(row);
          return {
            select: () => ({
              single: () => Promise.resolve(
                raceError ? { data: null, error: raceError } : { data: { id: 'race-nova', ...row }, error: null },
              ),
            }),
          };
        },
      };
    }
    return { select: () => ({ eq: () => ({ order: () => Promise.resolve({ data: [], error: null }) }) }) };
  });
}

function seedStore(profile = { id: 'user-1' }) {
  useAppStore.setState({
    profile,
    session: { user: { id: 'user-1' } },
    coachNotes: [],
    raceEvents: [],
    runs: [], meals: [], gymSessions: [], bodyAssessments: [],
    activeTab: 'home',
    openCreationMode: null,
    racePrefill: null,
    onboardingOpen: false,
  });
}

// Uma prova daqui a mais de um ano: mais de três anos já não passa (11.ª crítica).
const PROXIMA = addDaysISO(todayISO(), 400);

const renderOnboarding = (props = {}) =>
  render(<ToastProvider><Onboarding {...props} /></ToastProvider>);

const passo = () => screen.getByTestId('onboarding').dataset.step;
// Sem objetivo ou sem «Há quanto tempo corres?» (10.ª e 11.ª críticas), «Continuar» não avança: quem não responde toca em «Saltar».
const clicar = (nome) => {
  const semObjetivo = nome === 'Continuar' && ['objetivo', 'como-corres'].includes(passo()) && !document.querySelector('.v2-arr-opt[aria-pressed="true"]');
  fireEvent.click(screen.getByRole('button', { name: semObjetivo ? 'Saltar' : nome }));
};

/* Anda do primeiro ecrã até ao Fecho, sempre pelo botão principal de cada passo. */
function percorrerTudo() {
  clicar('Vamos a isso');        // 1 · quem é a Carol
  clicar('Continuar');           // 2 · quem és
  clicar('Continuar');           // 3 · objetivo
  clicar('Continuar');           // 4 · como corres
  clicar('Continuar');           // 5 · como comes
  clicar('Continuar');           // 6 · memórias
  clicar('Continuar');           // 7 · alertas
  clicar('Continuar');           // 8 · a tua prova
}

beforeEach(() => {
  localStorage.clear();
  supabase.from.mockReset();
  wireSupabase();
  seedStore();
});


const irPara = (chave) => { for (let i = 0; i < 10 && passo() !== chave; i += 1) clicar('Continuar'); expect(passo()).toBe(chave); };
const prova = { id: 'race-1', name: 'Atlantic Cliff', date: addDaysISO(todayISO(), 60), distance_km: 10, race_type: 'estrada', location: 'Sintra', target_time: '55:00', status: 'agendada' };
const abre = (coachNotes, raceEvents = []) => {
  seedStore({ id: 'user-1', onboarding_done: true });
  useAppStore.setState({ coachNotes, raceEvents });
  return renderOnboarding({ reentry: true, onDone: vi.fn() });
};
const esperar = (ms) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const KEY = 'ironcoach_onboarding_draft_user-1';
const rascunho = (d) => localStorage.setItem(KEY, JSON.stringify(d));
const terminar = async () => {
  irPara('prova'); clicar('Ainda não tenho prova marcada'); clicar('Ver o Início primeiro');
  await waitFor(() => expect(profileUpdates.length).toBeGreaterThan(0));
};
const c1 = { id: 'c1', category: 'contexto_vida', note: 'Tem dois filhos pequenos' };
const c2 = { id: 'c2', category: 'saude', note: 'Fez uma cirurgia ao joelho em novembro' };
const extras = () => coachNoteInserts.filter((n) => !['objetivo_pessoal', 'disponibilidade'].includes(n.category) || !/^No arranque|:/.test(n.note));

describe('reentrada: a tabela das memórias', () => {
  it('escrita agora, intocada: insert', async () => {
    rascunho({ coach_notes_list: [{ category: 'saude', note: 'Asma ligeira' }], notes_shown_ids: [] });
    abre([]);
    await terminar();
    expect(coachNoteInserts).toEqual([expect.objectContaining({ note: 'Asma ligeira' })]);
    expect(coachNoteDeletes).toEqual([]);
  });
  it('escrita agora e tirada: nada', async () => {
    abre([]);
    irPara('memorias');
    fireEvent.change(screen.getByLabelText('Nova memória'), { target: { value: 'Asma ligeira' } });
    clicar('Continuar');
    fireEvent.click(screen.getByRole('button', { name: /Voltar/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Remover memória: Asma ligeira' }));
    await terminar();
    expect(extras()).toEqual([]);
    expect(coachNoteDeletes).toEqual([]);
  });
  it('da Carol, mostrada e intocada: nada', async () => {
    abre([c1]);
    await terminar();
    expect(coachNoteInserts).toEqual([]);
    expect(coachNoteDeletes).toEqual([]);
  });
  it('da Carol, mostrada e tirada no ecrã: DELETE', async () => {
    abre([c1]);
    irPara('memorias');
    fireEvent.click(screen.getByRole('button', { name: `Remover memória: ${c1.note}` }));
    await terminar();
    expect(coachNoteDeletes).toEqual(['c1']);
  });
  it('da Carol, mostrada, tirada e a app recarregada: DELETE', async () => {
    rascunho({ coach_notes_list: [], notes_shown_ids: ['c1'] });
    abre([c1]);
    await terminar();
    expect(coachNoteDeletes).toEqual(['c1']);
  });
  it('da Carol, nova desde o rascunho: aparece na lista e não se apaga', async () => {
    rascunho({ coach_notes_list: [c1], notes_shown_ids: ['c1'], weekly_km: '30' });
    abre([c1, c2]);
    irPara('memorias');
    expect(screen.getByRole('button', { name: `Remover memória: ${c2.note}` })).toBeInTheDocument();
    await terminar();
    expect(coachNoteDeletes).toEqual([]);
    expect(coachNoteInserts.filter((n) => n.note === c2.note)).toEqual([]);
  });
  it('da Carol, nova desde o rascunho e depois tirada no ecrã: DELETE', async () => {
    rascunho({ coach_notes_list: [c1], notes_shown_ids: ['c1'] });
    abre([c1, c2]);
    irPara('memorias');
    fireEvent.click(screen.getByRole('button', { name: `Remover memória: ${c2.note}` }));
    await terminar();
    expect(coachNoteDeletes).toEqual(['c2']);
  });
  it('da Carol, apagada no chat depois do rascunho: sai da lista, nada se grava', async () => {
    rascunho({ coach_notes_list: [c1, c2], notes_shown_ids: ['c1', 'c2'] });
    abre([c1]);
    irPara('memorias');
    expect(screen.queryByRole('button', { name: `Remover memória: ${c2.note}` })).toBeNull();
    await terminar();
    expect(coachNoteDeletes).toEqual([]);
    expect(coachNoteInserts).toEqual([]);
  });
  it('da Carol, guardada a meio desta sessão (nunca no ecrã): não se apaga', async () => {
    abre([c1]);
    act(() => { useAppStore.setState({ coachNotes: [c1, c2] }); });
    await terminar();
    expect(coachNoteDeletes).toEqual([]);
  });
  it('tirada e escrita outra vez igual: nada', async () => {
    rascunho({ coach_notes_list: [{ category: 'contexto_vida', note: c1.note }], notes_shown_ids: ['c1'] });
    abre([c1]);
    await terminar();
    expect(coachNoteDeletes).toEqual([]);
    expect(coachNoteInserts).toEqual([]);
  });
  it('rascunho de antes desta versão (sem notes_shown_ids): nada se apaga, e a que faltava volta à lista', async () => {
    rascunho({ coach_notes_list: [] });
    abre([c1]);
    irPara('memorias');
    expect(screen.getByRole('button', { name: `Remover memória: ${c1.note}` })).toBeInTheDocument();
    await terminar();
    expect(coachNoteDeletes).toEqual([]);
  });
  it('do arranque, intocada: nada; mudada: update por cima do id', async () => {
    const g = { id: 'g1', category: 'objetivo_pessoal', note: 'Correr mais rápido: sem prova, foco em ritmo.' };
    abre([g]);
    await terminar();
    expect(coachNoteUpdates).toEqual([]);
    expect(coachNoteInserts).toEqual([]);
  });
});

// Revisão 2 da 19.ª, médio 6: o rascunho da versão em produção não tem race_id.
describe('rascunho sem race_id', () => {
  it('no primeiro arranque, sem prova semeada, guarda a prova escrita', async () => {
    const { mergeOnboardingDraft, seedDraftFrom } = await import('./Onboarding');
    const semeado = seedDraftFrom({ profile: { id: 'u' }, coachNotes: [], raceEvents: [] });
    const { race_id: _a, race_seed: _b, ...antigo } = { ...semeado, race_name: 'Meia de Lisboa', race_date: '2027-03-01' };
    const junto = mergeOnboardingDraft(semeado, antigo);
    expect(junto.race_name).toBe('Meia de Lisboa');
    expect(junto.race_id).toBeNull();
  });
  it('com uma prova semeada, fica a de agora', async () => {
    const { mergeOnboardingDraft, seedDraftFrom } = await import('./Onboarding');
    const semeado = seedDraftFrom({ profile: { id: 'u' }, coachNotes: [], raceEvents: [prova] });
    const { race_id: _a, race_seed: _b, ...antigo } = { ...semeado, race_name: 'Outra' };
    expect(mergeOnboardingDraft(semeado, antigo).race_name).toBe('Atlantic Cliff');
  });
});

// Revisão 2 da 19.ª: sair da reentrada pelo «Voltar» do primeiro passo não apaga o que se escreveu.
describe('sair pelo «Voltar» do primeiro passo', () => {
  it('o que se escreveu fica, e volta ao reabrir', async () => {
    const r = abre([]);
    irPara('como-corres');
    fireEvent.change(screen.getByLabelText(/Km por semana/i), { target: { value: '33' } });
    await esperar(1000);
    while (passo() !== 'quem-es') fireEvent.click(screen.getByRole('button', { name: 'Voltar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Voltar' }));
    await esperar(300);
    r.unmount();
    abre([]);
    irPara('como-corres');
    expect(screen.getByLabelText(/Km por semana/i)).toHaveValue('33');
  });
});
