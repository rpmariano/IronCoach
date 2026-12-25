import React from 'react';
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import { setDesignV2 } from '../../utils/designV2';
import { doneLine } from '../Home/dayDone';
import { NeonRingValue } from './NeonRing';
import GymSessionCard from '../Gym/GymSessionCard';
import RunCard from '../Run/RunCard';
import StatusCard from '../Home/StatusCard';

/* Bloco C, formatos: milhares com espaço («1 500»), como o fmtNumber do resto da app. O toLocaleString('pt-PT')
   não agrupa números de quatro algarismos: «1500 kg de volume» ao lado de «12 500». */
afterEach(() => act(() => setDesignV2(false)));

const sets = [{ id: 's1', exercise_name: 'Agachamento', set_number: 1, weight_kg: 100, weight: 100, reps: 15 }];

describe('milhares com espaço', () => {
  it('o «feito» do dia no Início: «1 500 kg levantados»', () => {
    const item = { kind: 'ginasio', status: 'concluido', completed_session_id: 'g1' };
    const { text } = doneLine(item, { gymSessions: [{ id: 'g1', workout_session_sets: sets }] });
    expect(text).toContain('1\u00a0500 kg levantados');
  });

  it('o anel do Início: «2 400»', () => {
    render(<NeonRingValue value={2400} animate={false} />);
    expect(screen.getByText('2 400')).toBeInTheDocument();
  });

  it('o cartão do treino (v2): «1 500» kg de volume', () => {
    act(() => setDesignV2(true));
    render(<GymSessionCard session={{ id: 'g1', date: '2026-12-24', name: 'Pernas', kind: 'forca', workout_sets: sets, workout_session_sets: sets }} hideActions />);
    expect(screen.getByTestId('gym-v2-num-vol')).toHaveTextContent('1 500');
  });

  it('o cartão da corrida: «8 400 passos»', () => {
    render(<RunCard run={{ id: 'r1', date: '2026-12-24', kind: 'treino', distance_km: 8, duration_seconds: 2700, details: { total_steps: 8400 } }} defaultExpanded hideActions />);
    expect(screen.getAllByText(/8 400 passos/).length).toBeGreaterThan(0);
  });

  /* Revisão da ligação ao plano, 6: kcal, ml e metros com o mesmo espaço que os passos. */
  it('o cartão da corrida: «1 250 kcal», «1 800 ml» e «1 200 m de subida»', () => {
    render(<RunCard run={{ id: 'r2', date: '2026-12-24', kind: 'treino', distance_km: 30, duration_seconds: 10800, details: { calories_kcal: 1250, sweat_loss_ml: 1800, elevation_gain_m: 1200 } }} defaultExpanded hideActions />);
    expect(screen.getAllByText(/1 250 kcal/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/1 800 ml transpiração/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/1 200 m de subida/).length).toBeGreaterThan(0);
  });
  it('o contrário: três algarismos ficam como estão («650 kcal», «400 ml», «85 m»)', () => {
    render(<RunCard run={{ id: 'r3', date: '2026-12-24', kind: 'treino', distance_km: 8, duration_seconds: 2700, details: { calories_kcal: 650, sweat_loss_ml: 400, elevation_gain_m: 85 } }} defaultExpanded hideActions />);
    expect(screen.getAllByText(/^650 kcal$/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/^400 ml transpiração$/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/^85 m de subida$/).length).toBeGreaterThan(0);
  });

  /* Bloco C, curtos: a nota da transpiração do cartão v2 também. */
  it('o cartão da corrida (v2): «Perda por transpiração estimada: 1 800 ml. Repor ~2 700 ml.»', () => {
    act(() => setDesignV2(true));
    render(<RunCard run={{ id: 'r4', date: '2026-12-24', kind: 'treino', distance_km: 30, duration_seconds: 10800, details: { sweat_loss_ml: 1800 } }} defaultExpanded hideActions />);
    expect(screen.getByText(/Perda por transpiração estimada/).textContent.replace(/\u00a0/g, ' ')).toContain('1 800 ml. Repor ~2 700 ml.');
  });
  it('o contrário (v2): «400 ml. Repor ~600 ml.»', () => {
    act(() => setDesignV2(true));
    render(<RunCard run={{ id: 'r5', date: '2026-12-24', kind: 'treino', distance_km: 8, duration_seconds: 2700, details: { sweat_loss_ml: 400 } }} defaultExpanded hideActions />);
    expect(screen.getByText(/Perda por transpiração estimada/)).toHaveTextContent('400 ml. Repor ~600 ml.');
  });

  it('o alvo dos anéis do Início: «/ 2 400 kcal»', () => {
    render(<StatusCard gauges={{ macros: [{ key: 'kcal', label: 'Calorias', value: 900, target: 2400, unit: 'kcal', color: 'red' }], water: { label: 'Água', value: 0.8, target: 2, unit: 'L', display: '0,8', targetDisplay: '2,0', color: 'blue' } }} />);
    expect(screen.getByTestId('ring-kcal').textContent).toContain('/ 2\u00a0400 kcal');
  });

  it('o caminho contrário: três algarismos ficam como estão', () => {
    render(<NeonRingValue value={950} animate={false} />);
    expect(screen.getByText('950')).toBeInTheDocument();
  });
});
