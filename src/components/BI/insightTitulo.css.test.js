import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/* Bloco C, revisão, 8: na Geral, a 320 px, o título do aviso recolhido cortava-se com «…». Passa a duas linhas. */
describe('Geral: o título do aviso recolhido', () => {
  const css = readFileSync(resolve(__dirname, '../../styles/v2-geral.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const regra = (sel) => (css.match(new RegExp(`${sel.replace(/[.>]/g, (c) => (c === '.' ? '\\.' : c))}\\s*\\{([^}]*)\\}`)) || [])[1] || '';
  const recolhido = () => regra('.v2-geral-insight-t > .v2-geral-insight-open');
  it('quebra a linha em vez de cortar', () => {
    expect(recolhido()).not.toMatch(/white-space:\s*nowrap/);
    expect(recolhido()).not.toMatch(/text-overflow:\s*ellipsis/);
    expect(recolhido()).toMatch(/white-space:\s*normal/);
  });
  it('o contrário: o alvo de toque continua com 44 px', () => {
    expect(recolhido()).toMatch(/min-height:\s*44px/);
  });
});

/* Geral, curtos, 3: o título do aviso aberto também passa a duas linhas a 320 px, em vez de se cortar com «…». */
describe('Geral: o título do aviso aberto', () => {
  const css = readFileSync(resolve(__dirname, '../../styles/v2-geral.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const aberto = () => (css.match(/\.v2-geral-insight-t > span:last-child\s*\{([^}]*)\}/) || [])[1] || '';
  it('quebra a linha em vez de cortar', () => {
    expect(aberto()).not.toMatch(/white-space:\s*nowrap/);
    expect(aberto()).not.toMatch(/text-overflow:\s*ellipsis/);
    expect(aberto()).toMatch(/white-space:\s*normal/);
  });
  it('quebra também as palavras longas, para não sair da largura', () => {
    expect(aberto()).toMatch(/overflow-wrap:\s*anywhere/);
  });
  it('o contrário: continua a encolher dentro da linha (min-width: 0)', () => {
    expect(aberto()).toMatch(/min-width:\s*0/);
  });
});
