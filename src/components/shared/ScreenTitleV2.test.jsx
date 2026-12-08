import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ScreenTitleV2 from './ScreenTitleV2';
import PfsScreenV2 from '../Perfil/PfsScreenV2';

/* A moldura de ecrã única do v2 (r32 §2, lote 6, 2026-12-08). */
describe('ScreenTitleV2: uma só moldura de ecrã', () => {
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
});
