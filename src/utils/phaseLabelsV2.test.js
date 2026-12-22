import { describe, it, expect } from 'vitest';
import { phaseLabelV2, phaseTextV2 } from './phaseLabelsV2';
import { divergenceTextV2 } from './planDivergence';

/* 4.ª crítica do Design v2 (P2): os nomes das fases e o texto do conflito, só na apresentação do v2. */
describe('Os nomes das fases no v2', () => {
  it('«Afinação» e «Prova e recuperação»; as outras ficam', () => {
    expect(phaseLabelV2('Polimento (Taper)')).toBe('Afinação');
    expect(phaseLabelV2('Prova & Recuperação')).toBe('Prova e recuperação');
    expect(phaseLabelV2('Base Aeróbica')).toBe('Base aeróbica');
  });

  it('dentro de uma frase, com o artigo certo', () => {
    expect(phaseTextV2('Estás no Polimento (Taper), semana 9 de 10.')).toBe('Estás na afinação, semana 9 de 10.');
    expect(phaseTextV2('Estás na Prova & Recuperação.')).toBe('Estás na prova e recuperação.');
    expect(phaseTextV2('Fase: Polimento (Taper)')).toBe('Fase: Afinação');
    expect(phaseTextV2(null)).toBeNull();
  });

  // 3.ª revisão, médio 3: o motor dá o nome da fase com maiúscula só no início.
  it('a frase real do motor («no Polimento (taper)»)', async () => {
    const { sentenceCase } = await import('./phaseLabelsV2');
    const doMotor = `Estás no ${sentenceCase('Polimento (Taper)')}, semana 9 de 10.`;
    expect(doMotor).toBe('Estás no Polimento (taper), semana 9 de 10.');
    expect(phaseTextV2(doMotor)).toBe('Estás na afinação, semana 9 de 10.');
    expect(phaseTextV2(`Estás na ${sentenceCase('Prova & Recuperação')}.`)).toBe('Estás na prova e recuperação.');
  });
});

describe('O conflito do plano no v2: o nome da prova uma vez só', () => {
  it('os motivos da mesma prova numa frase; os outros ficam como eram', () => {
    const reasons = [
      { key: 'prova_sem_item', text: 'Corrida do Tejo (2 dez) não está no plano.', race: 'Corrida do Tejo (2 dez)', rest: 'não está no plano' },
      { key: 'treino_no_dia_da_prova', text: 'x', race: 'Corrida do Tejo (2 dez)', rest: 'no dia da prova o plano ainda tem uma rodagem longa de 18 km' },
      { key: 'sessoes_falhadas', text: 'Falhaste dois treinos esta semana.' },
    ];
    const t = divergenceTextV2(reasons);
    expect(t).toBe('Corrida do Tejo (2 dez): não está no plano; no dia da prova o plano ainda tem uma rodagem longa de 18 km. Falhaste dois treinos esta semana.');
    expect(t.match(/Corrida do Tejo/g)).toHaveLength(1);
  });
});
