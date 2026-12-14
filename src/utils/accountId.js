/* De quem é a sessão agora, e se ainda é a mesma conta. Um pedido longo pode acabar depois de o atleta
   sair e outra conta entrar neste telemóvel: o resultado é de quem o pediu e não se escreve na seguinte
   (revisão de 5502beaf). Sem imports, para o store o poder usar. */

export const accountIdOf = (state) => state?.session?.user?.id || state?.profile?.id || null;

/** Guarda a conta de agora. A função devolvida diz se ainda é a mesma (sem conta à partida, não há o que comparar). */
export function accountGuard(getState) {
  const id = accountIdOf(getState());
  return () => !id || accountIdOf(getState()) === id;
}
