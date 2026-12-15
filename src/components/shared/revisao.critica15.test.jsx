import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/* 15.ª crítica, P1: o zoom estava bloqueado (maximum-scale=1, user-scalable=0). Os campos já têm 16 px ou
   mais (visto no browser a 390 px: registos, Perfil, calculadora, Carol), por isso o iOS não amplia ao
   focar. */
describe('o zoom', () => {
  it('o viewport deixa ampliar', () => {
    const html = readFileSync(resolve(process.cwd(), 'index.html'), 'utf8');
    const meta = html.match(/<meta name="viewport" content="([^"]*)"/)[1];
    expect(meta).not.toMatch(/maximum-scale/);
    expect(meta).not.toMatch(/user-scalable/);
    expect(meta).toMatch(/width=device-width/);
  });
});
