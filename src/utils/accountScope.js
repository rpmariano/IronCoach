import { useAppStore } from '../store';
import { accountGuard } from './accountId';

/** Espera por `work` só enquanto a conta for a mesma: se mudou ou saiu, nunca acaba, e o que vinha a
 *  seguir (gravar no store, avisos, falhas, novos pedidos) não corre na conta de outra pessoa.
 *  Para ecrãs e folhas, que desmontam ao sair da conta. O estado de módulo (um Set de pedidos em
 *  curso, por exemplo) não se limpa no finally: aí usa-se accountGuard. */
export function sameAccount(work) {
  const still = accountGuard(() => useAppStore.getState?.());
  return new Promise((resolve, reject) => {
    Promise.resolve(work).then(
      (value) => { if (still()) resolve(value); },
      (err) => { if (still()) reject(err); },
    );
  });
}
