import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { useAppStore } from '../../store';
import { ToastProvider } from '../shared/ToastProvider';
import { lisbonTodayISO } from '../../lib/utils';
import WaterSheet, { WATER_GOAL_MOMENT_MS } from './WaterSheet';

/* A água: o copo que passa a meta é o único registo que não é igual aos
   outros — a Carol diz-o e a persiana fecha sozinha. Os outros fecham logo. */

const today = lisbonTodayISO();
let addWaterLog;
let setWaterSheetOpen;

function setup(totalMl) {
  addWaterLog = vi.fn(async (ml) => {
    const row = { id: `w${Math.random()}`, date: today, amount_ml: ml };
    useAppStore.setState((s) => ({ waterLogs: [...s.waterLogs, row] }));
    return row;
  });
  setWaterSheetOpen = vi.fn((open) => useAppStore.setState({ waterSheetOpen: open }));
  useAppStore.setState({
    waterSheetOpen: true,
    waterLogs: totalMl ? [{ id: 'w0', date: today, amount_ml: totalMl }] : [],
    profile: { id: 'u1', water_goal_ml: 2000 },
    addWaterLog,
    setWaterSheetOpen,
    snoozeWaterReminder: vi.fn(async () => true),
    removeWaterLog: vi.fn(async (id) => { useAppStore.setState((s) => ({ waterLogs: s.waterLogs.filter((w) => w.id !== id) })); return true; }),
  });
  return render(<ToastProvider><WaterSheet /></ToastProvider>);
}

afterEach(() => vi.useRealTimers());

describe('WaterSheet', () => {
  beforeEach(() => useAppStore.setState({ waterLogs: [] }));

  it('mostra o nível do dia', () => {
    setup(1000);
    expect(screen.getByRole('progressbar', { name: 'Água de hoje' })).toHaveAttribute('aria-valuenow', '1000');
  });

  it('um copo a mais anula-se no aviso (8.ª crítica, P2)', async () => {
    setup(1000);
    fireEvent.click(screen.getByRole('button', { name: /\+250 ml/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Anular' }));
    await waitFor(() => expect(useAppStore.getState().waterLogs.map((w) => w.id)).toEqual(['w0']));
    expect(await screen.findByText('Anulado.')).toBeInTheDocument();
  });

  it('o copo que passou a meta anula-se na própria folha, que volta às quantidades', async () => {
    setup(1800);
    fireEvent.click(screen.getByRole('button', { name: /\+250 ml/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Anular este copo' }));
    expect(await screen.findByRole('button', { name: /\+250 ml/ })).toBeInTheDocument();
    expect(useAppStore.getState().waterLogs.map((w) => w.id)).toEqual(['w0']);
  });

  it('silenciar os lembretes anula-se no aviso', async () => {
    setup(1000);
    fireEvent.click(screen.getByRole('button', { name: /Silenciar lembretes hoje/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Anular' }));
    await waitFor(() => expect(useAppStore.getState().snoozeWaterReminder).toHaveBeenLastCalledWith('u1', 'off'));
  });

  it('um copo qualquer fecha logo', async () => {
    setup(1000);
    fireEvent.click(screen.getByRole('button', { name: /\+250 ml/ }));
    await waitFor(() => expect(setWaterSheetOpen).toHaveBeenCalledWith(false));
    expect(screen.queryByTestId('water-goal-reached')).not.toBeInTheDocument();
  });

  /* Pedido de 2026-09-21: «todas as mensagens que têm este caráter temporário
     devem deixar de o ter». O momento da meta fechava a persiana 2,6 s
     depois; agora fica à espera do toque. */
  it('o copo que passa a meta: a Carol diz-o, e fica à espera do toque', async () => {
    setup(1800);
    fireEvent.click(screen.getByRole('button', { name: /\+250 ml/ }));
    const momento = await screen.findByTestId('water-goal-reached');
    expect(momento).toHaveTextContent('A água de hoje está feita.');
    expect(momento).toHaveTextContent('2,1 L');

    // Tempo de sobra para ter fechado, se ainda fechasse sozinha.
    await new Promise((r) => setTimeout(r, WATER_GOAL_MOMENT_MS + 200));
    expect(setWaterSheetOpen).not.toHaveBeenCalled();
    expect(screen.getByTestId('water-goal-reached')).toBeInTheDocument();

    fireEvent.click(momento);
    await waitFor(() => expect(setWaterSheetOpen).toHaveBeenCalledWith(false));
  });

  /* Design v2 (2026-12-07): o total em .v2-num, a linha lisa (sem gradiente, sem a cor da corrida)
     e as quantidades em fichas v2, sem cores fixas em linha. */
  it('v2: o total em .v2-num, a linha lisa e as fichas', () => {
    setup(1000);
    const sheet = screen.getByTestId('water-sheet');
    expect(sheet.querySelector('.v2-agua-total .v2-num')).toHaveTextContent('1,0');
    const fill = screen.getByRole('progressbar', { name: 'Água de hoje' }).querySelector('i');
    expect(fill.getAttribute('style')).not.toMatch(/gradient|--run/);
    const chips = sheet.querySelectorAll('.v2-agua-chip');
    expect(chips).toHaveLength(3);
    chips.forEach((b) => expect(b.getAttribute('style')).toBeNull());
    // O corpo (a moldura é do Sheet partilhado, vestida pelo v2-agua.css).
    expect(sheet.querySelector('.data-form').innerHTML).not.toMatch(/rgba\(|#[0-9a-f]{3,6}\b|tint-run/i);
  });

  it('com a meta já passada, os copos seguintes voltam a ser normais', async () => {
    setup(2100);
    fireEvent.click(screen.getByRole('button', { name: /\+200 ml/ }));
    await waitFor(() => expect(setWaterSheetOpen).toHaveBeenCalledWith(false));
    expect(screen.queryByTestId('water-goal-reached')).not.toBeInTheDocument();
  });
});
