import { numberFromText, numberTextProblem } from './numberText';

/* 16.ª crítica, P1: a unidade colada ao número conta em todos os campos, não só na carga. */
describe('o número com a unidade', () => {
  it('«12km», «72,5kg», «45 min», «150 bpm», «1200 m» leem-se', async () => {
    const { numberFromText } = await import('./numberText');
    expect(numberFromText('decimal', '12km')).toBe('12');
    expect(numberFromText('decimal', '72,5kg')).toBe('72.5');
    expect(numberFromText('metros', '45 min')).toBe('45');
    expect(numberFromText('metros', '150 bpm')).toBe('150');
    expect(numberFromText('metros', '1 200 m')).toBe('1200');
    expect(numberFromText('decimal', 'km')).toBeNull();
  });
});

/* Revisão do 16.º lote, B1: «12 kg» no campo dos km lia-se 12 km, e «800m» dava 800 km. */
describe('a unidade do campo', () => {
  it('só passa a do próprio campo; outra não se lê, e o erro di-lo', async () => {
    const { numberFromText, numberTextProblem, unitFromLabel } = await import('./numberText');
    expect(numberFromText('decimal', '12 km', 'km')).toBe('12');
    expect(numberFromText('decimal', '12 quilómetros', 'km')).toBe('12');
    expect(numberFromText('decimal', '12 kg', 'km')).toBeNull();
    expect(numberFromText('decimal', '800m', 'km')).toBeNull();
    expect(numberTextProblem('decimal', '800m', 'km')).toBe('800 m são 0,8 km: escreve 0,8.');
    expect(numberTextProblem('decimal', '12 kg', 'km')).toBe('Este campo é em km: escreve só o número, sem «kg».');
    expect(unitFromLabel('Desnível positivo (metros)')).toBe('m');
    expect(unitFromLabel('Peso da série 1 (kg), Supino')).toBe('kg');
    expect(unitFromLabel('Distância total (km, opcional)')).toBe('km');
  });
});

describe('17.ª crítica, P2: o exemplo do erro vem do próprio campo', () => {
  it('pela unidade do campo', () => {
    expect(numberTextProblem('metros', '3 x', 'dias')).toBe('Escreve só o número, por exemplo 4.');
    expect(numberTextProblem('decimal', 'abc', 'cm')).toBe('Escreve só o número, por exemplo 180.');
    expect(numberTextProblem('metros', 'abc', 'kcal')).toBe('Escreve só o número, por exemplo 1800.');
  });
  it('libras e milhas convertem-se com a conta à vista', () => {
    expect(numberTextProblem('decimal', '160 lb', 'kg')).toBe('160 lb são 72,575 kg: escreve 72,575.');
    expect(numberTextProblem('decimal', '10 mi', 'km')).toBe('10 mi são 16,093 km: escreve 16,093.');
  });
  it('«3 dias» no campo dos dias lê-se 3, e «35 anos» na idade 35', () => {
    expect(numberFromText('metros', '3 dias', 'dias')).toBe('3');
    expect(numberFromText('metros', '35 anos', 'anos')).toBe('35');
  });
});

describe('18.ª crítica (P2): «g/dia» nas metas', () => {
  it('a unidade é «g»: o exemplo é de gramas e «150 g/dia» lê-se', async () => {
    const { numberFromText, numberTextProblem, unitFromLabel } = await import('./numberText');
    expect(unitFromLabel('Proteína (g/dia)')).toBe('g');
    expect(numberTextProblem('metros', 'abc', 'g')).toBe('Escreve só o número, por exemplo 150.');
    expect(numberFromText('metros', '150 g/dia', 'g')).toBe('150');
  });
});
