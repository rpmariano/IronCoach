import React, { useState } from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import ComoSeFaz, { musclesText, videosUrl } from './ComoSeFaz';

/* «Como se faz» (pedido do Rui, 2026-12-23). O catálogo (src/data/exerciseGuide.js) é do Backend e ainda
   não chegou: aqui, um exemplo pelo mesmo contrato. */
const PMR = { nome: 'Peso morto romeno', musculos: ['coxas', 'gluteos'], lado: 'costas',
  passos: ['De pé, pés à largura das ancas.', 'Leva as ancas para trás.', 'Desce os pesos junto às pernas.', 'Sobe a empurrar as ancas.'],
  erro: 'arredondar as costas para descer mais.' };
const findGuide = (n) => (n === 'Peso morto romeno' ? PMR : null);

function Registo({ inicial = { goal: 'Descida em 3 s', goalMet: null } }) {
  const [ex, setEx] = useState(inicial);
  return (
    <>
      <button type="button">antes</button>
      <ComoSeFaz name="Peso morto romeno" target="3 × 10" goal={ex.goal} goalMet={ex.goalMet} editable findGuide={findGuide}
        onGoal={(goal) => setEx((e) => ({ ...e, goal }))} onGoalMet={(goalMet) => setEx((e) => ({ ...e, goalMet }))} />
      <output data-testid="estado">{JSON.stringify(ex)}</output>
    </>
  );
}
const abrir = () => fireEvent.click(screen.getByRole('button', { name: 'Como se faz: Peso morto romeno' }));
const fechada = () => waitFor(() => expect(screen.queryByTestId('howto-sheet')).toBeNull());

describe('Como se faz', () => {
  it('a persiana: objetivo, músculos, passos, erro e vídeos; a imagem só ao abrir', () => {
    render(<Registo />);
    expect(document.querySelector('img')).toBeNull();
    abrir();
    const f = screen.getByTestId('howto-sheet');
    expect(f).toHaveTextContent('Peso morto romeno');
    expect(f).toHaveTextContent('3 × 10');
    expect(f).toHaveTextContent('Descida em 3 s');
    expect(f).toHaveTextContent('Trabalha: Coxas e glúteos');
    expect(within(f).getAllByRole('listitem')).toHaveLength(4);
    expect(f).toHaveTextContent('Erro mais comum: arredondar as costas para descer mais.');
    expect(within(f).getByRole('img', { name: 'A Carol com coxas e glúteos em destaque' })).toHaveClass('is-costas');
    expect([...f.querySelectorAll('img')].map((i) => i.getAttribute('src'))).toEqual(['/carol-anatomia/anatomia_base.webp', '/carol-anatomia/anatomia_coxas.webp', '/carol-anatomia/anatomia_gluteos.webp']);
    expect(within(f).getByTestId('howto-videos')).toHaveAttribute('target', '_blank');
  });

  it('«Alterar» e «Cumpriste?» escrevem no exercício; fechar (✕ ou Escape) não perde nada e o foco volta ao «?»', async () => {
    render(<Registo />);
    abrir();
    fireEvent.click(screen.getByRole('button', { name: 'Sim' }));
    fireEvent.click(screen.getByRole('button', { name: 'Alterar' }));
    fireEvent.change(screen.getByLabelText('Objetivo, Peso morto romeno'), { target: { value: 'Descida em 4 s' } });
    expect(JSON.parse(screen.getByTestId('estado').textContent)).toEqual({ goal: 'Descida em 4 s', goalMet: true });
    fireEvent.keyDown(window, { key: 'Escape' });
    await fechada();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Como se faz: Peso morto romeno' }));
    abrir();
    expect(screen.getByTestId('howto-sheet')).toHaveTextContent('Descida em 4 s');
    fireEvent.click(within(screen.getByTestId('howto-sheet')).getByRole('button', { name: 'Fechar' }));
    await fechada();
    expect(JSON.parse(screen.getByTestId('estado').textContent)).toEqual({ goal: 'Descida em 4 s', goalMet: true });
  });

  it('o objetivo que se mede pelos números não pergunta «Cumpriste?»', () => {
    render(<Registo inicial={{ goal: 'chegar às 12 reps', goalMet: null }} />);
    abrir();
    expect(screen.queryByText('Cumpriste o objetivo?')).toBeNull();
  });

  it('fora do catálogo: sem explicação inventada, com os vídeos', () => {
    render(<ComoSeFaz name="Elástico da Joana" goal="Sem pressa na volta" findGuide={findGuide} />);
    fireEvent.click(screen.getByRole('button', { name: 'Como se faz: Elástico da Joana' }));
    const f = screen.getByTestId('howto-sheet');
    expect(f).toHaveTextContent('Ainda não tenho a explicação deste exercício. Vê nos vídeos como se faz.');
    expect(f).toHaveTextContent('Sem pressa na volta');
    expect(f.querySelector('img')).toBeNull();
    expect(within(f).queryByRole('listitem')).toBeNull();
  });

  it('as peças: os nomes dos músculos e a pesquisa só com o nome', () => {
    expect(musclesText(['core'])).toBe('Core');
    expect(musclesText(['peito', 'ombros', 'triceps'])).toBe('Peito, ombros e tríceps');
    expect(videosUrl('Leg Press 45°')).toBe('https://www.youtube.com/results?search_query=como%20fazer%20leg%20press%2045%C2%B0');
  });
});
