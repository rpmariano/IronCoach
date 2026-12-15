import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { act } from '@testing-library/react';
import { setDesignV2 } from '../../utils/designV2';
import RegistrationShell from './registration/RegistrationShell';
import useRegistrationExit from './registration/useRegistrationExit';

/* O lote da 14.ª crítica. */

describe('o × fixo em todos os registos (P2)', () => {
  const Moldura = (props) => {
    const exit = useRegistrationExit({ isDirty: false, onClose: () => {}, draftKey: null });
    return <RegistrationShell title="Novo treino" exit={exit} primaryAction={<button type="button">Guardar</button>} {...props}><p>x</p></RegistrationShell>;
  };
  beforeEach(() => act(() => setDesignV2(true)));
  afterEach(() => act(() => setDesignV2(false)));
  it('o cabeçalho com o × fica fixo por omissão (ginásio, refeição, avaliação)', () => {
    render(<Moldura />);
    expect(screen.getByTestId('reg-head-sticky')).toHaveClass('reg-head-sticky');
  });
  it('quem não o quer diz que não (a Corrida no modo prova)', () => {
    render(<Moldura stickyHeader={false} />);
    expect(screen.queryByTestId('reg-head-sticky')).toBeNull();
  });
});
