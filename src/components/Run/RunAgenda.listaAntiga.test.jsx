import React from 'react';
import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useAppStore } from '../../store';
import { supabase, invokeEdgeFunctionWithTimeout } from '../../lib/supabase';
import { ToastProvider } from '../shared/ToastProvider';
import RunAgenda from './RunAgenda';
import { todayISO, addDaysISO } from '../../lib/utils';
import { dispensarConfirmacao } from '../../test/recordConfirmation';
import { CUP_EMPTY } from '../../store/cupSlice';
import * as F from '@formulas/cup.fixtures.ts';

vi.mock('../../lib/supabase', () => ({
  supabase: {
    from: () => ({
      update: () => ({ eq: () => Promise.resolve({ error: null }) }),
      insert: () => ({ select: () => ({ single: () => Promise.resolve({ data: null, error: null }) }) }),
    }),
  },
  invokeEdgeFunctionWithTimeout: vi.fn(),
}));

/* A data é RELATIVA a hoje, não fixa. Era '2026-09-16', e a 2026-09-17 estes
   testes começaram a falhar sozinhos: com a data no passado, o RaceHubView
   passa a mostrar o estado "prova concluída" (isCompleted por trainingStatus)
   — sem contagem decrescente, sem macrociclo, sem o botão de obter do site —,
   e três testes deste ficheiro procuravam exatamente isso. Uma data fixa no
   futuro é uma bomba-relógio; 30 dias à frente mantém a prova sempre por
   correr, com preparação a decorrer. Os testes que precisam de um dia
   concreto continuam a fixar o relógio com vi.setSystemTime, como já faziam. */
const EXISTING_RACE = {
  id: 'race-1',
  date: addDaysISO(todayISO(), 30),
  location: 'Lisboa',
  name: 'Corrida do Tejo',
  race_type: 'estrada',
  distance_km: 10,
  elevation_gain_m: null,
  experience_level: 'medio',
  race_priority: 'a',
  target_time: '55:00',
  target_time_seconds: 3300,
  target_pace_seconds_per_km: 330,
  website: 'https://corridadotejo.com/',
  web_info: null,
  notes: null,
};

function renderAgenda() {
  return render(
    <ToastProvider>
      <RunAgenda onClose={() => {}} />
    </ToastProvider>,
  );
}

/* O site oficial está recolhido no hub reorganizado (2026-11-22): abre-se antes de procurar o
   «Obter informação». */
function obterInfo() {
  const site = screen.getByTestId('race-hub-site');
  const toggle = site.querySelector(':scope > h2 > button');
  if (toggle.getAttribute('aria-expanded') !== 'true') fireEvent.click(toggle);
  return screen.getByRole('button', { name: /Obter informação/i });
}

/* Uma prova nova só tem os Detalhes (9.ª crítica, P2); a editar, há o separador. */
function abrirDetalhes() {
  if (useAppStore.getState().editingRaceId) fireEvent.click(screen.getByRole('tab', { name: /^Detalhes da prova$/i }));
  else expect(screen.queryByRole('tab')).toBeNull();
}

/* 21.ª crítica, n.º 4 (padrão B): depois de um pedido, a lista de provas escrevia-se a partir da do desenho. Uma prova
   juntada ou mudada entretanto desaparecia ou voltava atrás. E o rascunho só se mexe se a prova aberta for a mesma. */
const OUTRA = { ...EXISTING_RACE, id: 'race-2', name: 'Meia de Sintra', website: 'https://sintra.pt/', web_info: null };
const diasAntes = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return d.toISOString().slice(0, 10); };
const juntarOutra = () => act(() => { useAppStore.setState({ raceEvents: [...useAppStore.getState().raceEvents, OUTRA] }); });
const ids = () => useAppStore.getState().raceEvents.map((e) => e.id).sort();
const WEB = { required_documents: 'Cartão de cidadão.', schedule: [], source_url: 'https://corridadotejo.com/', fetched_at: '2026-08-19T10:00:00.000Z' };

