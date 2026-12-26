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
let fim;
const abre = (coachNotes, raceEvents = [], perfil = {}) => {
  seedStore({ id: 'user-1', onboarding_done: true, ...perfil });
  useAppStore.setState({ coachNotes, raceEvents });
  fim = vi.fn();
  return renderOnboarding({ reentry: true, onDone: fim });
};
const esperar = (ms) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const KEY = 'ironcoach_onboarding_draft_user-1';
// Um rascunho desta versão leva os valores semeados (_seed); os campos que não estão lá valem os de agora.
const rascunho = (d) => localStorage.setItem(KEY, JSON.stringify({ _seed: {}, ...d }));
const terminar = async () => {
  irPara('prova'); clicar('Ainda não tenho prova marcada'); clicar('Ver o Início primeiro');
  // Na reentrada sem nada mudado no perfil não há UPDATE (3.ª revisão): espera-se pelo fim do arranque.
  await waitFor(() => expect(fim).toHaveBeenCalled());
};
const c1 = { id: 'c1', category: 'contexto_vida', note: 'Tem dois filhos pequenos' };
const c2 = { id: 'c2', category: 'saude', note: 'Fez uma cirurgia ao joelho em novembro' };
const extras = () => coachNoteInserts.filter((n) => !['objetivo_pessoal', 'disponibilidade'].includes(n.category) || !/^No arranque|:/.test(n.note));

/* Revisão do n.º 50: na reentrada, «N memórias para guardar» contava as que já estavam guardadas. Só as novas; sem
   novas, a linha não aparece. */
describe('reentrada: o fecho conta só as memórias novas', () => {
  it('só as já guardadas: sem a linha das memórias', () => {
    abre([c1, c2]);
    irPara('prova'); clicar('Ainda não tenho prova marcada');
    expect(passo()).toBe('fecho');
    // Sem nada mudado, nada para guardar: a lista não aparece (revisão de 66242a85).
    expect(screen.queryByTestId('onboarding-resumo')).toBeNull();
  });

  it('uma nova com duas já guardadas: «1 memória para guardar»', () => {
    rascunho({ coach_notes_list: [c1, c2, { category: 'saude', note: 'Asma ligeira' }], notes_shown_ids: ['c1', 'c2'] });
    abre([c1, c2]);
    irPara('prova'); clicar('Ainda não tenho prova marcada');
    expect(screen.getByTestId('onboarding-resumo')).toHaveTextContent('1 memória para guardar');
  });

  // A nova igual a uma já guardada (outras maiúsculas) não se envia: também não se conta.
  it('uma nova igual a uma guardada, e outra nova: «1 memória para guardar», e só essa vai', async () => {
    rascunho({ coach_notes_list: [c1, c2, { category: 'contexto_vida', note: ' tem dois filhos PEQUENOS ' }, { category: 'saude', note: 'Asma ligeira' }], notes_shown_ids: ['c1', 'c2'] });
    abre([c1, c2]);
    irPara('prova'); clicar('Ainda não tenho prova marcada');
    expect(screen.getByTestId('onboarding-resumo')).toHaveTextContent('1 memória para guardar');
    clicar('Ver o Início primeiro');
    await waitFor(() => expect(fim).toHaveBeenCalled());
    expect(extras().map((n) => n.note)).toEqual(['Asma ligeira']);
  });
});

/* Revisão de 66242a85: na reentrada sem nada mudado, «O que vou guardar» listava dados que não se enviam. */
describe('reentrada: «O que vou guardar» diz só o que vai no pedido', () => {
  const PERFIL = { display_name: 'Rui', training_city: 'Lisboa', experience_level: 'mais_3_anos', dietary_restrictions: ['vegetariano'], water_reminder_enabled: true };
  it('sem mexer em nada: sem a lista nem «O que vou guardar»', () => {
    abre([], [], PERFIL);
    irPara('prova'); clicar('Ainda não tenho prova marcada');
    expect(passo()).toBe('fecho');
    expect(screen.queryByTestId('onboarding-resumo')).toBeNull();
    expect(screen.queryByText('O que vou guardar')).toBeNull();
  });
  it('o contrário: com o nome mudado, só o nome', () => {
    abre([], [], PERFIL);
    fireEvent.change(screen.getByLabelText(/Como te chamo/), { target: { value: 'Rita' } });
    irPara('prova'); clicar('Ainda não tenho prova marcada');
    const lista = screen.getByTestId('onboarding-resumo');
    expect(lista).toHaveTextContent('Rita');
    expect(lista).not.toHaveTextContent(/Lisboa|À mesa|Presença|A correr há/);
  });
});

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
    const r = abre([g]);
    await terminar();
    expect(coachNoteUpdates).toEqual([]);
    expect(coachNoteInserts).toEqual([]);
    // A metade que faltava (3.ª revisão, menor): mudada, vai por cima do id, sem juntar outra.
    r.unmount();
    localStorage.clear();
    wireSupabase();
    abre([g]);
    irPara('objetivo');
    fireEvent.click(screen.getByRole('button', { name: /Manter-me saudável/ }));
    await terminar();
    expect(coachNoteUpdates).toEqual([expect.objectContaining({ id: 'g1', note: expect.stringMatching(/^Manter-me saudável:/) })]);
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

