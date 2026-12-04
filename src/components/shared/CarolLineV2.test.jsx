import React, { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import CarolLineV2, { CAROL_LINE_CHARS, flattenCarolText } from './CarolLineV2';

/* A linha da Carol dos cartões v2 (uniformização, 2026-11-25): «Ler mais» só quando a análise não
   cabe numa linha. No jsdom não há layout (as medidas dão 0) e conta o número de caracteres. */

function Host({ text }) {
  const [open, setOpen] = useState(false);
  return <CarolLineV2 text={text} id="c1" open={open} onToggle={() => setOpen((o) => !o)} testId="carol" />;
}

describe('CarolLineV2', () => {
  it('curta: numa linha, sem «Ler mais»', () => {
    render(<Host text="Boa sessão." />);
    expect(screen.getByTestId('carol')).toHaveTextContent('Carol. Boa sessão.');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('longa: «Ler mais» abre o texto inteiro no sítio, «Ler menos» volta a fechar', () => {
    const longo = 'Ritmo certo nos primeiros quilómetros. '.repeat(4);
    expect(longo.length).toBeGreaterThan(CAROL_LINE_CHARS);
    render(<Host text={longo} />);
    const btn = screen.getByRole('button', { name: 'Ler mais' });
    expect(btn).toHaveClass('v2-act', 'is-acc');
    expect(btn).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(btn);
    expect(screen.getByRole('button', { name: 'Ler menos' })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('carol').querySelector('.v2-rec-say-full')).not.toBeNull();
  });

  it('a linha sai sem as marcas do texto rico nem travessões; os títulos de bloco saem', () => {
    render(<Host text={'## Resumo\n**Boa** sessão — mantém.'} />);
    expect(screen.getByTestId('carol')).toHaveTextContent('Carol. Boa sessão: mantém.');
  });

  it('o rótulo do bloco não se cola à frase («O esforço O esforço percebido»)', () => {
    const t = 'Cumpriste a sessão.\n\n**O esforço**\nO esforço percebido de 6 bate certo.\n\n**O que corrigir:**\nBaixa 2,5 kg.';
    expect(flattenCarolText(t)).toBe('Cumpriste a sessão. O esforço percebido de 6 bate certo. Baixa 2,5 kg.');
  });

  it('pinned: o texto inteiro, com os rótulos formatados, sem «Ler mais/menos»', () => {
    render(<CarolLineV2 text={'Cumpriste.\n\n**O esforço**\nO esforço percebido de 6 bate certo com a duração e com as cargas do plano de hoje, sem picos.'} id="c" pinned testId="p" />);
    const full = screen.getByTestId('p').querySelector('.v2-rec-say-full');
    expect(full).not.toBeNull();
    expect(full.querySelector('strong, b, .font-bold, [class*="font-"]')).not.toBeNull();
    expect(screen.queryByRole('button', { name: /Ler (mais|menos)/ })).toBeNull();
  });
});
