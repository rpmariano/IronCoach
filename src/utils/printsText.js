/* O bloco dos prints diz o mesmo em todos os registos (18.ª crítica, P2): «n/6 prints», «Juntar outro
   print», «Ler e preencher». Na refeição são fotos do prato, e diz-se «fotos», com o mesmo formato. */
const fem = (noun) => noun === 'fotos';
/** «2/6 prints». */
export const printsCount = (n, max, noun = 'prints') => `${n}/${max} ${noun}`;
/** O que ficou de fora quando se escolhem mais do que cabem. */
export const printsLeftOut = (n, max, noun = 'prints') =>
  `Só cabem ${max} ${noun}: ${n === 1 ? (fem(noun) ? 'uma ficou' : 'um ficou') : `${n} ficaram`} de fora.`;
/** Já não cabe nenhum. */
export const printsFull = (max, noun = 'prints') =>
  `Já tens ${max} ${noun}, o máximo. Tira ${fem(noun) ? 'uma para juntar outra' : 'um para juntar outro'}.`;