/* 3.ª revisão da 19.ª, grave 2: o rascunho da reentrada guarda o que foi semeado, e só os campos que o
   atleta mudou vão por cima dos de agora e no pedido. */
describe('a reentrada junta campo a campo', () => {
  const PERFIL = { display_name: 'Rui', weight_kg: 80, height_cm: 180, carol_push_enabled: true, carol_welcome_enabled: true };
  const GOAL = { id: 'g1', category: 'objetivo_pessoal', note: 'Correr mais rápido: sem prova, foco em ritmo.' };
  const DISP = { id: 'd1', category: 'disponibilidade', note: 'No arranque declarou 30 km por semana, 4 dias por semana.' };
  const sairPeloVoltar = () => {
    while (passo() !== 'quem-es') fireEvent.click(screen.getByRole('button', { name: 'Voltar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Voltar' }));
  };

  it('cenário A: o que mudou no Perfil depois do rascunho fica; só os km dele vão no pedido', async () => {
    const r = abre([GOAL, DISP], [], PERFIL);
    irPara('como-corres');
    fireEvent.change(screen.getByLabelText(/Km por semana/i), { target: { value: '33' } });
    // Sai logo, sem esperar pelo debounce (3.ª revisão, menor): o «Voltar» grava na hora.
    sairPeloVoltar();
    r.unmount();
    abre([GOAL, DISP], [], { ...PERFIL, weight_kg: 72, dietary_notes: 'Alergia a amendoim', dietary_restrictions: ['sem_gluten'], carol_push_enabled: false });
    irPara('como-corres');
    expect(screen.getByLabelText(/Km por semana/i)).toHaveValue('33');
    await terminar();
    expect(profileUpdates).toEqual([]);
    expect(coachNoteUpdates).toEqual([expect.objectContaining({ id: 'd1', note: 'No arranque declarou 33 km por semana, 4 dias por semana.' })]);
    expect(coachNoteInserts).toEqual([]);
  });

  it('cenário B: as notas do objetivo e da disponibilidade mudadas na Memória não se reescrevem', async () => {
    const r = abre([GOAL, DISP], [], PERFIL);
    fireEvent.change(screen.getByLabelText(/Como te chamo/i), { target: { value: 'Rui M.' } });
    sairPeloVoltar();
    r.unmount();
    const g = { ...GOAL, note: 'Quero baixar dos 40 min aos 10 km, e o joelho direito não aguenta séries' };
    const d = { ...DISP, note: 'Corre 30 km por semana, não pode às quartas.' };
    abre([g, d], [], PERFIL);
    await terminar();
    expect(coachNoteUpdates).toEqual([]);
    expect(coachNoteInserts).toEqual([]);
    expect(profileUpdates).toEqual([expect.objectContaining({ display_name: 'Rui M.' })]);
    expect(Object.keys(profileUpdates[0]).sort()).toEqual(['display_name', 'onboarding_done']);
  });

  it('cenário C: um objetivo apagado na Memória não volta a ser criado', async () => {
    const r = abre([GOAL, DISP], [], PERFIL);
    fireEvent.change(screen.getByLabelText(/Como te chamo/i), { target: { value: 'Rui M.' } });
    await esperar(800);
    sairPeloVoltar();
    r.unmount();
    abre([DISP], [], PERFIL);
    await terminar();
    expect(coachNoteInserts).toEqual([]);
    expect(coachNoteUpdates).toEqual([]);
  });

  it('um rascunho de antes desta versão (sem os valores semeados) descarta-se: partem-se dos de agora', async () => {
    localStorage.setItem(KEY, JSON.stringify({ display_name: 'Rui', weight_kg: '90', dietary_notes: '', weekly_km: '50', coach_notes_list: [] }));
    abre([], [], { ...PERFIL, dietary_notes: 'Alergia a amendoim' });
    expect(screen.getByLabelText(/Peso atual/i)).toHaveValue('80');
    await terminar();
    expect(profileUpdates).toEqual([]);
    expect(coachNoteInserts).toEqual([]);
  });

  /* Propriedade: reabrir com qualquer rascunho e terminar sem tocar em nada só escreve os campos que o
     rascunho mudou. Rascunhos gerados com um gerador fixo (o mesmo em cada corrida). */
  it('propriedade: terminar sem tocar em nada só escreve o que o rascunho mudou', async () => {
    const { seedDraftFrom } = await import('./Onboarding');
    // Todos os campos do perfil preenchidos (5.ª revisão): um campo que vai sempre no pedido aparece aqui.
    const CHEIO = { ...PERFIL, birth_date: '1990-05-01', gender: 'M', training_city: 'Sintra', training_lat: 38.8, training_lon: -9.38, training_altitude_m: 120, resting_hr_bpm: 54, experience_level: 'medio', dietary_restrictions: ['vegetariano'], dietary_notes: 'Alergia a amendoim', water_reminder_enabled: false };
    const MUDANCAS = {
      display_name: [{ display_name: 'Outro Nome' }, ['display_name']],
      weight_kg: [{ weight_kg: '70' }, ['weight_kg']],
      height_cm: [{ height_cm: '175' }, ['height_cm']],
      dietary_notes: [{ dietary_notes: 'Sem lactose' }, ['dietary_notes']],
      dietary_restrictions: [{ dietary_restrictions: ['sem_gluten'] }, ['dietary_restrictions']],
      resting_hr_bpm: [{ resting_hr_bpm: '50' }, ['resting_hr_bpm']],
      birth_date: [{ birth_date: '1991-06-02' }, ['birth_date']],
      carol_welcome_enabled: [{ carol_welcome_enabled: false }, ['carol_welcome_enabled']],
      water_reminder_enabled: [{ water_reminder_enabled: true }, ['water_reminder_enabled']],
      weekly_km: [{ weekly_km: '35' }, []],
    };
    const chaves = Object.keys(MUDANCAS);
    let s = 7;
    const aleatorio = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
    for (let volta = 0; volta < 6; volta += 1) {
      localStorage.clear();
      wireSupabase();
      const escolhidas = chaves.filter(() => aleatorio() < 0.4);
      const semeado = seedDraftFrom({ profile: { id: 'user-1', onboarding_done: true, ...CHEIO }, coachNotes: [GOAL, DISP], raceEvents: [] });
      const r = { ...semeado };
      for (const k of escolhidas) Object.assign(r, MUDANCAS[k][0]);
      rascunho(r);
      const vista = abre([GOAL, DISP], [], CHEIO);
      await terminar();
      const esperadas = escolhidas.flatMap((k) => MUDANCAS[k][1]);
      const escritas = profileUpdates.flatMap((u) => Object.keys(u)).filter((k) => k !== 'onboarding_done');
      expect({ volta, escritas: [...new Set(escritas)].sort() }).toEqual({ volta, escritas: esperadas.sort() });
      expect(coachNoteInserts).toEqual([]);
      expect(coachNoteDeletes).toEqual([]);
      expect(coachNoteUpdates.map((u) => u.id)).toEqual(escolhidas.includes('weekly_km') ? ['d1'] : []);
      expect(raceInserts).toEqual([]);
      expect(raceUpdates).toEqual([]);
      vista.unmount();
    }
  });
});

