import React, { useState } from 'react';
import { render, screen, fireEvent, act, within } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import ExerciseEditor from './ExerciseEditor';
import { ToastProvider } from '../ToastProvider';
import { setDesignV2 } from '../../../utils/designV2';

/* #124 e #126 (v2): só o exercício ativo aberto, com o nome, o resumo e o ⋯; o tipo, «Marcar
   todas», «Contar em» e eliminar vivem no ⋯; a afinação e o objetivo vazios num «Detalhes». */

const set = (k, over = {}) => ({ key: k, reps: '12', weight: '70', done: false, durationMin: '', distance: '', laps: '', ...over });
const EX = () => [
  { key: 'e1', name: 'Gémeos na máquina', type: 'forca', goal: '', fields: null, distanceUnit: null, planBlockIndex: null,
    sets: [set('a', { done: true }), set('b', { done: true }), set('c')] },
  { key: 'e2', name: 'Leg press', type: 'forca', goal: 'Reforço de posteriores a RPE 6-7', fields: null, distanceUnit: null, planBlockIndex: null,
    sets: [set('d', { reps: '', weight: '', plan: { reps: 10, weight: 120 } })] },
];

function Harness() {
  const [ex, setEx] = useState(EX);
  return <ExerciseEditor exercises={ex} onChange={setEx} />;
}

beforeEach(() => { window.localStorage.clear(); act(() => setDesignV2(true)); });
afterEach(() => act(() => setDesignV2(false)));

const open = (name) => fireEvent.click(screen.getByRole('button', { name: new RegExp(`^(?:Concluído:\\s*)?${name}`), expanded: false }));
const block = (name) => screen.getAllByTestId('exercicio-bloco').find((b) => b.textContent.includes(name));

