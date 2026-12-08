import React, { useEffect } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ToastProvider, useToast } from '../components/shared/ToastProvider';
import SegmentedV2 from '../components/shared/SegmentedV2';
import ConfirmDeleteModal from '../components/shared/ConfirmDeleteModal';
import { Chip } from '../components/shared/Chip';
import { HAPTICS_KEY, HAPTIC_PATTERNS } from './haptics';

/* Os pontos de chamada da vibração (r32, lote 1, 2026-12-08): cada um diz o tipo certo. */

let vibrate;
beforeEach(() => {
  localStorage.removeItem(HAPTICS_KEY);
  vibrate = vi.fn().mockReturnValue(true);
  window.navigator.vibrate = vibrate;
});
afterEach(() => {
  delete window.navigator.vibrate;
  localStorage.removeItem(HAPTICS_KEY);
});

function Disparo({ message, type }) {
  const { showToast } = useToast();
  useEffect(() => { showToast(message, type); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

describe('vibração nos pontos de chamada', () => {
  it('o toast só vibra a «success» quando é um guardado (haptic explícito); o tipo por omissão não vibra', () => {
    const a = render(<ToastProvider><Disparo message="Apagado." /></ToastProvider>);
    a.unmount();
    const b = render(<ToastProvider><Disparo message="Feito." type="success" /></ToastProvider>);
    b.unmount();
    expect(vibrate).not.toHaveBeenCalled();
    const c = render(<ToastProvider><Disparo message="Guardado." type={{ haptic: 'success' }} /></ToastProvider>);
    expect(vibrate).toHaveBeenLastCalledWith(HAPTIC_PATTERNS.success);
    c.unmount();
  });

  it('o toast de erro vibra a «warn»; o da Carol não vibra', () => {
    const b = render(<ToastProvider><Disparo message="Não consegui." type="error" /></ToastProvider>);
    expect(vibrate).toHaveBeenLastCalledWith(HAPTIC_PATTERNS.warn);
    b.unmount();
    vibrate.mockClear();
    render(<ToastProvider><Disparo message="Quero falar contigo." type="coach" /></ToastProvider>);
    expect(vibrate).not.toHaveBeenCalled();
  });

  it('o seletor v2 vibra a «select» ao mudar, e não ao tocar no que já está escolhido', () => {
    const onChange = vi.fn();
    render(<SegmentedV2 items={[{ label: 'Semana' }, { label: 'Mês' }]} activeIndex={0} onChange={onChange} label="Período" />);
    fireEvent.click(screen.getByRole('button', { name: 'Semana' }));
    expect(vibrate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Mês' }));
    expect(vibrate).toHaveBeenCalledWith(HAPTIC_PATTERNS.select);
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it('o chip vibra a «select» e continua a chamar o onClick', () => {
    const onClick = vi.fn();
    render(<Chip onClick={onClick}>Corrida</Chip>);
    fireEvent.click(screen.getByRole('button', { name: 'Corrida' }));
    expect(vibrate).toHaveBeenCalledWith(HAPTIC_PATTERNS.select);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('a confirmação de apagar vibra a «warn» ao abrir, uma vez', () => {
    const props = { onClose: () => {}, onConfirm: () => {}, title: 'Apagar o treino?', message: 'Não dá para desfazer.' };
    const { rerender } = render(<ConfirmDeleteModal {...props} isOpen={false} />);
    expect(vibrate).not.toHaveBeenCalled();
    rerender(<ConfirmDeleteModal {...props} isOpen />);
    rerender(<ConfirmDeleteModal {...props} isOpen />);
    expect(vibrate).toHaveBeenCalledTimes(1);
    expect(vibrate).toHaveBeenCalledWith(HAPTIC_PATTERNS.warn);
  });

  it('com a «Vibração» desligada, nenhum ponto vibra', () => {
    localStorage.setItem(HAPTICS_KEY, 'off');
    render(<ToastProvider><Disparo message="Guardado." type={{ haptic: 'success' }} /></ToastProvider>);
    render(<ConfirmDeleteModal isOpen onClose={() => {}} onConfirm={() => {}} title="Apagar?" message="." />);
    expect(vibrate).not.toHaveBeenCalled();
  });
});