/* 4.ª revisão, grave: no Chromium o ouvinte de popstate da App, registado primeiro, corria antes do do
   arranque, e o stopImmediatePropagation não o travava. Simula-se essa ordem (todos os ouvintes pela ordem
   de registo, sem fase de captura) com a pilha da app montada antes do arranque. */
describe('o «voltar» com a pilha da app montada primeiro', () => {
  it('na reentrada, recua um passo; não fecha o arranque', async () => {
    const { renderHook } = await import('@testing-library/react');
    const { useAppNavigationHistory } = await import('../../utils/appNavigationHistory');
    const original = window.addEventListener;
    const spy = vi.spyOn(window, 'addEventListener').mockImplementation(function (t, f) { return original.call(window, t, f, false); });
    const closeTopScreen = vi.fn(() => 'closed');
    const setActiveTab = vi.fn();
    const pilha = renderHook((p) => useAppNavigationHistory({ setActiveTab, closeTopScreen, ...p }), {
      initialProps: { activeTab: 'perfil', isCreatingOrEditing: false, ready: true, screen: null },
    });
    pilha.rerender({ activeTab: 'perfil', isCreatingOrEditing: true, ready: true, screen: null });
    abre([]);
    clicar('Continuar');
    clicar('Continuar');
    const antes = passo();
    act(() => { window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state })); });
    expect(closeTopScreen).not.toHaveBeenCalled();
    expect(passo()).not.toBe(antes);
    expect(screen.getByTestId('onboarding')).toBeInTheDocument();
    spy.mockRestore();
    pilha.unmount();
  });
});

