import { describe, it, expect } from 'vitest';
import { reanalisou } from './savedAnalysis';

/* Revisão da análise ao guardar, 5: com a Carol a falhar, o servidor devolve a análise de antes; o mesmo texto não é
   uma reanálise. Nos quatro registos (o campo de cada um). */
describe('reanalisou', () => {
  it.each([
    ['run', 'coach_notes'], ['gym', 'coach_notes'], ['meal', 'coach_notes'], ['body', 'ai_summary'],
  ])('%s: o mesmo texto não é reanálise; um texto novo é', (type, campo) => {
    expect(reanalisou(type, { [campo]: 'A antiga.' }, { [campo]: 'A antiga.' })).toBe(false);
    expect(reanalisou(type, { [campo]: 'A antiga.' }, { [campo]: ' A antiga. ' })).toBe(false);
    expect(reanalisou(type, { [campo]: 'A antiga.' }, { [campo]: 'A nova.' })).toBe(true);
    expect(reanalisou(type, null, { [campo]: 'A nova.' })).toBe(true);
  });

  /* Revisão da análise ao guardar, 4: com a Carol a falhar o servidor grava null; sem texto novo não é reanálise. */
  it.each([
    ['run', 'coach_notes'], ['gym', 'coach_notes'], ['meal', 'coach_notes'], ['body', 'ai_summary'],
  ])('%s: o texto novo vazio ou null não é reanálise', (type, campo) => {
    expect(reanalisou(type, { [campo]: 'A antiga.' }, { [campo]: null })).toBe(false);
    expect(reanalisou(type, { [campo]: 'A antiga.' }, { [campo]: '  ' })).toBe(false);
    expect(reanalisou(type, { [campo]: 'A antiga.' }, {})).toBe(false);
  });
});
