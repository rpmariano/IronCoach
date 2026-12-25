import React from 'react';
import { render, screen, within, fireEvent } from '@testing-library/react';
import { describe, it, expect, beforeEach } from 'vitest';
import { useAppStore } from '../../store';
import { todayISO, addDaysISO } from '../../lib/utils';
import { PlanDayCard } from './WeeklyPlanCard';
import PlanoScreen from './PlanoScreen';
import PrescriptionExercises from '../shared/PrescriptionExercises';

/* Os exercícios que a Carol prescreve num treino de ginásio (prescription.blocks) têm de se ver
   onde o treino aparece: o dia aberto / a folha da proposta, «O que faço hoje» e «O plano». */

const today = todayISO();
const prescription = { blocks: [
  { type: 'forca', name: 'Cadeira extensora', sets: 3, reps: 12, goal: 'descida em 2 s, RPE 7' },
  { type: 'forca', name: 'Leg press', sets: 3, reps: 10, goal: 'sem bloquear os joelhos' },
  { type: 'cardio', name: 'Bicicleta', duration_min: 10, goal: 'Z2' },
  { type: 'forca', name: 'Gémeos', sets: 4, reps: 15, goal: null },
] };
const gym = (over = {}) => ({
  id: 'g1', plan_id: 'p1', planned_date: today, kind: 'ginasio', categories: ['Pernas'], status: 'pendente',
  notes: 'Foco na descida.', prescription, ...over,
});

describe('PrescriptionExercises', () => {
  // 2026-12-23 (pedido do Rui): o objetivo sai da lista e vai para a persiana «Como se faz».
  it('lista: nome, séries×reps (ou duração) e o «?»; o objetivo na persiana', () => {
    render(<PrescriptionExercises prescription={prescription} />);
    const itens = screen.getAllByTestId('plan-exercicios-item');
    expect(itens).toHaveLength(4);
    expect(itens[0]).toHaveTextContent('Cadeira extensora');
    expect(itens[0]).toHaveTextContent('3×12');
    expect(itens[0]).not.toHaveTextContent('descida em 2 s, RPE 7');
    fireEvent.click(within(itens[0]).getByRole('button', { name: 'Como se faz: Cadeira extensora' }));
    const folha = screen.getByTestId('howto-sheet');
    expect(folha).toHaveTextContent('descida em 2 s, RPE 7');
    expect(folha).toHaveTextContent('3×12');
    // No plano só se lê: sem «Alterar» nem «Cumpriste?».
    expect(within(folha).queryByRole('button', { name: /Alterar|Escrever/ })).toBeNull();
    expect(within(folha).getByTestId('howto-videos')).toHaveAttribute('href', 'https://www.youtube.com/results?search_query=como%20fazer%20cadeira%20extensora');
    expect(within(folha).getByTestId('howto-videos')).toHaveAttribute('rel', 'noopener noreferrer');
    expect(itens[2]).toHaveTextContent('Bicicleta');
    expect(itens[2]).toHaveTextContent('10 min');
    expect(itens[3]).toHaveTextContent('4×15');
    // 19.ª crítica, P2: o «3×12» em azul ficava abaixo de 4,5:1 na linha de hoje de O plano.
    expect(screen.getAllByTestId('plan-exercicios-alvo')[0].style.color).toBe('var(--text-1)');
  });

  it('resumo: uma linha que abre a lista', () => {
    render(<PrescriptionExercises prescription={prescription} resumo />);
    expect(screen.getByText('4 exercícios: Cadeira extensora, Leg press, Bicicleta e mais 1')).toBeInTheDocument();
  });

  it('sem prescrição não desenha nada', () => {
    const { container } = render(<PrescriptionExercises prescription={null} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('PlanDayCard (dia aberto, folha da proposta) — exercícios do ginásio', () => {
  const props = { dateISO: today, dayNumber: 1, isToday: false, isOverdue: false, onComplete: () => {}, onCancel: () => {}, expanded: true, readOnly: true };

  it('mostra os exercícios, e a nota geral continua lá', () => {
    render(<PlanDayCard {...props} items={[gym()]} />);
    const sec = screen.getByTestId('wpc-exercicios');
    expect(within(sec).getAllByTestId('wpc-exercicios-item')).toHaveLength(4);
    expect(screen.getByText('Foco na descida.')).toBeInTheDocument();
  });

  it('um treino de ginásio sem prescrição fica como antes (só a nota)', () => {
    render(<PlanDayCard {...props} items={[gym({ prescription: null })]} />);
    expect(screen.queryByTestId('wpc-exercicios')).not.toBeInTheDocument();
    expect(screen.getByText('Foco na descida.')).toBeInTheDocument();
  });
});

/* O «Hoje» do Início (era o DayPlanCard, que saiu no lote 3, 2026-12-07) mostra os exercícios no HomeV2:
   HomeV2.test.jsx (home-v2-today-exercises). */
describe('PlanoScreen — exercícios do ginásio', () => {
  const monday = (() => {
    const d = new Date(`${today}T00:00:00Z`);
    return addDaysISO(today, -((d.getUTCDay() + 6) % 7));
  })();
  beforeEach(() => {
    useAppStore.setState({
      coachPlans: [{ id: 'p1', status: 'aceite', period_start: monday, period_end: addDaysISO(monday, 6) }],
      coachPlanItems: [gym()], raceEvents: [],
    });
  });

  it('cada dia de ginásio tem o resumo, que abre a lista', () => {
    render(<PlanoScreen onClose={() => {}} />);
    const dia = screen.getByTestId(`plano-dia-${today}`);
    expect(within(dia).getByText(/4 exercícios: Cadeira extensora/)).toBeInTheDocument();
    expect(within(dia).getAllByTestId('plano-exercicios-g1-item')).toHaveLength(4);
  });
});
