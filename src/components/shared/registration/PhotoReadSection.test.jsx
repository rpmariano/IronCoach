import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import PhotoReadSection, { ReadPrintsButton } from './PhotoReadSection';

/* #119 (2026-11-10, o Rui): «O botão para ler prints tem de ter muito mais destaque». É o botão
   principal junto das fotos — cheio na cor do módulo, com a tinta legível dele, largo e com ícone —
   no ginásio, na corrida, no corpo (PhotoReadSection) e na refeição (ReadPrintsButton à parte). */
describe('ReadPrintsButton — #119', () => {
  it('v2: o botão discreto (painel, filete, tinta), largo, com o ícone na cor do módulo', () => {
    const onRead = vi.fn();
    render(<ReadPrintsButton onRead={onRead} accent="var(--mod-nutricao-to)" label="Ler e preencher" />);
    const b = screen.getByRole('button', { name: 'Ler e preencher' });
    expect(b.className).toMatch(/\bv2-btn\b/);
    expect(b.className).toMatch(/\bis-quiet\b/);
    expect(b.className).toMatch(/\bv2-sh-read\b/);
    // A cor do módulo fica só no ícone (a variável que o CSS usa), nunca a encher o botão.
    expect(b.style.getPropertyValue('--v2-sh-accent')).toBe('var(--mod-nutricao-to)');
    expect(b.style.background).toBe('');
    expect(b.querySelector('svg')).not.toBeNull();
    fireEvent.click(b);
    expect(onRead).toHaveBeenCalledTimes(1);
  });

  it('a ler: desativado (aria-disabled, guarda o foco: 17.ª crítica), com a frase de espera, e não lê outra vez', () => {
    const onRead = vi.fn();
    render(<ReadPrintsButton onRead={onRead} reading />);
    const b = screen.getByRole('button', { name: 'A ler os prints…' });
    expect(b).toHaveAttribute('aria-disabled', 'true');
    expect(b).not.toBeDisabled();
    expect(b).toHaveAttribute('aria-busy', 'true');
    b.focus();
    fireEvent.click(b);
    expect(onRead).not.toHaveBeenCalled();
    expect(b).toHaveFocus();
  });

  it('na secção das fotos leva a cor do módulo da secção (ginásio por omissão)', () => {
    render(<PhotoReadSection photos={[{ dataUrl: 'data:,' }]} maxPhotos={6} onSelect={() => {}} onRemove={() => {}} onRead={() => {}} />);
    const b = screen.getByRole('button', { name: 'Ler os prints e preencher' });
    expect(b.style.getPropertyValue('--v2-sh-accent')).toBe('var(--mod-ginasio-to)');
  });

  it('na prova: cheio de âmbar (is-race), sem a variável do ícone', () => {
    render(<ReadPrintsButton onRead={() => {}} accent="var(--race)" />);
    const b = screen.getByRole('button', { name: 'Ler os prints e preencher' });
    expect(b.className).toMatch(/\bis-race\b/);
    expect(b.style.getPropertyValue('--v2-sh-accent')).toBe('');
  });

  it('o X de tirar um print: classe v2 com tokens, sem branco fixo', () => {
    render(<PhotoReadSection photos={[{ dataUrl: 'data:,' }]} maxPhotos={6} onSelect={() => {}} onRemove={() => {}} />);
    const x = screen.getByRole('button', { name: 'Remover print 1' });
    expect(x.className).toMatch(/\bv2-sh-photo-x\b/);
    expect(x.innerHTML).not.toMatch(/bg-white|text-slate/);
  });
});
