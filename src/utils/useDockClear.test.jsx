import { describe, it, expect } from 'vitest';
import { dockBottom, DOCK_BOTTOM } from './useDockClear';

/* 11.ª crítica: a aba da Carol (52 px de altura, com o número 8 px por cima) tapava a célula de hoje. */
const VH = 844;
const aba = (bottom) => ({ top: VH - bottom - 60, bottom: VH - bottom });
const tocam = (a, z) => a.bottom > z.top && a.top < z.bottom;

describe('dockBottom', () => {
  it('sem se tocarem, fica no sítio de sempre', () => {
    expect(dockBottom({ top: 300, bottom: 420, viewport: VH })).toBe(DOCK_BOTTOM);
    expect(dockBottom({ top: 760, bottom: 860, viewport: VH })).toBe(DOCK_BOTTOM);
    expect(dockBottom({ top: 0, bottom: 0, viewport: VH })).toBe(DOCK_BOTTOM);
  });
  it('a tocar, fica logo por baixo se couber acima do menu', () => {
    const z = { top: 580, bottom: 696 };
    const b = dockBottom({ ...z, viewport: VH });
    expect(tocam(aba(DOCK_BOTTOM), z)).toBe(true);
    expect(tocam(aba(b), z)).toBe(false);
    expect(aba(b).top).toBeGreaterThanOrEqual(z.bottom);
    expect(b).toBeGreaterThanOrEqual(84);
  });
  it('sem espaço por baixo, fica por cima', () => {
    const z = { top: 620, bottom: 740 };
    const b = dockBottom({ ...z, viewport: VH });
    expect(tocam(aba(b), z)).toBe(false);
    expect(aba(b).bottom).toBeLessThanOrEqual(z.top);
  });
});
