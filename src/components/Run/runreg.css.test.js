import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/* Bloco C, revisão: no modo prova, 12 px entre os cartões, como nos outros registos (eram 4 px). */
describe('«Registar a prova»: o espaço entre os cartões', () => {
  const css = readFileSync(resolve(__dirname, '../../styles/v2-runreg.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const regra = (sel) => (css.match(new RegExp(`${sel.replace(/\./g, '\\.')}\\s*\\{([^}]*)\\}`)) || [])[1] || '';
  it('.v2-runreg tem 12 px entre os cartões', () => {
    expect(regra('.v2-runreg')).toMatch(/gap:\s*12px/);
  });
  it('o contrário: o título da secção (.v2-runreg-t) fica com as margens dele', () => {
    expect(regra('.v2-runreg-t')).toMatch(/margin:\s*16px 4px 6px/);
  });
});
