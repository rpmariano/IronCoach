import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ScreenTitleV2 from './ScreenTitleV2';
import PfsScreenV2 from '../Perfil/PfsScreenV2';

/* A moldura de ecrã única do v2 (r32 §2, lote 6, 2026-12-08). */
describe('ScreenTitleV2: uma só moldura de ecrã', () => {
  // O filete calcula-se num requestAnimationFrame; aqui corre logo, para as verificações síncronas.
  beforeEach(() => { vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => { cb(0); return 0; }); });
  afterEach(() => vi.restoreAllMocks());

  it('o título é o h1 de 30 px (.v2-title); sem voltar quando não há para onde', () => {
    render(<ScreenTitleV2 title="Evolução" testId="t" />);
    const h1 = screen.getByRole('heading', { level: 1, name: 'Evolução' });
    expect(h1).toHaveClass('v2-title');
    expect(screen.queryByRole('button', { name: 'Voltar' })).toBeNull();
    expect(screen.getByTestId('t')).not.toHaveClass('has-back');
  });

  it('com voltar e subtítulo: o voltar chama o onBack; o subtítulo é o .v2-sub', () => {
    const onBack = vi.fn();
    render(<ScreenTitleV2 title="Carol" subtitle="A tua treinadora" onBack={onBack} backLabel="Voltar a Provas" />);
    fireEvent.click(screen.getByRole('button', { name: 'Voltar a Provas' }));
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(screen.getByText('A tua treinadora')).toHaveClass('v2-sub');
  });

  it('num diálogo por cima de outro ecrã, level 2: o mesmo aspeto, sem um segundo h1', () => {
    render(<ScreenTitleV2 title="Tabelas" level={2} titleId="x" />);
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull();
    const h2 = screen.getByRole('heading', { level: 2, name: 'Tabelas' });
    expect(h2).toHaveClass('v2-title');
    expect(h2).toHaveAttribute('id', 'x');
  });

  it('o PfsScreenV2 usa a moldura: sem a barra fixa nem o h2 de 22 px; o diálogo tem o nome pelo título', () => {
    render(<PfsScreenV2 title="Entrar nas tabelas" onBack={() => {}} testId="pfs"><p>corpo</p></PfsScreenV2>);
    const ecra = screen.getByTestId('pfs');
    expect(ecra.querySelector('.v2-pfs-top, .v2-pfs-title')).toBeNull();
    const titulo = screen.getByRole('heading', { level: 2, name: 'Entrar nas tabelas' });
    expect(titulo).toHaveClass('v2-title');
    expect(ecra.querySelector('.v2-pfs-body > .v2-screen-title')).not.toBeNull();
    expect(screen.getByRole('dialog', { name: 'Entrar nas tabelas' })).toBe(ecra);
  });

  it('a escala única: 12 entre blocos e painéis 12/14; os quatro títulos de secção antigos passaram ao .v2-sec-h', () => {
    const css = (f) => readFileSync(resolve(__dirname, '../../styles', f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    expect(css('v2-perfil.css')).toMatch(/\.v2-perfil-sec \{[^}]*padding: 12px 14px/);
    expect(css('v2-perfil-seccoes.css')).toMatch(/\.v2-pfs-sec \{[^}]*padding: 12px 14px/);
    expect(css('v2-perfil-seccoes.css')).toMatch(/\.v2-pfs-body \{[^}]*gap: 12px/);
    expect(css('v2-components.css')).toMatch(/\.v2-sec-h \{ margin: 0; display: flex; align-items: center; gap: 6px; font: 600 15px\/1\.3 var\(--v2-font\); color: var\(--v2-ink\); \}/);
    for (const f of ['v2-perfil.css', 'v2-perfil-seccoes.css', 'v2-admin.css', 'v2-despensa.css', 'v2-components.css']) {
      expect(css(f)).not.toMatch(/\.v2-(perfil|pfs|adm|dsp)-h(?![\w-])/);
    }
    // A barra fixa antiga do PfsScreenV2 e do Troféu saiu.
    expect(css('v2-perfil-seccoes.css')).not.toMatch(/\.v2-pfs-(top|back|title)\b/);
    expect(css('v2-trofeu.css')).not.toMatch(/\.v2-cup-top-txt/);
  });

  /* Lote 7 (nota do hook): o voltar não pode desaparecer ao descer. */
  it('com voltar, a linha é sticky no topo do que rola, com fundo; o filete só depois de passar conteúdo', () => {
    const css = readFileSync(resolve(__dirname, '../../styles/v2.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    expect(css).toMatch(/\.v2-screen-title\.has-back \{\s*position: sticky; top: calc\(var\(--header-h, 0px\) \+ var\(--deletion-banner-h, 0px\) - 12px\); z-index: 20;\s*background: var\(--v2-bg\);[^}]*border-bottom: 1px solid transparent;/);
    expect(css).toMatch(/\.v2-screen-title\.has-back\.is-stuck \{ border-bottom-color: var\(--v2-rule\); \}/);
    // O top é o mesmo recuo da margem (19.ª crítica, A2-8): com top: 0 a caixa descia 16 px e tapava o texto.
    expect(css).toMatch(/\.v2-pfs-body > \.v2-screen-title\.has-back \{\s*top: calc\(-16px - env\(safe-area-inset-top, 0px\)\);/);
    expect(css).toMatch(/html\.design-v2 main:has\(\.v2-screen-title\.has-back\) \{ overflow: visible; \}/);

    // Num corpo que rola (o PfsScreenV2): parado, sem filete; depois de descer, com filete.
    render(<PfsScreenV2 title="Tabelas" onBack={() => {}} testId="pfs"><p>corpo</p></PfsScreenV2>);
    const body = screen.getByTestId('pfs').querySelector('.v2-pfs-body');
    const head = body.querySelector('.v2-screen-title');
    expect(head).toHaveClass('has-back');
    expect(head).not.toHaveClass('is-stuck');
    Object.defineProperty(body, 'scrollHeight', { configurable: true, value: 2000 });
    Object.defineProperty(body, 'clientHeight', { configurable: true, value: 600 });
    body.style.overflowY = 'auto';
    body.scrollTop = 300;
    fireEvent.scroll(body);
    expect(head).toHaveClass('is-stuck');
    body.scrollTop = 0;
    fireEvent.scroll(body);
    expect(head).not.toHaveClass('is-stuck');
  });

  it('um PfsScreenV2 curto por cima de um ecrã já rolado: sem filete (conta o scroll do corpo dele, não o da janela)', () => {
    const antes = window.scrollY;
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 600 });
    try {
      render(<PfsScreenV2 title="Curto" onBack={() => {}} testId="pfs-curto"><p>pouco</p></PfsScreenV2>);
      const body = screen.getByTestId('pfs-curto').querySelector('.v2-pfs-body');
      const head = body.querySelector('.v2-screen-title');
      body.style.overflowY = 'auto';
      // Nada para rolar no corpo: a altura do conteúdo cabe.
      Object.defineProperty(body, 'scrollHeight', { configurable: true, value: 400 });
      Object.defineProperty(body, 'clientHeight', { configurable: true, value: 600 });
      fireEvent.scroll(window);
      fireEvent.scroll(body);
      expect(head).not.toHaveClass('is-stuck');
    } finally {
      Object.defineProperty(window, 'scrollY', { configurable: true, value: antes });
    }
  });

  it('o cálculo do filete corre no máximo uma vez por fotograma, e o fotograma pendente cancela-se ao sair', () => {
    const fila = [];
    const raf = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => { fila.push(cb); return fila.length; });
    const caf = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
    try {
      const { unmount } = render(<PfsScreenV2 title="Raf" onBack={() => {}} testId="pfs-raf"><p>corpo</p></PfsScreenV2>);
      const body = screen.getByTestId('pfs-raf').querySelector('.v2-pfs-body');
      const head = body.querySelector('.v2-screen-title');
      body.style.overflowY = 'auto';
      const antes = raf.mock.calls.length;
      body.scrollTop = 300;
      for (let i = 0; i < 5; i += 1) fireEvent.scroll(body);
      expect(raf.mock.calls.length - antes).toBe(1);
      expect(head).not.toHaveClass('is-stuck');
      act(() => fila.splice(0).forEach((cb) => cb(0)));
      expect(head).toHaveClass('is-stuck');
      fireEvent.scroll(body);
      unmount();
      expect(caf).toHaveBeenCalled();
    } finally {
      raf.mockRestore();
      caf.mockRestore();
    }
  });

  it('sem voltar, a linha não fica presa (os ecrãs da barra rolam como antes)', () => {
    render(<ScreenTitleV2 title="Evolução" testId="t" />);
    expect(screen.getByTestId('t')).not.toHaveClass('has-back');
    expect(screen.getByTestId('t')).not.toHaveClass('is-stuck');
  });
});
