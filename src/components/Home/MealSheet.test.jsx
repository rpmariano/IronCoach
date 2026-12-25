import React from 'react';
import { render, screen, within } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import MealSheet from './MealSheet';

/* O texto livre de um dia junta-se às refeições (dev-back 9b18dc39): a persiana mostra-o por baixo delas, com o
   rótulo que o texto livre já tem quando vem sozinho («Sugestão»). */
describe('MealSheet: o texto livre do dia', () => {
  const dia = (meal_suggestion, { comNote = true } = {}) => ({
  // O conselho também em meal_macros.note: na junção fica o homeModels.js da dev-back, que o lê daí.
    dateISO: '2026-12-26',
    items: [{ kind: 'corrida', meal_suggestion, meal_macros: { kcal: 2100, ...(comNote ? { note: meal_suggestion } : {}), items: [{ tipo: 'pequeno-almoco', texto: 'Papas de aveia' }, { tipo: 'almoco', texto: 'Arroz com frango' }] } }],
  });

  it('com refeições, o texto livre vem por baixo delas, em «Sugestão»', () => {
    render(<MealSheet day={dia('Reforça hidratos ao longo do dia')} onClose={vi.fn()} />);
    const livre = screen.getByTestId('meal-sheet-livre');
    expect(livre).toHaveTextContent('Sugestão');
    expect(livre).toHaveTextContent('Reforça hidratos ao longo do dia');
    const almoco = within(screen.getByTestId('meal-sheet')).getByText('Arroz com frango');
    expect(almoco.compareDocumentPosition(livre) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('o caminho contrário: um texto que só repete as refeições não aparece outra vez', () => {
    // Sem note (revisão do coordenador): com o homeModels da dev-back, o note repetido aparecia na junção.
    render(<MealSheet day={dia('Pequeno-almoço: Papas de aveia. Almoço: Arroz com frango', { comNote: false })} onClose={vi.fn()} />);
    expect(screen.queryByTestId('meal-sheet-livre')).toBeNull();
    expect(screen.getByTestId('meal-sheet')).toHaveTextContent('Arroz com frango');
  });
});
