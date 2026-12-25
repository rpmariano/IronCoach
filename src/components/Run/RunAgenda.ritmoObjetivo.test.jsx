import { describe, it, expect, vi } from 'vitest';
vi.mock('../../lib/supabase', () => ({ supabase: { from: () => ({}) }, invokeEdgeFunctionWithTimeout: vi.fn() }));
import { raceFormErrors } from './RunAgenda';

/* Revisão de 667b7ee9 (bloqueava): no «Ritmo objetivo» de uma prova de 10 km, «0:46:35» gravava um tempo total de
   7:45:50 sem erro. É um tempo, e não um ritmo: dá erro, como antes de 667b7ee9. */
const draft = (target_pace) => ({ name: 'Corrida', date: '2027-06-01', location: 'Lisboa', distance_km: '10', target_pace, target_time: '' });
describe('«Ritmo objetivo» da prova', () => {
  it.each(['0:46:35', '0:28:30'])('«%s» dá erro no ritmo', (p) => {
    expect(raceFormErrors(draft(p), { isCupRound: false, v2: true }).pace).toBeTruthy();
  });
  it.each(['0:04:15', '4:15', '04-15'])('o contrário: «%s» lê-se, sem erro no ritmo', (p) => {
    expect(raceFormErrors(draft(p), { isCupRound: false, v2: true }).pace).toBeUndefined();
  });
});
