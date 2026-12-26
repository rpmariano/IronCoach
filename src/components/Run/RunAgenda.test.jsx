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

describe('RunAgenda — "Obter informação do site" & Dual-Page', () => {
  beforeEach(() => {
    invokeEdgeFunctionWithTimeout.mockReset();
    localStorage.clear();
    useAppStore.setState({
      raceEvents: [EXISTING_RACE],
      profile: { id: 'user-1' },
      runs: [],
      editingRaceId: null,
      activeTab: 'holistica',
      pendingCalendarDate: null,
      setRaceEvents: (events) => useAppStore.setState({ raceEvents: events }),
      setNavGuard: () => {},
      setEditingRaceId: (id) => useAppStore.setState({ editingRaceId: id }),
    });
  });

  afterEach(() => {
    // Alguns testes fazem vi.spyOn(supabase, 'from') para simular um insert
    // com id/website — sem restaurar, esse spy sobrevivia para os testes
    // seguintes e quebrava-os (mock global do módulo é partilhado entre
    // todos os testes deste describe).
    vi.restoreAllMocks();
  });

  it('não mostra o botão de obter do site sem website preenchido', () => {
    renderAgenda();
    expect(screen.queryByRole('button', { name: /Obter informação/i })).not.toBeInTheDocument();
  });

  it('a editar uma prova já gravada: pede com race_event_id e persiste de imediato no store', async () => {
    const updatedEvent = {
      ...EXISTING_RACE,
      web_info: {
        schedule: [{ label: 'Levantamento de dorsais', when: 'Sábado 14h-19h', where: 'Doca de Alcântara' }],
        required_documents: 'Cartão de cidadão.',
        category_info: null,
        gear_recommendations: null,
        logistics: null,
        route_summary: null,
        route_segments: null,
        caveats: null,
        source_url: 'https://corridadotejo.com/',
        fetched_at: '2026-08-19T10:00:00.000Z',
      },
    };
    invokeEdgeFunctionWithTimeout.mockResolvedValue({ data: { race_event: updatedEvent }, error: null });

    useAppStore.setState({ editingRaceId: 'race-1' });
    renderAgenda();

    fireEvent.click(obterInfo());

    expect(invokeEdgeFunctionWithTimeout).toHaveBeenCalledWith(
      'enrich-race-event',
      { body: { race_event_id: 'race-1' } },
      expect.any(Number),
    );

    await waitFor(() => {
      expect(screen.getByText('Cartão de cidadão.')).toBeInTheDocument();
    });
    expect(screen.getByText(/Doca de Alcântara/)).toBeInTheDocument();
    expect(useAppStore.getState().raceEvents[0].web_info).toEqual(updatedEvent.web_info);
    expect(screen.getByRole('button', { name: /Atualizar informação/i })).toBeInTheDocument();
  });

  it('BUG CORRIGIDO (2026-08-30) — prova NOVA com site preenchido mas sem "Obter informação" pedido: recolhe a informação automaticamente ao gravar', async () => {
    const insertedRace = {
      id: 'race-nova-1', date: '2026-09-13', location: 'Lisboa', name: 'Prova Teste',
      race_type: 'estrada', distance_km: 10, elevation_gain_m: null, experience_level: 'medio',
      race_priority: 'a', target_time: '1:00:00', target_time_seconds: 3600, target_pace_seconds_per_km: 360,
      website: 'https://novaprova.pt', web_info: null, notes: null, user_id: 'user-1', status: 'agendada',
    };
    vi.spyOn(supabase, 'from').mockReturnValue({
      insert: () => ({ select: () => ({ single: () => Promise.resolve({ data: insertedRace, error: null }) }) }),
      update: () => ({ eq: () => Promise.resolve({ error: null }) }),
    });
    invokeEdgeFunctionWithTimeout.mockResolvedValue({
      data: {
        race_event: {
          ...insertedRace,
          web_info: {
            schedule: [{ label: 'Partida', when: 'Domingo 09:00', where: null }],
            required_documents: null, category_info: null, gear_recommendations: null, logistics: null,
            route_summary: null, route_segments: null, caveats: null,
            source_url: 'https://novaprova.pt', fetched_at: '2026-08-30T10:00:00.000Z',
          },
        },
      },
      error: null,
    });

    useAppStore.setState({ editingRaceId: null });
    renderAgenda();
    fillRequiredFields();
    fireEvent.change(screen.getByPlaceholderText('https://...'), { target: { value: 'https://novaprova.pt' } });

    fireEvent.click(screen.getByRole('button', { name: /Guardar prova/i }));

    // O pedido usa o modo já persistido (race_event_id), tal como "Obter
    // Informação" numa prova existente — não bloqueia a navegação, que já
    // aconteceu (ver waitFor de baixo).
    await waitFor(() => {
      expect(invokeEdgeFunctionWithTimeout).toHaveBeenCalledWith(
        'enrich-race-event',
        { body: { race_event_id: 'race-nova-1' } },
        expect.any(Number),
      );
    });

    await waitFor(() => {
      expect(useAppStore.getState().raceEvents.find(e => e.id === 'race-nova-1')?.web_info?.schedule).toEqual([
        { label: 'Partida', when: 'Domingo 09:00', where: null },
      ]);
    });
  });

  it('BUG CORRIGIDO (2026-08-30) — o Hub embutido ao EDITAR uma prova gravada também respeita o início real da preparação (draft ficava sem created_at)', () => {
    // A correção do macrociclo comprimido (calculateRaceTrainingPlan) só
    // funciona se `race.created_at` chegar até ela. O RaceHubView embutido
    // na aba "Treino e evolução" recebe `race={draft}` — e o useEffect que
    // popula o draft ao editar uma prova gravada listava os campos do
    // formulário um a um, sem created_at, porque nunca é editável. Isso
    // fazia TODA prova em edição parecer "sem created_at" (nunca
    // comprimida) precisamente na única forma de veres o Hub de uma prova
    // já gravada nesta app — bug ainda visível depois da correção original.
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-30T12:00:00Z'));
    try {
      const compressedRace = {
        ...EXISTING_RACE,
        id: 'race-comprimida',
        date: '2026-09-13', // 14 dias à frente — 6 semanas recomendadas (10k/medio) não cabem
        distance_km: 10,
        experience_level: 'medio',
        created_at: '2026-08-30T10:14:44.086064+00:00',
      };
      useAppStore.setState({ raceEvents: [compressedRace], editingRaceId: 'race-comprimida' });
      renderAgenda();

      // Aba inicial ao editar já é "Treino e evolução" (o Hub embutido).
      const baseCard = screen.getByTestId('race-hub-phase-base');
      expect(within(baseCard).getByText('Não realizada')).toBeInTheDocument();
      expect(within(baseCard).queryByText('Concluída')).not.toBeInTheDocument();
      // Semana 5 (não 1): `currentWeek` conta pelo calendário ideal do
      // macrociclo (mesmo eixo das fases), não pelos dias decorridos desde
      // o início efetivo comprimido — ver bug relatado 2026-09-11 em
      // racePlanEngine.js. Nesta prova (14 dias à frente, taper de 2
      // semanas) hoje é o 1.º dia do Taper, que começa na semana 5 de 6; o
      // valor antigo ("Sem. 1 de 6") contradizia a própria fase ativa
      // (Polimento/Taper, mostrada ao lado) em vez de bater certo com ela.
      expect(screen.getByTestId('race-hub-phase')).toHaveTextContent('semana 5 de 6');
    } finally {
      vi.useRealTimers();
    }
  });

  describe('eliminar prova', () => {
    it('prova NOVA: não mostra o botão Eliminar (ainda não existe na BD)', () => {
      useAppStore.setState({ editingRaceId: null });
      renderAgenda();
      expect(screen.queryByRole('button', { name: /^Eliminar prova$/i })).not.toBeInTheDocument();

      abrirDetalhes();
      expect(screen.queryByRole('button', { name: /^Eliminar prova$/i })).not.toBeInTheDocument();
    });

    it('a EDITAR: pede confirmação num popup antes de eliminar, e cancelar não apaga nada', async () => {
      useAppStore.setState({ editingRaceId: 'race-1' });
      renderAgenda();

      fireEvent.click(screen.getAllByRole('button', { name: /^Eliminar prova$/i })[0]);
      expect(screen.getByTestId('race-remove-race')).toHaveTextContent('Podes anular logo a seguir.');

      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /^Cancelar$/i }));
      await waitFor(() => {
        expect(screen.queryByTestId('race-remove-race')).not.toBeInTheDocument();
      });
      expect(useAppStore.getState().raceEvents).toEqual([EXISTING_RACE]);
    });

    it('a EDITAR: confirmar no popup elimina a prova, atualiza o store e fecha o formulário', async () => {
      const onClose = vi.fn();
      useAppStore.setState({ editingRaceId: 'race-1' });
      render(<ToastProvider><RunAgenda onClose={onClose} /></ToastProvider>);

      fireEvent.click(screen.getAllByRole('button', { name: /^Eliminar prova$/i })[0]);
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Eliminar prova' }));

      await waitFor(() => {
        expect(useAppStore.getState().raceEvents).toEqual([]);
      });
      // Fechado o hub, o aviso fica com o «Anular» (10.ª crítica, P2).
      expect(screen.getByRole('button', { name: 'Anular' })).toBeInTheDocument();
      expect(useAppStore.getState().editingRaceId).toBeNull();
      expect(onClose).toHaveBeenCalled();
    });
  });

  /* 9.ª crítica, P2: era um modal «Dados Incompletos» com um erro de cada vez, a data vinha com o dia de
     hoje e o «Treino e evolução» de uma prova por gravar era um hub vazio. */
  it('prova nova: sem separadores e com a data vazia; guardar em branco mostra todos os erros junto dos campos', async () => {
    renderAgenda();
    expect(screen.queryByRole('tab')).toBeNull();
    expect(screen.queryByTestId('race-hub-countdown')).toBeNull();
    const campo = (id) => document.getElementById(id);
    expect(campo('ra-data')).toHaveValue('');
    fireEvent.click(screen.getByRole('button', { name: /Guardar prova/i }));
    expect(screen.queryByRole('dialog')).toBeNull();
    for (const [key, id] of [['date', 'ra-data'], ['location', 'ra-local'], ['name', 'ra-nome-da-prova'], ['level', 'ra-nivel-para-esta-prova'], ['goal', 'ra-objetivo-tempo-total']]) {
      const erro = screen.getByTestId(`ra-erro-${key}`);
      expect(campo(id)).toHaveAttribute('aria-invalid', 'true');
      expect(campo(id).getAttribute('aria-describedby')).toContain(erro.id);
    }
    await waitFor(() => expect(campo('ra-data')).toHaveFocus());
    // O erro sai assim que o campo fica bem, e os outros ficam.
    fireEvent.change(campo('ra-local'), { target: { value: 'Porto' } });
    expect(screen.queryByTestId('ra-erro-location')).toBeNull();
    expect(campo('ra-local')).not.toHaveAttribute('aria-invalid');
    expect(screen.getByTestId('ra-erro-name')).toBeInTheDocument();
  });

  /* Revisão do bloco B, pequenos: a subida por km já gravada travava guardar uma prova em que ele só mudava outra
     coisa. */
  describe('a subida por km de uma prova já gravada', () => {
    const TRAIL = { ...EXISTING_RACE, race_type: 'trail', distance_km: 5, elevation_gain_m: 6000 };
    const guardar = () => fireEvent.click(screen.getAllByRole('button', { name: /^Guardar (prova|alterações)$/i }).at(-1));
    it('mudar só o nome não trava pela subida', () => {
      useAppStore.setState({ raceEvents: [TRAIL], editingRaceId: 'race-1' });
      renderAgenda();
      abrirDetalhes();
      fireEvent.change(screen.getByPlaceholderText('ex.: Meia Maratona de Lisboa'), { target: { value: 'Trilho do Tejo' } });
      guardar();
      expect(screen.queryByTestId('ra-erro-elevation')).toBeNull();
    });
    it('o caminho contrário: mudar a subida para outra acima do limite trava', () => {
      useAppStore.setState({ raceEvents: [TRAIL], editingRaceId: 'race-1' });
      renderAgenda();
      abrirDetalhes();
      fireEvent.change(document.getElementById('ra-desnivel-subida-m') || screen.getByLabelText(/Subida/i), { target: { value: '7000' } });
      guardar();
      expect(screen.getByTestId('ra-erro-elevation')).toBeInTheDocument();
    });
  });

  // 16.ª crítica, P3: a mesma frase da corrida.
  it('objetivo «99:99:99»: os minutos e os segundos vão até 59', () => {
    renderAgenda();
    fillRequiredFields();
    fireEvent.change(screen.getByPlaceholderText('ex.: 1:45:00'), { target: { value: '99:99:99' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar prova/i }));
    expect(screen.getByTestId('ra-erro-goal')).toHaveTextContent('99:99:99 não é um tempo: os minutos e os segundos vão até 59.');
  });

  it('um tempo escrito sem distância não se queixa do objetivo, só da distância', () => {
    renderAgenda();
    fillRequiredFields();
    fireEvent.change(document.getElementById('ra-distancia'), { target: { value: '' } });
    fireEvent.change(screen.getByPlaceholderText('ex.: 1:45:00'), { target: { value: '50:00' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar prova/i }));
    expect(screen.getByTestId('ra-erro-distance')).toBeInTheDocument();
    expect(screen.queryByTestId('ra-erro-goal')).toBeNull();
  });

  // 19.ª crítica, P1: a editar, o tempo gravado manda; outra distância refaz o ritmo (ficava 4:42 a 47:00 em 15 km).
  it('a editar uma prova gravada com tempo, mudar a distância refaz o ritmo', () => {
    useAppStore.setState({ raceEvents: [EXISTING_RACE], editingRaceId: 'race-1' });
    renderAgenda();
    abrirDetalhes();
    expect(document.getElementById('ra-objetivo-pace').value).toBe('5:30');
    fireEvent.change(document.getElementById('ra-distancia'), { target: { value: '15' } });
    expect(document.getElementById('ra-objetivo-pace').value).toBe('3:40');
  });

  function fillRequiredFields() {
    abrirDetalhes();
    fireEvent.change(screen.getByPlaceholderText('ex.: Meia Maratona de Lisboa'), { target: { value: 'Prova Teste' } });
    if (!document.getElementById('ra-data').value) fireEvent.change(document.getElementById('ra-data'), { target: { value: addDaysISO(todayISO(), 30) } });
    fireEvent.change(screen.getByPlaceholderText('ex.: Lisboa'), { target: { value: 'Porto' } });
    // A distância começa vazia (20.ª crítica, P2).
    if (!document.getElementById('ra-distancia').value) fireEvent.change(document.getElementById('ra-distancia'), { target: { value: '10' } });
    const nivelSelect = screen.getAllByRole('combobox').find((s) => s.value === '');
    fireEvent.change(nivelSelect, { target: { value: 'medio' } });
    fireEvent.change(screen.getByPlaceholderText('ex.: 1:45:00'), { target: { value: '1:00:00' } });
  }

  /* Pedido do utilizador: acabada de criar, a página que interessa é a da
     PROVA — a preparação, o objetivo, o que falta —, não o mês inteiro do
     Calendário com ela a ser mais um ponto no dia. */
  it('prova NOVA: ao gravar, aterra no hub DESSA prova — independentemente do separador de origem', async () => {
    const insertedRace = { ...EXISTING_RACE, id: 'race-nova', website: null, web_info: null };
    vi.spyOn(supabase, 'from').mockReturnValue({
      insert: () => ({ select: () => ({ single: () => Promise.resolve({ data: insertedRace, error: null }) }) }),
      update: () => ({ eq: () => Promise.resolve({ error: null }) }),
    });
    useAppStore.setState({ activeTab: 'holistica' });
    renderAgenda();
    fillRequiredFields();

    fireEvent.click(screen.getByRole('button', { name: /Guardar prova/i }));
    await dispensarConfirmacao();

    await waitFor(() => {
      expect(useAppStore.getState().editingRaceId).toBe('race-nova');
    });
    // E não desvia para o Calendário pelo caminho.
    expect(useAppStore.getState().activeTab).toBe('holistica');
    // A confirmação sai com o gesto: o ecrã fica montado (já no hub) e ela
    // ficava presa por cima, sem se poder dispensar (revisão pré-deploy de
    // 79c0bf9 — já acontecia em produção).
    await waitFor(() => expect(screen.queryByTestId('record-confirmation-close')).toBeNull());
  });

  it('prova NOVA: gravada, o rascunho já não está guardado com a confirmação à vista', async () => {
    const insertedRace = { ...EXISTING_RACE, id: 'race-nova', website: null, web_info: null };
    vi.spyOn(supabase, 'from').mockReturnValue({
      insert: () => ({ select: () => ({ single: () => Promise.resolve({ data: insertedRace, error: null }) }) }),
      update: () => ({ eq: () => Promise.resolve({ error: null }) }),
    });
    renderAgenda();
    fillRequiredFields();
    fireEvent.click(screen.getByRole('button', { name: /Guardar prova/i }));
    await screen.findByTestId('record-confirmation-close');
    await new Promise((r) => setTimeout(r, 900)); // mais do que o debounce do rascunho
    expect(localStorage.getItem('ironcoach:prova-rascunho:nova')).toBeNull();
  });

  /* Sem linha devolvida pelo insert não há hub para abrir — aí o Calendário
     no dia da prova continua a ser o destino, em vez de não ir a lado nenhum. */
  it('prova NOVA sem id devolvido: recai no Calendário com a data pendente', async () => {
    useAppStore.setState({ activeTab: 'holistica' });
    renderAgenda();
    fillRequiredFields();
    const dateInput = document.querySelector('input[type="date"]');
    const expectedDate = dateInput.value;

    fireEvent.click(screen.getByRole('button', { name: /Guardar prova/i }));
    await dispensarConfirmacao();

    await waitFor(() => {
      expect(useAppStore.getState().activeTab).toBe('calendario');
    });
    expect(useAppStore.getState().pendingCalendarDate).toBe(expectedDate);
  });

  /* Relatado 2026-09-12: um "Guardar prova" aceso sem alterações convidava a
     gravar o nada. Desde 2026-09-27 o hub é um ecrã normal e, sem nada por
     gravar, nem tem a barra: ela aparece nos detalhes (apagada até haver
     alterações) e volta ao hub só se ficou alguma coisa por gravar. */
  it('a editar uma prova sem mexer em nada, o hub não tem "Guardar prova"; nos detalhes está desativado até haver alterações', () => {
    useAppStore.setState({ editingRaceId: 'race-1', activeTab: 'holistica' });
    renderAgenda();
    // Abre no Hub ("Treino e evolução"): nada para gravar, nenhuma barra.
    expect(screen.queryByRole('button', { name: /Guardar prova/i })).not.toBeInTheDocument();
    expect(screen.queryByTestId('action-bar')).not.toBeInTheDocument();

    abrirDetalhes();
    expect(screen.getByRole('button', { name: /Guardar prova/i })).toBeDisabled();
    fireEvent.change(screen.getByPlaceholderText('ex.: Meia Maratona de Lisboa'), { target: { value: 'Corrida do Tejo (editada)' } });
    expect(screen.getByRole('button', { name: /Guardar prova/i })).toBeEnabled();

    // De volta ao hub com a alteração por gravar: a barra fica.
    fireEvent.click(screen.getByRole('tab', { name: /^Treino e evolução$/i }));
    expect(screen.getByRole('button', { name: /Guardar prova/i })).toBeEnabled();
  });

  // 18.ª crítica, P2: editada a partir do hub, volta ao hub dela, não à lista.
  it('a editar uma prova: ao gravar, volta ao hub dela, no separador de origem e sem tocar no Calendário', async () => {
    useAppStore.setState({ editingRaceId: 'race-1', activeTab: 'holistica' });
    renderAgenda();
    abrirDetalhes();
    fireEvent.change(screen.getByPlaceholderText('ex.: Meia Maratona de Lisboa'), { target: { value: 'Corrida do Tejo (editada)' } });

    fireEvent.click(screen.getByRole('button', { name: /Guardar prova/i }));
    await dispensarConfirmacao();

    await waitFor(() => expect(screen.getByTestId('race-hub-countdown')).toBeVisible());
    expect(useAppStore.getState().editingRaceId).toBe('race-1');
    expect(screen.getByRole('tab', { name: /Treino e evolução/i })).toHaveAttribute('aria-selected', 'true');
    expect(useAppStore.getState().activeTab).toBe('holistica');
    expect(useAppStore.getState().pendingCalendarDate).toBeNull();
  });

  it('permite alternar entre "Treino e evolução" e "Detalhes da prova"', () => {
    useAppStore.setState({ editingRaceId: 'race-1' });
    renderAgenda();

    // Começa em Treino e evolução
    expect(screen.getByTestId('race-hub-countdown')).toBeInTheDocument();
    expect(screen.getByText(/Evolução e prontidão/i)).toBeInTheDocument();
    expect(screen.getByText(/As fases do plano/)).toBeInTheDocument();
    // A fase aparece em mais do que um sítio no macrociclo (o rótulo da fase
    // atual e a linha dela na lista), por isso conta-se em vez de exigir uma
    // só — com a data da prova relativa a hoje, quantas vezes aparece depende
    // da fase em que a preparação está.
    expect(screen.getAllByText(/Base Aeróbica/i).length).toBeGreaterThan(0);

    // Clica na aba Detalhes da prova
    abrirDetalhes();
    expect(screen.getByPlaceholderText('ex.: Meia Maratona de Lisboa')).toBeInTheDocument();

    // Volta para Treino e evolução
    fireEvent.click(screen.getByRole('tab', { name: /^Treino e evolução$/i }));
    expect(screen.getByTestId('race-hub-countdown')).toBeInTheDocument();
  });

  // Ver specs/nivel-por-prova.md, "Invalidação do nível declarado" — tipo,
  // distância e D+ são os três antecessores da pergunta de nível; mudar de
  // categoria depois de já ter respondido invalida a resposta.
  describe('invalidação do nível ao mudar tipo/distância/D+', () => {
    // Ordem estável dos <select> em "Detalhes da prova": Tipo, Nível,
    // Prioridade — a Distância deixou de ser <select> (Fase 0 do Troféu,
    // 2026-09-26: passou a número livre, ver distanceInput() abaixo) e o D+
    // é <input type="number">, nenhum dos dois é combobox, por isso não
    // desloca os índices entre estrada e trail.
    function comboboxes() {
      // A Distância é texto com sugestões (datalist), e também tem o papel de combobox: só os <select>.
      return screen.getAllByRole('combobox').filter((el) => el.tagName === 'SELECT');
    }
    function distanceInput() {
      return screen.getByLabelText(/Distância \(km\)/i);
    }

    /* 20.ª crítica, P2: numa prova nova o nível limpava-se em silêncio, a cada tecla (de 21 para 21,1
       passava por «2»). Agora fica, e ao sair do campo diz «Nível por confirmar», como a editar. */
    it('prova NOVA: mudar a distância de categoria mantém o nível e, ao sair do campo, pede para o confirmar', () => {
      useAppStore.setState({ editingRaceId: null });
      renderAgenda();
      abrirDetalhes();
      // A distância começa vazia.
      expect(distanceInput().value).toBe('');
      fireEvent.change(distanceInput(), { target: { value: '21' } });
      fireEvent.change(comboboxes()[1], { target: { value: 'medio' } });

      fireEvent.focus(distanceInput());
      fireEvent.change(distanceInput(), { target: { value: '2' } });
      // A meio da escrita: nem limpa nem avisa.
      expect(comboboxes()[1].value).toBe('medio');
      expect(screen.queryByText('Nível por confirmar')).toBeNull();
      fireEvent.change(distanceInput(), { target: { value: '21,1' } });
      fireEvent.blur(distanceInput());
      // 21 e 21,1 são da mesma categoria: nada a confirmar.
      expect(screen.queryByText('Nível por confirmar')).toBeNull();

      fireEvent.focus(distanceInput());
      fireEvent.change(distanceInput(), { target: { value: '10' } });
      expect(screen.queryByText('Nível por confirmar')).toBeNull();
      fireEvent.blur(distanceInput());
      expect(comboboxes()[1].value).toBe('medio');
      expect(screen.getByText('Nível por confirmar')).toBeInTheDocument();
    });

    /* Revisão do bloco B, dados e registos, 7: o nível escolhido antes da distância ficava sem categoria, e a
       categoria não ia no rascunho. */
    it('prova NOVA: o nível escolhido antes da distância fica dessa distância, e mudá-la de categoria pede para o confirmar', () => {
      useAppStore.setState({ editingRaceId: null });
      renderAgenda();
      abrirDetalhes();
      fireEvent.change(comboboxes()[1], { target: { value: 'medio' } });
      fireEvent.focus(distanceInput());
      fireEvent.change(distanceInput(), { target: { value: '21' } });
      fireEvent.blur(distanceInput());
      expect(screen.queryByText('Nível por confirmar')).toBeNull();
      fireEvent.focus(distanceInput());
      fireEvent.change(distanceInput(), { target: { value: '10' } });
      fireEvent.blur(distanceInput());
      expect(screen.getByText('Nível por confirmar')).toBeInTheDocument();
    });

    it('prova NOVA: o «Nível por confirmar» continua depois de recarregar', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        useAppStore.setState({ editingRaceId: null });
        const r = renderAgenda();
        abrirDetalhes();
        fireEvent.change(distanceInput(), { target: { value: '21' } });
        fireEvent.change(comboboxes()[1], { target: { value: 'medio' } });
        fireEvent.focus(distanceInput());
        fireEvent.change(distanceInput(), { target: { value: '10' } });
        fireEvent.blur(distanceInput());
        expect(screen.getByText('Nível por confirmar')).toBeInTheDocument();
        await act(async () => { vi.advanceTimersByTime(800); });
        r.unmount();
        renderAgenda();
        abrirDetalhes();
        expect(distanceInput().value).toBe('10');
        expect(screen.getByText('Nível por confirmar')).toBeInTheDocument();
      } finally { vi.useRealTimers(); }
    });

    it('o caminho contrário: o nível escolhido depois da distância, recarregar sem mudar nada: nada a confirmar', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        useAppStore.setState({ editingRaceId: null });
        const r = renderAgenda();
        abrirDetalhes();
        fireEvent.change(distanceInput(), { target: { value: '21' } });
        fireEvent.change(comboboxes()[1], { target: { value: 'medio' } });
        await act(async () => { vi.advanceTimersByTime(800); });
        r.unmount();
        renderAgenda();
        abrirDetalhes();
        expect(comboboxes()[1].value).toBe('medio');
        expect(screen.queryByText('Nível por confirmar')).toBeNull();
      } finally { vi.useRealTimers(); }
    });

    // Revisão da Fase 0 (2026-09-26): com step="0.001", o atalho da meia
    // (21.0975) deixava o campo :invalid.
    it('o atalho "Meia Maratona" deixa o campo de distância válido', () => {
      useAppStore.setState({ editingRaceId: null });
      renderAgenda();
      abrirDetalhes();
      expect(distanceInput()).toHaveAttribute('inputmode', 'decimal');
      fireEvent.click(screen.getByRole('button', { name: /^Meia maratona$/ }));
      expect(distanceInput().value).toBe('21,0975');
      expect(distanceInput().validity.valid).toBe(true);
    });

    it('prova NOVA: mudar a distância DENTRO da mesma categoria não limpa o nível', () => {
      useAppStore.setState({ editingRaceId: null });
      renderAgenda();
      abrirDetalhes();

      fireEvent.change(comboboxes()[1], { target: { value: 'medio' } });
      // 8 km continua categoria "10k" (categorizeDistance: km ≤ 11 → 10k).
      fireEvent.change(distanceInput(), { target: { value: '8' } });

      expect(comboboxes()[1].value).toBe('medio');
    });

    it('prova NOVA, trail: mudar o D+ de banda mantém o nível e pede para o confirmar', () => {
      useAppStore.setState({ editingRaceId: null });
      renderAgenda();
      abrirDetalhes();

      fireEvent.change(comboboxes()[0], { target: { value: 'trail' } });
      fireEvent.change(distanceInput(), { target: { value: '10' } });
      // 10 km com 200 m D+ → 20 m/km → banda "rolante".
      fireEvent.change(screen.getByPlaceholderText('ex.: 1200'), { target: { value: '200' } });
      fireEvent.change(comboboxes()[1], { target: { value: 'medio' } });
      expect(comboboxes()[1].value).toBe('medio');

      // 10 km com 600 m D+ → 60 m/km → banda "montanha": categoria mudou.
      fireEvent.change(screen.getByPlaceholderText('ex.: 1200'), { target: { value: '600' } });

      expect(comboboxes()[1].value).toBe('medio');
      expect(screen.getByText('Nível por confirmar')).toBeInTheDocument();
    });

    // 20.ª crítica, P2: 99 999 m em 21,1 km passava, e o hub dava 367:41 /km.
    it('a subida tem limite por km; dentro dele, guarda-se', () => {
      useAppStore.setState({ editingRaceId: null });
      renderAgenda();
      abrirDetalhes();
      fireEvent.change(comboboxes()[0], { target: { value: 'trail' } });
      fireEvent.change(distanceInput(), { target: { value: '21,1' } });
      fireEvent.change(screen.getByPlaceholderText('ex.: 1200'), { target: { value: '99999' } });
      fireEvent.blur(screen.getByPlaceholderText('ex.: 1200'));
      expect(screen.getByTestId('ra-erro-elevation')).toHaveTextContent('É mais de 1000 m de subida por km. Confirma o valor, em metros.');
      // O caminho contrário: um quilómetro vertical (1000 m em 1 km) e 2500 m em 21,1 km servem.
      fireEvent.change(screen.getByPlaceholderText('ex.: 1200'), { target: { value: '2500' } });
      expect(screen.queryByTestId('ra-erro-elevation')).toBeNull();
      fireEvent.change(distanceInput(), { target: { value: '1' } });
      fireEvent.change(screen.getByPlaceholderText('ex.: 1200'), { target: { value: '1000' } });
      expect(screen.queryByTestId('ra-erro-elevation')).toBeNull();
    });

    it('a EDITAR uma prova gravada: mudar a distância NÃO limpa o nível, só avisa para reconfirmar', () => {
      useAppStore.setState({ editingRaceId: 'race-1' }); // EXISTING_RACE: estrada, 10 km, nível "medio"
      renderAgenda();
      abrirDetalhes();

      expect(comboboxes()[1].value).toBe('medio');
      expect(screen.queryByText(/Mudaste o tipo, a distância ou a subida/i)).not.toBeInTheDocument();

      fireEvent.change(distanceInput(), { target: { value: '21.0975' } }); // 10k → meia

      // Não apaga uma resposta já gravada — só destaca para reconfirmação.
      expect(comboboxes()[1].value).toBe('medio');
      expect(screen.getByText(/Mudaste o tipo, a distância ou a subida/i)).toBeInTheDocument();
    });

    it('a EDITAR: reconfirmar o nível (reescolher no select) remove o aviso', () => {
      useAppStore.setState({ editingRaceId: 'race-1' });
      renderAgenda();
      abrirDetalhes();

      fireEvent.change(distanceInput(), { target: { value: '21.0975' } });
      expect(screen.getByText(/Mudaste o tipo, a distância ou a subida/i)).toBeInTheDocument();

      // O próprio atleta reconfirma o nível para a categoria atual (meia).
      fireEvent.change(comboboxes()[1], { target: { value: 'medio' } });

      expect(screen.queryByText(/Mudaste o tipo, a distância ou a subida/i)).not.toBeInTheDocument();
    });

    // Fase 0 do Troféu (2026-09-26): a Distância deixou de ser lista fixa —
    // agora qualquer distância é aceite (ex.: 8 km numa "10k", 7,4 km numa
    // prova livre), mantendo os atalhos da lista como pílulas/datalist.
    it('aceita uma distância livre fora da lista fixa (ex.: 7,4 km)', () => {
      useAppStore.setState({ editingRaceId: null });
      renderAgenda();
      abrirDetalhes();

      fireEvent.change(distanceInput(), { target: { value: '7.4' } });
      expect(distanceInput().value).toBe('7.4');
    });

    it('as pílulas de atalho continuam a preencher a distância com um clique', () => {
      useAppStore.setState({ editingRaceId: null });
      renderAgenda();
      abrirDetalhes();

      fireEvent.click(screen.getByRole('button', { name: 'Meia maratona' }));
      expect(distanceInput().value).toBe('21,0975');
    });
  });

  // Bug relatado 2026-08-29: uma prova recém-criada com pouco tempo real até
  // à corrida (o macrociclo recomendado não cabe) deixava de mostrar o
  // alerta "Tempo insuficiente" mal o cálculo antigo considerasse a
  // preparação teórica "em curso" — mesmo a prova acabada de nascer, sem um
  // único dia de treino. Ver src/utils/racePlanEngine.test.js para o mesmo
  // bug no motor do plano.
  describe('alerta de viabilidade não desaparece com macrociclo comprimido (bug 2026-08-29)', () => {
    it('prova nova a 17 dias de distância (10k): mostra "Tempo insuficiente" desde a criação, não só quando editada mais tarde', () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-08-27T12:00:00Z'));
      try {
        // experience_level no perfil — sem nível conhecido, assessRaceViability
        // não avalia nada (early return), independentemente da correção.
        useAppStore.setState({ editingRaceId: null, profile: { id: 'user-1', experience_level: 'medio' } });
        renderAgenda();
        abrirDetalhes();

        // A distância começa vazia (20.ª crítica, P2): 10k, e a data a 17 dias
        // (bem menos que as semanas mínimas recomendadas).
        fireEvent.change(document.getElementById('ra-distancia'), { target: { value: '10' } });
        const dateInput = document.querySelector('input[type="date"]');
        fireEvent.change(dateInput, { target: { value: '2026-09-13' } });

        expect(screen.getByText(/Tempo insuficiente para a preparação/i)).toBeInTheDocument();
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe('BUG CORRIGIDO (2026-08-30) — rascunho sobrevive a voltar de outra app', () => {
    it('prova NOVA: texto escrito sobrevive a um "recarregamento" (remount) da app', () => {
      vi.useFakeTimers();
      try {
        const { unmount } = renderAgenda();
        abrirDetalhes();
        fireEvent.change(screen.getByPlaceholderText('ex.: Meia Maratona de Lisboa'), { target: { value: 'Prova a meio de preencher' } });

        // Debounce da persistência (formDraftPersistence.js).
        vi.advanceTimersByTime(700);

        unmount();

        // "Reabrir a app" — nova instância do componente, tal como acontece
        // quando o Android recarrega a página ao voltar de outra app e
        // apaga todo o estado em memória.
        renderAgenda();
        abrirDetalhes();

        expect(screen.getByPlaceholderText('ex.: Meia Maratona de Lisboa').value).toBe('Prova a meio de preencher');
      } finally {
        vi.useRealTimers();
      }
    });

    it('gravar com sucesso limpa o rascunho — a próxima prova nova não vem com texto antigo', async () => {
      // Simula um rascunho já persistido de uma sessão anterior (poupa
      // esperar pelo debounce real de formDraftPersistence.js).
      localStorage.setItem('ironcoach:prova-rascunho:nova', JSON.stringify({ name: 'Rascunho Antigo' }));

      const { unmount } = renderAgenda();
      abrirDetalhes();
      expect(screen.getByPlaceholderText('ex.: Meia Maratona de Lisboa').value).toBe('Rascunho Antigo');

      fillRequiredFields();
      fireEvent.click(screen.getByRole('button', { name: /Guardar prova/i }));
      await dispensarConfirmacao();

      await waitFor(() => {
        expect(useAppStore.getState().activeTab).toBe('calendario');
      });
      unmount();

      expect(localStorage.getItem('ironcoach:prova-rascunho:nova')).toBeNull();

      // Próxima prova nova: sem vestígios do rascunho gravado/descartado.
      useAppStore.setState({ activeTab: 'holistica' });
      renderAgenda();
      abrirDetalhes();
      expect(screen.getByPlaceholderText('ex.: Meia Maratona de Lisboa').value).toBe('');
    });
  });
});


// Ponto 2 do handoff: a ação primária de cada ecrã de registo vive na barra
// de ação fixa (ActionBar), não no fim do formulário — antes ficava sempre
// abaixo da dobra.
describe('RunAgenda — ação primária na ActionBar', () => {
  beforeEach(() => {
    invokeEdgeFunctionWithTimeout.mockReset();
    localStorage.clear();
    useAppStore.setState({ raceEvents: [], runs: [], profile: { id: 'user-1' }, activeTab: 'holistica' });
  });

  it('renderiza o botão primário dentro da barra de ação fixa', () => {
    renderAgenda();
    const bar = screen.getByTestId('action-bar');
    expect(bar).toContainElement(screen.getByRole('button', { name: /Guardar prova/i }));
  });
});


/* Hora de partida (specs/plano-de-prova.md, "A véspera e a hora"): opcional,
   ao lado da data. É ela que deixa a Carol planear a véspera e a manhã com
   horas — sem ela o conselho fica em abstrato. Duas grafias da mesma coisa:
   a BD devolve 'HH:MM:SS' e o input só fala 'HH:MM'. */
describe('RunAgenda — hora de partida', () => {
  beforeEach(() => {
    invokeEdgeFunctionWithTimeout.mockReset();
    localStorage.clear();
    useAppStore.setState({
      raceEvents: [{ ...EXISTING_RACE, start_time: '09:00:00' }],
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

  const abrirHora = () => {
    abrirDetalhes();
    return screen.getByLabelText('Hora de partida (opcional)');
  };

  it("a hora vinda da BD ('09:00:00') abre como 09:00, grava-se em 'HH:MM' e reabre assim", async () => {
    const { unmount } = renderAgenda();
    const campo = abrirHora();
    expect(campo.value).toBe('09:00');

    fireEvent.change(campo, { target: { value: '08:45' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar prova/i }));

    await waitFor(() => {
      expect(useAppStore.getState().raceEvents[0].start_time).toBe('08:45');
    });
    unmount();

    // Reabrir a prova: a hora gravada volta ao campo, já sem os segundos.
    useAppStore.setState({ editingRaceId: 'race-1', activeTab: 'holistica' });
    renderAgenda();
    expect(abrirHora().value).toBe('08:45');
  });

  it('a hora é opcional: apagá-la grava null, não a cadeia vazia (a coluna é `time`)', async () => {
    renderAgenda();
    const campo = abrirHora();

    // Opcional = sem asterisco de obrigatório ao lado do rótulo.
    expect(document.querySelector('label[for="ra-hora-de-partida"]').textContent).toBe('Hora de partida (opcional)');

    fireEvent.change(campo, { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar prova/i }));

    await waitFor(() => {
      expect(useAppStore.getState().raceEvents[0].start_time).toBeNull();
    });
  });
});

/* BUG CORRIGIDO (2026-09-12) — uma escrita no store feita por este próprio
   ecrã (marcar concluída no Hub, obter informação do site) re-disparava o
   efeito que carrega o rascunho canónico, apagando o que estivesse escrito e
   por gravar na página "Detalhes" e limpando o isDirty.
   "Guardar prova" só está ativo com alterações por gravar — é por aí que se
   observa o isDirty de fora. */
describe('RunAgenda — escrita local no store não apaga o rascunho', () => {
  const diasAntes = (n) => {
    const d = new Date();
    d.setDate(d.getDate() - n);
    return d.toISOString().slice(0, 10);
  };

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

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const irPara = (pagina) => fireEvent.click(screen.getByRole('tab', { name: pagina }));
  const notas = () => screen.getByPlaceholderText('Logística, nutrição planeada...');
  const botaoGuardar = () => screen.getByRole('button', { name: /Guardar prova/i });

  // Revisão de 6e74f7a2: «Marcar o objetivo na prova» (utils/raceActions.js) abre já nos Detalhes.
  it('aberto com o foco «objetivo», o hub passa aos Detalhes e limpa o foco', async () => {
    useAppStore.setState({ raceHubFocus: { raceId: 'race-1', focus: 'objetivo' } });
    renderAgenda();
    await waitFor(() => expect(screen.getByRole('tab', { name: /^Detalhes da prova$/i })).toHaveAttribute('aria-selected', 'true'));
    expect(useAppStore.getState().raceHubFocus).toBeNull();
  });

  // 21.ª crítica, n.º 29: «Falta a distância da prova.» no hub leva aos Detalhes, com o foco no campo da distância.
  it('aberto com o foco «distancia», passa aos Detalhes e o foco vai para a distância', async () => {
    useAppStore.setState({ raceHubFocus: { raceId: 'race-1', focus: 'distancia' } });
    renderAgenda();
    await waitFor(() => expect(screen.getByRole('tab', { name: /^Detalhes da prova$/i })).toHaveAttribute('aria-selected', 'true'));
    await waitFor(() => expect(document.activeElement).toBe(document.getElementById('ra-distancia')), { timeout: 1500 });
  });

  // Revisão de 75fc1255: o deslizar suave, cortado pelo scrollIntoView do foco, voltava ao hub. A página chega sem animação.
  it.each(['distancia', 'hora'])('com o foco «%s», o carrossel vai aos Detalhes sem animação', async (focus) => {
    const original = Element.prototype.scrollTo;
    const pedidos = [];
    Element.prototype.scrollTo = function scrollTo(opts) { if (typeof opts?.left === 'number') pedidos.push(opts?.behavior); };
    try {
      useAppStore.setState({ raceHubFocus: { raceId: 'race-1', focus } });
      renderAgenda();
      await waitFor(() => expect(screen.getByRole('tab', { name: /^Detalhes da prova$/i })).toHaveAttribute('aria-selected', 'true'));
      await waitFor(() => expect(pedidos.length).toBeGreaterThan(0));
      expect(pedidos.at(-1)).toBe('instant');
    } finally {
      Element.prototype.scrollTo = original;
    }
  });
  it('o contrário: com o foco «objetivo» (sem campo a focar), desliza como sempre', async () => {
    const original = Element.prototype.scrollTo;
    const pedidos = [];
    Element.prototype.scrollTo = function scrollTo(opts) { if (typeof opts?.left === 'number') pedidos.push(opts?.behavior); };
    try {
      useAppStore.setState({ raceHubFocus: { raceId: 'race-1', focus: 'objetivo' } });
      renderAgenda();
      await waitFor(() => expect(screen.getByRole('tab', { name: /^Detalhes da prova$/i })).toHaveAttribute('aria-selected', 'true'));
      await waitFor(() => expect(pedidos.length).toBeGreaterThan(0));
      expect(pedidos.at(-1)).toBe('smooth');
    } finally {
      Element.prototype.scrollTo = original;
    }
  });

  // Revisão de e5b4cea9: depois da partida, o plano está num <details> fechado; o foco «plano» abre-o.
  it('com o foco «plano» e o plano num <details> fechado, abre-o antes do scroll', async () => {
    const details = document.createElement('details');
    const splits = document.createElement('div');
    splits.setAttribute('data-testid', 'race-hub-v2-splits');
    details.appendChild(splits);
    document.body.prepend(details);
    try {
      useAppStore.setState({ raceHubFocus: { raceId: 'race-1', focus: 'plano' } });
      renderAgenda();
      await waitFor(() => expect(details.open).toBe(true), { timeout: 1500 });
    } finally {
      details.remove();
    }
  });

  // Revisão de 489e743d: o foco leva a prova; o de outra prova (o hub dela não chegou a abrir) não se aplica.
  it('o foco de outra prova não se aplica a esta, e sai ao fechar o hub', async () => {
    useAppStore.setState({ raceHubFocus: { raceId: 'outra', focus: 'objetivo' } });
    const { unmount } = renderAgenda();
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByRole('tab', { name: /^Detalhes da prova$/i })).toHaveAttribute('aria-selected', 'false');
    unmount();
    expect(useAppStore.getState().raceHubFocus).toBeNull();
  });

  it('com o foco «objetivo» numa prova concluída, fica no hub', async () => {
    // O carrossel não se mexe para a página 2 (que, com a prova concluída, nem existe).
    const original = Element.prototype.scrollTo;
    const scrollTo = vi.fn();
    Element.prototype.scrollTo = scrollTo;
    try {
      useAppStore.setState({ raceEvents: [{ ...EXISTING_RACE, status: 'concluida' }], raceHubFocus: { raceId: 'race-1', focus: 'objetivo' } });
      renderAgenda();
      await new Promise((r) => setTimeout(r, 20));
      expect(scrollTo.mock.calls.filter(([o]) => (o?.left ?? 0) !== 0 || o?.behavior === 'smooth')).toHaveLength(0);
    } finally {
      Element.prototype.scrollTo = original;
    }
    expect(useAppStore.getState().raceHubFocus).toBeNull();
  });

  it('marcar concluída pelo Hub tranca os detalhes de criação: sem "Detalhes da prova" nem "Guardar prova", fica "Eliminar prova"', async () => {
    // Data passada: aí a ação vive no estado pós-prova do hub, já ativa.
    useAppStore.setState({
      raceEvents: [{ ...EXISTING_RACE, date: diasAntes(3), status: 'agendada' }],
    });
    renderAgenda();

    irPara(/^Detalhes da prova$/i);
    fireEvent.change(notas(), { target: { value: 'Levar géis extra.' } });
    expect(botaoGuardar()).toBeEnabled();

    irPara(/^Treino e evolução$/i);
    fireEvent.click(screen.getByTestId('race-hub-mark-completed'));
    fireEvent.click(screen.getByRole('button', { name: /Sim, concluída/i }));

    await waitFor(() => {
      expect(useAppStore.getState().raceEvents[0].status).toBe('concluida');
    });

    // Prova concluída (pedido 2026-09-13): os detalhes de criação não se
    // editam mais — o resultado edita-se pelo registo da corrida.
    expect(screen.queryByRole('tab', { name: /^Detalhes da prova$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Editar Detalhes/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Guardar prova/i })).not.toBeInTheDocument();
    // O botão diz o que apaga: a prova (regra do Rui, 2026-11-15).
    expect(screen.getAllByRole('button', { name: 'Eliminar prova' }).length).toBeGreaterThan(0);
    // E fechar não avisa de alterações por gravar que já não se podem gravar.
    fireEvent.click(screen.getByRole('button', { name: 'Voltar' }));
    expect(screen.queryByText('Tens alterações por guardar')).not.toBeInTheDocument();
  });

  // 19.ª crítica: «Marcar como concluída» tem «Anular», como no Calendário.
  it('marcar concluída pelo Hub traz «Anular», que a volta a pôr agendada', async () => {
    useAppStore.setState({ raceEvents: [{ ...EXISTING_RACE, date: diasAntes(3), status: 'agendada' }] });
    renderAgenda();
    irPara(/^Treino e evolução$/i);
    fireEvent.click(screen.getByTestId('race-hub-mark-completed'));
    fireEvent.click(screen.getByRole('button', { name: /Sim, concluída/i }));
    await waitFor(() => expect(useAppStore.getState().raceEvents[0].status).toBe('concluida'));
    fireEvent.click(await screen.findByRole('button', { name: 'Anular' }));
    await waitFor(() => expect(useAppStore.getState().raceEvents[0].status).toBe('agendada'));
  });

  it('uma prova já concluída abre só com o hub e "Eliminar prova", e descarta um rascunho antigo dos detalhes', () => {
    // Um rascunho por gravar de antes da conclusão já não tem onde ir: não
    // pode ficar invisível a marcar a prova como "suja" (revisão pré-deploy).
    localStorage.setItem('ironcoach:prova-rascunho:race-1', JSON.stringify({ notes: 'Levar géis extra.' }));
    useAppStore.setState({
      raceEvents: [{ ...EXISTING_RACE, date: diasAntes(3), status: 'concluida' }],
      editingRaceId: 'race-1',
    });
    renderAgenda();
    expect(screen.getByTestId('race-hub-completed')).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: /^Detalhes da prova$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: /^Treino e evolução$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Guardar prova/i })).not.toBeInTheDocument();
    // O botão diz o que apaga: a prova (regra do Rui, 2026-11-15).
    expect(screen.getAllByRole('button', { name: 'Eliminar prova' }).length).toBeGreaterThan(0);
    // O rascunho antigo foi descartado: fechar não avisa, e o localStorage ficou limpo.
    expect(localStorage.getItem('ironcoach:prova-rascunho:race-1')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Voltar' }));
    expect(screen.queryByText('Tens alterações por guardar')).not.toBeInTheDocument();
  });

  it('"Obter informação do site" mantém a edição por gravar em "Detalhes" (e o isDirty)', async () => {
    const web_info = {
      schedule: [{ label: 'Partida', when: 'Domingo 09:00', where: null }],
      required_documents: 'Cartão de cidadão.',
      category_info: null,
      gear_recommendations: null,
      logistics: null,
      route_summary: null,
      route_segments: null,
      caveats: null,
      source_url: 'https://corridadotejo.com/',
      fetched_at: '2026-09-12T10:00:00.000Z',
    };
    invokeEdgeFunctionWithTimeout.mockResolvedValue({
      data: { race_event: { ...EXISTING_RACE, web_info } },
      error: null,
    });

    renderAgenda();

    irPara(/^Detalhes da prova$/i);
    fireEvent.change(notas(), { target: { value: 'Dorsal levantado na véspera.' } });
    expect(botaoGuardar()).toBeEnabled();

    irPara(/^Treino e evolução$/i);
    fireEvent.click(obterInfo());

    await waitFor(() => {
      expect(screen.getByText('Cartão de cidadão.')).toBeInTheDocument();
    });

    irPara(/^Detalhes da prova$/i);
    expect(notas()).toHaveValue('Dorsal levantado na véspera.');
    expect(botaoGuardar()).toBeEnabled();
  });
});

/* Apagar a prova-objetivo de um plano deixa-o sem objetivo — o atleta pode
   fazê-lo, mas sabendo o que vem a seguir (specs/plano-vinculado-a-prova.md
   §2.5). Este teste também guarda o caminho que só corre com um plano
   vinculado no store: foi escrito a ler uma constante declarada mais abaixo
   no componente, e sem um plano o callback nunca corria e o erro passava. */
describe('RunAgenda — eliminar a prova-objetivo de um plano', () => {
  beforeEach(() => {
    localStorage.clear();
    useAppStore.setState({
      raceEvents: [EXISTING_RACE],
      profile: { id: 'user-1' },
      runs: [],
      editingRaceId: 'race-1',
      setRaceEvents: (events) => useAppStore.setState({ raceEvents: events }),
      setNavGuard: () => {},
      setEditingRaceId: (id) => useAppStore.setState({ editingRaceId: id }),
    });
  });

  const abrirEliminar = () => {
    renderAgenda();
    // Há um Eliminar em cada página do carrossel (Treino e Detalhes); os
    // dois abrem o mesmo diálogo.
    fireEvent.click(screen.getAllByRole('button', { name: /^Eliminar prova$/i })[0]);
  };

  it('avisa que o plano fica sem objetivo quando a prova é o objetivo de um plano aceite', () => {
    useAppStore.setState({
      coachPlans: [{ id: 'p1', status: 'aceite', race_id: 'race-1', period_start: todayISO(), period_end: EXISTING_RACE.date }],
    });
    abrirEliminar();
    expect(screen.getByText(/é o objetivo do teu plano de treino/i)).toBeInTheDocument();
    expect(screen.getByText(/a Carol vai querer falar contigo/i)).toBeInTheDocument();
  });

  it('sem plano vinculado, o aviso de sempre', () => {
    useAppStore.setState({ coachPlans: [{ id: 'p1', status: 'aceite', race_id: 'outra', period_start: todayISO(), period_end: EXISTING_RACE.date }] });
    abrirEliminar();
    expect(screen.getByTestId('race-remove-race')).toHaveTextContent('Podes anular logo a seguir.');
    expect(screen.queryByText(/é o objetivo do teu plano/i)).not.toBeInTheDocument();
  });
});

/* Fase 0 do Troféu (2026-09-26): o intervalo do plano era aberto (`< end`)
   — uma prova PRINCIPAL marcada exatamente no ÚLTIMO dia (period_end) de um
   plano em curso, a preparar OUTRA prova, não disparava o aviso "Vai
   chocar com o plano", quando é precisamente esse o dia que o plano ainda
   preparava. Passa a intervalo fechado (`<= end`). */
describe('RunAgenda — aviso "Vai chocar com o plano" (intervalo fechado)', () => {
  beforeEach(() => {
    localStorage.clear();
    useAppStore.setState({
      raceEvents: [EXISTING_RACE, { id: 'outra-prova', date: EXISTING_RACE.date, name: 'Outra Prova', status: 'agendada' }],
      profile: { id: 'user-1' },
      runs: [],
      editingRaceId: 'race-1', // EXISTING_RACE: race_priority 'a', principal
      setRaceEvents: (events) => useAppStore.setState({ raceEvents: events }),
      setNavGuard: () => {},
      setEditingRaceId: (id) => useAppStore.setState({ editingRaceId: id }),
    });
  });

  it('a prova cai exatamente no ÚLTIMO dia (period_end) de um plano que prepara outra prova: avisa', () => {
    useAppStore.setState({
      coachPlans: [{ id: 'p1', status: 'aceite', race_id: 'outra-prova', period_start: todayISO(), period_end: EXISTING_RACE.date }],
    });
    renderAgenda();
    abrirDetalhes();
    expect(screen.getByText(/Vai chocar com o plano/i)).toBeInTheDocument();
    expect(screen.getByText(/depois de guardares, quero falar/)).toBeInTheDocument();
    expect(screen.getByText(/Outra Prova/i)).toBeInTheDocument();
  });

  it('17.ª crítica (P2): uma prova nova com um plano aceite a preparar outra começa «Secundária», sem o aviso', () => {
    useAppStore.setState({
      editingRaceId: null,
      coachPlans: [{ id: 'p1', status: 'aceite', race_id: 'outra-prova', period_start: todayISO(), period_end: EXISTING_RACE.date }],
    });
    renderAgenda();
    abrirDetalhes();
    expect(screen.getByLabelText('Prioridade desta prova')).toHaveValue('b');
    expect(screen.queryByText(/Vai chocar com o plano/i)).not.toBeInTheDocument();
  });

  it('revisão da 17.ª: uma principal cancelada não conta, e a prova nova começa «Principal»', () => {
    useAppStore.setState({
      editingRaceId: null, coachPlans: [],
      raceEvents: [{ id: 'c1', name: 'Cancelada', date: addDaysISO(todayISO(), 20), race_priority: 'a', status: 'cancelada' }],
    });
    renderAgenda();
    abrirDetalhes();
    expect(screen.getByLabelText('Prioridade desta prova')).toHaveValue('a');
  });

  it('17.ª crítica (P2): sem outra principal nem plano, uma prova nova começa «Principal»', () => {
    useAppStore.setState({ editingRaceId: null, coachPlans: [], raceEvents: [] });
    renderAgenda();
    abrirDetalhes();
    expect(screen.getByLabelText('Prioridade desta prova')).toHaveValue('a');
  });

  it('a prova cai um dia DEPOIS do fim do plano: não avisa', () => {
    useAppStore.setState({
      coachPlans: [{ id: 'p1', status: 'aceite', race_id: 'outra-prova', period_start: todayISO(), period_end: addDaysISO(EXISTING_RACE.date, -1) }],
    });
    renderAgenda();
    abrirDetalhes();
    expect(screen.queryByText(/Vai chocar com o plano/i)).not.toBeInTheDocument();
  });
});

/* A prova de uma jornada do Troféu (race_events.cup_round_id, specs/
   trofeu.md §3.4). Revisão da Fase 1 (2026-09-26): data, distância e local
   são do organizador — o servidor recusa mudá-los (42501) e o formulário
   deixava editá-los e mostrava o erro cru. Ficam só de leitura e fora do
   payload; o objetivo e o nível ficam opcionais (o tempo da jornada fica
   vazio até o atleta o marcar). Uma prova normal não muda nada. */
describe('RunAgenda — prova de uma jornada do Troféu', () => {
  const JORNADA = {
    ...EXISTING_RACE,
    id: 'race-j',
    name: 'Corrida CCD Cascais',
    location: 'Cascais',
    distance_km: 7.4,
    race_priority: 'b',
    experience_level: null,
    target_time: null,
    target_time_seconds: null,
    target_pace_seconds_per_km: null,
    website: null,
    cup_round_id: 'round-ccd',
  };

  const montar = (race) => {
    invokeEdgeFunctionWithTimeout.mockReset();
    localStorage.clear();
    useAppStore.setState({
      raceEvents: [race],
      profile: { id: 'user-1' },
      runs: [],
      editingRaceId: race.id,
      activeTab: 'holistica',
      pendingCalendarDate: null,
      setRaceEvents: (events) => useAppStore.setState({ raceEvents: events }),
      setNavGuard: () => {},
      setEditingRaceId: (id) => useAppStore.setState({ editingRaceId: id }),
    });
    renderAgenda();
    abrirDetalhes();
  };

  afterEach(() => { vi.restoreAllMocks(); });

  it('data, distância e local ficam só de leitura, com a razão à vista', () => {
    montar(JORNADA);
    expect(screen.getByLabelText(/^Data/)).toHaveAttribute('readonly');
    expect(screen.getByLabelText(/^Local/)).toHaveAttribute('readonly');
    expect(screen.getByLabelText(/^Distância/)).toHaveAttribute('readonly');
    expect(screen.getByTestId('ra-jornada-organizador')).toHaveTextContent('dados do organizador');
  });

  it('grava as notas sem objetivo nem nível, e sem enviar data, distância ou local', async () => {
    let payload = null;
    vi.spyOn(supabase, 'from').mockReturnValue({
      update: (p) => { payload = p; return { eq: () => Promise.resolve({ error: null }) }; },
    });
    montar(JORNADA);
    fireEvent.change(screen.getByLabelText('Notas (opcional)'), { target: { value: 'ir com calma' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar prova/i }));
    await waitFor(() => expect(payload).not.toBeNull());
    expect(payload).toMatchObject({
      notes: 'ir com calma',
      experience_level: null,
      target_time: null,
      target_time_seconds: null,
      target_pace_seconds_per_km: null,
    });
    expect(payload).not.toHaveProperty('date');
    expect(payload).not.toHaveProperty('distance_km');
    expect(payload).not.toHaveProperty('location');
  });

  /* Revisão da Fase 3: o seletor "Prioridade desta prova" gravava 'a' numa
     jornada sem o custo que a ação "Promover" do Troféu diz antes (o taper,
     as outras jornadas que mudam de papel). Agora "Principal" abre o mesmo
     diálogo (CupPromoteDialog); só o "Promover" dele põe a 'a' no rascunho,
     que se grava com o formulário. */
  describe('promover a jornada pelo seletor de prioridade', () => {
    const PERFIL = { id: 'user-1', gender: 'M', birth_date: '1982-01-24', experience_level: 'medio' };
    const X3 = { ...JORNADA, id: 'x3', date: '2027-01-24', cup_round_id: 'r-c3', race_priority: 'b' };
    const CUP = {
      ...CUP_EMPTY,
      status: 'ready', userId: 'user-1', dismissals: [],
      editions: [{ ...F.CASCAIS_34_ABERTA, competition: F.CASCAIS_COMPETITION }],
      enrollments: [{ id: 'enr1', user_id: 'user-1', edition_id: F.CASCAIS_34.id, team_id: 't-ccd', season_goal: 'participar', status: 'ativa', entry_by: 'atleta' }],
      participations: [{ id: 'p3', enrollment_id: 'enr1', round_id: 'r-c3', decision: 'vou', decision_source: 'atleta' }],
      catalog: { [F.CASCAIS_34.id]: { status: 'ready', rounds: F.CASCAIS_ROUNDS, courses: F.CASCAIS_COURSES, overrides: F.CASCAIS_OVERRIDES, categories: F.CASCAIS_CATEGORIES, teams: F.CASCAIS_TEAMS } },
      results: { status: 'ready', enrollmentId: 'enr1', rows: [], teamRows: [] },
    };
    const montarJornada = (race = X3) => {
      localStorage.clear();
      useAppStore.setState({
        session: { user: { id: 'user-1' } }, cup: CUP, coachPlans: [],
        raceEvents: [race], profile: PERFIL, runs: [], editingRaceId: 'x3', activeTab: 'holistica', pendingCalendarDate: null,
        setRaceEvents: (events) => useAppStore.setState({ raceEvents: events }),
        setNavGuard: () => {},
        setEditingRaceId: (id) => useAppStore.setState({ editingRaceId: id }),
      });
      renderAgenda();
      abrirDetalhes();
      return screen.getByLabelText(/^Prioridade desta prova/);
    };

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2027-01-19T10:00:00Z'));
    });
    afterEach(() => {
      vi.useRealTimers();
      useAppStore.setState({ session: null, cup: CUP_EMPTY });
    });

    it('"Principal" mostra primeiro o custo; "Cancelar" não muda nada', async () => {
      const select = montarJornada();
      expect(select).toHaveValue('b');
      fireEvent.change(select, { target: { value: 'a' } });
      const dialogo = screen.getByTestId('cup-promover-dialog');
      expect(dialogo).toHaveTextContent('Promover a jornada 3 a principal?');
      expect(screen.getAllByTestId('cup-promover-linha')[0]).toHaveTextContent(/^Uma prova principal muda o treino à volta dela/);
      // Ainda nada no rascunho.
      expect(select).toHaveValue('b');
      fireEvent.click(screen.getByTestId('cup-promover-cancelar'));
      await waitFor(() => expect(screen.queryByTestId('cup-promover-dialog')).not.toBeInTheDocument());
      expect(select).toHaveValue('b');
    });

    it('"Promover" põe a principal no rascunho, sem gravar; grava-se com "Guardar prova"', async () => {
      let payload = null;
      const writes = [];
      vi.spyOn(supabase, 'from').mockImplementation((t) => ({
        update: (p) => { writes.push(t); payload = p; return { eq: () => Promise.resolve({ error: null }) }; },
      }));
      const select = montarJornada();
      fireEvent.change(select, { target: { value: 'a' } });
      fireEvent.click(screen.getByTestId('cup-promover-confirmar'));
      await waitFor(() => expect(screen.queryByTestId('cup-promover-dialog')).not.toBeInTheDocument());
      expect(select).toHaveValue('a');
      expect(writes).toEqual([]);
      fireEvent.click(screen.getByRole('button', { name: /Guardar prova/i }));
      await waitFor(() => expect(payload).not.toBeNull());
      expect(payload.race_priority).toBe('a');
    });

    it('voltar a secundária, ou passar a treino, continua direto (sem diálogo)', () => {
      const select = montarJornada({ ...X3, race_priority: 'a' });
      expect(select).toHaveValue('a');
      fireEvent.change(select, { target: { value: 'b' } });
      expect(screen.queryByTestId('cup-promover-dialog')).not.toBeInTheDocument();
      expect(select).toHaveValue('b');
      fireEvent.change(select, { target: { value: 'c' } });
      expect(screen.queryByTestId('cup-promover-dialog')).not.toBeInTheDocument();
      expect(select).toHaveValue('c');
    });
  });

  it('numa prova normal, "Principal" continua direto', () => {
    montar({ ...EXISTING_RACE, race_priority: 'b' });
    const select = screen.getByLabelText(/^Prioridade desta prova/);
    fireEvent.change(select, { target: { value: 'a' } });
    expect(screen.queryByTestId('cup-promover-dialog')).not.toBeInTheDocument();
    expect(select).toHaveValue('a');
  });

  it('uma prova normal continua igual: campos editáveis, sem a nota do organizador', () => {
    montar(EXISTING_RACE);
    expect(screen.getByLabelText(/^Data/)).not.toHaveAttribute('readonly');
    expect(screen.getByLabelText(/^Local/)).not.toHaveAttribute('readonly');
    expect(screen.getByLabelText(/^Distância/)).not.toHaveAttribute('readonly');
    expect(screen.queryByTestId('ra-jornada-organizador')).not.toBeInTheDocument();
  });
});

