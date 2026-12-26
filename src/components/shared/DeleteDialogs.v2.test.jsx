import React from 'react';
import { render, screen, within, act, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

/* Os diálogos de eliminar no Design v2 (P1 da crítica de design, 2026-11-25): o painel do v2 com um
   título simples, sem a faixa coral em gradiente; o botão destrutivo em vermelho liso legível; o
   texto de sempre. Desligado, o diálogo de sempre. */

vi.mock('../../lib/supabase', () => ({
  supabase: { from: () => ({ delete: () => ({ eq: () => ({ eq: () => Promise.resolve({ error: null }) }) }) }) },
}));

const { default: ConfirmDeleteModal } = await import('./ConfirmDeleteModal');
const { default: RaceRemoveDialog } = await import('../Run/RaceRemoveDialog');
const { default: PremiumModal } = await import('./PremiumModal');
const { useAppStore } = await import('../../store');
const { setDesignV2 } = await import('../../utils/designV2');

const MSG = 'A corrida sai do histórico e dos totais. Podes anular logo a seguir.';

beforeEach(() => {
  window.localStorage.clear();
  useAppStore.setState({ session: { user: { id: 'u1' } }, profile: { id: 'u1' }, raceEvents: [], runs: [] });
});
afterEach(() => act(() => setDesignV2(false)));

describe('ConfirmDeleteModal — Design v2', () => {
  it('ligado: o painel do v2, o título simples, o texto de sempre e o botão vermelho liso', () => {
    act(() => setDesignV2(true));
    render(<ConfirmDeleteModal isOpen onClose={vi.fn()} onConfirm={vi.fn()} message={MSG} />);
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveClass('v2-modal', 'is-dialog');
    expect(within(dialog).getByText('Eliminar este registo?')).toBeInTheDocument();
    expect(within(dialog).getByText(MSG)).toBeInTheDocument();
    // Sem a faixa em gradiente: o cabeçalho é o painel.
    const header = within(dialog).getByText('Eliminar este registo?').closest('[style]').parentElement.closest('[style]');
    expect(header.getAttribute('style')).not.toMatch(/gradient/);
    // Lote 2 (2026-12-07): o botão destrutivo do v2 (o vermelho do tema com a tinta própria).
    expect(within(dialog).getByRole('button', { name: 'Eliminar' })).toHaveClass('v2-fol-btn', 'is-danger');
    expect(within(dialog).getByRole('button', { name: 'Cancelar' })).toHaveClass('v2-fol-btn', 'is-quiet');
    expect(within(dialog).getByRole('button', { name: 'Cancelar' })).not.toHaveClass('is-danger');
  });

  it('quem monta diz o que se apaga, e o botão diz o que está a fazer', () => {
    act(() => setDesignV2(true));
    const { rerender } = render(<ConfirmDeleteModal isOpen onClose={vi.fn()} onConfirm={vi.fn()} message={MSG} confirmLabel="Eliminar corrida" />);
    expect(screen.getByRole('button', { name: 'Eliminar corrida' })).toBeEnabled();
    rerender(<ConfirmDeleteModal isOpen onClose={vi.fn()} onConfirm={vi.fn()} message={MSG} confirmLabel="Eliminar corrida" isDeleting />);
    expect(screen.getByRole('button', { name: 'A eliminar…' })).toBeDisabled();
  });

  it('o corpo é sempre o do v2 (a v1 do corpo saiu no lote 2); a moldura é a do PremiumModal', () => {
    render(<ConfirmDeleteModal isOpen onClose={vi.fn()} onConfirm={vi.fn()} message={MSG} />);
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('button', { name: 'Eliminar' })).toHaveClass('v2-fol-btn', 'is-danger');
  });
});

describe('RaceRemoveDialog — Design v2', () => {
  it('«Eliminar prova»: o mesmo texto, no painel do v2, com o botão vermelho liso', () => {
    act(() => setDesignV2(true));
    render(<RaceRemoveDialog isOpen race={{ id: 'r1', name: 'Meia de Lisboa', date: '2026-12-01', status: 'agendada' }} onClose={vi.fn()} />);
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveClass('v2-modal');
    expect(screen.getByTestId('race-remove-race')).toHaveTextContent('«Meia de Lisboa» sai do calendário');
    expect(within(dialog).getByRole('button', { name: 'Eliminar prova' })).toHaveClass('v2-fol-btn', 'is-danger');
    expect(within(dialog).getByRole('button', { name: 'Cancelar' })).toHaveClass('v2-fol-btn', 'is-quiet');
    expect(dialog.innerHTML).not.toMatch(/linear-gradient/);
    expect(screen.getByTestId('race-remove-race').innerHTML).not.toMatch(/rgba\(|uppercase|style=/);
  });

  it('«Eliminar registo»: as duas opções em linhas do v2, a escolhida a vermelho, e o botão diz o que apaga', () => {
    act(() => setDesignV2(true));
    useAppStore.setState({ runs: [{ id: 'run1', date: '2026-12-01', distance_km: 21.1, race_id: 'r1' }] });
    render(<RaceRemoveDialog mode="registo" runId="run1" isOpen race={{ id: 'r1', name: 'Meia de Lisboa', date: '2026-12-01', status: 'concluida' }} onClose={vi.fn()} />);
    const corpo = screen.getByTestId('race-remove-record');
    expect(corpo).toHaveClass('v2-fol');
    // 21.ª crítica, n.º 27: «Eliminar só o resultado» vem marcado.
    const apagar = screen.getByRole('radio', { name: /Eliminar a corrida/ });
    const so = screen.getByRole('radio', { name: /Eliminar só o resultado/ });
    expect(so).toBeChecked();
    expect(so.closest('label')).toHaveClass('v2-pvf-opt', 'is-on');
    fireEvent.click(apagar);
    expect(apagar.closest('label')).toHaveClass('is-on');
    expect(so.closest('label')).not.toHaveClass('is-on');
    expect(screen.getByRole('button', { name: 'Eliminar registo' })).toHaveClass('v2-fol-btn', 'is-danger');
    expect(corpo.innerHTML).not.toMatch(/uppercase|rgba\(|gradient/);
  });
});

describe('PremiumModal — o ícone do tema no v2', () => {
  it('o tema «warning» tem o ícone na cor do aviso', () => {
    act(() => setDesignV2(true));
    render(<PremiumModal isOpen onClose={vi.fn()} title="Atenção" theme="warning" icon={(p) => <svg data-testid="ic" style={p.style} />}>x</PremiumModal>);
    const dialog = screen.getByRole('dialog');
    expect(dialog.innerHTML).toContain('var(--warn)');
  });
});
