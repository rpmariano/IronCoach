import React, { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { tabPanelProps, tabIdOf, useReturnFocusToTab } from './tabPanels';

/* Revisão de 489e743d: ao mudar de página com o foco na que fica inert, o foco volta ao separador
   ativo em vez de cair no body. */
function Separadores() {
  const [ativa, setAtiva] = useState('a');
  useReturnFocusToTab('t', ativa);
  return (
    <div>
      {['a', 'b'].map((k) => (
        <button key={k} id={tabIdOf('t', k)} role="tab" aria-selected={ativa === k} type="button" onClick={() => setAtiva(k)}>{k}</button>
      ))}
      <div {...tabPanelProps('t', 'a', ativa === 'a')}><input aria-label="campo a" /></div>
      <div {...tabPanelProps('t', 'b', ativa === 'b')}><input aria-label="campo b" /></div>
      <button type="button" onClick={() => setAtiva('b')}>fora</button>
    </div>
  );
}

describe('useReturnFocusToTab', () => {
  it('com o foco na página que sai, passa ao separador ativo', () => {
    render(<Separadores />);
    const campo = screen.getByLabelText('campo a');
    campo.focus();
    // Como um deslize: a página muda sem o foco sair do campo.
    fireEvent.click(screen.getByText('fora'));
    expect(document.activeElement).toBe(document.getElementById('t-b'));
  });

  it('com o foco fora da página que sai, não mexe nele', () => {
    render(<Separadores />);
    const fora = screen.getByText('fora');
    fora.focus();
    fireEvent.click(fora);
    expect(document.activeElement).toBe(fora);
  });
});
