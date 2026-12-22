
import { describe, it, expect, vi } from 'vitest';
import { checkinDraftKey } from './CheckinCard';
import { purgeUnscopedDrafts } from '../../utils/draftScope';
import { draftMediaStore } from '../../utils/draftMediaPersistence';
it('H: o rascunho do check-in sobrevive ao arranque e não leva as fotos dos outros', () => {
  const clearAll = vi.spyOn(draftMediaStore, 'clearAll').mockResolvedValue(undefined);
  const k = checkinDraftKey('00000000-0000-4000-8000-000000000001', '2026-12-22');
  localStorage.setItem(k, '{"sleep":3}');
  localStorage.setItem('ironcoach:u:u1:refeicao-rascunho:nova', '{}');
  purgeUnscopedDrafts();
  expect({ ficou: localStorage.getItem(k) !== null, fotosApagadas: clearAll.mock.calls.length }).toEqual({ ficou: true, fotosApagadas: 0 });
});