/* 5.ª revisão da 19.ª. */
describe('a reentrada: o que foi gravado, o que se apagou e o «voltar» do telemóvel', () => {
  const CHEIO = { display_name: 'Rita', birth_date: '1990-05-01', height_cm: 170, weight_kg: 72.5, gender: 'F', training_city: 'Sintra', training_lat: 38.8, training_lon: -9.38, training_altitude_m: null, resting_hr_bpm: 54, experience_level: 'medio', dietary_restrictions: ['sem_gluten'], dietary_notes: 'Alergia a amendoim', carol_push_enabled: false, carol_welcome_enabled: false, water_reminder_enabled: true };
  const muda = (sel, v) => fireEvent.change(typeof sel === 'string' ? document.querySelector(sel) : screen.getByLabelText(sel), { target: { value: v } });
  const fecha = async () => { irPara('prova'); clicar('Ainda não tenho prova marcada'); clicar('Ver o Início primeiro'); await esperar(900); };
  const voltarAte = (chave) => { for (let i = 0; i < 10 && passo() !== chave; i += 1) fireEvent.click(screen.getByRole('button', { name: /^Voltar$/ })); };

  it('a FC em repouso só vai no pedido se mudou', async () => {
    abre([], [], CHEIO);
    irPara('como-comes');
    const notas = [...document.querySelectorAll('textarea, input')].find((i) => i.value === 'Alergia a amendoim');
    fireEvent.change(notas, { target: { value: 'Alergia a amendoim e a camarão' } });
    await fecha();
    expect(profileUpdates).toHaveLength(1);
    expect(profileUpdates[0].dietary_notes).toBe('Alergia a amendoim e a camarão');
    expect(profileUpdates[0]).not.toHaveProperty('resting_hr_bpm');
  });

  it('apagados de propósito (peso, altura, cidade, FC) vão vazios no pedido, como no Perfil', async () => {
    abre([], [], CHEIO);
    for (const id of ['#arr-weight_kg', '#arr-height_cm', '#arr-training_city', '#arr-resting_hr_bpm']) muda(id, '');
    await fecha();
    expect(fim).toHaveBeenCalled();
    expect(profileUpdates).toHaveLength(1);
    expect(profileUpdates[0]).toMatchObject({ weight_kg: null, height_cm: null, training_city: null, training_lat: null, training_lon: null, resting_hr_bpm: null });
    expect(profileUpdates[0]).not.toHaveProperty('display_name');
  });

  /* «Saltar» é passar à frente, não apagar: na reentrada repõe no passo os valores de agora. */
  const GOAL_R = { id: 'g1', category: 'objetivo_pessoal', note: 'Correr mais rápido: sem prova, foco em ritmo.' };
  const DISP_R = { id: 'd1', category: 'disponibilidade', note: 'No arranque declarou 30 km por semana, 4 dias por semana.' };
  const semPedidos = () => {
    expect(profileUpdates).toEqual([]);
    expect(coachNoteInserts).toEqual([]);
    expect(coachNoteUpdates).toEqual([]);
    expect(coachNoteDeletes).toEqual([]);
  };
  const saltarNoPasso = (chave) => { irPara(chave); fireEvent.click(screen.getByRole('button', { name: 'Saltar' })); };

  it('«Saltar» no objetivo e em «Como corres» na reentrada: nada se envia nem se apaga', async () => {
    abre([GOAL_R, DISP_R], [], CHEIO);
    saltarNoPasso('objetivo');
    expect(passo()).toBe('como-corres');
    expect(screen.getByLabelText(/Km por semana/i)).toHaveValue('30');
    fireEvent.click(screen.getByRole('button', { name: 'Saltar' }));
    await fecha();
    expect(fim).toHaveBeenCalled();
    semPedidos();
  });

  it('mudar o objetivo e depois saltar: repõe o de agora, e nada se envia', async () => {
    abre([GOAL_R, DISP_R], [], CHEIO);
    irPara('objetivo');
    const opcoes = [...document.querySelectorAll('.v2-arr-opt')];
    const antes = opcoes.find((b) => b.getAttribute('aria-pressed') === 'true').textContent;
    fireEvent.click(opcoes.find((b) => b.getAttribute('aria-pressed') !== 'true'));
    fireEvent.click(screen.getByRole('button', { name: 'Saltar' }));
    fireEvent.click(screen.getByRole('button', { name: /^Voltar$/ }));
    expect([...document.querySelectorAll('.v2-arr-opt')].find((b) => b.getAttribute('aria-pressed') === 'true').textContent).toBe(antes);
    await fecha();
    expect(fim).toHaveBeenCalled();
    semPedidos();
  });

  it('A→B gravado, o perfil falha, volta a A e repete: fica A', async () => {
    wireSupabase({ profilesError: { code: '500', message: 'x' } });
    const g = { id: 'g1', category: 'objetivo_pessoal', note: 'Correr mais rápido: sem prova, foco em ritmo.' };
    abre([g], [], CHEIO);
    muda('#arr-weight_kg', '70');
    irPara('objetivo');
    const opcoes = [...document.querySelectorAll('.v2-arr-opt')];
    const antes = opcoes.find((b) => b.getAttribute('aria-pressed') === 'true');
    const texto = antes.textContent;
    fireEvent.click(opcoes.find((b) => b !== antes));
    await fecha();
    expect(fim).not.toHaveBeenCalled();
    expect(coachNoteUpdates).toHaveLength(1);
    wireSupabase();
    voltarAte('objetivo');
    fireEvent.click([...document.querySelectorAll('.v2-arr-opt')].find((b) => b.textContent === texto));
    await fecha();
    expect(fim).toHaveBeenCalled();
    // A última escrita do objetivo é A (o mock recarrega as notas vazias: pode sair como insert).
    expect([...coachNoteUpdates, ...coachNoteInserts].filter((n) => (n.category || 'objetivo_pessoal') === 'objetivo_pessoal').at(-1)?.note).toBe(g.note);
  });

  it('33 gravado, o perfil falha, muda para 40 e recarrega: fica 40', async () => {
    wireSupabase({ profilesError: { code: '500', message: 'x' } });
    const r = abre([], [], CHEIO);
    muda('#arr-weight_kg', '70');
    irPara('como-corres');
    muda(/Km por semana/i, '33');
    await fecha();
    expect(coachNoteInserts).toEqual([expect.objectContaining({ category: 'disponibilidade', note: 'No arranque declarou 33 km por semana.' })]);
    voltarAte('como-corres');
    muda(/Km por semana/i, '40');
    await esperar(900);
    r.unmount();
    wireSupabase();
    abre([{ id: 'k1', category: 'disponibilidade', note: 'No arranque declarou 33 km por semana.' }], [], CHEIO);
    irPara('como-corres');
    expect(screen.getByLabelText(/Km por semana/i)).toHaveValue('40');
    await fecha();
    expect(coachNoteUpdates).toEqual([expect.objectContaining({ id: 'k1', note: 'No arranque declarou 40 km por semana.' })]);
  });

  it('o «voltar» do telemóvel no primeiro passo grava o rascunho na hora', () => {
    abre([], [], CHEIO);
    muda('#arr-display_name', 'Rita M.');
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(JSON.parse(localStorage.getItem(KEY) || '{}').display_name).toBe('Rita M.');
  });
});

