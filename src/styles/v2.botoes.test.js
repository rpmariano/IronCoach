import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/* O conjunto fechado dos botões (r32, lote 2, 2026-12-08): uma só .v2-btn em v2-components.css, e as
   classes antigas das folhas, do Troféu e do Admin como apelidos dela. */

const css = (f) => readFileSync(resolve(__dirname, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const COMP = css('v2-components.css');
// As regras do ficheiro: [seletores (lista), corpo].
const regras = (src) => [...src.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, sel, corpo]) => [sel.split(/,(?![^(]*\))/).map((s) => s.trim()), corpo]);
const corpoDe = (src, seletor) => regras(src).filter(([sels]) => sels.includes(seletor)).map(([, c]) => c).join(';');

describe('os botões do v2: o conjunto fechado', () => {
  it('a base: raio 8, 48 px, 700, a letra do v2, o acento cheio; só tokens', () => {
    const base = corpoDe(COMP, '.v2-btn');
    expect(base).toMatch(/border-radius: var\(--v2-radius\)/);
    expect(base).toMatch(/min-height: 48px/);
    expect(base).toMatch(/font: 700 16\.5px var\(--v2-font\)/);
    expect(base).toMatch(/--v2-btn-bg: var\(--v2-acc\);\s*background: var\(--v2-btn-bg\); color: var\(--v2-acc-ink\)/);
    const todas = regras(COMP).filter(([sels]) => sels.some((s) => /\.v2-(btn|fol-btn|cup-btn|adm-btn)\b/.test(s))).map(([, c]) => c).join(';');
    expect(todas).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|gradient|box-shadow|uppercase/i);
  });

  it('os modificadores: is-race, is-quiet, is-coach, is-danger, is-danger-quiet, is-sm (44 px, 600) e is-auto', () => {
    expect(corpoDe(COMP, '.v2-btn.is-race')).toMatch(/--v2-btn-bg: var\(--race\); background: var\(--v2-btn-bg\); color: var\(--race-ink\)/);
    expect(corpoDe(COMP, '.v2-btn.is-quiet')).toMatch(/background: transparent; color: var\(--v2-ink\); border-color: var\(--v2-rule\)/);
    expect(corpoDe(COMP, '.v2-btn.is-coach')).toMatch(/--v2-btn-bg: var\(--coach\); background: var\(--v2-btn-bg\); color: var\(--coach-ink\)/);
    expect(corpoDe(COMP, '.v2-btn.is-danger')).toMatch(/--v2-btn-bg: var\(--danger\); background: var\(--v2-btn-bg\); color: var\(--danger-ink\)/);
    expect(corpoDe(COMP, '.v2-btn.is-danger-quiet')).toMatch(/color: var\(--danger\); border-color: var\(--tint-danger-bd\)/);
    expect(corpoDe(COMP, '.v2-btn.is-sm')).toMatch(/min-height: 44px; font-size: 15px; font-weight: 600/);
    expect(corpoDe(COMP, '.v2-btn.is-auto')).toMatch(/width: auto/);
  });

  it('desligado: só a opacidade (.5), para todas as famílias, sem cinzento cheio', () => {
    for (const f of ['.v2-btn', '.v2-fol-btn', '.v2-cup-btn', '.v2-adm-btn']) {
      const c = corpoDe(COMP, `${f}:disabled`);
      expect(c).toMatch(/opacity: \.5/);
      expect(c).not.toMatch(/background/);
    }
  });

  it('os apelidos seguem o mapa «de → para» do r32', () => {
    // As folhas: a .v2-btn, com os mesmos modificadores.
    for (const m of ['is-coach', 'is-danger', 'is-quiet', 'is-danger-quiet']) {
      expect(regras(COMP).some(([sels]) => sels.includes(`.v2-btn.${m}`) && sels.includes(`.v2-fol-btn.${m}`))).toBe(true);
    }
    // O Troféu: âmbar e is-sm por omissão.
    expect(corpoDe(COMP, '.v2-cup-btn')).toMatch(/--v2-btn-bg: var\(--race\)/);
    expect(regras(COMP).some(([sels]) => sels.includes('.v2-btn.is-sm') && sels.includes('.v2-cup-btn'))).toBe(true);
    // O Admin: secundário is-sm por omissão; is-primary é o primário; is-danger é o perigo discreto; is-add tracejado.
    expect(regras(COMP).some(([sels]) => sels.includes('.v2-btn.is-quiet') && sels.includes('.v2-adm-btn'))).toBe(true);
    expect(regras(COMP).some(([sels]) => sels.includes('.v2-btn.is-sm') && sels.includes('.v2-adm-btn'))).toBe(true);
    expect(corpoDe(COMP, '.v2-adm-btn.is-primary')).toMatch(/--v2-btn-bg: var\(--v2-acc\)/);
    expect(regras(COMP).some(([sels]) => sels.includes('.v2-btn.is-danger-quiet') && sels.includes('.v2-adm-btn.is-danger'))).toBe(true);
    expect(corpoDe(COMP, '.v2-adm-btn.is-add')).toMatch(/border-style: dashed/);
  });

  it('as folhas, o Troféu e o Admin já não definem os seus botões (nada de cópias)', () => {
    // Uma regra cujo seletor é só a classe (as de contexto, como «.v2-adm-actions > .v2-adm-btn», ficam).
    // O «transition: none» do movimento reduzido no Troféu não conta: não é aspeto.
    const soAClasse = (src, cls) => regras(src).some(([sels, corpo]) => sels.includes(cls) && /background|color|border|min-height|font|padding/.test(corpo));
    expect(soAClasse(css('v2-folhas.css'), '.v2-fol-btn')).toBe(false);
    expect(soAClasse(css('v2-trofeu.css'), '.v2-cup-btn')).toBe(false);
    expect(soAClasse(css('v2-admin.css'), '.v2-adm-btn')).toBe(false);
    for (const f of ['v2-folhas.css', 'v2-trofeu.css', 'v2-admin.css', 'v2-details.css']) {
      expect(css(f)).not.toMatch(/\.v2-(fol|cup|adm)-btn[^{]*:disabled|\.v2-btn[^{]*:disabled/);
    }
  });

  it('o main.jsx carrega os botões logo a seguir ao v2.css (nenhum ecrã depende de outro)', () => {
    const main = readFileSync(resolve(__dirname, '../main.jsx'), 'utf8');
    const a = main.indexOf("import './styles/v2.css';");
    const b = main.indexOf("import './styles/v2-components.css';");
    expect(a).toBeGreaterThan(-1);
    expect(b).toBeGreaterThan(a);
  });
  it('a caixa (margem, display, largura, padding) fica na camada components, abaixo dos utilitários (lote 3)', () => {
    const i = COMP.indexOf('@layer components {');
    expect(i).toBeGreaterThan(-1);
    const camada = COMP.slice(i, COMP.indexOf('.v2-btn svg', i));
    expect(camada).toMatch(/\.v2-btn \{ margin-top: 12px; display: block; width: 100%;/);
    expect(camada).toMatch(/\.v2-btn\.is-ic \{ display: flex; align-items: center; justify-content: center; gap: 8px; \}/);
    expect(camada).toMatch(/\.v2-btn\.is-sm \{ margin-top: 0;/);
    // A aparência fica fora da camada: ganha sempre aos utilitários (text-xs, bg-…).
    expect(camada).not.toMatch(/background|color:|font/);
  });
  it('um botão desligado não reage ao :hover nem ao :active (aviso do hook)', () => {
    const estados = regras(COMP).filter(([sels]) => sels.some((x) => /\.v2-(btn|fol-btn|cup-btn|adm-btn)\b/.test(x) && /:hover|:active/.test(x)));
    expect(estados.length).toBeGreaterThan(0);
    for (const [sels] of estados) for (const x of sels) expect(x).toMatch(/:not\(:disabled\)/);
    // E o desligado é só a opacidade, sem fundo nem cor.
    expect(corpoDe(COMP, '.v2-btn:disabled')).not.toMatch(/background|color/);
  });

  it('os cheios têm um hover comum por token: o primário, o primário do Admin, a prova, a Carol, o perigo (aviso do hook)', () => {
    const r = regras(COMP).find(([sels]) => sels.includes('.v2-btn:not(:disabled):is(:hover, :active)'));
    expect(r).toBeTruthy();
    expect(r[0]).toContain('.v2-adm-btn.is-primary:not(:disabled):is(:hover, :active)');
    expect(r[1]).toMatch(/background: color-mix\(in srgb, var\(--v2-btn-bg\) 88%, var\(--v2-bg\)\)/);
    // Os sítios que pintam a .v2-btn na cor de um módulo mudam o token, não só o fundo.
    expect(css('v2-registo-ginasio.css')).toMatch(/\.v2-btn\.v2-rgym-go \{ --v2-btn-bg: var\(--gym\); background: var\(--v2-btn-bg\)/);
    expect(css('v2-evo-corpo.css')).toMatch(/--v2-btn-bg: var\(--body\); background: var\(--v2-btn-bg\)/);
  });

  it('a linha única .v2-row (lote 5): 56 px, 600 15, gap 12, estados e foco; o texto 15/13; os nomes antigos já não definem a caixa', () => {
    const row = corpoDe(COMP, '.v2-row');
    expect(row).toMatch(/min-height: 56px/);
    expect(row).toMatch(/gap: 12px; padding: 10px 0/);
    expect(row).toMatch(/font: 600 15px\/1\.3 var\(--v2-font\)/);
    expect(corpoDe(COMP, '.v2-row-t')).toMatch(/font-size: 15px; font-weight: 600/);
    expect(corpoDe(COMP, '.v2-row-s')).toMatch(/font-size: 13px/);
    expect(corpoDe(COMP, '.v2-row > svg.lucide-chevron-right')).toMatch(/width: 18px; height: 18px; color: var\(--v2-ink2\)/);
    const estados = regras(COMP).find(([sels]) => sels.includes('.v2-row:not(:disabled):is(:hover, :active)'));
    expect(estados[0]).toContain('.v2-rl-main:is(:hover, :active)');
    expect(estados[1]).toMatch(/background: var\(--surface-glass-hover\)/);
    expect(corpoDe(COMP, '.v2-row:focus-visible')).toMatch(/outline: 2px solid var\(--v2-focus\)/);
    // As caixas antigas saíram dos ficheiros de cada ecrã.
    const caixa = (src, cls) => regras(src).some(([sels, c]) => sels.includes(cls) && /min-height|padding|display: flex/.test(c));
    expect(caixa(css('v2-perfil.css'), '.v2-perfil-row')).toBe(false);
    expect(caixa(css('v2-perfil.css'), '.v2-perfil-line')).toBe(false);
    expect(caixa(css('v2-perfil-seccoes.css'), '.v2-pfs-row')).toBe(false);
    expect(caixa(css('v2-admin.css'), '.v2-adm-rowbtn')).toBe(false);
    expect(caixa(css('v2-armario.css'), '.v2-arm-row')).toBe(false);
    expect(caixa(css('v2-despensa.css'), '.v2-dsp-row')).toBe(false);
    // O menu do «+»: 56 px e 600 15.
    expect(corpoDe(css('v2.css'), '.v2-fab-row')).toMatch(/min-height: 56px;.*font: 600 15px var\(--v2-font\)/);
  });

  it('o interruptor: a caixa com role="switch" é desenhada como interruptor (o carril de 44 × 26), ligada no --ok (lote 5)', () => {
    const sw = ':is(.v2-pfs-switch, .v2-cup-np) input[role="switch"]';
    expect(corpoDe(COMP, sw)).toMatch(/appearance: none;[\s\S]*width: 44px; height: 26px/);
    expect(corpoDe(COMP, `${sw}:checked`)).toMatch(/background: var\(--ok\)/);
    expect(corpoDe(COMP, `${sw}:checked::after`)).toMatch(/translateX\(18px\)/);
  });

  it('o seletor plano: uma só regra para o escolhido (.v2-seg button.is-on); o Armário e a Despensa já não têm a sua (lote 4)', () => {
    const v2 = css('v2.css');
    expect(corpoDe(v2, '.v2-seg button.is-on')).toMatch(/background: var\(--v2-rule\); color: var\(--v2-ink\)/);
    for (const f of ['v2-perfil-seccoes.css', 'v2-despensa.css']) {
      expect(css(f)).not.toMatch(/aria-selected|\.v2-(pfs|dsp)-tab\b|\.v2-seg[^{]*\.is-on/);
    }
  });
});
