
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
