import React from 'react';
import { render, screen, act } from '@testing-library/react';
import { describe, it, expect, afterEach, vi } from 'vitest';
import { setDesignV2 } from '../../utils/designV2';
import EmptyModuleState from './EmptyModuleState';

/* 4.ª crítica do Design v2 (P2): o cartão vazio nos tokens do v2 — raio 8, sem tracejado, e o botão
   neutro (não cheio com a cor do módulo). A v1 fica como era. */
afterEach(() => act(() => setDesignV2(false)));

const monta = () => render(
  <EmptyModuleState tone="nutrition" icon={<span>i</span>} actionLabel="Registar refeição" onAction={vi.fn()}>Ainda não há refeições.</EmptyModuleState>,
);

describe('EmptyModuleState', () => {
  it('v2: painel liso de raio 8, filete sólido e o botão neutro', () => {
    act(() => setDesignV2(true));
    monta();
    const c = screen.getByTestId('empty-module-state');
    expect(c.style.borderRadius).toBe('var(--v2-radius)');
    expect(c.style.border).toMatch(/solid/);
    expect(c.style.border).not.toMatch(/dashed/);
    const b = screen.getByRole('button', { name: 'Registar refeição' });
    expect(b).toHaveClass('v2-btn', 'is-quiet');
    expect(b.getAttribute('style') || '').not.toMatch(/--nutrition|tint-nutrition/);
  });

  it('v1: o tracejado e o botão na cor do módulo, como sempre', () => {
    monta();
    expect(screen.getByTestId('empty-module-state').style.border).toMatch(/dashed/);
    expect(screen.getByRole('button', { name: 'Registar refeição' }).getAttribute('style')).toMatch(/--nutrition/);
  });
});
