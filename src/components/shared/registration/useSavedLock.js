import { useCallback, useMemo, useRef, useState } from 'react';

/* A trava de depois de gravado, comum aos quatro registos (revisão do bloco A: «Guardar e sair» gravava a
   dobrar). Gravado o registo, nenhum guardar volta a enviar: nem o do aviso de saída, nem o da barra, nem o
   «Tentar de novo». Fecha-se no instante em que o registo fica gravado, antes da confirmação aparecer (no
   ginásio a consulta do #121 pode demorar 2,5 s). O RegistrationShell lê `saved` (fecha o aviso e trava os
   botões); cada registo chama `lock()` ao gravar e passa `guard` à frente dos seus guardar. `unlock()` só para
   quem continua a atualizar o mesmo registo («Juntar mais dados» na corrida). */
export default function useSavedLock() {
  const ref = useRef(false);
  const [saved, setSaved] = useState(false);
  const lock = useCallback(() => { ref.current = true; setSaved(true); }, []);
  const unlock = useCallback(() => { ref.current = false; setSaved(false); }, []);
  /** Embrulha um guardar: depois de gravado, não faz nada. */
  const guard = useCallback((fn) => (...args) => (ref.current ? undefined : fn(...args)), []);
  /** Embrulha uma tarefa de guardar: se rebentar, a trava abre (revisão do bloco B, acertos do «Guardar e sair»).
   *  Uma exceção depois de a trava fechar prendia-o: «Tentar de novo» não fazia nada, e o ✕ e os separadores
   *  não abriam o aviso. Cada registo garante que a nova tentativa não grava outro (o mesmo pedido, ou o id). */
  const releaseOnFail = useCallback((fn) => async (...args) => {
    try { return await fn(...args); } catch (err) { unlock(); throw err; }
  }, [unlock]);
  return useMemo(() => ({ saved, lock, unlock, guard, releaseOnFail, isLocked: () => ref.current }), [saved, lock, unlock, guard, releaseOnFail]);
}