/* 5.ª revisão (bloqueante da 6.ª): um número ou uma data que não se lê não é «vazio». O rascunho guarda o
   texto à parte; nada desse campo se envia nem se apaga, seja qual for a saída, e ao voltar o campo mostra-o. */
describe('o texto que não se lê no arranque', () => {
  const G = { id: 'g1', category: 'objetivo_pessoal', note: 'Correr mais rápido: sem prova, foco em ritmo.' };
  const D = { id: 'd1', category: 'disponibilidade', note: 'No arranque declarou 40 km por semana, 4 dias por semana.' };
  const P = { display_name: 'Rita', birth_date: '1990-05-01', height_cm: 170, weight_kg: 72.5, gender: 'F', training_city: 'Sintra', training_lat: 38.8, training_lon: -9.38, training_altitude_m: null, resting_hr_bpm: 54, experience_level: 'medio', dietary_restrictions: ['sem_gluten'], dietary_notes: 'Alergia a amendoim', carol_push_enabled: false, carol_welcome_enabled: false, water_reminder_enabled: true };
  const CAMPOS = [
    { nome: 'km', id: 'weekly_km', passo: 'como-corres', texto: '30-40', nota: true },
    { nome: 'dias', id: 'days_per_week', passo: 'como-corres', texto: '4-5', nota: true },
    { nome: 'peso', id: 'weight_kg', passo: 'quem-es', texto: '7o' },
    { nome: 'altura', id: 'height_cm', passo: 'quem-es', texto: '17o' },
    { nome: 'FC', id: 'resting_hr_bpm', passo: 'quem-es', texto: '5x' },
    { nome: 'nascimento', id: 'birth_date', passo: 'quem-es', data: true },
  ];
  const SAIDAS = ['Saltar', 'Voltar', 'voltar do telemóvel', 'recarregar', 'terminar'];
  let vista;
  const reabre = async () => { await esperar(900); vista.unmount(); vista = abre([G, D], [], P); };
  const escreve = (c) => {
    const el = document.querySelector(`#arr-${c.id}`);
    if (c.data) {
      Object.defineProperty(el, 'validity', { value: { badInput: true }, configurable: true });
      fireEvent.change(el, { target: { value: '' } });
    } else {
      fireEvent.change(el, { target: { value: c.texto } });
    }
  };
  // Tenta chegar ao fim pelo «Continuar»; um campo por ler trava-o, e aí fica.
  const tentaTerminar = async () => {
    for (let i = 0; i < 12; i += 1) {
      if (passo() === 'prova') { clicar('Ainda não tenho prova marcada'); clicar('Ver o Início primeiro'); break; }
      const antes = passo();
      clicar('Continuar');
      if (passo() === antes) break;
    }
    await esperar(900);
  };
  const nadaDoCampo = (c) => {
    for (const u of profileUpdates) expect(u).not.toHaveProperty(c.id);
    expect(coachNoteDeletes).toEqual([]);
    if (c.nota) { expect(coachNoteUpdates).toEqual([]); expect(coachNoteInserts).toEqual([]); }
  };

  for (const c of CAMPOS) {
    for (const saida of SAIDAS) {
      if (saida === 'Saltar' && c.passo !== 'como-corres') continue; // «Quem és» não tem «Saltar»
      it(`${c.nome} × ${saida}: nada desse campo se envia nem se apaga`, async () => {
        vista = abre([G, D], [], P);
        if (c.passo !== 'quem-es') irPara(c.passo);
        escreve(c);
        if (saida === 'Saltar') fireEvent.click(screen.getByRole('button', { name: 'Saltar' }));
        else if (saida === 'Voltar') { fireEvent.click(screen.getByRole('button', { name: /^Voltar$/ })); if (c.passo === 'quem-es') await reabre(); }
        else if (saida === 'voltar do telemóvel') { act(() => { window.dispatchEvent(new PopStateEvent('popstate')); }); if (c.passo === 'quem-es') await reabre(); }
        else if (saida === 'recarregar') await reabre();
        await tentaTerminar();
        nadaDoCampo(c);
        // Fora do «Saltar», o campo mostra outra vez o que se escreveu (a data incompleta fica a de antes).
        const el = document.querySelector(`#arr-${c.id}`);
        if (c.data && saida === 'terminar') {
          // A data por acabar à vista trava o «Continuar», com a frase de data em falta.
          expect(passo()).toBe('quem-es');
          expect(el).toHaveAttribute('aria-invalid', 'true');
          expect(screen.getByText('Indica a data.')).toBeInTheDocument();
        } else if (saida !== 'Saltar' && el) expect(el.value).toBe(c.data ? P.birth_date : c.texto);
        vista.unmount();
      });
    }
  }

  /* Uma data marcada não sobrevive a sair do passo (7.ª revisão): o input de data não mostra texto meio
     escrito, e tocar e sair do campo vazio tirava a marca e apagava a data gravada. Ao voltar, o campo mostra
     a data que a conta tem. */
  for (const saida of ['Voltar', 'voltar do telemóvel', 'recarregar']) {
    it(`data gravada, dia apagado, ${saida}, tocar e sair do campo: a data fica e não vai no pedido`, async () => {
      const nascimento = CAMPOS.find((c) => c.data);
      vista = abre([G, D], [], P);
      escreve(nascimento);
      if (saida === 'Voltar') fireEvent.click(screen.getByRole('button', { name: /^Voltar$/ }));
      else if (saida === 'voltar do telemóvel') act(() => { window.dispatchEvent(new PopStateEvent('popstate')); });
      await reabre();
      const el = document.querySelector('#arr-birth_date');
      expect(el).toHaveValue(P.birth_date);
      fireEvent.focus(el);
      fireEvent.blur(el);
      await tentaTerminar();
      expect(fim).toHaveBeenCalled();
      for (const u of profileUpdates) expect(u).not.toHaveProperty('birth_date');
      vista.unmount();
    });
  }
  it('esvaziar a data de propósito continua a apagá-la', async () => {
    vista = abre([G, D], [], P);
    fireEvent.change(document.querySelector('#arr-birth_date'), { target: { value: '' } });
    await tentaTerminar();
    expect(profileUpdates).toEqual([expect.objectContaining({ birth_date: null })]);
    vista.unmount();
  });

  // As reproduções do revisor (rev5b).
  it('«30-40», «Continuar» e «Saltar», com km e dias na conta: nada se apaga nem se reescreve', async () => {
    vista = abre([G, D], [], P);
    irPara('como-corres');
    fireEvent.change(document.querySelector('#arr-weekly_km'), { target: { value: '30-40' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continuar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Saltar' }));
    await tentaTerminar();
    expect(fim).toHaveBeenCalled();
    expect(coachNoteDeletes).toEqual([]);
    expect(coachNoteUpdates).toEqual([]);
    expect(profileUpdates).toEqual([]);
    vista.unmount();
  });
  it('peso «7o», «Voltar» e reabrir: o campo mostra «7o», com a frase', async () => {
    vista = abre([G, D], [], P);
    fireEvent.change(document.querySelector('#arr-weight_kg'), { target: { value: '7o' } });
    fireEvent.click(screen.getByRole('button', { name: /^Voltar$/ }));
    expect(JSON.parse(localStorage.getItem(KEY))._ilegivel).toEqual({ weight_kg: '7o' });
    vista.unmount();
    vista = abre([G, D], [], P);
    const peso = document.querySelector('#arr-weight_kg');
    expect(peso).toHaveValue('7o');
    expect(peso).toHaveAttribute('aria-invalid', 'true');
    vista.unmount();
  });
  it('corrigido o número, sai a marca e o valor lido grava-se', async () => {
    vista = abre([G, D], [], P);
    fireEvent.change(document.querySelector('#arr-weight_kg'), { target: { value: '7o' } });
    fireEvent.change(document.querySelector('#arr-weight_kg'), { target: { value: '70' } });
    await tentaTerminar();
    expect(profileUpdates).toEqual([expect.objectContaining({ weight_kg: 70 })]);
    vista.unmount();
  });
  it('no primeiro arranque, um ilegível nunca é gravado', async () => {
    seedStore({ id: 'user-1' });
    fim = vi.fn();
    vista = renderOnboarding({ onDone: fim });
    clicar('Vamos a isso');
    fireEvent.change(document.querySelector('#arr-weight_kg'), { target: { value: '7o' } });
    fireEvent.click(screen.getByRole('button', { name: /^Voltar$/ }));
    // A saída que grava sem passar pelos passos.
    fireEvent.click(screen.getByRole('button', { name: 'Já uso a app noutro dispositivo' }));
    await waitFor(() => expect(profileUpdates.length).toBeGreaterThan(0));
    expect(profileUpdates.at(-1)).not.toHaveProperty('weight_kg');
    vista.unmount();
  });
});
