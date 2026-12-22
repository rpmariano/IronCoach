import { describe, it, expect } from 'vitest';
import { splitShortLabel } from './RaceHubV2';

const DECIDE = 'Ponto de decisão: se te sentes bem, acelera a partir daqui; se não, mantém o ritmo.';

// O ponto de decisão vê-se na linha sem toque (motor de ritmos, dev-back 5ca6e3a3 e 45afe760).
describe('splitShortLabel: «Decide aqui» na linha', () => {
  it('subida ou descida do GPX com a decisão junta: o nome e «Decide aqui»', () => {
    expect(splitShortLabel({ label: 'subida', route: 'GPX: sobe 28 m', instruction: DECIDE })).toBe('GPX: sobe 28 m · Decide aqui');
    expect(splitShortLabel({ label: 'descida', route: 'GPX: desce 28 m', instruction: DECIDE })).toBe('GPX: desce 28 m · Decide aqui');
    expect(splitShortLabel({ label: 'subida', route: null, instruction: DECIDE })).toBe('Subida · Decide aqui');
  });
  it('troço do site com nome no km da decisão: o nome e «Decide aqui»', () => {
    expect(splitShortLabel({ label: 'decidir', route: 'Marginal', instruction: DECIDE })).toBe('Marginal · Decide aqui');
  });
  it('sem nome nem relevo fica só «Decide aqui»; sem decisão, como antes', () => {
    expect(splitShortLabel({ label: 'decidir', route: null, instruction: DECIDE })).toBe('Decide aqui');
    expect(splitShortLabel({ label: 'subida', route: 'GPX: sobe 28 m', instruction: 'Sobe a esforço igual.' })).toBe('GPX: sobe 28 m');
  });
});
