import React, { useState } from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { focusAfterRemove } from './usefulFocus';
import PhotoReadSection from '../components/shared/registration/PhotoReadSection';

/* 19.ª crítica, consistência: ao remover, o foco vai ao vizinho (o que subiu, ou o anterior), e sem itens
   ao botão de juntar. O mesmo helper em séries, parciais, prints, zonas e exercícios. */
afterEach(() => vi.useRealTimers());

function Lista() {
  const [itens, setItens] = useState(['a', 'b', 'c']);
  return (
    <div role="group" aria-label="lista">
      <button type="button">Juntar</button>
      {itens.map((x, i) => (
        <button key={x} type="button" aria-label={`Remover item ${i + 1}`} onClick={(e) => {
          const g = e.currentTarget.closest('[role="group"]');
          setItens(itens.filter((_, j) => j !== i));
          focusAfterRemove({ scope: g, prefix: 'Remover item ', index: i, fallback: () => g.querySelector('button') });
        }}>x</button>
      ))}
    </div>
  );
}

describe('focusAfterRemove', () => {
  it('o do meio leva ao que subiu; o último ao anterior; sem itens, ao «Juntar»', () => {
    vi.useFakeTimers();
    render(<Lista />);
    fireEvent.click(screen.getByRole('button', { name: 'Remover item 2' }));
    act(() => vi.runAllTimers());
    expect(screen.getByRole('button', { name: 'Remover item 2' })).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: 'Remover item 2' }));
    act(() => vi.runAllTimers());
    expect(screen.getByRole('button', { name: 'Remover item 1' })).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: 'Remover item 1' }));
    act(() => vi.runAllTimers());
    expect(screen.getByRole('button', { name: 'Juntar' })).toHaveFocus();
  });

  it('os prints partilhados: remover leva ao print vizinho', () => {
    vi.useFakeTimers();
    function Prints() {
      const [fotos, setFotos] = useState([{ dataUrl: 'data:a' }, { dataUrl: 'data:b' }]);
      return <PhotoReadSection photos={fotos} maxPhotos={5} onSelect={() => {}} onRemove={(i) => setFotos(fotos.filter((_, j) => j !== i))} />;
    }
    render(<Prints />);
    fireEvent.click(screen.getByRole('button', { name: 'Remover print 2' }));
    act(() => vi.runAllTimers());
    expect(screen.getByRole('button', { name: 'Remover print 1' })).toHaveFocus();
  });
});