describe('RunAgenda — a resposta atrasada não repõe a lista antiga', () => {
  beforeEach(() => {
    invokeEdgeFunctionWithTimeout.mockReset();
    localStorage.clear();
    useAppStore.setState({
      raceEvents: [EXISTING_RACE],
      profile: { id: 'user-1' },
      runs: [],
      editingRaceId: 'race-1',
      activeTab: 'holistica',
      pendingCalendarDate: null,
      setRaceEvents: (events) => useAppStore.setState({ raceEvents: events }),
      setNavGuard: () => {},
      setEditingRaceId: (id) => useAppStore.setState({ editingRaceId: id }),
    });
  });
  afterEach(() => { vi.restoreAllMocks(); });

  it('«Obter informação»: a prova juntada entretanto fica, e a informação entra na prova pedida', async () => {
    let chega;
    invokeEdgeFunctionWithTimeout.mockReturnValue(new Promise((r) => { chega = r; }));
    renderAgenda();
    fireEvent.click(obterInfo());
    juntarOutra();
    await act(async () => { chega({ data: { race_event: { ...EXISTING_RACE, web_info: WEB } }, error: null }); });
    await waitFor(() => expect(useAppStore.getState().raceEvents.find((e) => e.id === 'race-1').web_info).toEqual(WEB));
    expect(ids()).toEqual(['race-1', 'race-2']);
  });

  it('«Obter informação»: com outra prova aberta entretanto, o rascunho dela não recebe a informação', async () => {
    let chega;
    invokeEdgeFunctionWithTimeout.mockReturnValue(new Promise((r) => { chega = r; }));
    useAppStore.setState({ raceEvents: [EXISTING_RACE, OUTRA] });
    renderAgenda();
    fireEvent.click(obterInfo());
    act(() => { useAppStore.setState({ editingRaceId: 'race-2' }); });
    await waitFor(() => expect(screen.getAllByText('Meia de Sintra').length).toBeGreaterThan(0));
    await act(async () => { chega({ data: { race_event: { ...EXISTING_RACE, web_info: WEB } }, error: null }); });
    await waitFor(() => expect(useAppStore.getState().raceEvents.find((e) => e.id === 'race-1').web_info).toEqual(WEB));
    await act(() => new Promise((r) => setTimeout(r, 50)));
    expect(screen.queryByText('Cartão de cidadão.')).toBeNull();
  });

  it('«Marcar como concluída» falha: só o estado dela volta atrás, e a prova juntada entretanto fica', async () => {
    useAppStore.setState({ raceEvents: [{ ...EXISTING_RACE, date: diasAntes(3), status: 'agendada' }] });
    let falha;
    vi.spyOn(supabase, 'from').mockReturnValue({ update: () => ({ eq: () => new Promise((r) => { falha = r; }) }) });
    renderAgenda();
    fireEvent.click(screen.getByRole('tab', { name: /^Treino e evolução$/i }));
    fireEvent.click(screen.getByTestId('race-hub-mark-completed'));
    fireEvent.click(screen.getByRole('button', { name: /Sim, concluída/i }));
    await waitFor(() => expect(useAppStore.getState().raceEvents[0].status).toBe('concluida'));
    juntarOutra();
    await act(async () => { falha({ error: { message: 'sem rede' } }); });
    await waitFor(() => expect(useAppStore.getState().raceEvents.find((e) => e.id === 'race-1').status).toBe('agendada'));
    expect(ids()).toEqual(['race-1', 'race-2']);
  });

  it('«Guardar prova» a editar: a prova juntada entretanto fica, e as notas gravadas entram', async () => {
    let grava;
    vi.spyOn(supabase, 'from').mockReturnValue({ update: () => ({ eq: () => new Promise((r) => { grava = r; }) }) });
    renderAgenda();
    fireEvent.click(screen.getByRole('tab', { name: /^Detalhes da prova$/i }));
    fireEvent.change(screen.getByPlaceholderText('Logística, nutrição planeada...'), { target: { value: 'Levar géis.' } });
    fireEvent.click(screen.getAllByRole('button', { name: /Guardar prova/i })[0]);
    await waitFor(() => expect(grava).toBeTypeOf('function'));
    juntarOutra();
    await act(async () => { grava({ error: null }); });
    await waitFor(() => expect(useAppStore.getState().raceEvents.find((e) => e.id === 'race-1').notes).toBe('Levar géis.'));
    expect(ids()).toEqual(['race-1', 'race-2']);
  });
});

/* 21.ª crítica, n.º 3: uma lista nova (outra sessão, uma releitura) repunha o canónico inteiro da prova aberta, e as
   edições por guardar dos Detalhes perdiam-se sem aviso. */
describe('RunAgenda — uma lista nova não apaga as edições por guardar', () => {
  beforeEach(() => {
    invokeEdgeFunctionWithTimeout.mockReset();
    localStorage.clear();
    useAppStore.setState({
      raceEvents: [EXISTING_RACE], profile: { id: 'user-1' }, runs: [], editingRaceId: 'race-1', activeTab: 'holistica', pendingCalendarDate: null,
      setRaceEvents: (events) => useAppStore.setState({ raceEvents: events }), setNavGuard: () => {}, setEditingRaceId: (id) => useAppStore.setState({ editingRaceId: id }),
    });
  });
  afterEach(() => { vi.restoreAllMocks(); });
  const notas = () => screen.getByPlaceholderText('Logística, nutrição planeada...');
  const listaNova = (patch) => act(() => { useAppStore.setState({ raceEvents: [{ ...EXISTING_RACE, ...patch }] }); });

  it('com o formulário sujo: os campos do formulário não mudam, «Guardar prova» continua ativo, e a informação do site entra', async () => {
    renderAgenda();
    fireEvent.click(screen.getByRole('tab', { name: /^Detalhes da prova$/i }));
    fireEvent.change(notas(), { target: { value: 'Levar géis.' } });
    listaNova({ name: 'Corrida do Tejo 2027', web_info: WEB });
    await act(() => new Promise((r) => setTimeout(r, 30)));
    expect(notas()).toHaveValue('Levar géis.');
    expect(screen.getAllByRole('button', { name: /Guardar prova/i })[0]).toBeEnabled();
    expect(screen.getByDisplayValue('Corrida do Tejo')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: /^Treino e evolução$/i }));
    const toggle = screen.getByTestId('race-hub-site').querySelector(':scope > h2 > button');
    if (toggle.getAttribute('aria-expanded') !== 'true') fireEvent.click(toggle);
    await waitFor(() => expect(screen.getByText('Cartão de cidadão.')).toBeInTheDocument());
  });

  it('o contrário: sem edições por guardar, a lista nova repõe os campos', async () => {
    renderAgenda();
    fireEvent.click(screen.getByRole('tab', { name: /^Detalhes da prova$/i }));
    listaNova({ notes: 'Nota de outra sessão.' });
    await waitFor(() => expect(notas()).toHaveValue('Nota de outra sessão.'));
  });
});

