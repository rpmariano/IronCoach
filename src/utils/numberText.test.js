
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
