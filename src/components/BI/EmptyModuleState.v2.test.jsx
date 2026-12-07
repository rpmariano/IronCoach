import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import EmptyModuleState from './EmptyModuleState';

/* 4.ª crítica do Design v2 (P2): o cartão vazio nos tokens do v2 — raio 8, sem tracejado, e o botão
   neutro (não cheio com a cor do módulo). Desde o lote 2 (2026-12-07) não há ramo v1: é sempre assim,
   com a chave do v2 ligada ou desligada. O estilo vem da classe .v2-sh-empty (v2-partilhadas.css). */
const monta = () => render(
  <EmptyModuleState tone="nutrition" icon={<span>i</span>} actionLabel="Registar refeição" onAction={vi.fn()}>Ainda não há refeições.</EmptyModuleState>,
);

describe('EmptyModuleState', () => {
  it('painel liso (classe v2), sem tracejado nem estilo em linha, e o botão neutro', () => {
    monta();
    const c = screen.getByTestId('empty-module-state');
    expect(c).toHaveClass('v2-sh-empty');
    expect(c.getAttribute('style') || '').not.toMatch(/dashed|rgba/);
    const b = screen.getByRole('button', { name: 'Registar refeição' });
    expect(b).toHaveClass('v2-btn', 'is-quiet');
    expect(b.getAttribute('style') || '').not.toMatch(/--nutrition|tint-nutrition/);
  });

  it('a cor do módulo fica só no ícone', () => {
    monta();
    const icon = screen.getByText('i').parentElement;
    expect(icon).toHaveClass('v2-sh-empty-icon');
    expect(icon.style.color).toBe('var(--nutrition)');
  });
});
