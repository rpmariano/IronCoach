import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { UnsavedChangesModal } from './UnsavedChangesModal';

/* Revisão de 58a521d7, 1: com o limite do dia, «Sair e guardar o rascunho» ficava ativo a meio da gravação. */
describe('UnsavedChangesModal — «Sair e guardar o rascunho»', () => {
  it('a meio da gravação fica bloqueado', () => {
    render(<UnsavedChangesModal isOpen isSaving onKeepDraftAndLeave={vi.fn()} onDiscardAndLeave={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Sair e guardar o rascunho' })).toBeDisabled();
  });
  it('o caminho contrário: sem gravação a decorrer, fica ativo', () => {
    render(<UnsavedChangesModal isOpen onKeepDraftAndLeave={vi.fn()} onDiscardAndLeave={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Sair e guardar o rascunho' })).toBeEnabled();
  });
});
