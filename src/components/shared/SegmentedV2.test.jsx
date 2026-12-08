import React, { useState } from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import SegmentedV2 from './SegmentedV2';

const ITEMS = [{ key: 'a', label: 'Um' }, { key: 'b', label: 'Dois' }, { key: 'c', label: 'Três' }];

function Tabs({ recusa = false }) {
  const [i, setI] = useState(0);
  return (
    <SegmentedV2
      items={ITEMS}
      activeIndex={i}
      label="Secções"
      tabs={{ idPrefix: 't', panelId: 'p' }}
      onChange={(n) => { if (recusa) return false; setI(n); return undefined; }}
    />
  );
}

/* Lote 7 (nota do revisor): as setas só levam o foco quando a mudança é aceite. */
describe('SegmentedV2 em modo separadores: o foco segue a escolha', () => {
  it('aceite: a seta move o foco e a escolha', () => {
    render(<Tabs />);
    const um = screen.getByRole('tab', { name: 'Um' });
    um.focus();
    fireEvent.keyDown(um, { key: 'ArrowRight' });
    const dois = screen.getByRole('tab', { name: 'Dois' });
    expect(dois).toHaveAttribute('aria-selected', 'true');
    expect(document.activeElement).toBe(dois);
  });

  it('recusada pelo pai (onChange devolve false): o foco fica no separador escolhido', () => {
    render(<Tabs recusa />);
    const um = screen.getByRole('tab', { name: 'Um' });
    um.focus();
    fireEvent.keyDown(um, { key: 'ArrowRight' });
    fireEvent.keyDown(um, { key: 'End' });
    expect(um).toHaveAttribute('aria-selected', 'true');
    expect(document.activeElement).toBe(um);
  });
});
