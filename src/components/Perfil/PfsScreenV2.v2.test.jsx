import React, { useState } from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import PfsScreenV2 from './PfsScreenV2';

/* O foco do ecrã inteiro do Perfil: ao abrir entra no ecrã (o voltar); ao fechar volta a quem o
   tinha antes. */
function Abridor({ filho }) {
  const [aberto, setAberto] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setAberto(true)}>Abrir tabelas</button>
      {aberto && (
        <PfsScreenV2 title="Tabelas" backLabel="Voltar ao Perfil" onBack={() => setAberto(false)} testId="pfs">
          {filho}
        </PfsScreenV2>
      )}
    </>
  );
}

describe('PfsScreenV2 · o foco', () => {
  it('ao abrir, o foco vai para o voltar do ecrã', () => {
    render(<Abridor />);
    const abrir = screen.getByRole('button', { name: 'Abrir tabelas' });
    abrir.focus();
    fireEvent.click(abrir);
    expect(screen.getByRole('button', { name: 'Voltar ao Perfil' })).toHaveFocus();
    expect(screen.getByTestId('pfs')).toContainElement(document.activeElement);
  });

  it('ao fechar, o foco volta a quem o tinha antes', () => {
    render(<Abridor />);
    const abrir = screen.getByRole('button', { name: 'Abrir tabelas' });
    abrir.focus();
    fireEvent.click(abrir);
    fireEvent.click(screen.getByRole('button', { name: 'Voltar ao Perfil' }));
    expect(screen.queryByTestId('pfs')).toBeNull();
    expect(abrir).toHaveFocus();
  });

  it('um campo de dentro com autoFocus fica com o foco, e ao fechar volta a quem abriu', () => {
    render(<Abridor filho={<input aria-label="Procurar" autoFocus />} />);
    const abrir = screen.getByRole('button', { name: 'Abrir tabelas' });
    abrir.focus();
    fireEvent.click(abrir);
    expect(screen.getByRole('textbox', { name: 'Procurar' })).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: 'Voltar ao Perfil' }));
    expect(abrir).toHaveFocus();
  });
});
