import React from 'react';
import { render, screen, fireEvent, act, within, waitFor } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useAppStore } from '../../store';
import { ToastProvider } from '../shared/ToastProvider';
import RunAgenda from './RunAgenda';
import { todayISO, addDaysISO } from '../../lib/utils';
import { setDesignV2 } from '../../utils/designV2';

vi.mock('../../lib/supabase', () => ({
  supabase: {
    from: () => ({
      update: () => ({ eq: () => Promise.resolve({ error: null }) }),
      insert: () => ({ select: () => ({ single: () => Promise.resolve({ data: null, error: null }) }) }),
    }),
  },
  invokeEdgeFunctionWithTimeout: vi.fn(),
}));

const RACE = {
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
  website: null,
  web_info: null,
  notes: null,
};

// Com corridas há uma leitura do volume para a Carol dizer; sem elas o bloco não aparece.
const RUNS = [2, 9, 16, 23].map((d) => ({ id: `t${d}`, date: addDaysISO(todayISO(), -d), distance_km: 10, duration_seconds: 3600, kind: 'treino' }));

function renderAgenda() {
  return render(
    <ToastProvider>
      <RunAgenda onClose={() => {}} />
    </ToastProvider>,
  );
}

describe('RunAgenda — Detalhes da prova no Design v2', () => {
  beforeEach(() => {
    window.localStorage.clear();
    useAppStore.setState({
      raceEvents: [RACE],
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
    act(() => { setDesignV2(false); });
    vi.restoreAllMocks();
  });

  it('v2: a página é plana e a avaliação da Carol é uma linha, não uma caixa', () => {
    useAppStore.setState({ runs: RUNS });
    act(() => { setDesignV2(true); });
    renderAgenda();
    expect(screen.getByTestId('race-details-v2')).toBeInTheDocument();
    expect(screen.queryByText('Avaliação da Carol')).toBeNull();
    const line = screen.getByTestId('race-details-carol-line');
    expect(line.querySelector('.v2-who')).toHaveTextContent('Carol.');
    expect(line.querySelector('i[aria-hidden="true"]')).not.toBeNull();
  });

  it('lote 6 (r32 §2): o hub abre na moldura comum: o voltar e o nome da prova num só h1, sem o «A prova» por cima', () => {
    act(() => { setDesignV2(true); });
    renderAgenda();
    const moldura = screen.getByTestId('race-hub-title');
    expect(moldura).toHaveClass('v2-screen-title', 'has-back');
    expect(within(moldura).getByRole('button', { name: 'Voltar' })).toHaveClass('v2-screen-back');
    expect(document.querySelectorAll('h1')).toHaveLength(1);
    expect(within(moldura).getByRole('heading', { level: 1 })).toHaveClass('v2-title');
    expect(screen.queryByRole('heading', { name: 'A prova' })).toBeNull();
  });

  it('apagar o nome não deixa o h1 vazio (13.ª crítica, P3): fica o nome gravado', () => {
    act(() => { setDesignV2(true); });
    renderAgenda();
    const h1 = within(screen.getByTestId('race-hub-title')).getByRole('heading', { level: 1 });
    const nome = h1.textContent;
    for (const v of ['  ', '']) {
      fireEvent.change(screen.getByLabelText(/Nome da prova/), { target: { value: v } });
      expect(h1).toHaveTextContent(nome);
    }
  });

  it('v2: «Eliminar prova» é um botão secundário de perigo, largura toda, e abre o mesmo diálogo', () => {
    act(() => { setDesignV2(true); });
    renderAgenda();
    const botao = screen.getByTestId('race-remove-button');
    expect(botao).toHaveTextContent('Eliminar prova');
    expect(botao).toHaveClass('v2-btn', 'is-danger-quiet');
    expect(botao.parentElement).toHaveClass('v2-details-remove-row');
    fireEvent.click(botao);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('v2 (r32, lote 3): «Guardar prova» é o botão dos outros registos, na cor da prova; «Cancelar» é do conjunto fechado, sem as classes da v1', () => {
    act(() => { setDesignV2(true); });
    renderAgenda();
    abrirDetalhes();
    const guardar = screen.getByRole('button', { name: /Guardar prova/ });
    expect(guardar).toHaveClass('v2-btn', 'is-ic');
    expect(guardar.closest('.v2-runreg-go')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Cancelar' })).toHaveClass('v2-btn', 'is-quiet');
    expect(document.querySelectorAll('button[class*="active:scale-[0.98]"]')).toHaveLength(0);
  });

  it('v2: a prova nova não tem o cartão de vidro âmbar e os atalhos de distância são planos', () => {
    useAppStore.setState({ editingRaceId: null });
    act(() => { setDesignV2(true); });
    const { container } = renderAgenda();
    expect(container.querySelector('.module-card-contrast')).toBeNull();
    expect(container.querySelector('.v2-details-screen')).not.toBeNull();
    expect(container.querySelectorAll('.v2-details-chip').length).toBeGreaterThan(0);
  });

  it('v2 desligado: o cartão e a caixa «Avaliação da Carol» continuam como estavam', () => {
    useAppStore.setState({ editingRaceId: null, runs: RUNS, profile: { id: 'user-1', experience_level: 'medio' } });
    const { container } = renderAgenda();
    expect(container.querySelector('.module-card-contrast')).not.toBeNull();
    expect(screen.queryByTestId('race-details-v2')).toBeNull();
    fireEvent.change(container.querySelector('#ra-data'), { target: { value: addDaysISO(todayISO(), 30) } });
    fireEvent.change(container.querySelector('#ra-distancia'), { target: { value: '10' } });
    const caixa = screen.getAllByText('Avaliação da Carol').filter((el) => el.classList.contains('tracking-wider'));
    expect(caixa).toHaveLength(1);
    expect(screen.queryByTestId('race-details-carol-line')).toBeNull();
  });
});

function abrirDetalhes() {
  const alvo = screen.getAllByText('Detalhes da prova').map((el) => el.closest('button,[role="tab"]')).find(Boolean);
  fireEvent.click(alvo);
}

describe('RunAgenda — «Guardar prova» desativado diz porquê', () => {
  beforeEach(() => {
    window.localStorage.clear();
    useAppStore.setState({
      raceEvents: [RACE], profile: { id: 'user-1' }, runs: [], editingRaceId: 'race-1',
      activeTab: 'holistica', pendingCalendarDate: null,
      setRaceEvents: (events) => useAppStore.setState({ raceEvents: events }),
      setNavGuard: () => {},
      setEditingRaceId: (id) => useAppStore.setState({ editingRaceId: id }),
    });
  });
  afterEach(() => { act(() => { setDesignV2(false); }); });

  it('v1: a barra fica como era (o botão sozinho, sem motivo nem invólucro)', () => {
    renderAgenda();
    abrirDetalhes();
    const guardar = screen.getByRole('button', { name: /Guardar prova/ });
    expect(guardar).toBeDisabled();
    expect(guardar).not.toHaveAttribute('aria-describedby');
    expect(screen.queryByTestId('race-save-hint')).toBeNull();
    expect(screen.getByTestId('action-bar')).toContainElement(guardar);
    fireEvent.change(screen.getByDisplayValue('Corrida do Tejo'), { target: { value: '' } });
    expect(screen.queryByTestId('race-save-hint')).toBeNull();
  });

  it('v2: sem alterações, o motivo é só para o leitor de ecrã (a barra não cresce)', () => {
    act(() => { setDesignV2(true); });
    renderAgenda();
    abrirDetalhes();
    const guardar = screen.getByRole('button', { name: /Guardar prova/ });
    expect(guardar).toBeDisabled();
    const hint = screen.getByTestId('race-save-hint');
    expect(hint).toHaveTextContent('Sem alterações para guardar');
    expect(hint).toHaveClass('sr-only');
    expect(guardar).toHaveAttribute('aria-describedby', 'race-save-hint');
  });

  it('100 km em 47:00 não se guarda, e 99999 km dá o erro na distância (10.ª crítica)', async () => {
    act(() => { setDesignV2(true); });
    renderAgenda();
    abrirDetalhes();
    const distancia = document.getElementById('ra-distancia');
    const tempo = document.getElementById('ra-objetivo-tempo-total');
    const guardar = () => fireEvent.click(screen.getByRole('button', { name: /Guardar prova/ }));
    fireEvent.change(tempo, { target: { value: '47:00' } });
    fireEvent.change(distancia, { target: { value: '100' } });
    fireEvent.change(tempo, { target: { value: '47:00' } });
    guardar();
    expect(screen.getByTestId('ra-erro-goal')).toHaveTextContent('47:00 em 100 km dá 0:28 /km.');
    expect(screen.queryByTestId('ra-erro-distance')).toBeNull();
    // 10 km em 1:05: o provável é 1:05:00, a um toque.
    fireEvent.change(distancia, { target: { value: '10' } });
    fireEvent.change(tempo, { target: { value: '1:05' } });
    fireEvent.click(screen.getByRole('button', { name: 'Usar 1:05:00' }));
    expect(tempo).toHaveValue('1:05:00');
    // O foco volta ao campo (18.ª crítica, P2).
    await waitFor(() => expect(tempo).toHaveFocus());
    expect(screen.queryByTestId('ra-erro-goal')).toBeNull();
    fireEvent.change(distancia, { target: { value: '99999' } });
    guardar();
    expect(screen.getByTestId('ra-erro-distance')).toHaveTextContent('Escreve um valor entre 0,1 e 1000 km.');
    expect(screen.queryByTestId('ra-erro-goal')).toBeNull();
  });

  // 15.ª crítica, P3: «-5» dizia «Indica a distância…», como se faltasse.
  it('«-5» km é um valor que não serve, e não uma distância em falta', () => {
    act(() => { setDesignV2(true); });
    renderAgenda();
    abrirDetalhes();
    fireEvent.change(document.getElementById('ra-distancia'), { target: { value: '-5' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar prova/ }));
    expect(screen.getByTestId('ra-erro-distance')).toHaveTextContent('Escreve um valor entre 0,1 e 1000 km.');
  });

  it('v2: sem o nome, o botão guarda e diz o que falta junto do campo; corrigido, o erro sai', () => {
    act(() => { setDesignV2(true); });
    renderAgenda();
    abrirDetalhes();
    const nome = screen.getByDisplayValue('Corrida do Tejo');
    fireEvent.change(nome, { target: { value: '' } });
    const guardar = screen.getByRole('button', { name: /Guardar prova/ });
    expect(guardar).toBeEnabled();
    fireEvent.click(guardar);
    expect(screen.getByTestId('ra-erro-name')).toHaveTextContent('Indica o nome da prova.');
    expect(nome).toHaveAttribute('aria-invalid', 'true');
    fireEvent.change(nome, { target: { value: 'Corrida do Tejo 2' } });
    expect(screen.queryByTestId('ra-erro-name')).toBeNull();
    expect(guardar).not.toHaveAttribute('aria-describedby');
  });
});