describe('Ginásio v2 — o exercício (#124, #126)', () => {
  it('fechados, cada um numa linha de resumo; só o ativo abre', () => {
    render(<Harness />);
    const resumo = within(block('Gémeos na máquina')).getByTestId('exercicio-resumo');
    expect(resumo).toHaveTextContent('3 séries × 12 reps × 70 kg · 2/3 feitas');
    open('Gémeos na máquina');
    open('Leg press');
    expect(document.querySelectorAll('[data-open="true"]')).toHaveLength(1);
    expect(block('Leg press')).toHaveAttribute('data-open', 'true');
  });

  it('o cabeçalho do aberto: o nome, o resumo e o ⋯; o resto está no ⋯', () => {
    render(<Harness />);
    open('Gémeos na máquina');
    const b = block('Gémeos na máquina');
    expect(within(b).queryByRole('button', { name: 'Força' })).toBeNull();
    expect(within(b).queryByRole('button', { name: 'Cardio' })).toBeNull();
    expect(within(b).queryByRole('button', { name: /Remover exercício/ })).toBeNull();
    expect(within(b).queryByTestId('rep-unit-toggle')).toBeNull();

    const mais = within(b).getByRole('button', { name: 'Mais opções, Gémeos na máquina' });
    // Fechado, não aponta para um menu que não existe (9.ª crítica).
    expect(mais).not.toHaveAttribute('aria-controls');
    expect(mais).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(mais);
    expect(mais).toHaveAttribute('aria-expanded', 'true');
    const menu = within(b).getByTestId('exercicio-menu');
    expect(within(menu).getAllByRole('button').map((x) => x.textContent)).toEqual([
      'Mudar para cardio', 'Contar em segundos', 'Eliminar Gémeos na máquina',
    ]);
    fireEvent.click(within(menu).getByRole('button', { name: 'Contar em segundos' }));
    expect(within(b).getByLabelText('Segundos da série 3, Gémeos na máquina')).toBeInTheDocument();
    // Escape fecha o menu e devolve o foco ao ⋯.
    fireEvent.click(mais);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(within(b).queryByTestId('exercicio-menu')).toBeNull();
    expect(document.activeElement).toBe(mais);
  });

  it('as séries do plano por confirmar: «Marcar todas» no ⋯', () => {
    render(<Harness />);
    open('Leg press');
    const b = block('Leg press');
    fireEvent.click(within(b).getByRole('button', { name: 'Mais opções, Leg press' }));
    fireEvent.click(within(b).getByRole('button', { name: 'Marcar todas as séries como feitas' }));
    expect(within(b).getByRole('button', { name: 'Série 1 de Leg press feita' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('eliminar no ⋯ diz o que elimina e tira o exercício', () => {
    render(<Harness />);
    open('Leg press');
    fireEvent.click(screen.getByRole('button', { name: 'Mais opções, Leg press' }));
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar Leg press' }));
    expect(screen.queryByText('Leg press')).toBeNull();
  });

  // 2026-12-23 (pedido do Rui): o objetivo sai do ecrã do exercício e passa para a persiana «Como se faz».
  it('a afinação vazia fica num «Detalhes»; o objetivo, só na persiana «Como se faz»', () => {
    render(<Harness />);
    open('Gémeos na máquina');
    const b = block('Gémeos na máquina');
    expect(within(b).queryByLabelText(/^Objetivo/)).toBeNull();
    fireEvent.click(within(b).getByRole('button', { name: /^Detalhes/ }));
    expect(within(b).getByLabelText('Afinação da máquina, Gémeos na máquina')).toBeInTheDocument();
    expect(within(b).queryByLabelText(/^Objetivo/)).toBeNull();

    open('Leg press');
    const lp = block('Leg press');
    expect(within(lp).queryByText('Reforço de posteriores a RPE 6-7')).toBeNull();
    fireEvent.click(within(lp).getByRole('button', { name: 'Como se faz: Leg press' }));
    expect(screen.getByTestId('howto-sheet')).toHaveTextContent('Reforço de posteriores a RPE 6-7');
  });

  it('depois de uma ação do ⋯, o foco volta ao ⋯; eliminado, vai para «Adicionar exercício»', () => {
    render(<Harness />);
    open('Gémeos na máquina');
    const mais = screen.getByRole('button', { name: 'Mais opções, Gémeos na máquina' });
    fireEvent.click(mais);
    fireEvent.click(screen.getByRole('button', { name: 'Contar em segundos' }));
    expect(document.activeElement).toBe(mais);
    fireEvent.click(mais);
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar Gémeos na máquina' }));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /Adicionar exercício/ }));
  });

  it('eliminar um exercício traz «Anular», que o repõe no mesmo sítio com as séries (17.ª crítica, P2)', () => {
    render(<ToastProvider><Harness /></ToastProvider>);
    open('Gémeos na máquina');
    fireEvent.click(screen.getByRole('button', { name: 'Mais opções, Gémeos na máquina' }));
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar Gémeos na máquina' }));
    expect(block('Gémeos na máquina')).toBeUndefined();
    expect(screen.getByText('Gémeos na máquina eliminado.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Anular' }));
    expect(screen.getAllByTestId('exercicio-bloco').map((b) => b.textContent.includes('Gémeos'))[0]).toBe(true);
    expect(within(block('Gémeos na máquina')).getAllByTestId('serie-feita').length).toBeGreaterThan(0);
  });

  it('força → cardio → força repõe as séries escritas', () => {
    render(<Harness />);
    open('Gémeos na máquina');
    const menu = (txt) => {
      fireEvent.click(screen.getByRole('button', { name: 'Mais opções, Gémeos na máquina' }));
      fireEvent.click(screen.getByRole('button', { name: txt }));
    };
    menu('Mudar para cardio');
    expect(within(block('Gémeos na máquina')).queryByTestId('serie-feita')).toBeNull();
    menu('Mudar para força');
    expect(within(block('Gémeos na máquina')).getAllByTestId('serie-feita')).toHaveLength(2);
    expect(within(block('Gémeos na máquina')).getByTestId('exercicio-resumo')).toHaveTextContent('3 séries × 12 reps × 70 kg · 2/3 feitas');
  });

  it('o editor já não tem ramo v1: mesmo com a chave desligada, o cabeçalho é o do v2 (o ⋯)', () => {
    act(() => setDesignV2(false));
    render(<Harness />);
    open('Gémeos na máquina');
    const b = block('Gémeos na máquina');
    expect(within(b).queryByRole('button', { name: 'Força' })).toBeNull();
    expect(within(b).queryByRole('button', { name: /Remover exercício/ })).toBeNull();
    expect(within(b).queryByTestId('rep-unit-toggle')).toBeNull();
    expect(within(b).getByRole('button', { name: /Mais opções/ })).toBeInTheDocument();
    expect(b).toHaveClass('v2-exed-ex');
  });
});

/* 21.ª crítica, n.º 11 (decisão do Rui): o peso sugerido era só o texto de exemplo, e a série gravava-se sem ele, com o
   resumo a dizer «120 kg». Agora, ao escrever as repetições, o peso sugerido entra no campo; apagado de propósito, fica. */
describe('Ginásio v2 — o peso sugerido ao escrever as repetições (21.ª crítica, n.º 11)', () => {
  const reps = () => screen.getByLabelText('Repetições da série 1, Leg press');
  const kg = () => screen.getByLabelText('Peso da série 1 (kg), Leg press');
  it('escritas as repetições, o peso sugerido entra no campo, à vista e corrigível', () => {
    render(<Harness />);
    open('Leg press');
    expect(kg()).toHaveValue('');
    fireEvent.change(reps(), { target: { value: '10' } });
    expect(kg()).toHaveValue('120');
    fireEvent.change(kg(), { target: { value: '110' } });
    fireEvent.change(reps(), { target: { value: '9' } });
    expect(kg()).toHaveValue('110');
  });
  it('o contrário: o peso apagado de propósito fica vazio, e o resumo não diz um peso', () => {
    render(<Harness />);
    open('Leg press');
    fireEvent.change(reps(), { target: { value: '10' } });
    fireEvent.change(kg(), { target: { value: '' } });
    fireEvent.change(reps(), { target: { value: '8' } });
    expect(kg()).toHaveValue('');
    expect(within(block('Leg press')).getByTestId('exercicio-resumo')).not.toHaveTextContent('kg');
  });
});
