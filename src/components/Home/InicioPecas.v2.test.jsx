import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { useAppStore } from '../../store';
import { CUP_EMPTY, __resetCupModuleState } from '../../store/cupSlice';
import RaceCard from './RaceCard';
import GettingStartedCard from './GettingStartedCard';
import WeekDoneRibbon from './WeekDoneRibbon';

/* As peças do Início de sempre dentro do Início v2, já em v2 (lote 2, 2026-12-07): sem estilos
   inline de cor, as classes .v2-inp-* (v2-inicio-pecas.css), os números em .v2-num, os alvos de
   44 px pelas classes de ação do v2. Os dados e o comportamento são os de sempre. */

vi.mock('../../lib/supabase', () => {
  const builder = () => {
    const b = {};
    for (const m of ['select', 'eq', 'in', 'order', 'gte', 'lte', 'neq', 'limit']) b[m] = () => b;
    const result = () => Promise.resolve({ data: [], error: null });
    b.single = result;
    b.maybeSingle = result;
    b.then = (res, rej) => result().then(res, rej);
    return b;
  };
  return {
    supabase: { from: builder, rpc: () => Promise.resolve({ data: null, error: null }), functions: { invoke: () => Promise.resolve({ data: null, error: null }) } },
    invokeEdgeFunctionWithTimeout: () => Promise.resolve({ data: null, error: null }),
  };
});

// O relógio fica parado: 20 de outubro de 2026, 13h.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 9, 20, 13, 0));
  window.localStorage.clear();
  __resetCupModuleState();
  useAppStore.setState({ session: null, cup: CUP_EMPTY, cupScreenRequest: null, coachPlans: [] });
});
afterEach(() => vi.useRealTimers());

/* Nenhum estilo inline com cor fixa: nem #hex, nem rgba/rgb literais. */
function semCoresFixas(el) {
  for (const n of [el, ...el.querySelectorAll('*')]) {
    const st = n.getAttribute('style') || '';
    expect(st, n.outerHTML.slice(0, 80)).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(/i);
  }
}

describe('RaceCard (only="extras") — a prova concluída do dia a seguir em v2', () => {
  const PROVA = { id: 'race-1', name: 'Meia de Lisboa', distance_km: 21.0975, race_type: 'estrada', race_priority: 'a', status: 'concluida', target_time: '1:52:00', target_time_seconds: 6720, date: '2026-10-19' };
  const CORRIDA = { id: 'run-1', kind: 'competicao', race_id: 'race-1', date: '2026-10-19', distance_km: 21.0975, duration_seconds: 6642, details: { official_time_seconds: 6642 } };

  it('um painel v2 com o mesmo texto, a ordem em Barlow e as duas saídas como ações v2', () => {
    const onOpenRace = vi.fn();
    const onCreateRace = vi.fn();
    const onOpenAllRaces = vi.fn();
    render(<RaceCard only="extras" raceEvents={[PROVA]} runs={[CORRIDA]} profile={{ experience_level: 'medio' }} onOpenRace={onOpenRace} onCreateRace={onCreateRace} onOpenAllRaces={onOpenAllRaces} />);
    const cartao = screen.getByTestId('race-card-completed');
    expect(cartao).toHaveClass('v2-inp-done');
    expect(cartao).toHaveTextContent('Prova concluída · ontem');
    expect(cartao).toHaveTextContent('Meia de Lisboa');
    expect(cartao).toHaveTextContent('1:50:42');
    expect(cartao).toHaveTextContent('objetivo 1:52:00');
    expect(screen.getByText('1.ª')).toHaveClass('v2-num');
    semCoresFixas(cartao);

    const memorias = screen.getByTestId('race-card-memories');
    expect(memorias).toHaveClass('v2-act');
    fireEvent.click(memorias);
    expect(onOpenRace).toHaveBeenCalledWith('race-1');
    fireEvent.click(screen.getByTestId('race-card-next'));
    expect(onCreateRace).toHaveBeenCalled();
    const todas = screen.getByTestId('race-card-all');
    expect(todas).toHaveClass('v2-inp-all');
    fireEvent.click(todas);
    expect(onOpenAllRaces).toHaveBeenCalled();
  });

  it('com uma prova pela frente e sem Troféu, os extras não desenham nada (o herói já a diz)', () => {
    const { container } = render(<RaceCard only="extras" raceEvents={[{ ...PROVA, status: 'agendada', date: '2026-11-20' }]} runs={[]} profile={{}} />);
    expect(container).toBeEmptyDOMElement();
  });

});

describe('GettingStartedCard em v2', () => {
  beforeEach(() => useAppStore.setState({ profile: { id: 'u1' }, raceEvents: [{ id: 'r1' }], runs: [], meals: [], dataPending: false }));

  it('o título e a contagem por cima, o painel por baixo; os passos e o «Dispensar» com 44 px pelas classes v2', () => {
    render(<GettingStartedCard onAction={() => {}} />);
    const sec = screen.getByTestId('getting-started');
    expect(sec).toHaveClass('v2-inp-gs');
    // A ordem que o .v2-embed do Início v2 espera: 1.º div o título, 2.º o painel.
    expect(sec.children[0]).toHaveClass('v2-inp-gs-head');
    expect(sec.children[1]).toHaveClass('v2-inp-gs-panel');
    expect(screen.getByRole('heading', { name: 'O que falta para começar' })).toBeInTheDocument();
    expect(screen.getByText('1 de 4')).toHaveClass('v2-num');
    expect(screen.getByRole('button', { name: /Perfil preenchido/ })).toHaveClass('v2-inp-gs-btn');
    expect(screen.getByRole('button', { name: 'Dispensar este aviso' })).toHaveClass('v2-act');
    semCoresFixas(sec);
  });
});

describe('WeekDoneRibbon em v2', () => {
  const done = {
    week: 3,
    weekStart: '2026-10-12',
    count: 2,
    days: ['S', 'T', 'Q', 'Q', 'S', 'S', 'D'].map((initial, i) => ({
      dateISO: `2026-10-${String(12 + i).padStart(2, '0')}`,
      initial,
      state: i === 0 || i === 3 ? 'done' : 'rest',
      isToday: i === 3,
    })),
  };

  it('um painel plano com os sete dias; o «hoje» com contorno, sem sombra nem cor fixa', () => {
    useAppStore.setState({ session: { user: { id: 'u1' } }, profile: { id: 'u1' }, welcomeGate: 'clear', logImpression: vi.fn(), impressionShown: new Set(['moment:weekdone:2026-10-12']) });
    render(<WeekDoneRibbon done={done} />);
    const fita = screen.getByTestId('week-done');
    expect(fita).toHaveClass('v2-inp-week');
    const dias = screen.getByRole('list', { name: 'Os sete dias da semana 3' }).querySelectorAll('li');
    expect(dias).toHaveLength(7);
    const hoje = dias[3].firstChild;
    expect(hoje).toHaveClass('v2-inp-week-dot', 'is-done', 'is-today');
    expect(dias[1].firstChild).not.toHaveClass('is-done');
    semCoresFixas(fita);
  });
});
