import React from 'react';
import { render } from '@testing-library/react';
import { describe, it, expect, afterEach } from 'vitest';
import { nextTuck, useFloatsTucked, TUCK_ATTR } from './useFloatsTucked';

/* O 🐞 e a aba da Carol recolhem-se ao deslizar para baixo e voltam ao deslizar para cima (5.ª
   crítica, P2: tapavam o conteúdo). */

describe('nextTuck', () => {
  const s0 = { tucked: false, anchor: 0 };

  it('para baixo, mais de 8 px depois do topo: recolhe; um tremor não conta', () => {
    expect(nextTuck(s0, 30).tucked).toBe(true);
    expect(nextTuck({ tucked: false, anchor: 100 }, 105).tucked).toBe(false);
  });

  it('para cima, mais de 8 px a contar do ponto mais baixo: volta', () => {
    let s = nextTuck(s0, 300);
    s = nextTuck(s, 600); // continua a descer: o ponto de viragem acompanha
    expect(s).toEqual({ tucked: true, anchor: 600 });
    expect(nextTuck(s, 595).tucked).toBe(true);
    expect(nextTuck(s, 590).tucked).toBe(false);
  });

  it('no topo, sempre à vista', () => {
    expect(nextTuck({ tucked: true, anchor: 400 }, 10)).toEqual({ tucked: false, anchor: 10 });
  });
});

describe('useFloatsTucked', () => {
  function Sonda({ on }) {
    useFloatsTucked(on, { current: null });
    return null;
  }
  const rolar = (y) => {
    window.scrollY = y;
    document.dispatchEvent(new Event('scroll'));
  };
  afterEach(() => { window.scrollY = 0; document.documentElement.removeAttribute(TUCK_ATTR); });

  it('põe e tira o atributo no <html> com o scroll, e tira-o ao desmontar', () => {
    const { unmount } = render(<Sonda on />);
    const html = document.documentElement;
    rolar(200);
    expect(html.hasAttribute(TUCK_ATTR)).toBe(true);
    rolar(150);
    expect(html.hasAttribute(TUCK_ATTR)).toBe(false);
    rolar(400);
    expect(html.hasAttribute(TUCK_ATTR)).toBe(true);
    unmount();
    expect(html.hasAttribute(TUCK_ATTR)).toBe(false);
  });

  it('desligado (v1): nada muda', () => {
    render(<Sonda on={false} />);
    rolar(500);
    expect(document.documentElement.hasAttribute(TUCK_ATTR)).toBe(false);
  });
});
