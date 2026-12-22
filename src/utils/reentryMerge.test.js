import { describe, it, expect } from 'vitest';
import { juntarCampo, mesmoValor } from './reentryMerge';

// 3.ª revisão da 19.ª, grave 2: a junção da reentrada, em tabela.
describe('juntarCampo', () => {
  it.each([
    // semeado, rascunho, agora, valor, mudou
    ['80', '80', '80', '80', false],
    ['80', '80', '72', '72', false], // o peso mudou no Perfil: não se repõe o antigo
    ['80', '75', '80', '75', true], // só ele mudou
    ['80', '75', '72', '72', false], // mudou dos dois lados: ganha o de agora
    ['80', '75', '75', '75', false], // os dois chegaram ao mesmo: nada a enviar
    ['', '', 'Alergia a amendoim', 'Alergia a amendoim', false], // a nota escrita no Perfil fica
    [[], [], ['sem_gluten'], ['sem_gluten'], false],
    [[], ['vegetariano'], [], ['vegetariano'], true],
    [true, true, false, false, false], // notificações desligadas fora
    [true, false, true, false, true],
    [['Lisboa', 38.7, -9.1, 60], ['Porto', 41.1, -8.6, 80], ['Lisboa', 38.7, -9.1, 60], ['Porto', 41.1, -8.6, 80], true],
    [null, undefined, null, null, false], // undefined conta como null
  ])('semeado %j, rascunho %j, agora %j → %j (mudou: %s)', (s, r, a, valor, mudou) => {
    expect(juntarCampo(s, r, a)).toEqual({ valor, mudou });
  });

  it('compara arrays pelo conteúdo', () => {
    expect(mesmoValor(['a'], ['a'])).toBe(true);
    expect(mesmoValor(['a'], ['b'])).toBe(false);
  });
});
