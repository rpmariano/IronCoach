import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import ExerciseLockerPicker from './ExerciseLockerPicker';

// 19.ª crítica, P3: tocar duas vezes juntava o exercício em duplicado, sem anúncio.
describe('ExerciseLockerPicker', () => {
  it('dois toques no mesmo exercício juntam-no uma vez, e diz-se que já está', () => {
    const onPick = vi.fn();
    render(<ExerciseLockerPicker rows={[{ id: 'x1', name: 'Supino', name_key: 'supino', category: 'peito' }]} onPick={onPick} onClose={() => {}} />);
    const b = screen.getByRole('button', { name: /Supino/ });
    fireEvent.click(b);
    fireEvent.click(b);
    expect(onPick).toHaveBeenCalledTimes(1);
    expect(b).toHaveTextContent('Juntado ao treino');
    expect(screen.getByRole('status')).toHaveTextContent('Supino: juntado ao treino.');
  });
});
