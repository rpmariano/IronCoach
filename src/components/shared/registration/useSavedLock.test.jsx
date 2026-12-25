import React, { useEffect } from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import RegistrationShell from './RegistrationShell';
import useRegistrationExit from './useRegistrationExit';
import useSavedLock from './useSavedLock';

/* Revisão do bloco A: «Guardar e sair» gravava a dobrar. A trava comum: gravado, nada volta a enviar, nem o
   guardar da barra nem o «Tentar de novo». */
describe('useSavedLock no RegistrationShell', () => {
  const Moldura = ({ gravado = false, onSave, onRetry }) => {
    const exit = useRegistrationExit({ isDirty: false, onClose: () => {}, draftKey: null });
    const lock = useSavedLock();
    useEffect(() => { if (gravado) lock.lock(); }, [gravado, lock]);
    return (
      <RegistrationShell title="Novo treino" exit={exit} savedLock={lock}
        error={onRetry ? { message: 'A ligação falhou.', onRetry } : null}
        primaryAction={<button type="button" onClick={onSave}>Guardar</button>}>
        <p>x</p>
        <button type="button" onClick={() => lock.guard(onSave)()}>Guardar fora da barra</button>
      </RegistrationShell>
    );
  };

  it('gravado: o guardar da barra, o «Tentar de novo» e um guardar embrulhado não enviam', () => {
    const onSave = vi.fn();
    const onRetry = vi.fn();
    render(<Moldura gravado onSave={onSave} onRetry={onRetry} />);
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar fora da barra' }));
    expect(onRetry).not.toHaveBeenCalled();
    expect(onSave).not.toHaveBeenCalled();
  });

  it('o caminho contrário: por gravar, enviam; unlock volta a deixar', () => {
    const onSave = vi.fn();
    render(<Moldura onSave={onSave} />);
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar fora da barra' }));
    expect(onSave).toHaveBeenCalledTimes(2);
  });

  it('unlock («Juntar mais dados» na corrida) volta a deixar guardar', () => {
    let api;
    const Espia = () => { api = useSavedLock(); return null; };
    render(<Espia />);
    const fn = vi.fn();
    act(() => api.lock());
    api.guard(fn)();
    act(() => api.unlock());
    api.guard(fn)();
    expect(fn).toHaveBeenCalledTimes(1);
  });
});

/* Acertos do «Guardar e sair», 1: uma tarefa de guardar que rebenta depois de trancar abre a trava. */
describe('useSavedLock.releaseOnFail', () => {
  let api;
  const Espia = () => { api = useSavedLock(); return null; };
  it('a tarefa rebenta depois de trancar: a trava abre e o erro segue', async () => {
    render(<Espia />);
    const tarefa = api.releaseOnFail(async () => { api.lock(); throw new Error('x'); });
    await act(async () => { await expect(tarefa()).rejects.toThrow('x'); });
    expect(api.isLocked()).toBe(false);
  });
  it('o caminho contrário: a tarefa corre bem e a trava fica', async () => {
    render(<Espia />);
    const tarefa = api.releaseOnFail(async () => { api.lock(); return 1; });
    await act(async () => { await expect(tarefa()).resolves.toBe(1); });
    expect(api.isLocked()).toBe(true);
  });
});
