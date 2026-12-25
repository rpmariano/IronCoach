import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, cleanup, act } from '@testing-library/react';
import { topOverlayKeepsScroll } from './Sheet';
import ConfirmDeleteModal from './ConfirmDeleteModal';
import PremiumModal from './PremiumModal';
import MealSheet from '../Home/MealSheet';
import RaceRemoveDialog from '../Run/RaceRemoveDialog';
import { ToastProvider } from './ToastProvider';
import { setDesignV2 } from '../../utils/designV2';

/* Revisão do reporScroll: o «voltar» que fecha o diálogo de eliminar (é «Cancelar») e a folha das refeições d'O plano
   levava o ecrã ao topo (579 → 0, 809 → 0). As duas pedem que o ecrã fique onde estava; as outras camadas não. */
afterEach(() => { cleanup(); act(() => setDesignV2(false)); });

describe('as camadas cujo «voltar» deixa o ecrã onde estava', () => {
  it('o diálogo de eliminar', () => {
    act(() => setDesignV2(true));
    render(<ConfirmDeleteModal isOpen onClose={vi.fn()} onConfirm={vi.fn()} confirmLabel="Eliminar corrida" />);
    expect(topOverlayKeepsScroll()).toBe(true);
  });
  it('a folha das refeições d\'O plano', () => {
    render(<MealSheet day={{ dateISO: '2026-12-26', items: [] }} onClose={vi.fn()} />);
    expect(topOverlayKeepsScroll()).toBe(true);
  });
  it('o de eliminar a prova, aberto do Calendário', () => {
    act(() => setDesignV2(true));
    render(<ToastProvider><RaceRemoveDialog isOpen race={{ id: 'r1', name: 'Dez de Belém', date: '2027-03-01', status: 'agendada' }} onClose={vi.fn()} keepScrollOnBack /></ToastProvider>);
    expect(topOverlayKeepsScroll()).toBe(true);
  });
  it('o caminho contrário: outra folha (PremiumModal sem a marca) não o pede', () => {
    act(() => setDesignV2(true));
    render(<PremiumModal isOpen onClose={vi.fn()} title="Outra" variant="dialog"><p>x</p></PremiumModal>);
    expect(topOverlayKeepsScroll()).toBe(false);
  });
});
