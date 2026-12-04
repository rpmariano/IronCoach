/* #125: o que se vê do registo de ginásio (o exercício aberto e o scroll), guardado à parte do
   rascunho em `${chave do rascunho}:aberto` e `:scroll`. Sai quando o registo fecha. */

/** As duas chaves de um rascunho. */
export function clearGymViewState(draftKey) {
  try {
    localStorage.removeItem(`${draftKey}:aberto`);
    localStorage.removeItem(`${draftKey}:scroll`);
  } catch { /* sem storage */ }
}

const VIEW_RE = /treino-rascunho:.*:(aberto|scroll)$/;

/** Todas as de qualquer registo de ginásio (o voltar do telemóvel não sabe qual estava aberto). */
export function clearAllGymViewState() {
  try {
    const keys = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (k && VIEW_RE.test(k)) keys.push(k);
    }
    keys.forEach((k) => localStorage.removeItem(k));
  } catch { /* sem storage */ }
}
