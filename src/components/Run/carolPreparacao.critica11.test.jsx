import React from 'react';
import { render, screen, act, cleanup } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useAppStore } from '../../store';
import { ToastProvider } from '../shared/ToastProvider';
import RunAgenda from './RunAgenda';
import { todayISO, addDaysISO } from '../../lib/utils';
import { setDesignV2 } from '../../utils/designV2';

/* «Preparação adequada para a prova.» era texto fixo e não dizia nada de concreto: saiu (aprovado pelo
   Rui, 11.ª crítica). Sem leitura do volume nem avisos, o bloco da Carol não fica vazio: não existe. */
const texto = vi.hoisted(() => ({ linha: null }));
vi.mock('../../utils/raceVolumeText.js', async (original) => ({ ...(await original()), volumeReadingText: () => texto.linha, volumeReadingNote: () => null }));
vi.mock('../../lib/supabase', () => ({ supabase: { from: () => ({}) }, invokeEdgeFunctionWithTimeout: vi.fn() }));

const abre = (dias, v2) => {
  useAppStore.setState({
    raceEvents: [{ id: 'r1', date: addDaysISO(todayISO(), dias), location: 'Lisboa', name: 'Corrida do Tejo', race_type: 'estrada', distance_km: 10, experience_level: 'medio', race_priority: 'a', target_time: '55:00', target_time_seconds: 3300, created_at: todayISO() }],
    profile: { id: 'u1' }, runs: [], coachPlans: [], coachPlanItems: [], editingRaceId: 'r1',
  });
  act(() => setDesignV2(v2));
  return render(<ToastProvider><RunAgenda onClose={() => {}} /></ToastProvider>);
};
beforeEach(() => { window.localStorage.clear(); texto.linha = null; });
afterEach(() => { cleanup(); act(() => setDesignV2(false)); });

describe('a preparação nos detalhes da prova', () => {
  it.each([[true], [false]])('sem nada a dizer, o bloco não aparece (v2: %s)', (v2) => {
    const { container } = abre(300, v2);
    expect(document.getElementById('ra-site-da-prova-opcional')).not.toBeNull();
    expect(document.body).not.toHaveTextContent(/Preparação adequada/);
    expect(container.querySelector('.v2-details-carol')).toBeNull();
    // O hub da v1 tem outro bloco com o mesmo título; este é o dos detalhes.
    expect(screen.queryAllByText('Avaliação da Carol').filter((el) => el.classList.contains('tracking-wider'))).toHaveLength(0);
  });

  it('com a leitura do volume, só ela', () => {
    texto.linha = 'Corres 20 km/semana.';
    abre(300, true);
    expect(screen.getByTestId('race-details-carol-line')).toHaveTextContent(/^Carol\. Corres 20 km\/semana\.$/);
  });

  // 19.ª crítica, P2: a 6 dias avisava; a 2 ou 3 dias, quando é mais preciso, não dizia nada.
  it.each([[2], [3]])('a %i dias também avisa, com «Falta menos de uma semana»', (dias) => {
    abre(dias, true);
    expect(screen.getByTestId('ra-prep-curta')).toHaveTextContent('Tempo insuficiente para a preparação');
    expect(screen.getByTestId('ra-prep-curta')).toHaveTextContent('Falta menos de uma semana');
  });

  it('só com um aviso, fica o aviso, sem uma linha vazia da Carol', () => {
    abre(5, true);
    expect(screen.getByTestId('ra-prep-curta')).toHaveTextContent('Tempo insuficiente para a preparação');
    expect(screen.queryByTestId('race-details-carol-line')).toBeNull();
  });
});
