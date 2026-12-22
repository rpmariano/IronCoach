import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/* 19.ª crítica, A2-8: nos ecrãs por cima de outro (PfsScreenV2), o título preso ao topo recua 16 px por
   margem para cobrir o padding de cima. Com `top: 0`, o sticky empurrava-o esses 16 px para baixo em
   repouso, e o fundo dele tapava a 1.ª linha do texto (medido no browser a 390 e 320 px). O jsdom não
   faz layout: lê-se a folha. */
const rules = readFileSync(resolve(__dirname, 'v2.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

describe('v2.css — o título preso dos ecrãs por cima de outro', () => {
  it('o top é o mesmo recuo da margem de cima', () => {
    const rule = rules.split('}').find((r) => /^\s*\.v2-pfs-body > \.v2-screen-title\.has-back\s*\{/.test(r) && /top:/.test(r));
    expect(rule).toBeTruthy();
    const top = rule.match(/(?:^|[;{\s])top:\s*([^;]+);/)[1].trim();
    const marginTop = rule.match(/margin-top:\s*([^;]+);/)[1].trim();
    expect(top).toBe(marginTop);
  });
});
