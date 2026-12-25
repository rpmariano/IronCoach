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
