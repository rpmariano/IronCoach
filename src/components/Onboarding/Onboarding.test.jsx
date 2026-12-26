import React from 'react';
import { render, screen, fireEvent, waitFor, act, cleanup } from '@testing-library/react';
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

describe('Onboarding — a dieta no resumo (8.ª crítica)', () => {
  const ateAoFecho = (naDieta) => {
    renderOnboarding();
    clicar('Vamos a isso');
    for (let i = 0; i < 3; i += 1) clicar('Continuar');
    expect(passo()).toBe('como-comes');
    clicar(naDieta);
    for (let i = 0; i < 3; i += 1) clicar('Continuar');
    expect(passo()).toBe('fecho');
    return screen.getByText('À mesa').closest('li');
  };
  it('seguir sem responder fica por indicar, não «Como de tudo»', () => {
    expect(ateAoFecho('Continuar')).toHaveTextContent('Por indicar');
  });
  // 16.ª crítica, P3: o resumo chamava-lhes «Alertas da Carol»; o passo e o Perfil, outra coisa.
  it('as notificações com o nome do Perfil', () => {
    ateAoFecho('Continuar');
    expect(screen.getByText('Presença').closest('li')).toHaveTextContent('Notificações da Carol');
  });
  it('«Como tudo» foi dito: «Como de tudo»', () => {
    expect(ateAoFecho('Como tudo')).toHaveTextContent('Como de tudo');
  });
  // 17.ª crítica, P1: «Como tudo» apagava sem aviso o que se tinha marcado ou escrito.
  it('com uma opção ou uma nota, «Como tudo» sai, e o resumo junta as notas às opções', () => {
    renderOnboarding();
    clicar('Vamos a isso');
    for (let i = 0; i < 3; i += 1) clicar('Continuar');
    expect(passo()).toBe('como-comes');
    fireEvent.change(screen.getByLabelText(/Mais alguma coisa\?/), { target: { value: 'alergia a amendoim' } });
    expect(screen.queryByRole('button', { name: 'Como tudo' })).toBeNull();
    fireEvent.change(screen.getByLabelText(/Mais alguma coisa\?/), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Vegetariano' }));
    expect(screen.queryByRole('button', { name: 'Como tudo' })).toBeNull();
    fireEvent.change(screen.getByLabelText(/Mais alguma coisa\?/), { target: { value: 'alergia a amendoim' } });
    for (let i = 0; i < 4; i += 1) clicar('Continuar');
    expect(passo()).toBe('fecho');
    expect(screen.getByText('À mesa').closest('li')).toHaveTextContent('Vegetariano · alergia a amendoim');
  });
});

describe('Onboarding — os passos guiados', () => {
  it('percorre os passos com "Continuar" e volta atrás com "Voltar"', () => {
    renderOnboarding();
    expect(passo()).toBe('carol');

    clicar('Vamos a isso');
    expect(passo()).toBe('quem-es');
    expect(screen.getByText('Diz-me quem és.')).toBeInTheDocument();

    clicar('Continuar');
    expect(passo()).toBe('objetivo');
    expect(screen.getByText('O que te traz aqui?')).toBeInTheDocument();

    clicar('Continuar');
    expect(passo()).toBe('como-corres');

    clicar('Continuar');
    expect(passo()).toBe('como-comes');

    clicar('Continuar');
    expect(passo()).toBe('memorias');
    expect(screen.getByText('O que devo ter em mente?')).toBeInTheDocument();

    clicar('Continuar');
    expect(passo()).toBe('alertas');
    expect(screen.getByText('Como te posso acompanhar?')).toBeInTheDocument();

    clicar('Continuar');
    expect(passo()).toBe('prova');
    expect(screen.getByText('Para que dia treinamos?')).toBeInTheDocument();

    clicar('Continuar');
    expect(passo()).toBe('fecho');
  });

  it('um h1 por ecrã, com o foco nele ao mudar de passo; «Quem és» em branco avisa no passo seguinte', () => {
    renderOnboarding();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    clicar('Vamos a isso');
    expect(screen.getByRole('heading', { level: 1, name: 'Diz-me quem és.' })).toHaveFocus();
    clicar('Continuar');
    expect(passo()).toBe('objetivo');
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
    expect(screen.getByTestId('arr-aviso-vazio')).toHaveTextContent('ficaram por preencher a data de nascimento, a altura e o peso');
    clicar('Voltar');
    fireEvent.change(document.getElementById('arr-height_cm'), { target: { value: '178' } });
    fireEvent.change(document.getElementById('arr-weight_kg'), { target: { value: '72' } });
    clicar('Continuar');
    // Só o nascimento em falta também se diz (11.ª crítica): passava calado.
    expect(screen.getByTestId('arr-aviso-vazio')).toHaveTextContent('No passo 1 ficou por preencher a data de nascimento.');
    clicar('Voltar');
    fireEvent.change(screen.getByLabelText(/Nascimento/), { target: { value: '1980-01-01' } });
    clicar('Continuar');
    expect(screen.queryByTestId('arr-aviso-vazio')).toBeNull();
  });

  it('"Voltar" recua um passo de cada vez', () => {
    renderOnboarding();
    clicar('Vamos a isso');
    clicar('Continuar');
    clicar('Continuar');
    expect(passo()).toBe('como-corres');

    clicar('Voltar');
    expect(passo()).toBe('objetivo');
    clicar('Voltar');
    expect(passo()).toBe('quem-es');
    clicar('Voltar');
    expect(passo()).toBe('carol');
  });

  it('cada passo traz a nota da Carol — menos o do objetivo, que no mock não a tem', () => {
    renderOnboarding();
    const comNota = {
      carol: true,
      'quem-es': true,
      objetivo: false,
      'como-corres': true,
      'como-comes': true,
      memorias: true,
      prova: true,
      alertas: true,
      fecho: true,
    };
    for (const nome of [
      'Vamos a isso',
      'Continuar',
      'Continuar',
      'Continuar',
      'Continuar',
      'Continuar',
      'Continuar',
      'Continuar',
    ]) {
      expect(screen.queryAllByTestId('carol-note').length > 0).toBe(comNota[passo()]);
      clicar(nome);
    }
    expect(passo()).toBe('fecho');
    expect(screen.queryAllByTestId('carol-note').length).toBeGreaterThan(0);
  });

  it('os campos do passo 2 são <input>/<select> reais, nunca <div>', () => {
    renderOnboarding();
    clicar('Vamos a isso');
    expect(screen.getByLabelText(/Como te chamo/).tagName).toBe('INPUT');
    expect(screen.getByLabelText(/Nascimento/).tagName).toBe('INPUT');
    expect(screen.getByLabelText(/Altura/).tagName).toBe('INPUT');
    expect(screen.getByLabelText(/Peso atual/).tagName).toBe('INPUT');
    expect(screen.getByLabelText(/Género/).tagName).toBe('SELECT');
    expect(screen.getByLabelText(/Onde treinas/).tagName).toBe('INPUT');
    expect(screen.getByLabelText(/FC em repouso/).tagName).toBe('INPUT');
  });
});

describe('Onboarding — o que fica gravado', () => {
  it('uma altura ou um peso impossíveis não passam do passo 2, com o erro no campo (9.ª crítica)', async () => {
    renderOnboarding();
    clicar('Vamos a isso');
    const altura = screen.getByLabelText(/Altura/);
    const peso = screen.getByLabelText(/Peso atual/);
    fireEvent.change(altura, { target: { value: '1780' } });
    fireEvent.change(peso, { target: { value: '724' } });
    expect(screen.queryByRole('alert')).toBeNull();
    clicar('Continuar');
    expect(screen.getByTestId('onboarding')).toHaveAttribute('data-step', 'quem-es');
    await waitFor(() => expect(altura).toHaveFocus());
    expect(altura).toHaveAttribute('aria-invalid', 'true');
    expect(altura).toHaveAccessibleDescription('1780 cm está fora do possível. Escreve um valor entre 90 e 250 cm.');
    expect(peso).toHaveAccessibleDescription('724 kg está fora do possível. Escreve um valor entre 20 e 350 kg.');
    fireEvent.change(altura, { target: { value: '178' } });
    expect(altura).not.toHaveAttribute('aria-invalid');
    fireEvent.change(peso, { target: { value: '72.4' } });
    clicar('Continuar');
    expect(screen.getByTestId('onboarding')).toHaveAttribute('data-step', 'objetivo');
  });

  it('objetivo, semana e prova impossíveis não passam do seu passo, com o erro e o foco no campo (10.ª crítica)', async () => {
    renderOnboarding();
    const continuar = () => fireEvent.click(screen.getByRole('button', { name: 'Continuar' }));
    const muda = (rotulo, value) => { const el = screen.getByLabelText(rotulo); fireEvent.change(el, { target: { value } }); return el; };
    clicar('Vamos a isso');
    continuar();
    continuar(); // sem objetivo escolhido
    expect(passo()).toBe('objetivo');
    expect(document.querySelector('.v2-arr-err')).toHaveTextContent('Escolhe um objetivo, ou toca em «Saltar».');
    clicar(/Preparar uma prova/);
    expect(document.querySelector('.v2-arr-err')).toBeNull();
    continuar();
    continuar(); // sem dizer há quanto tempo corre (11.ª crítica)
    expect(passo()).toBe('como-corres');
    expect(document.querySelector('.v2-arr-err')).toHaveTextContent('Escolhe há quanto tempo corres, ou toca em «Saltar».');
    clicar(/Um a três anos/);
    const km = muda(/Km por semana/, '9999');
    const dias = muda(/Dias por semana/, '99');
    continuar();
    expect(passo()).toBe('como-corres');
    await waitFor(() => expect(km).toHaveFocus());
    expect(dias).toHaveAccessibleDescription('99 está fora do possível. Escreve um valor inteiro entre 0 e 7.');
    muda(/Km por semana/, '40');
    muda(/Dias por semana/, '4');
    for (let i = 0; i < 4; i += 1) continuar();
    expect(passo()).toBe('prova');
    muda(/Nome da prova/, 'Meia de Lisboa');
    muda(/Local/, 'Lisboa');
    const data = muda(/Data/, '2020-03-08');
    muda(/Distância/, '99999');
    const objetivo = muda(/Objetivo de tempo/, 'banana');
    continuar();
    expect(passo()).toBe('prova');
    await waitFor(() => expect(data).toHaveFocus());
    expect(document.querySelectorAll('.v2-arr-err')).toHaveLength(3);
    expect(objetivo).toHaveAttribute('aria-invalid', 'true');
    muda(/Data/, PROXIMA);
    muda(/Distância/, '21.1');
    muda(/Objetivo de tempo/, '1:45:00');
    continuar();
    expect(passo()).toBe('fecho');
    // E do último ecrã volta-se atrás.
    clicar('Voltar');
    expect(passo()).toBe('prova');
  });

  it('«Preparar uma prova» sem marcar nenhuma: o resumo diz que ficou por marcar (11.ª crítica)', () => {
    renderOnboarding();
    const continuar = () => fireEvent.click(screen.getByRole('button', { name: /^Continuar$/ }));
    clicar('Vamos a isso');
    continuar();
    clicar(/Preparar uma prova/);
    for (let i = 0; i < 8 && passo() !== 'prova'; i += 1) clicar('Continuar');
    expect(passo()).toBe('prova');
    fireEvent.click(screen.queryByRole('button', { name: /Ainda não tenho|Saltar/ }) || screen.getByRole('button', { name: /^Continuar$/ }));
    expect(passo()).toBe('fecho');
    expect(screen.getByText('Por marcar. Podes fazê-lo em Provas.')).toBeInTheDocument();
  });

  describe('o objetivo de tempo da prova (revisão da 10.ª crítica)', () => {
    const ateAProva = () => {
      renderOnboarding();
      clicar('Vamos a isso');
      for (let i = 0; i < 6; i += 1) clicar('Continuar');
      expect(passo()).toBe('prova');
    };
    const muda = (rotulo, value) => fireEvent.change(screen.getByLabelText(rotulo), { target: { value } });
    const meia = (objetivo) => {
      muda(/Nome da prova/, 'Meia de Lisboa'); muda(/Data/, PROXIMA); muda(/Distância/, '21.1'); muda(/Local/, 'Lisboa');
      muda(/Objetivo de tempo/, objetivo);
    };

    it('«1h45» é aceite e grava-se 1:45:00', async () => {
      ateAProva();
      meia('1h45');
      clicar('Continuar');
      expect(passo()).toBe('fecho');
      // A distância com vírgula (17.ª crítica, P2: «21.1 km»).
      expect(screen.getByText('A tua prova').closest('li')).toHaveTextContent('Meia de Lisboa · 21,1 km');
      clicar('Ver o Início primeiro');
      await waitFor(() => expect(raceInserts).toHaveLength(1));
      expect(raceInserts[0]).toMatchObject({ target_time: '1:45:00', target_time_seconds: 6300 });
    });

    it('«1:45» numa meia oferece «Usar 1:45:00», e depois segue', () => {
      ateAProva();
      meia('1:45');
      clicar('Continuar');
      expect(passo()).toBe('prova');
      fireEvent.click(screen.getByRole('button', { name: 'Usar 1:45:00' }));
      expect(screen.getByLabelText(/Objetivo de tempo/)).toHaveValue('1:45:00');
      expect(screen.getByLabelText(/Objetivo de tempo/)).toHaveFocus();
      expect(screen.queryByRole('alert')).toBeNull();
      clicar('Continuar');
      expect(passo()).toBe('fecho');
    });

    it('um objetivo já gravado em que ninguém mexeu não trava nem abre o formulário; mexido, trava', async () => {
      useAppStore.setState({ raceEvents: [{ id: 'r1', name: 'Meia de Lisboa', date: PROXIMA, distance_km: 21.1, race_type: 'estrada', location: 'Lisboa', target_time: 'sub 2h' }] });
      ateAProva();
      muda(/Objetivo de tempo/, 'sub 2');
      clicar('Continuar');
      expect(passo()).toBe('prova');
      muda(/Objetivo de tempo/, 'sub 2h');
      clicar('Continuar');
      expect(passo()).toBe('fecho');
      clicar('Ver o Início primeiro');
      await waitFor(() => expect(profileUpdates.length).toBeGreaterThan(0));
      expect(raceInserts).toHaveLength(0);
      expect(useAppStore.getState().openCreationMode).toBeNull();
    });
  });

  it('as respostas do passo 2 vão para profiles e o fecho grava onboarding_done', async () => {
    renderOnboarding();
    clicar('Vamos a isso');

    fireEvent.change(screen.getByLabelText(/Como te chamo/), { target: { value: 'Rui' } });
    fireEvent.change(screen.getByLabelText(/Nascimento/), { target: { value: '1988-04-14' } });
    fireEvent.change(screen.getByLabelText(/Altura/), { target: { value: '178' } });
    fireEvent.change(screen.getByLabelText(/Peso atual/), { target: { value: '72.4' } });
    fireEvent.change(screen.getByLabelText(/Género/), { target: { value: 'M' } });
    fireEvent.change(screen.getByLabelText(/Onde treinas/), { target: { value: 'Lisboa' } });
    fireEvent.change(screen.getByLabelText(/FC em repouso/), { target: { value: '54' } });

    clicar('Continuar');                                  // → objetivo
    clicar(/Preparar uma prova/);
    clicar('Continuar');                                  // → como corres
    clicar(/Um a três anos/);
    fireEvent.change(screen.getByLabelText(/Km por semana/), { target: { value: '38' } });
    fireEvent.change(screen.getByLabelText(/Dias por semana/), { target: { value: '5' } });
    clicar('Continuar');                                  // → como comes
    clicar('Sem lactose');
    clicar('Continuar');                                  // → memorias
    clicar('Continuar');                                  // → alertas
    clicar('Continuar');                                  // → a tua prova
    clicar('Ainda não tenho prova marcada');              // → fecho

    clicar('Ver o Início primeiro');

    await waitFor(() => expect(profileUpdates.length).toBeGreaterThan(0));
    const update = profileUpdates[0];
    expect(update).toMatchObject({
      display_name: 'Rui',
      birth_date: '1988-04-14',
      height_cm: 178,
      weight_kg: 72.4,
      gender: 'M',
      training_city: 'Lisboa',
      training_lat: 38.72,
      training_lon: -9.14,
      resting_hr_bpm: 54,
      experience_level: 'medio',
      dietary_restrictions: ['sem_lactose'],
      carol_push_enabled: true,
      carol_welcome_enabled: true,
      water_reminder_enabled: false,
      onboarding_done: true,
    });

    // O store reflete o fim do arranque mesmo antes de qualquer releitura.
    expect(useAppStore.getState().profile.onboarding_done).toBe(true);
  });

  it('o objetivo e a disponibilidade vão para a Memória do Coach', async () => {
    renderOnboarding();
    clicar('Vamos a isso');
    clicar('Continuar');
    clicar(/Voltar depois de uma pausa/);
    clicar('Continuar');
    fireEvent.change(screen.getByLabelText(/Km por semana/), { target: { value: '20' } });
    fireEvent.change(screen.getByLabelText(/Dias por semana/), { target: { value: '3' } });
    clicar('Continuar');
    clicar('Continuar'); // → memorias
    clicar('Continuar'); // → alertas
    clicar('Continuar'); // → a tua prova
    clicar('Ainda não tenho prova marcada'); // → fecho
    clicar('Ver o Início primeiro');

    await waitFor(() => expect(coachNoteInserts.length).toBe(2));
    expect(coachNoteInserts[0]).toMatchObject({ category: 'objetivo_pessoal' });
    expect(coachNoteInserts[0].note).toMatch(/Voltar depois de uma pausa/);
    expect(coachNoteInserts[1]).toMatchObject({ category: 'disponibilidade' });
    expect(coachNoteInserts[1].note).toMatch(/20 km por semana, 3 dias por semana/);
  });

  // 19.ª crítica, P2: «35.5 km · 1 dias» no resumo e na nota gravada.
  it('os km com vírgula e «1 dia» no singular, na nota gravada', async () => {
    renderOnboarding();
    clicar('Vamos a isso');
    clicar('Continuar');
    clicar(/Voltar depois de uma pausa/);
    clicar('Continuar');
    fireEvent.change(screen.getByLabelText(/Km por semana/), { target: { value: '35,5' } });
    fireEvent.change(screen.getByLabelText(/Dias por semana/), { target: { value: '1' } });
    clicar('Continuar');
    clicar('Continuar');
    clicar('Continuar');
    clicar('Continuar');
    clicar('Ainda não tenho prova marcada');
    expect(screen.getByText('35,5 km · 1 dia')).toBeInTheDocument();
    clicar('Ver o Início primeiro');
    await waitFor(() => expect(coachNoteInserts.length).toBe(2));
    expect(coachNoteInserts[1].note).toMatch(/35,5 km por semana, 1 dia por semana/);
  });

  it('o atleta pode adicionar memórias por chips de exemplos e são guardadas em coach_notes', async () => {
    renderOnboarding();
    clicar('Vamos a isso');
    clicar('Continuar'); // → objetivo
    clicar('Continuar'); // → como corres
    clicar('Continuar'); // → como comes
    clicar('Continuar'); // → memorias

    // 4 exemplos à vista (19.ª crítica); a fascite está atrás de «Ver mais», e o foco vai para o primeiro que aparece.
    expect(screen.queryByRole('button', { name: /Fascite plantar/ })).toBeNull();
    clicar('Ver mais');
    expect(screen.queryByRole('button', { name: 'Ver mais' })).toBeNull();
    await waitFor(() => expect(screen.getByRole('button', { name: /Dor no joelho nas descidas/ })).toHaveFocus());
    // Toca no chip de exemplo de fascite plantar
    clicar(/Fascite plantar/);
    expect(screen.getByTestId('onboarding-memorias-lista')).toBeInTheDocument();
    expect(screen.getByTestId('onboarding-memorias-lista')).toHaveTextContent('Fascite plantar');

    clicar('Continuar'); // → alertas
    clicar('Continuar'); // → a tua prova
    clicar('Ainda não tenho prova marcada'); // → fecho
    // No fecho ainda nada está guardado (21.ª crítica, n.º 50): «para guardar», não «guardada».
    expect(screen.getByTestId('onboarding-resumo')).toHaveTextContent('1 memória para guardar');
    expect(screen.getByTestId('onboarding-resumo')).not.toHaveTextContent(/memória guardada/);
    clicar('Ver o Início primeiro');

    await waitFor(() => expect(coachNoteInserts.length).toBeGreaterThan(0));
    expect(coachNoteInserts.some((n) => n.category === 'limitacao_fisica' && n.note === 'Fascite plantar')).toBe(true);
  });

  it('permite alternar os switches de alertas e grava no perfil', async () => {
    renderOnboarding();
    clicar('Vamos a isso');
    clicar('Continuar'); // → objetivo
    clicar('Continuar'); // → como corres
    clicar('Continuar'); // → como comes
    clicar('Continuar'); // → memorias
    clicar('Continuar'); // → alertas

    // Ligar lembretes de água
    await act(async () => { fireEvent.click(screen.getByRole('switch', { name: /Lembretes de hidratação/i })); });
    // Desligar alertas proativos
    fireEvent.click(screen.getByRole('switch', { name: 'Notificações da Carol' }));

    clicar('Continuar'); // → a tua prova
    clicar('Ainda não tenho prova marcada'); // → fecho
    clicar('Ver o Início primeiro');

    await waitFor(() => expect(profileUpdates.length).toBeGreaterThan(0));
    expect(profileUpdates[0]).toMatchObject({
      carol_push_enabled: false,
      carol_welcome_enabled: true,
      water_reminder_enabled: true,
    });
  });

  it('prova do passo 7 SEM os obrigatórios todos: pede os que faltam, e só sai com «Saltar sem marcar esta prova» (12.ª crítica)', async () => {
    renderOnboarding();
    clicar('Vamos a isso');
    clicar('Continuar');
    clicar('Continuar');
    clicar('Continuar');
    clicar('Continuar');
    clicar('Continuar'); // → alertas
    clicar('Continuar'); // → a tua prova
    fireEvent.change(screen.getByLabelText(/Nome da prova/), { target: { value: 'Meia de Lisboa' } });
    fireEvent.change(screen.getByLabelText(/Data/), { target: { value: '2027-03-08' } });
    fireEvent.change(screen.getByLabelText(/Distância/), { target: { value: '21.1' } });
    clicar('Continuar');
    expect(passo()).toBe('prova');
    expect(screen.getByLabelText(/Local/)).toHaveAccessibleDescription('Indica o local da prova.');
    expect(screen.getByLabelText(/Objetivo de tempo/)).toHaveAccessibleDescription('Indica o tempo que queres fazer.');
    clicar('Saltar sem marcar esta prova'); // → fecho
    clicar('Ver o Início primeiro');
    await waitFor(() => expect(useAppStore.getState().profile.onboarding_done).toBe(true));
    expect(useAppStore.getState().openCreationMode).toBeNull();
  });

  it('com o nome da prova só com espaços, «Continuar» pede-o no campo em vez de deitar a prova fora (12.ª crítica, P1)', async () => {
    renderOnboarding();
    clicar('Vamos a isso');
    for (let i = 0; i < 6; i += 1) clicar('Continuar');
    expect(passo()).toBe('prova');
    const nome = screen.getByLabelText(/Nome da prova/);
    fireEvent.change(nome, { target: { value: '   ' } });
    fireEvent.change(screen.getByLabelText(/Data/), { target: { value: PROXIMA } });
    fireEvent.change(screen.getByLabelText('Distância, km'), { target: { value: '21,1' } });
    fireEvent.change(screen.getByLabelText(/Objetivo de tempo/), { target: { value: '1:45:00' } });
    clicar('Continuar');
    expect(passo()).toBe('prova');
    expect(nome).toHaveAccessibleDescription('Escreve o nome da prova.');
    await waitFor(() => expect(nome).toHaveFocus());
  });

  it('um nome só com espaços no passo 1 dá erro, e o foco vai para o primeiro campo errado do ecrã (12.ª crítica)', async () => {
    renderOnboarding();
    clicar('Vamos a isso');
    const nome = screen.getByLabelText(/Como te chamo/);
    fireEvent.change(nome, { target: { value: '  ' } });
    fireEvent.change(screen.getByLabelText('Altura, cm'), { target: { value: '9' } });
    clicar('Continuar');
    expect(passo()).toBe('quem-es');
    expect(nome).toHaveAccessibleDescription('Escreve o teu nome, ou deixa o campo vazio.');
    await waitFor(() => expect(nome).toHaveFocus());
  });

  /* Relatado pelo utilizador: o arranque perguntava meia dúzia de campos da
     prova e depois atirava-o para o formulário de criar prova. Perguntados
     todos os obrigatórios, a prova nasce gravada e o formulário não abre. */
  it('prova do passo 7 COM os obrigatórios todos: grava-se e o formulário não abre', async () => {
    renderOnboarding();
    clicar('Vamos a isso');
    clicar('Continuar');
    clicar('Continuar');
    clicar('Continuar');
    clicar('Continuar');
    clicar('Continuar'); // → alertas
    clicar('Continuar'); // → a tua prova
    fireEvent.change(screen.getByLabelText(/Nome da prova/), { target: { value: 'Meia de Lisboa' } });
    fireEvent.change(screen.getByLabelText(/Data/), { target: { value: '2027-03-08' } });
    fireEvent.change(screen.getByLabelText(/Distância/), { target: { value: '21.1' } });
    fireEvent.change(screen.getByLabelText(/Local/), { target: { value: 'Lisboa' } });
    fireEvent.change(screen.getByLabelText(/Objetivo de tempo/), { target: { value: '1:45:00' } });
    clicar('Continuar'); // → fecho
    clicar('Ver o Início primeiro');

    await waitFor(() => expect(raceInserts.length).toBe(1));
    expect(raceInserts[0]).toMatchObject({
      name: 'Meia de Lisboa',
      date: '2027-03-08',
      location: 'Lisboa',
      distance_km: 21.1,
      target_time: '1:45:00',
      target_time_seconds: 6300,
      race_type: 'estrada',
    });
    /* Sem `status`, como o formulário da prova: deixa o default da coluna.
       Forçá-lo criava uma prova 'concluida' sem corrida ligada, que corta a
       sequência no Palmarés. */
    expect(raceInserts[0]).not.toHaveProperty('status');
    // 6300 s / 21,1 km = 298,58 → 299 s/km
    expect(raceInserts[0].target_pace_seconds_per_km).toBe(299);
    expect(useAppStore.getState().openCreationMode).toBeNull();
    expect(useAppStore.getState().raceEvents).toHaveLength(1);
  });

  /* Reabrir o arranque pelo Perfil restaura o rascunho com a prova ainda
     preenchida; sem dedupe, terminá-lo outra vez gravava uma segunda igual. */
  it('não grava a prova duas vezes se ela já existir com o mesmo nome e data', async () => {
    useAppStore.setState({
      raceEvents: [{ id: 'ja-existe', name: 'Meia de Lisboa', date: '2027-03-08', distance_km: 21.1 }],
    });
    renderOnboarding();
    clicar('Vamos a isso');
    clicar('Continuar');
    clicar('Continuar');
    clicar('Continuar');
    clicar('Continuar');
    clicar('Continuar'); // → alertas
    clicar('Continuar'); // → a tua prova
    fireEvent.change(screen.getByLabelText(/Nome da prova/), { target: { value: 'Meia de Lisboa' } });
    fireEvent.change(screen.getByLabelText(/Data/), { target: { value: '2027-03-08' } });
    fireEvent.change(screen.getByLabelText(/Distância/), { target: { value: '21.1' } });
    fireEvent.change(screen.getByLabelText(/Local/), { target: { value: 'Lisboa' } });
    fireEvent.change(screen.getByLabelText(/Objetivo de tempo/), { target: { value: '1:45:00' } });
    clicar('Continuar'); // → fecho
    clicar('Ver o Início primeiro');

    await waitFor(() => expect(profileUpdates.length).toBeGreaterThan(0));
    expect(raceInserts).toHaveLength(0);
    // E não manda o atleta para o formulário: a prova já lá está.
    expect(useAppStore.getState().openCreationMode).toBeNull();
  });

  /* Falhar a gravação não pode perder a prova: cai no formulário, como antes. */
  it('se a gravação da prova falhar, o formulário abre pré-preenchido', async () => {
    wireSupabase({ raceError: { message: 'boom' } });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    renderOnboarding();
    clicar('Vamos a isso');
    clicar('Continuar');
    clicar('Continuar');
    clicar(/Um a três anos/);
    clicar('Continuar');
    clicar('Continuar');
    clicar('Continuar'); // → alertas
    clicar('Continuar'); // → a tua prova
    fireEvent.change(screen.getByLabelText(/Nome da prova/), { target: { value: 'Meia de Lisboa' } });
    fireEvent.change(screen.getByLabelText(/Data/), { target: { value: '2027-03-08' } });
    fireEvent.change(screen.getByLabelText(/Distância/), { target: { value: '21.1' } });
    fireEvent.change(screen.getByLabelText(/Local/), { target: { value: 'Lisboa' } });
    fireEvent.change(screen.getByLabelText(/Objetivo de tempo/), { target: { value: '1:45:00' } });
    clicar('Continuar'); // → fecho
    clicar('Ver o Início primeiro');

    await waitFor(() => expect(useAppStore.getState().openCreationMode).toBe('race'));
    expect(useAppStore.getState().racePrefill).toMatchObject({ name: 'Meia de Lisboa', location: 'Lisboa', target_time: '1:45:00' });
    // 19.ª crítica, P2: diz porquê, e leva o nível já dito no arranque.
    expect(useAppStore.getState().racePrefill.notice).toBe('Não consegui guardar a prova. Confirma os dados e guarda outra vez.');
    expect(useAppStore.getState().racePrefill.experience_level).toBe('medio');
  });

  it('sem prova declarada não abre formulário nenhum', async () => {
    renderOnboarding();
    percorrerTudo();
    clicar('Ver o Início primeiro');
    await waitFor(() => expect(profileUpdates.length).toBeGreaterThan(0));
    expect(useAppStore.getState().openCreationMode).toBeNull();
    expect(useAppStore.getState().activeTab).toBe('home');
  });

  it('"Combinar o meu plano" termina o arranque e abre o chat com a Carol a falar', async () => {
    renderOnboarding();
    percorrerTudo();
    clicar('Combinar o meu plano');
    // O fim espera até 800 ms pelo histórico (desfazerEntradas): 1 s não chegava no CI (2026-12-19).
    await waitFor(() => expect(useAppStore.getState().activeTab).toBe('coach'), { timeout: 4000 });
    expect(useAppStore.getState().profile.onboarding_done).toBe(true);
    /* O arranque prometeu um plano: é ela que abre a conversa, não o atleta
       que tem de pedir (ver Coach/Coach.jsx, onboarding_start). */
    expect(useAppStore.getState().coachIntent).toBe('onboarding_start');
  });

  it('a coluna onboarding_done ainda não existir não perde as respostas', async () => {
    // O UPDATE inteiro falha (a coluna não existe); o store repete-o sem ela
    // e o fallback local impede o arranque de reaparecer neste dispositivo.
    wireSupabase({ profilesError: { code: '42703', message: 'column "onboarding_done" does not exist' } });
    vi.spyOn(console, 'error').mockImplementation(() => {});

    renderOnboarding();
    clicar('Vamos a isso');
    fireEvent.change(screen.getByLabelText(/Como te chamo/), { target: { value: 'Rui' } });
    percorrerTudoAPartirDoPasso2();
    clicar('Ver o Início primeiro');

    await waitFor(() => expect(profileUpdates.length).toBe(2));
    expect(profileUpdates[0]).toHaveProperty('onboarding_done', true);
    expect(profileUpdates[1]).not.toHaveProperty('onboarding_done');
    expect(profileUpdates[1]).toMatchObject({ display_name: 'Rui' });
    expect(localStorage.getItem(onboardingLocalKey('user-1'))).toBe('1');
  });
});

function percorrerTudoAPartirDoPasso2() {
  clicar('Continuar');           // → objetivo
  clicar('Continuar');           // → como corres
  clicar('Continuar');           // → como comes
  clicar('Continuar');           // → memorias
  clicar('Continuar');           // → alertas
  clicar('Continuar');           // → a tua prova
  clicar('Continuar');           // → fecho
}

describe('Onboarding — reentrada pelo Perfil', () => {
  it('preenche os campos a partir do perfil e da Memória do Coach', () => {
    seedStore({
      id: 'user-1',
      display_name: 'Rui',
      birth_date: '1988-04-14',
      height_cm: 178,
      weight_kg: 72.4,
      gender: 'M',
      experience_level: 'avancado',
      dietary_restrictions: ['sem_gluten'],
      dietary_notes: 'frutos secos',
    });
    useAppStore.setState({
      coachNotes: [
        { id: 'n1', category: 'objetivo_pessoal', note: 'Correr mais rápido — sem prova, foco em ritmo.' },
        { id: 'n2', category: 'disponibilidade', note: 'No arranque declarou 38 km por semana, 5 dias por semana.' },
      ],
    });

    renderOnboarding({ reentry: true });

    expect(screen.getByLabelText(/Como te chamo/)).toHaveValue('Rui');
    expect(screen.getByLabelText(/Nascimento/)).toHaveValue('1988-04-14');
    expect(screen.getByLabelText(/Altura/)).toHaveValue('178');
    expect(screen.getByLabelText(/Peso atual/)).toHaveValue('72,4');
    expect(screen.getByLabelText(/Género/)).toHaveValue('M');

    clicar('Continuar');
    expect(screen.getByRole('button', { name: /Correr mais rápido/ })).toHaveAttribute('aria-pressed', 'true');

    clicar('Continuar');
    expect(screen.getByRole('button', { name: /Mais de três anos/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByLabelText(/Km por semana/)).toHaveValue('38');
    expect(screen.getByLabelText(/Dias por semana/)).toHaveValue('5');

    clicar('Continuar');
    expect(screen.getByRole('button', { name: 'Sem glúten' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByLabelText(/Alergias/)).toHaveValue('frutos secos');
  });

  it('na reentrada o primeiro passo tem "Voltar", que fecha o arranque', () => {
    const onDone = vi.fn();
    renderOnboarding({ reentry: true, onDone });
    clicar('Voltar');
    expect(onDone).toHaveBeenCalled();
  });

  it('17.ª crítica (P2): a reentrada começa em «Quem és», sem a apresentação nem «Já uso a app noutro dispositivo»', () => {
    renderOnboarding({ reentry: true });
    expect(screen.queryByRole('button', { name: 'Vamos a isso' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Já uso a app/ })).toBeNull();
    expect(screen.getByLabelText(/Como te chamo/)).toBeInTheDocument();
  });

  it('17.ª crítica (P2): na reentrada, «Ver o Início primeiro» vai de facto para o Início', async () => {
    useAppStore.setState({ activeTab: 'perfil' });
    const onDone = vi.fn();
    renderOnboarding({ reentry: true, onDone });
    percorrerTudoAPartirDoPasso2();
    if (screen.queryByRole('button', { name: 'Ainda não tenho prova marcada' })) clicar('Ainda não tenho prova marcada');
    clicar('Ver o Início primeiro');
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(useAppStore.getState().activeTab).toBe('home');
  });

  it('no primeiro acesso o primeiro passo não tem "Voltar"', () => {
    renderOnboarding();
    expect(screen.queryByRole('button', { name: 'Voltar' })).toBeNull();
  });

  it('a prova já marcada volta a aparecer no passo 7', () => {
    useAppStore.setState({
      raceEvents: [{ id: 'r1', name: 'Meia de Lisboa', date: PROXIMA, distance_km: 21.1, race_type: 'trail' }],
    });
    renderOnboarding({ reentry: true });
    clicar('Continuar'); // quem-es
    clicar('Continuar'); // objetivo
    clicar('Continuar'); // como-corres
    clicar('Continuar'); // como-comes
    clicar('Continuar'); // memorias
    clicar('Continuar'); // alertas -> prova
    expect(screen.getByLabelText(/Nome da prova/)).toHaveValue('Meia de Lisboa');
    expect(screen.getByRole('button', { name: 'Trail' })).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('Onboarding — regra de arranque', () => {
  const semNada = { runs: [], meals: [], gymSessions: [], bodyAssessments: [], raceEvents: [] };

  it('mostra-se a quem não tem registo nenhum nem prova', () => {
    expect(shouldShowOnboarding({ profile: { id: 'u', onboarding_done: false }, ...semNada })).toBe(true);
    // Coluna ainda não existente na BD conta como "por fazer".
    expect(shouldShowOnboarding({ profile: { id: 'u' }, ...semNada })).toBe(true);
  });

  it('NÃO se mostra a quem já tem registos, mesmo sem onboarding_done', () => {
    const comRegistos = { ...semNada, runs: [{ id: 'r', date: '2026-09-01' }] };
    expect(shouldShowOnboarding({ profile: { id: 'u', onboarding_done: false }, ...comRegistos })).toBe(false);
    expect(shouldSilentlyMarkDone({ profile: { id: 'u', onboarding_done: false }, ...comRegistos })).toBe(true);
  });

  it('NÃO se mostra a quem já tem prova marcada', () => {
    const comProva = { ...semNada, raceEvents: [{ id: 'p', date: '2099-01-01' }] };
    expect(shouldShowOnboarding({ profile: { id: 'u', onboarding_done: false }, ...comProva })).toBe(false);
    expect(shouldSilentlyMarkDone({ profile: { id: 'u', onboarding_done: false }, ...comProva })).toBe(true);
  });

  it('NÃO se mostra depois de concluído — nem pela coluna nem pelo fallback local', () => {
    expect(shouldShowOnboarding({ profile: { id: 'u', onboarding_done: true }, ...semNada })).toBe(false);
    localStorage.setItem(onboardingLocalKey('u'), '1');
    expect(shouldShowOnboarding({ profile: { id: 'u', onboarding_done: false }, ...semNada })).toBe(false);
  });

  it('sem perfil carregado não decide nada', () => {
    expect(shouldShowOnboarding({ profile: null, ...semNada })).toBe(false);
    expect(shouldSilentlyMarkDone({ profile: null, ...semNada })).toBe(false);
  });
});

/* Auditoria a11y (passagem "harden"): a barra de segmentos é a indicação
   de onde se está nos passos. Sem semântica de progressbar, quem ouve o
   ecrã não tem nada. */
describe('Onboarding — progresso anunciado', () => {
  it('a barra é um progressbar que diz o passo em que se está', () => {
    renderOnboarding();
    clicar('Vamos a isso');
    const barra = screen.getByRole('progressbar');
    expect(barra).toHaveAttribute('aria-valuenow', '1');
    expect(barra).toHaveAttribute('aria-valuemax', '7');
    expect(barra).toHaveAttribute('aria-valuetext', 'Passo 1 de 7');
  });
});

describe('Onboarding — memórias (17.ª crítica, P2)', () => {
  const irParaMemorias = () => {
    renderOnboarding();
    clicar('Vamos a isso');
    clicar('Continuar'); // objetivo
    clicar('Continuar'); // como-corres
    clicar('Continuar'); // como-comes
    clicar('Continuar'); // memorias
  };

  it('uma memória repetida diz-se no campo e o texto fica; juntar deixa o foco no campo', () => {
    irParaMemorias();
    const campo = screen.getByLabelText('Nova memória');
    fireEvent.change(campo, { target: { value: 'Joelho sensível' } });
    clicar('Adicionar à memória');
    expect(campo).toHaveValue('');
    expect(campo).toHaveFocus();
    fireEvent.change(campo, { target: { value: 'joelho sensível' } });
    clicar('Adicionar à memória');
    expect(campo).toHaveValue('joelho sensível');
    expect(campo).toHaveAttribute('aria-invalid', 'true');
    expect(campo).toHaveAccessibleDescription(/Já tens esta memória na lista\./);
    expect(screen.getAllByRole('button', { name: /^Remover memória/ })).toHaveLength(1);
  });

  // 19.ª crítica, P2: escrita e não juntada com o +, perdia-se com «Continuar».
  it('«Continuar» junta a memória escrita e não adicionada; sem «Saltar» enquanto há texto', () => {
    irParaMemorias();
    fireEvent.change(screen.getByLabelText('Nova memória'), { target: { value: 'Só treino depois das 19h' } });
    expect(screen.queryByRole('button', { name: 'Saltar' })).toBeNull();
    clicar('Continuar');
    expect(passo()).not.toBe('memorias');
    fireEvent.click(screen.getByRole('button', { name: /Voltar/ }));
    expect(screen.getByRole('button', { name: 'Remover memória: Só treino depois das 19h' })).toBeInTheDocument();
    expect(screen.getByLabelText('Nova memória')).toHaveValue('');
  });

  it('tirar uma nota leva o foco à seguinte, e a última ao campo', async () => {
    irParaMemorias();
    const campo = screen.getByLabelText('Nova memória');
    for (const t of ['Primeira', 'Segunda']) {
      fireEvent.change(campo, { target: { value: t } });
      clicar('Adicionar à memória');
    }
    fireEvent.click(screen.getByRole('button', { name: 'Remover memória: Primeira' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Remover memória: Segunda' })).toHaveFocus());
    fireEvent.click(screen.getByRole('button', { name: 'Remover memória: Segunda' }));
    await waitFor(() => expect(campo).toHaveFocus());
  });
});

describe('Onboarding — a Carol responde', () => {
  it('trata o atleta pelo nome a partir do passo 3 e no fecho', () => {
    renderOnboarding();
    clicar('Vamos a isso');
    fireEvent.change(screen.getByLabelText(/Como te chamo/), { target: { value: 'Rui Mariano' } });
    clicar('Continuar');
    expect(screen.getByText('O que te traz aqui, Rui?')).toBeInTheDocument();
    clicar('Continuar'); // como-corres
    clicar('Continuar'); // como-comes
    clicar('Continuar'); // memorias
    expect(screen.getByRole('button', { name: 'Adicionar à memória' })).toHaveAccessibleDescription('Escreve primeiro a memória.');
    clicar('Continuar'); // alertas
    clicar('Continuar'); // prova
    clicar('Ainda não tenho prova marcada'); // fecho
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Está feito, Rui.');
  });

  it('a nota do passo passa a ser a resposta dela à escolha', () => {
    renderOnboarding();
    clicar('Vamos a isso');
    clicar('Continuar');
    expect(screen.queryByTestId('carol-note')).not.toBeInTheDocument();
    clicar(/Voltar depois de uma pausa/);
    const nota = screen.getByTestId('carol-note');
    expect(nota).toHaveTextContent(/as pernas não/);
    expect(nota).toHaveAttribute('data-reacting', 'true');
    // Desfazer a escolha cala-a outra vez.
    clicar(/Voltar depois de uma pausa/);
    expect(screen.queryByTestId('carol-note')).not.toBeInTheDocument();
  });

  it('com prova marcada, o fecho desenha as semanas até lá, uma a uma', () => {
    renderOnboarding();
    clicar('Vamos a isso');
    clicar('Continuar'); // quem-es
    clicar('Continuar'); // objetivo
    clicar('Continuar'); // como-corres
    clicar('Continuar'); // como-comes
    clicar('Continuar'); // memorias
    clicar('Continuar'); // alertas -> prova
    const d = new Date();
    d.setDate(d.getDate() + 7 * 12 + 2);
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    fireEvent.change(screen.getByLabelText(/Nome da prova/), { target: { value: 'Maratona do Porto' } });
    fireEvent.change(screen.getByLabelText(/^Data/), { target: { value: iso } });
    fireEvent.change(screen.getByLabelText(/Distância/), { target: { value: '42.2' } });
    fireEvent.change(screen.getByLabelText(/Local/), { target: { value: 'Porto' } });
    fireEvent.change(screen.getByLabelText(/Objetivo de tempo/), { target: { value: '3:45:00' } });
    clicar('Continuar'); // fecho
    const semanas = screen.getByTestId('onboarding-semanas');
    expect(semanas).toHaveAttribute('aria-label', '12 semanas até à prova Maratona do Porto');
    expect(semanas.querySelectorAll('.onb-week')).toHaveLength(12);
    expect(semanas.querySelectorAll('.onb-week-race')).toHaveLength(1);
  });

  it('sem prova, o fecho não desenha semanas', () => {
    renderOnboarding();
    percorrerTudo();
    expect(screen.queryByTestId('onboarding-semanas')).not.toBeInTheDocument();
  });

  it('prova a menos de uma semana, ainda sem nome: não diz "0 semanas até lá"', () => {
    renderOnboarding();
    clicar('Vamos a isso');
    clicar('Continuar');
    clicar('Continuar');
    fireEvent.change(screen.getByLabelText(/Km por semana/), { target: { value: '30' } });
    clicar('Continuar');
    clicar('Continuar');
    clicar('Continuar'); // memorias
    clicar('Continuar'); // alertas -> prova
    const d = new Date();
    d.setDate(d.getDate() + 5);
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    fireEvent.change(screen.getByLabelText(/^Data/), { target: { value: iso } });
    const nota = screen.getByTestId('carol-note');
    expect(nota).toHaveTextContent('É já esta semana. Não há plano que caiba; preparo-te a véspera e o dia.');
    expect(nota).not.toHaveTextContent(/0 semanas/);
  });

  // Frase aprovada pelo Rui (2026-12-22): com nome, na semana da prova o fecho diz «{Prova}: é já esta semana.»
  it('prova nesta semana, com nome: o fecho diz que é já esta semana', () => {
    renderOnboarding();
    clicar('Vamos a isso');
    clicar('Continuar');
    clicar('Continuar');
    fireEvent.change(screen.getByLabelText(/Km por semana/), { target: { value: '30' } });
    clicar('Continuar');
    clicar('Continuar');
    clicar('Continuar'); // memorias
    clicar('Continuar'); // alertas -> prova
    const d = new Date();
    d.setDate(d.getDate() + 3);
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    fireEvent.change(screen.getByLabelText(/Nome da prova/), { target: { value: 'Corrida do Tejo' } });
    fireEvent.change(screen.getByLabelText(/^Data/), { target: { value: iso } });
    fireEvent.change(screen.getByLabelText(/Dist/), { target: { value: '10' } });
    fireEvent.change(screen.getByLabelText(/^Local/), { target: { value: 'Lisboa' } });
    fireEvent.change(screen.getByLabelText(/Objetivo de tempo/), { target: { value: '0:55:00' } });
    clicar('Continuar');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Corrida do Tejo: é já esta semana.');
    expect(screen.getByText('Podes mudar isto quando quiseres: os teus dados e as notas no Perfil, a prova em Provas.')).toBeInTheDocument();
  });

  it('na reentrada com a prova já marcada, o objetivo não promete perguntar a data', () => {
    useAppStore.setState({
      coachNotes: [{ id: 'n1', category: 'objetivo_pessoal', note: 'Preparar uma prova — estrada ou trail, com data marcada.' }],
      raceEvents: [{ id: 'r1', name: 'Meia de Lisboa', date: PROXIMA, distance_km: 21.1, race_type: 'estrada' }],
    });
    renderOnboarding({ reentry: true });
    clicar('Continuar');
    const nota = screen.getByTestId('carol-note');
    expect(nota).toHaveTextContent('Com a prova marcada, cada semana tem uma função. Antes de acabarmos, confirmamos a data.');
    expect(nota).not.toHaveTextContent(/pergunto-te/);
  });
});

/* 14.ª crítica, P2: «1,200» km por semana travava o «Continuar» sem uma palavra. */
describe('Onboarding — um número que não se lê', () => {
  // 18.ª crítica, P2: os km por semana são decimais, como a distância («1,200» é 1,2). O que não se lê é «abc».
  it('«abc» km por semana: o «Continuar» não avança e diz porquê, no campo', async () => {
    renderOnboarding();
    clicar('Vamos a isso');
    clicar('Continuar');
    clicar('Continuar');
    expect(passo()).toBe('como-corres');
    fireEvent.click(document.querySelector('.v2-arr-opt'));
    fireEvent.change(screen.getByLabelText('Km por semana'), { target: { value: 'abc' } });
    clicar('Continuar');
    expect(passo()).toBe('como-corres');
    const campo = screen.getByLabelText('Km por semana');
    expect(campo).toHaveAttribute('aria-invalid', 'true');
    expect(document.getElementById(campo.getAttribute('aria-describedby'))).toHaveTextContent('Escreve só o número, por exemplo 10,5.');
    // Corrigido, a frase sai e o passo avança.
    fireEvent.change(campo, { target: { value: '30' } });
    expect(campo).not.toHaveAttribute('aria-invalid');
    clicar('Continuar');
    expect(passo()).not.toBe('como-corres');
  });
});

/* 14.ª crítica, P3: cada erro anuncia-se uma vez. O campo errado recebe o foco e lê a frase pelo
   aria-describedby; um role="alert" na mesma frase dizia-a outra vez. */
describe('Onboarding — um só anúncio por erro', () => {
  it('as frases dos erros não são alertas; o campo e a escolha apontam para elas', () => {
    renderOnboarding();
    clicar('Vamos a isso');
    clicar('Continuar');
    fireEvent.click(screen.getByRole('button', { name: 'Continuar' })); // objetivo, sem escolher
    expect(passo()).toBe('objetivo');
    const frase = document.getElementById('arr-goal-erro');
    expect(frase).toHaveTextContent('Escolhe um objetivo');
    expect(frase).not.toHaveAttribute('role');
    expect(document.querySelector('[aria-describedby="arr-goal-erro"]')).not.toBeNull();
    expect(screen.queryAllByRole('alert').filter((a) => a.classList.contains('v2-arr-err'))).toHaveLength(0);
  });
});

/* 16.ª crítica, P2: o «voltar» do telemóvel no arranque saía da app. Uma entrada por passo. */
describe('Onboarding — o voltar do telemóvel', () => {
  it('cada passo empilha uma entrada; o voltar recua um passo; o «Voltar» do ecrã não deixa a pilha a crescer', () => {
    const push = vi.spyOn(window.history, 'pushState');
    const back = vi.spyOn(window.history, 'back');
    renderOnboarding();
    const inicio = passo();
    clicar('Vamos a isso');
    const segundo = passo();
    clicar('Continuar');
    expect(push).toHaveBeenCalledTimes(2);
    act(() => { window.dispatchEvent(new PopStateEvent('popstate')); });
    expect(passo()).toBe(segundo);
    act(() => { window.dispatchEvent(new PopStateEvent('popstate')); });
    expect(passo()).toBe(inicio);
    // O «Voltar» do ecrã e o avançar reusam a entrada que ficou.
    clicar('Vamos a isso');
    expect(push).toHaveBeenCalledTimes(3);
    fireEvent.click(screen.getByRole('button', { name: 'Voltar' }));
    clicar('Vamos a isso');
    expect(push).toHaveBeenCalledTimes(3);
    expect(back).not.toHaveBeenCalled();
    push.mockRestore(); back.mockRestore();
  });
});

/* Revisão do 16.º lote, M1: as entradas dos passos ficavam no histórico depois de fechar o arranque (até 8
   «voltar» sem efeito; na reentrada, o histórico deixava de bater com a pilha da app). */
describe('Onboarding — o histórico depois de fechar', () => {
  // history.go como o browser: recua e dá um popstate, mais tarde.
  const espiaGo = () => vi.spyOn(window.history, 'go').mockImplementation(() => {
    setTimeout(() => window.dispatchEvent(new PopStateEvent('popstate')), 0);
  });
  it('no fim, as entradas dos passos saem todas antes de sair; o popstate desse recuo não chega à app', async () => {
    const go = espiaGo();
    const onDone = vi.fn();
    /* A pilha da app de verdade, montada antes (4.ª revisão: é ela que pergunta ao arranque primeiro). Do
       recuo do fecho não vê nada: não muda de separador, não fecha ecrãs nem recua mais. */
    const { renderHook } = await import('@testing-library/react');
    const { useAppNavigationHistory } = await import('../../utils/appNavigationHistory');
    const setActiveTab = vi.fn();
    const closeTopScreen = vi.fn();
    const pilha = renderHook(() => useAppNavigationHistory({ activeTab: 'home', isCreatingOrEditing: false, ready: true, setActiveTab, closeTopScreen }));
    const back = vi.spyOn(window.history, 'back');
    renderOnboarding({ onDone });
    clicar('Vamos a isso');
    while (passo() !== 'fecho') clicar('Continuar');
    clicar('Ver o Início primeiro');
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(go).toHaveBeenCalledTimes(1);
    expect(go).toHaveBeenCalledWith(-8);
    expect(setActiveTab).not.toHaveBeenCalled();
    expect(closeTopScreen).not.toHaveBeenCalled();
    expect(back).not.toHaveBeenCalled();
    back.mockRestore();
    pilha.unmount();
    go.mockRestore();
  });
  it('na reentrada, o «Voltar» do primeiro passo tira as entradas que ficaram antes de fechar', async () => {
    const go = espiaGo();
    const onDone = vi.fn();
    renderOnboarding({ reentry: true, onDone });
    clicar('Continuar');
    fireEvent.click(screen.getByRole('button', { name: 'Voltar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Voltar' }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(go).toHaveBeenCalledWith(-1);
    go.mockRestore();
  });
});

/* 16.ª crítica, P2: no arranque, os erros não tinham o resumo dos registos. */
describe('Onboarding — o resumo dos erros na barra', () => {
  it('dois campos errados: «Por corrigir: altura e peso.» por cima do «Continuar»; corrigidos, sai', () => {
    renderOnboarding();
    clicar('Vamos a isso');
    fireEvent.change(screen.getByLabelText(/Altura/), { target: { value: '1780' } });
    fireEvent.change(screen.getByLabelText(/Peso atual/), { target: { value: '724' } });
    clicar('Continuar');
    expect(screen.getByTestId('arr-resumo-erros')).toHaveTextContent('Por corrigir: altura e peso.');
    fireEvent.change(screen.getByLabelText(/Altura/), { target: { value: '178' } });
    fireEvent.change(screen.getByLabelText(/Peso atual/), { target: { value: '72' } });
    expect(screen.queryByTestId('arr-resumo-erros')).toBeNull();
  });
});

/* Revisão da 18.ª: a cidade, o push na reentrada e a resposta tardia do push. */
describe('Onboarding — revisão da 18.ª', () => {
  const ateAoFim = (cidade, { reentrada = false } = {}) => {
    if (!reentrada) clicar('Vamos a isso');
    if (cidade) fireEvent.change(screen.getByLabelText(/Onde treinas/), { target: { value: cidade } });
    for (let i = 0; i < 6; i += 1) clicar('Continuar');
    clicar('Ainda não tenho prova marcada');
  };

  it('a cidade escrita sem escolher fica com o nome que a pessoa escreveu, e as coordenadas da procura', async () => {
    renderOnboarding();
    ateAoFim('lisboa');
    clicar('Ver o Início primeiro');
    await waitFor(() => expect(profileUpdates.length).toBeGreaterThan(0));
    expect(profileUpdates[0]).toMatchObject({ training_city: 'lisboa', training_lat: 38.72, training_lon: -9.14 });
  });

  it('a procura da cidade que não responde: ao fim do limite grava-se só o nome', async () => {
    const { searchTrainingPlaces } = await import('../../utils/trainingPlace');
    const { CITY_TIMEOUT_MS } = await import('./Onboarding');
    expect(CITY_TIMEOUT_MS).toBeGreaterThanOrEqual(3000);
    expect(CITY_TIMEOUT_MS).toBeLessThanOrEqual(5000);
    searchTrainingPlaces.mockImplementationOnce(() => new Promise(() => {}));
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      renderOnboarding();
      ateAoFim('Sintra');
      clicar('Ver o Início primeiro');
      await act(async () => { vi.advanceTimersByTime(CITY_TIMEOUT_MS + 100); });
      await waitFor(() => expect(profileUpdates.length).toBeGreaterThan(0));
      expect(profileUpdates[0]).toMatchObject({ training_city: 'Sintra', training_lat: null, training_lon: null });
    } finally {
      vi.useRealTimers();
    }
  });

  it('na reentrada, com a conta já ligada, um dispositivo sem push não desliga as notificações', async () => {
    const { ensurePushSubscription } = await import('../../lib/push');
    ensurePushSubscription.mockResolvedValueOnce({ ok: false, error: 'Sem push.' });
    seedStore({ id: 'user-1', onboarding_done: true, carol_push_enabled: true });
    renderOnboarding({ reentry: true });
    ateAoFim(null, { reentrada: true });
    expect(await screen.findByText('Neste dispositivo não ligaram: o browser não deixou. Nos outros continuam ligadas.')).toBeInTheDocument();
    expect(screen.queryByText(/Ficaram desligadas/)).toBeNull();
  });

  it('a resposta do push que chega depois de gravar não volta a sujar o rascunho', async () => {
    const { ensurePushSubscription } = await import('../../lib/push');
    let responder;
    ensurePushSubscription.mockImplementationOnce(() => new Promise((r) => { responder = r; }));
    renderOnboarding();
    ateAoFim(null);
    clicar('Ver o Início primeiro');
    await waitFor(() => expect(profileUpdates.length).toBeGreaterThan(0));
    await waitFor(() => expect(localStorage.getItem('ironcoach_onboarding_draft_user-1')).toBeNull());
    await act(async () => { responder({ ok: false }); });
    // O rascunho grava-se com debounce: espera-se mais do que ele.
    await act(async () => { await new Promise((r) => setTimeout(r, 1200)); });
    expect(localStorage.getItem('ironcoach_onboarding_draft_user-1')).toBeNull();
  });
});

/* 19.ª crítica, P1: o fim do arranque guarda de verdade (ou diz que não) e a reentrada grava por cima. */
describe('Onboarding — 19.ª crítica: guardar o fim e a reentrada', () => {
  const irPara = (chave) => {
    for (let i = 0; i < 10 && passo() !== chave; i += 1) clicar('Continuar');
    expect(passo()).toBe(chave);
  };
  const dataDaProva = addDaysISO(todayISO(), 60);
  const prova = { id: 'race-1', name: 'Atlantic Cliff', date: dataDaProva, distance_km: 10, race_type: 'estrada', location: 'Sintra', target_time: '55:00', status: 'agendada' };
  const notas = [
    { id: 'n-obj', category: 'objetivo_pessoal', note: 'Preparar uma prova: estrada ou trail, com data marcada.' },
    { id: 'n-disp', category: 'disponibilidade', note: 'No arranque declarou 30 km por semana, 3 dias por semana.' },
    { id: 'n-fascite', category: 'saude', note: 'Fascite plantar' },
    { id: 'n-carol', category: 'objetivo_pessoal', note: 'Quer baixar dos 50 minutos.' },
  ];
  let fimDaReentrada;
  const reentrar = () => {
    seedStore({ id: 'user-1', onboarding_done: true });
    useAppStore.setState({ coachNotes: notas, raceEvents: [prova] });
    fimDaReentrada = vi.fn();
    renderOnboarding({ reentry: true, onDone: fimDaReentrada });
  };

  // 21.ª crítica, n.º 49: recarregada a app a meio, o arranque recomeçava no início com o rascunho preenchido.
  it('o passo vai no rascunho; ao voltar, continua nele com «Continuamos onde ficaste.»', async () => {
    renderOnboarding();
    clicar('Vamos a isso');
    fireEvent.change(screen.getByLabelText(/Como te chamo/), { target: { value: 'Rui' } });
    clicar('Continuar');
    expect(passo()).toBe('objetivo');
    await act(async () => { await new Promise((r) => setTimeout(r, 1200)); });
    expect(JSON.parse(localStorage.getItem('ironcoach_onboarding_draft_user-1'))._step).toBe(2);
    cleanup();
    renderOnboarding();
    expect(passo()).toBe('objetivo');
    expect(await screen.findByText('Continuamos onde ficaste.')).toBeInTheDocument();
    clicar('Voltar');
    expect(screen.getByDisplayValue('Rui')).toBeInTheDocument();
  });

  // Revisão de 41f002db: sair pelo «Voltar» do primeiro passo gravava o passo antigo do rascunho reposto.
  it('reentrada reposta no 2.º passo, recuar e sair pelo «Voltar» do primeiro: o rascunho fica sem passo', async () => {
    reentrar();
    fireEvent.change(screen.getByLabelText(/Como te chamo/), { target: { value: 'Rui Mariano' } });
    clicar('Continuar');
    const segundo = passo();
    await act(async () => { await new Promise((r) => setTimeout(r, 1200)); });
    expect(JSON.parse(localStorage.getItem('ironcoach_onboarding_draft_user-1'))._step).toBe(2);
    cleanup();
    reentrar();
    expect(passo()).toBe(segundo);
    expect(await screen.findByText('Continuamos onde ficaste.')).toBeInTheDocument();
    clicar('Voltar');
    fireEvent.change(screen.getByLabelText(/Como te chamo/), { target: { value: 'Rita' } });
    clicar('Voltar');
    await waitFor(() => expect(fimDaReentrada).toHaveBeenCalled());
    const guardado = JSON.parse(localStorage.getItem('ironcoach_onboarding_draft_user-1'));
    expect(guardado.display_name).toBe('Rita');
    expect(guardado._step ?? null).toBeNull();
  });
  // Revisão de 41f002db: o arranque deixado a meio aqui e acabado noutro aparelho abria a reentrada a meio.
  it('passo guardado pelo arranque: a reentrada do Perfil começa no início, sem «Continuamos onde ficaste.»', async () => {
    renderOnboarding();
    clicar('Vamos a isso');
    fireEvent.change(screen.getByLabelText(/Como te chamo/), { target: { value: 'Rui' } });
    clicar('Continuar');
    await act(async () => { await new Promise((r) => setTimeout(r, 1200)); });
    expect(JSON.parse(localStorage.getItem('ironcoach_onboarding_draft_user-1'))._step).toBe(2);
    cleanup();
    reentrar();
    expect(screen.getByLabelText(/Como te chamo/)).toBeInTheDocument();
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    expect(screen.queryByText('Continuamos onde ficaste.')).toBeNull();
  });

  it('o contrário: sem passo no rascunho, começa no início e sem aviso', () => {
    localStorage.setItem('ironcoach_onboarding_draft_user-1', JSON.stringify({ display_name: 'Rui' }));
    renderOnboarding();
    expect(passo()).toBe('carol');
    expect(screen.queryByText('Continuamos onde ficaste.')).toBeNull();
  });

  it('a gravação falha: fica no fecho com o aviso, o rascunho fica e não se marca como feito', async () => {
    wireSupabase({ profilesError: { code: '503', message: 'Service Unavailable' } });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const onDone = vi.fn();
    renderOnboarding({ onDone });
    clicar('Vamos a isso');
    fireEvent.change(screen.getByLabelText(/Como te chamo/), { target: { value: 'Rui' } });
    percorrerTudoAPartirDoPasso2();
    clicar('Ver o Início primeiro');
    expect(await screen.findByTestId('arr-falha-guardar')).toHaveTextContent('Não consegui guardar as tuas respostas');
    expect(passo()).toBe('fecho');
    expect(onDone).not.toHaveBeenCalled();
    expect(localStorage.getItem(onboardingLocalKey('user-1'))).toBeNull();
    expect(useAppStore.getState().profile.onboarding_done).toBeFalsy();
    await act(async () => { await new Promise((r) => setTimeout(r, 1200)); });
    expect(localStorage.getItem('ironcoach_onboarding_draft_user-1')).toContain('Rui');

    // A rede volta: o mesmo botão guarda e sai.
    wireSupabase();
    clicar('Ver o Início primeiro');
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(useAppStore.getState().profile.onboarding_done).toBe(true);
  });

  it('uma nota que não fica também trava o fim, e o perfil não se marca', async () => {
    wireSupabase({ noteError: { code: '503', message: 'x' } });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    renderOnboarding();
    clicar('Vamos a isso');
    clicar('Continuar');
    fireEvent.click(screen.getByRole('button', { name: /Manter-me saudável/ }));
    irPara('prova');
    clicar('Ainda não tenho prova marcada');
    clicar('Ver o Início primeiro');
    expect(await screen.findByTestId('arr-falha-guardar')).toBeInTheDocument();
    expect(profileUpdates).toHaveLength(0);
  });

  it('enquanto guarda, o botão diz «A guardar…» e o arranque não se fecha antes do fim', async () => {
    let soltar;
    const aGuardar = new Promise((r) => { soltar = r; });
    wireSupabase();
    const base = supabase.from.getMockImplementation();
    supabase.from.mockImplementation((t) => {
      if (t !== 'profiles') return base(t);
      return { update: (p) => { profileUpdates.push(p); return { eq: () => aGuardar.then(() => ({ error: null })) }; } };
    });
    const onSaving = vi.fn();
    const onDone = vi.fn();
    renderOnboarding({ onDone, onSaving });
    percorrerTudo();
    clicar('Combinar o meu plano');
    expect(await screen.findByRole('button', { name: 'A guardar…' })).toHaveAttribute('aria-disabled', 'true');
    expect(onSaving).toHaveBeenCalledWith(true);
    expect(onDone).not.toHaveBeenCalled();
    await act(async () => { soltar(); });
    await waitFor(() => expect(onDone).toHaveBeenCalled());
  });

  // 20.ª crítica, P2: recuar durante «A guardar…» abria a prova editável, e o que se escrevia perdia-se.
  it('enquanto guarda, os dois «Voltar» não recuam; acabado, o do ecrã volta a recuar', async () => {
    let soltar;
    const aGuardar = new Promise((r) => { soltar = r; });
    wireSupabase();
    const base = supabase.from.getMockImplementation();
    let falhar = true;
    supabase.from.mockImplementation((t) => {
      if (t !== 'profiles') return base(t);
      return { update: (p) => { profileUpdates.push(p); return { eq: () => aGuardar.then(() => ({ error: falhar ? { message: 'x' } : null })) }; } };
    });
    renderOnboarding({ onDone: vi.fn() });
    percorrerTudo();
    const fecho = passo();
    clicar('Combinar o meu plano');
    await screen.findByRole('button', { name: 'A guardar…' });
    expect(screen.getByRole('button', { name: 'Voltar' })).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Voltar' }));
    expect(passo()).toBe(fecho);
    const antes = window.history.length;
    act(() => { window.dispatchEvent(new PopStateEvent('popstate', { state: null })); });
    expect(passo()).toBe(fecho);
    // A entrada gasta pelo browser volta.
    expect(window.history.length).toBe(antes + 1);
    // A gravação falhou: fica no fecho, e o «Voltar» volta a recuar.
    await act(async () => { soltar(); });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Voltar' })).not.toHaveAttribute('aria-disabled'));
    fireEvent.click(screen.getByRole('button', { name: 'Voltar' }));
    expect(passo()).not.toBe(fecho);
    falhar = false;
  });

  it('reentrada: mudar a distância grava por cima da prova mostrada, pelo id', async () => {
    reentrar();
    irPara('prova');
    fireEvent.change(screen.getByLabelText(/Distância/), { target: { value: '12' } });
    irPara('fecho');
    clicar('Ver o Início primeiro');
    await waitFor(() => expect(raceUpdates).toHaveLength(1));
    expect(raceUpdates[0]).toMatchObject({ id: 'race-1', distance_km: 12 });
    expect(raceInserts).toHaveLength(0);
  });

  it('reentrada: mudar só a data não cria uma segunda prova', async () => {
    reentrar();
    irPara('prova');
    fireEvent.change(screen.getByLabelText(/^Data/), { target: { value: addDaysISO(dataDaProva, 1) } });
    irPara('fecho');
    clicar('Ver o Início primeiro');
    await waitFor(() => expect(raceUpdates).toHaveLength(1));
    expect(raceInserts).toHaveLength(0);
    expect(useAppStore.getState().raceEvents).toHaveLength(1);
  });

  it('reentrada: a memória tirada da lista apaga-se; as que não se mostraram ficam', async () => {
    reentrar();
    irPara('memorias');
    fireEvent.click(screen.getByRole('button', { name: 'Remover memória: Fascite plantar' }));
    irPara('fecho');
    clicar('Ver o Início primeiro');
    // Sem nada mudado no perfil, a reentrada não faz UPDATE (3.ª revisão): espera-se pelo fim.
    await waitFor(() => expect(fimDaReentrada).toHaveBeenCalled());
    expect(profileUpdates).toEqual([]);
    expect(coachNoteDeletes).toEqual(['n-fascite']);
  });

  it('reentrada: outro objetivo e outros km substituem as notas, sem juntar novas', async () => {
    reentrar();
    irPara('objetivo');
    fireEvent.click(screen.getByRole('button', { name: /Manter-me saudável/ }));
    irPara('como-corres');
    fireEvent.change(screen.getByLabelText(/km por semana/i), { target: { value: '45' } });
    irPara('fecho');
    clicar('Ver o Início primeiro');
    await waitFor(() => expect(fimDaReentrada).toHaveBeenCalled());
    expect(coachNoteUpdates.map((u) => u.id).sort()).toEqual(['n-disp', 'n-obj']);
    expect(coachNoteUpdates.find((u) => u.id === 'n-obj').note).toMatch(/^Manter-me saudável/);
    expect(coachNoteUpdates.find((u) => u.id === 'n-disp').note).toMatch(/45 km por semana/);
    expect(coachNoteInserts).toHaveLength(0);
    // A nota da Carol sobre o objetivo não se toca.
    expect(coachNoteUpdates.some((u) => u.id === 'n-carol')).toBe(false);
  });
});

// 19.ª crítica: «Já uso a app noutro dispositivo» sai antes dos alertas; não liga o push sem subscrição.
describe('«Já uso a app noutro dispositivo» e o push', () => {
  beforeEach(() => { seedStore({ id: 'user-1' }); });
  it('sem subscrição neste dispositivo, o push fica desligado', async () => {
    renderOnboarding();
    fireEvent.click(screen.getByRole('button', { name: 'Já uso a app noutro dispositivo' }));
    await waitFor(() => expect(profileUpdates.some((p) => 'carol_push_enabled' in p)).toBe(true));
    expect(profileUpdates.find((p) => 'carol_push_enabled' in p).carol_push_enabled).toBe(false);
  });
});

// 19.ª crítica: sair do arranque a meio sem o desfazer deixa as entradas dele mortas; o «voltar» salta-as.
describe('o histórico do arranque abandonado', () => {
  beforeEach(() => { seedStore({ id: 'user-1' }); });
  it('desmontado a meio, as entradas que empilhou ficam mortas', async () => {
    const { isDeadEntry } = await import('../../utils/appNavigationHistory');
    const push = vi.spyOn(window.history, 'pushState');
    const { unmount } = renderOnboarding();
    clicar('Vamos a isso');
    clicar('Continuar');
    const estados = push.mock.calls.map(([s]) => s).filter((s) => s?.ironcoachArranque);
    expect(estados.length).toBeGreaterThan(0);
    expect(estados.every((s) => !isDeadEntry(s))).toBe(true);
    unmount();
    expect(estados.every((s) => isDeadEntry(s))).toBe(true);
    push.mockRestore();
  });
});

/* 21.ª crítica, n.º 6: com o teclado aberto, o campo em uso ficava por baixo de «Continuar». O contentor que rola
   deixa a altura da barra de fora (scroll-padding), e o campo focado vem à vista (keepVisible). */
describe('Onboarding — o campo em uso por cima de «Continuar»', () => {
  const contentor = () => screen.getByTestId('onboarding').querySelector('.overflow-y-auto');

  it('o contentor que rola deixa a barra de fora, e focar um campo põe-no à vista', async () => {
    const vista = vi.fn();
    const antes = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = vista; // o jsdom não o tem
    try {
      renderOnboarding();
      clicar('Vamos a isso');
      expect(contentor().style.scrollPaddingBottom).toBe('calc(var(--action-bar-h, 0px) + 16px)');
      clicar('Continuar'); clicar('Continuar'); clicar('Continuar'); clicar('Continuar');
      expect(passo()).toBe('memorias');
      const campo = contentor().querySelector('textarea, input:not([type=checkbox]):not([type=radio])');
      vista.mockClear();
      fireEvent.focus(campo);
      await waitFor(() => expect(vista.mock.contexts).toContain(campo), { timeout: 1000 });
    } finally {
      Element.prototype.scrollIntoView = antes;
    }
  });

  it('o contrário: focar um botão não rola', async () => {
    const vista = vi.fn();
    const antes = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = vista; // o jsdom não o tem
    try {
      renderOnboarding();
      clicar('Vamos a isso');
      vista.mockClear();
      fireEvent.focus(screen.getByRole('button', { name: 'Continuar' }));
      await act(() => new Promise((r) => setTimeout(r, 400)));
      expect(vista).not.toHaveBeenCalled();
    } finally {
      Element.prototype.scrollIntoView = antes;
    }
  });
});

