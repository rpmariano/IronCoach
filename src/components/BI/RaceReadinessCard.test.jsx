import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import RaceReadinessCard from './RaceReadinessCard';
import { useAppStore } from '../../store';

/* Fase 0 do Troféu (2026-09-26): igual ao teste do ramo "Reta Final" em
   biEngine.test.js — entre as provas futuras, a PRINCIPAL manda sobre a
   mais próxima por data. Aqui isola-se só a escolha de `nextRace`; o resto
   do cálculo de prontidão (calculateReadinessIndex, o plano de treino) é
   mockado para o teste não depender de macrociclos reais. */
vi.mock('../../utils/biEngine', () => ({
  calculateReadinessIndex: vi.fn(() => ({ score: 50, level: 'medium', pillars: [] })),
}));
vi.mock('../../utils/racePlanEngine', () => ({
  calculateRaceTrainingPlan: vi.fn(() => null),
}));
vi.mock('../../utils/homeModels', () => ({
  buildTrailModel: vi.fn(() => null),
}));

const iso = (daysFromNow) => {
  const d = new Date();
  d.setDate(d.getDate() + daysFromNow);
  return d.toISOString().slice(0, 10);
};

describe('RaceReadinessCard — escolha da próxima prova', () => {
  it('prefere a próxima prova PRINCIPAL, mesmo que não seja a mais próxima por data', () => {
    useAppStore.setState?.({ dailyCheckins: [] });
    const raceEvents = [
      { id: 'treino-amanha', date: iso(1), name: 'Corrida de treino', race_priority: 'c', distance_km: 10 },
      { id: 'objetivo', date: iso(9), name: 'Meia Maratona', race_priority: 'a', distance_km: 21 },
    ];
    render(<RaceReadinessCard runs={[]} meals={[]} bodyAssessments={[]} gymSessions={[]} raceEvents={raceEvents} profile={{}} />);
    expect(screen.getByText('Meia Maratona')).toBeInTheDocument();
    expect(screen.queryByText('Corrida de treino')).not.toBeInTheDocument();
  });

  it('sem nenhuma prova principal no futuro, mantém-se a mais próxima por data', () => {
    useAppStore.setState?.({ dailyCheckins: [] });
    const raceEvents = [
      { id: 'perto', date: iso(5), name: 'Meia B', race_priority: 'b', distance_km: 21 },
      { id: 'longe', date: iso(20), name: 'Maratona C', race_priority: 'c', distance_km: 42 },
    ];
    render(<RaceReadinessCard runs={[]} meals={[]} bodyAssessments={[]} gymSessions={[]} raceEvents={raceEvents} profile={{}} />);
    expect(screen.getByText('Meia B')).toBeInTheDocument();
  });
});

/* 11.ª crítica: «É hoje» e «Dia da prova · é hoje» no mesmo cartão. */
describe('RaceReadinessCard — no dia da prova', () => {
  it('«é hoje» diz-se uma vez', async () => {
    const { buildTrailModel } = await import('../../utils/homeModels');
    const { calculateRaceTrainingPlan } = await import('../../utils/racePlanEngine');
    calculateRaceTrainingPlan.mockReturnValue({});
    buildTrailModel.mockReturnValue({ phaseName: 'Dia da prova', weekLabel: 'é hoje' });
    useAppStore.setState?.({ dailyCheckins: [] });
    render(<RaceReadinessCard runs={[]} meals={[]} bodyAssessments={[]} gymSessions={[]} raceEvents={[{ id: 'h', date: iso(0), name: 'São Silvestre', race_priority: 'a', distance_km: 10 }]} profile={{}} />);
    buildTrailModel.mockReturnValue(null);
    calculateRaceTrainingPlan.mockReturnValue(null);
    expect(screen.getByTestId('readiness-race-countdown')).toHaveTextContent('É hoje');
    expect(screen.getByTestId('readiness-race-phase').textContent).toBe('Dia da prova');
  });
});

/* Auditoria de onboarding (2026-09-27): sem pilares com dados, nada de
   "Baixa" nem de percentagens a vermelho. */
describe('RaceReadinessCard — a calibrar', () => {
  it('sem dados: "a calibrar", "—" no anel e nos pilares, e o que registar', async () => {
    const { calculateReadinessIndex } = await import('../../utils/biEngine');
    calculateReadinessIndex.mockReturnValueOnce({
      score: 0, level: 'low', calibrating: true,
      pillars: [
        { key: 'ea', label: 'Disponibilidade Energética', score: 0, hasData: false, desc: '' },
        { key: 'calories', label: 'Nutrição', score: 0, hasData: false, desc: '' },
        { key: 'vdot', label: 'Forma Aeróbica (VDOT)', score: 0, hasData: false, desc: '' },
      ],
    });
    useAppStore.setState?.({ dailyCheckins: [] });
    render(<RaceReadinessCard runs={[]} meals={[]} bodyAssessments={[]} gymSessions={[]} raceEvents={[]} profile={{}} />);
    expect(screen.getByTestId('readiness-level')).toHaveTextContent('Prontidão a calibrar');
    expect(screen.queryByText(/Baixa/)).not.toBeInTheDocument();
    expect(screen.queryByText('0%')).not.toBeInTheDocument();
    expect(screen.getByTestId('readiness-hint')).toHaveTextContent('Regista corridas e refeições');
  });
});

/* 15.ª crítica, P2: «100 %» com 2 de 4 temas lia-se como tudo pronto. A conta fica; diz-se com quantos conta. */
describe('RaceReadinessCard — com quantos temas conta', () => {
  it('2 de 4 com dados: diz-o por baixo, sem mudar o número', async () => {
    const { calculateReadinessIndex } = await import('../../utils/biEngine');
    calculateReadinessIndex.mockReturnValueOnce({
      score: 100, level: 'high', calibrating: false,
      pillars: [
        { key: 'acwr', label: 'Carga de Treino', score: 100, hasData: true, desc: '' },
        { key: 'ea', label: 'Disponibilidade Energética', score: 0, hasData: false, desc: '' },
        { key: 'calories', label: 'Nutrição', score: 0, hasData: false, desc: '' },
        { key: 'vdot', label: 'Forma Aeróbica (VDOT)', score: 100, hasData: true, desc: '' },
      ],
    });
    useAppStore.setState?.({ dailyCheckins: [] });
    render(<RaceReadinessCard runs={[]} meals={[]} bodyAssessments={[]} gymSessions={[]} raceEvents={[]} profile={{}} />);
    const linha = screen.getByTestId('readiness-coverage').textContent;
    // A energia e a nutrição são um tema só no ecrã (pillarTiles): 3 linhas, 2 com dados.
    expect(linha).toBe('Conta com 2 de 3 temas: o outro ainda não tem dados.');
  });
});