/* O hub é um ecrã normal (pedido 2026-09-27): cabeçalho com "Voltar" e
   "Hub da prova", o conteúdo direto na página — sem o cartão "Editar Prova"
   nem o X de modal. A prova nova continua a ser um registo como os outros:
   cartão, "Marcar prova", o X e a barra de gravar. */
describe('RunAgenda — o hub é um ecrã, não um modal', () => {
  beforeEach(() => {
    invokeEdgeFunctionWithTimeout.mockReset();
    localStorage.clear();
    useAppStore.setState({
      raceEvents: [EXISTING_RACE],
      profile: { id: 'user-1' },
      runs: [],
      editingRaceId: 'race-1',
      activeTab: 'calendario',
      pendingCalendarDate: null,
      setRaceEvents: (events) => useAppStore.setState({ raceEvents: events }),
      setNavGuard: () => {},
      setEditingRaceId: (id) => useAppStore.setState({ editingRaceId: id }),
    });
  });

  /* A análise ao guardar (regra 2): a corrida da prova acaba no hub; a folha da análise abre lá, como no Calendário. */
  it('com a folha da análise por mostrar, o hub abre-a por cima', async () => {
    const { setDesignV2 } = await import('../../utils/designV2');
    act(() => setDesignV2(true));
    try {
      useAppStore.setState({ newlyCreatedRecord: { type: 'run', record: { id: 'run-race-1', date: '2026-01-01', distance_km: 21.1, duration_seconds: 6822, details: {}, coach_notes: 'Uma prova bem gerida.' }, analysis: true, label: 'Corrida registada' } });
      renderAgenda();
      expect(screen.getByTestId('race-hub-screen')).toBeInTheDocument();
      const folha = await screen.findByRole('dialog', { name: 'Corrida registada' });
      expect(within(folha).getByTestId('created-record-analysis')).toHaveTextContent('Uma prova bem gerida.');
    } finally {
      act(() => setDesignV2(false));
      useAppStore.setState({ newlyCreatedRecord: null });
    }
  });

  it('prova gravada: cabeçalho "Voltar" + "Hub da prova", sem "Editar Prova" nem o X', () => {
    renderAgenda();
    expect(screen.getByTestId('race-hub-screen')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Hub da prova' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Voltar' })).toBeInTheDocument();
    expect(screen.queryByText('Editar Prova')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Fechar' })).not.toBeInTheDocument();
    // Os dois separadores continuam lá, no subnav partilhado.
    expect(screen.getByRole('tab', { name: /^Treino e evolução$/i })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: /^Detalhes da prova$/i })).toBeInTheDocument();
  });

  it('"Voltar" sem nada por gravar fecha o hub', () => {
    const onClose = vi.fn();
    render(<ToastProvider><RunAgenda onClose={onClose} /></ToastProvider>);
    fireEvent.click(screen.getByRole('button', { name: 'Voltar' }));
    expect(onClose).toHaveBeenCalled();
    expect(useAppStore.getState().editingRaceId).toBeNull();
  });

  it('"Voltar" com alterações por gravar pergunta antes de sair', () => {
    const onClose = vi.fn();
    render(<ToastProvider><RunAgenda onClose={onClose} /></ToastProvider>);
    abrirDetalhes();
    fireEvent.change(screen.getByPlaceholderText('Logística, nutrição planeada...'), { target: { value: 'Levar géis.' } });

    fireEvent.click(screen.getByRole('button', { name: 'Voltar' }));
    expect(screen.getByText('Tens alterações por guardar')).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  // 20.ª crítica, P2: «Guardar e sair» guardava e ficava no hub, com «Prova guardada» por cima.
  it('"Voltar" → «Guardar e sair» guarda e sai do hub, e diz que ficou guardada', async () => {
    const onClose = vi.fn();
    render(<ToastProvider><RunAgenda onClose={onClose} /></ToastProvider>);
    abrirDetalhes();
    fireEvent.change(screen.getByPlaceholderText('Logística, nutrição planeada...'), { target: { value: 'Levar géis.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Voltar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar e sair' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(useAppStore.getState().editingRaceId).toBeNull();
    expect(await screen.findByText('Prova guardada')).toBeInTheDocument();
    expect(screen.queryByTestId('record-confirmation-close')).toBeNull();
  });

  // Revisão do bloco B, A: «Guardar e sair» a caminho de outro separador fecha sem repor o regresso.
  it('«Guardar e sair» a caminho de outro separador: fecha como saída para lá (navigating)', async () => {
    useAppStore.setState({ setNavGuard: useAppStore.getInitialState().setNavGuard });
    const onClose = vi.fn();
    render(<ToastProvider><RunAgenda onClose={onClose} /></ToastProvider>);
    abrirDetalhes();
    fireEvent.change(screen.getByPlaceholderText('Logística, nutrição planeada...'), { target: { value: 'Levar géis.' } });
    await waitFor(() => expect(typeof useAppStore.getState().navGuard).toBe('function'));
    act(() => { useAppStore.getState().navGuard('evolucao'); });
    fireEvent.click(await screen.findByRole('button', { name: 'Guardar e sair' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onClose.mock.calls[0][0]).toEqual({ navigating: true });
  });

  // 20.ª crítica, P2: o ✕ de «Marcar a próxima prova», aberta no hub, ia para a lista e não para o hub.
  it('prova nova aberta no hub («Marcar a próxima prova»): o ✕ volta ao hub de onde se partiu', () => {
    const real = useAppStore.getInitialState();
    useAppStore.setState({
      setEditingRaceId: real.setEditingRaceId, closeCreationV2: real.closeCreationV2, openRegistrationV2: real.openRegistrationV2,
      editingRaceId: 'race-1', openCreationMode: 'race',
    });
    useAppStore.getState().openRegistrationV2('race');
    expect(useAppStore.getState()).toMatchObject({ editingRaceId: null, openCreationMode: 'race' });
    render(<ToastProvider><RunAgenda onClose={(opts) => useAppStore.getState().closeCreationV2(opts)} /></ToastProvider>);
    fireEvent.click(screen.getByRole('button', { name: 'Fechar' }));
    expect(useAppStore.getState()).toMatchObject({ editingRaceId: 'race-1', openCreationMode: 'race', runRegistrationReturn: null });
  });

  /* Revisão do bloco B, A: a sair para outro separador, o regresso ao hub também se repunha; o «voltar» abria o
     hub antigo por cima da Evolução, e nas provas ficava no hub em vez da lista. */
  it('prova nova aberta no hub, sair para outro separador com «Sair sem guardar»: não volta ao hub', async () => {
    const real = useAppStore.getInitialState();
    useAppStore.setState({
      setEditingRaceId: real.setEditingRaceId, closeCreationV2: real.closeCreationV2, openRegistrationV2: real.openRegistrationV2,
      setNavGuard: real.setNavGuard, editingRaceId: 'race-1', openCreationMode: 'race',
    });
    useAppStore.getState().openRegistrationV2('race');
    render(<ToastProvider><RunAgenda onClose={(opts) => useAppStore.getState().closeCreationV2(opts)} /></ToastProvider>);
    fireEvent.change(document.getElementById('ra-nome-da-prova'), { target: { value: 'Corrida de Natal' } });
    await waitFor(() => expect(typeof useAppStore.getState().navGuard).toBe('function'));
    act(() => { useAppStore.getState().navGuard('evolucao'); });
    // O hub reaberto pelo meio ficava no histórico (o «voltar» abria-o por cima da Evolução).
    const hubs = [];
    const largar = useAppStore.subscribe((st) => { if (st.editingRaceId === 'race-1') hubs.push(st.activeTab); });
    fireEvent.click(await screen.findByRole('button', { name: 'Sair sem guardar' }));
    largar();
    expect(hubs).toEqual([]);
    expect(useAppStore.getState()).toMatchObject({ editingRaceId: null, openCreationMode: null, runRegistrationReturn: null });
  });

  it('prova nova aberta sem hub por baixo: o ✕ fecha tudo', () => {
    const real = useAppStore.getInitialState();
    useAppStore.setState({
      setEditingRaceId: real.setEditingRaceId, closeCreationV2: real.closeCreationV2, openRegistrationV2: real.openRegistrationV2,
      editingRaceId: null, openCreationMode: null, runRegistrationReturn: null,
    });
    useAppStore.getState().openRegistrationV2('race');
    render(<ToastProvider><RunAgenda onClose={(opts) => useAppStore.getState().closeCreationV2(opts)} /></ToastProvider>);
    fireEvent.click(screen.getByRole('button', { name: 'Fechar' }));
    expect(useAppStore.getState()).toMatchObject({ editingRaceId: null, openCreationMode: null });
  });

  /* 16.ª crítica, P2: com um campo por corrigir, «Guardar e sair» não ia dar. */
  it('"Voltar" com um campo por corrigir: diz o que corrigir, sem «Guardar e sair»', () => {
    render(<ToastProvider><RunAgenda onClose={vi.fn()} /></ToastProvider>);
    abrirDetalhes();
    fireEvent.change(document.getElementById('ra-distancia'), { target: { value: '-5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Voltar' }));
    expect(screen.getByTestId('unsaved-missing')).toHaveTextContent('Por corrigir: distância.');
    expect(screen.queryByRole('button', { name: 'Guardar e sair' })).toBeNull();
  });

  it('os detalhes da prova ficam num cartão, com "Guardar prova" na barra', () => {
    renderAgenda();
    abrirDetalhes();
    expect(screen.getByTestId('action-bar')).toContainElement(screen.getByRole('button', { name: /Guardar prova/i }));
  });

  it('prova nova: continua a ser um registo, com "Marcar prova", o X e a barra de gravar', () => {
    useAppStore.setState({ editingRaceId: null });
    renderAgenda();
    expect(screen.queryByTestId('race-hub-screen')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Marcar prova' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Fechar' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Voltar' })).not.toBeInTheDocument();
    expect(screen.getByTestId('action-bar')).toContainElement(screen.getByRole('button', { name: /Guardar prova/i }));
  });
});
