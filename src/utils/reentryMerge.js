/* A junção campo a campo da reentrada do arranque (3.ª revisão da 19.ª, grave 2).

   O rascunho guarda, para cada campo, o valor semeado (o que estava na conta quando se abriu) e o que
   o atleta deixou escrito. Só conta como mudado o campo em que os dois diferem. Ao reabrir parte-se dos
   valores de agora, e só os campos que ele mudou se aplicam por cima. Se um desses mudou também fora,
   entretanto, ganha o de agora (e ele vê-o no campo). Ao terminar só vão no pedido os campos mudados.

   semeado | rascunho | agora   →  valor     | mudou
   --------+----------+---------+------------+------
   A       | A        | A       |  A         | não
   A       | A        | B       |  B (agora) | não     (mudou fora: ganha o de agora)
   A       | B        | A       |  B         | sim     (só ele mudou)
   A       | B        | C       |  C (agora) | não     (mudou dos dois lados: ganha o de agora)
   A       | B        | B       |  B (agora) | não     (os dois chegaram ao mesmo)
*/

const norm = (v) => JSON.stringify(v === undefined ? null : v);

/** Os dois valores são o mesmo (os arrays e os objetos pelo conteúdo; undefined conta como null). */
export const mesmoValor = (a, b) => norm(a) === norm(b);

/** (semeado, rascunho, agora) → { valor, mudou }. Pura. */
export function juntarCampo(semeado, rascunho, agora) {
  if (mesmoValor(rascunho, semeado) || !mesmoValor(agora, semeado)) return { valor: agora, mudou: false };
  return { valor: rascunho, mudou: true };
}
