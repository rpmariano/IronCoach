import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { addDaysISO, todayISO } from '../../lib/utils';
import { useAppStore } from '../../store';
import { supabase } from '../../lib/supabase';
import { ToastProvider } from '../shared/ToastProvider';
import Onboarding from './Onboarding';
import { shouldShowOnboarding, shouldSilentlyMarkDone, onboardingLocalKey } from '../../utils/onboarding';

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
let fim;
const abre = (coachNotes, raceEvents = []) => {
  seedStore({ id: 'user-1', onboarding_done: true });
  useAppStore.setState({ coachNotes, raceEvents });
  fim = vi.fn();
  return renderOnboarding({ reentry: true, onDone: fim });
};
const espera = (ms) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
describe('revisão da 19.ª: o arranque', () => {
  it('A: nota da Carol com km por semana fica intacta sem o atleta mexer', async () => {
    abre([{ id: 'c1', category: 'disponibilidade', note: 'Corre 40 km por semana, não pode às quartas.' }]);
    irPara('prova'); clicar('Ainda não tenho prova marcada'); clicar('Ver o Início primeiro');
    // Sem nada mudado no perfil, a reentrada não faz UPDATE (3.ª revisão): espera-se pelo fim.
    await waitFor(() => expect(fim).toHaveBeenCalled());
    expect(coachNoteUpdates).toEqual([]);
  });
  it('B: 23505 ao gravar por cima não prende o fim', async () => {
    wireSupabase({ noteError: { code: '23505', message: 'duplicate key' } });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    abre([
      { id: 'o1', category: 'objetivo_pessoal', note: 'Preparar uma prova: estrada ou trail, com data marcada.' },
      { id: 'o2', category: 'objetivo_pessoal', note: 'Correr mais rápido: x.' },
    ]);
    irPara('objetivo'); fireEvent.click(screen.getByRole('button', { name: /Correr mais rápido/ }));
    irPara('prova'); clicar('Ainda não tenho prova marcada'); clicar('Ver o Início primeiro');
    await espera(300);
    expect(screen.queryByTestId('arr-falha-guardar')).toBeNull();
  });
  it('C: mexer na prova semeada e «Saltar sem marcar» deixa acabar', async () => {
    abre([], [prova]);
    irPara('prova');
    fireEvent.change(screen.getByLabelText(/Nome da prova/), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: /sem marcar/i }));
    fireEvent.click(screen.getByRole('button', { name: /Início primeiro/ }));
    await espera(300);
    expect(screen.queryByTestId('arr-falha-guardar')).toBeNull();
  });
  it('D: sair pela reentrada com «Voltar» e reabrir depois de editar a prova não grava os valores antigos', async () => {
    const r = abre([], [prova]);
    irPara('prova');
    fireEvent.change(screen.getByLabelText(/Nome da prova/), { target: { value: 'Atlantic Cliff X' } });
    await espera(1200);
    while (passo() !== 'quem-es') clicar('Voltar');
    clicar('Voltar');
    await espera(1200);
    r.unmount();
    abre([], [{ ...prova, date: addDaysISO(todayISO(), 90), name: 'Editada em Provas' }]);
    irPara('fecho');
    clicar('Ver o Início primeiro');
    await espera(300);
    expect(raceUpdates).toEqual([]);
  });
  it('I: mudar só a distância da prova semeada valida o tempo', async () => {
    abre([], [prova]);
    irPara('prova');
    fireEvent.change(screen.getByLabelText(/Dist/), { target: { value: '42,2' } });
    clicar('Continuar');
    expect(passo()).toBe('prova');
    if (passo() === 'fecho') { clicar('Ver o Início primeiro'); await espera(300); }
    expect(raceUpdates).toEqual([]);
  });
  it('E: memória com 2 letras', async () => {
    abre([]);
    irPara('memorias');
    const campo = screen.getByLabelText('Nova memória');
    expect(campo).toHaveAttribute('maxlength', '500');
    fireEvent.change(campo, { target: { value: 'x9' } });
    clicar('Continuar');
    await espera(50);
    // Fica no passo, com a frase no campo, e a nota não entra na lista.
    expect(passo()).toBe('memorias');
    expect(screen.getByText('Escreve pelo menos 3 letras.')).toBeInTheDocument();
    fireEvent.change(campo, { target: { value: '' } });
    irPara('prova'); clicar('Ainda não tenho prova marcada'); clicar('Ver o Início primeiro');
    await espera(300);
    expect(coachNoteInserts).toEqual([]);
  });
  it('13: outro nome e outra data é outra prova; a mostrada fica', async () => {
    abre([], [prova]);
    irPara('prova');
    fireEvent.change(screen.getByLabelText(/Nome da prova/), { target: { value: 'Meia de Lisboa' } });
    fireEvent.change(screen.getByLabelText('Data'), { target: { value: addDaysISO(todayISO(), 90) } });
    clicar('Continuar');
    clicar('Ver o Início primeiro');
    await waitFor(() => expect(raceInserts).toHaveLength(1));
    expect(raceUpdates).toEqual([]);
    expect(raceInserts[0]).toMatchObject({ name: 'Meia de Lisboa' });
  });
  it('14: numa jornada do Troféu, data, distância e local só de leitura, e não seguem na gravação', async () => {
    abre([], [{ ...prova, cup_round_id: 'cr-1' }]);
    irPara('prova');
    expect(screen.getByLabelText('Data')).toHaveAttribute('readonly');
    expect(screen.getByLabelText(/Dist/)).toHaveAttribute('readonly');
    expect(screen.getByTestId('arr-race-cup-lock')).toHaveTextContent('jornada do Troféu');
    fireEvent.change(screen.getByLabelText(/Nome da prova/), { target: { value: 'Atlantic Cliff 2' } });
    clicar('Continuar');
    clicar('Ver o Início primeiro');
    await waitFor(() => expect(raceUpdates).toHaveLength(1));
    expect(raceUpdates[0]).not.toHaveProperty('date');
    expect(raceUpdates[0]).not.toHaveProperty('distance_km');
    expect(raceUpdates[0]).not.toHaveProperty('location');
  });
  it('17: uma memória tirada e a app recarregada antes do fim ainda se apaga', async () => {
    const nota = { id: 'm1', category: 'contexto_vida', note: 'Trabalho por turnos' };
    // O rascunho já sem ela, como fica depois de a tirar e recarregar; mostrada, diz o rascunho (revisão 2, grave 1).
    localStorage.setItem('ironcoach_onboarding_draft_user-1', JSON.stringify({ _seed: {}, coach_notes_list: [], notes_shown_ids: ['m1'] }));
    abre([nota]);
    irPara('prova'); clicar('Ainda não tenho prova marcada'); clicar('Ver o Início primeiro');
    await waitFor(() => expect(coachNoteDeletes).toEqual(['m1']));
  });
  it('18: mudar o objetivo entre duas tentativas não junta uma segunda nota', async () => {
    /* A primeira tentativa gravou o objetivo e falhou depois; o rascunho não sabe o id dela. Com a junção
       campo a campo (3.ª revisão, grave 2), recarregada a app, a nota que lá está conta como o valor de
       agora, mudado fora do rascunho: ganha, vê-se no passo do objetivo e nada se escreve. */
    localStorage.setItem('ironcoach_onboarding_draft_user-1', JSON.stringify({ _seed: { goal: '' }, goal: 'saude', goal_note_id: null }));
    abre([{ id: 'g1', category: 'objetivo_pessoal', note: 'Correr mais rápido: sem prova, foco em ritmo.' }]);
    irPara('objetivo');
    expect(screen.getByRole('button', { name: /Correr mais rápido/ })).toHaveAttribute('aria-pressed', 'true');
    irPara('prova'); clicar('Ainda não tenho prova marcada'); clicar('Ver o Início primeiro');
    await waitFor(() => expect(fim).toHaveBeenCalled());
    expect(coachNoteInserts.filter((n) => n.category === 'objetivo_pessoal')).toEqual([]);
    expect(coachNoteUpdates).toEqual([]);
  });
  it('18: na mesma sessão, a segunda tentativa grava por cima da nota da primeira', async () => {
    // A primeira tentativa: a nota do objetivo chega ao servidor mas a resposta é um erro.
    wireSupabase({ noteError: { code: 'XX000', message: 'falhou' } });
    abre([]);
    irPara('objetivo');
    fireEvent.click(screen.getByRole('button', { name: /Correr mais rápido/ }));
    irPara('prova'); clicar('Ainda não tenho prova marcada'); clicar('Ver o Início primeiro');
    await waitFor(() => expect(coachNoteInserts.filter((n) => n.category === 'objetivo_pessoal')).toHaveLength(1));
    await espera(50);
    expect(fim).not.toHaveBeenCalled();
    const gravada = { id: 'g1', ...coachNoteInserts.find((n) => n.category === 'objetivo_pessoal') };
    act(() => useAppStore.setState({ coachNotes: [gravada] }));
    wireSupabase();
    for (let i = 0; i < 10 && passo() !== 'objetivo'; i += 1) fireEvent.click(screen.getByRole('button', { name: 'Voltar' }));
    fireEvent.click(screen.getByRole('button', { name: /Manter-me saudável/ }));
    irPara('prova'); clicar('Ainda não tenho prova marcada'); clicar('Ver o Início primeiro');
    await waitFor(() => expect(fim).toHaveBeenCalled());
    expect(coachNoteInserts.filter((n) => n.category === 'objetivo_pessoal')).toEqual([]);
    expect(coachNoteUpdates[0]).toMatchObject({ id: 'g1', note: expect.stringMatching(/^Manter-me saudável:/) });
  });
  it('uma prova de hoje já concluída não aparece editável', () => {
    abre([], [{ ...prova, date: todayISO(), status: 'concluida' }]);
    irPara('prova');
    expect(screen.getByLabelText(/Nome da prova/)).toHaveValue('');
  });
});
