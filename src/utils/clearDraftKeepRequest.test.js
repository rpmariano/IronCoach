import { it, expect, beforeEach } from 'vitest';
import { clearPersistedFormDraft } from './formDraftPersistence';

/* O contrário do keepRequest (revisão de 2629a2da): descartar o rascunho (✕, gravado) leva o pedido junto. */
beforeEach(() => localStorage.clear());
it('sem keepRequest, o pedido sai com o rascunho', () => {
  localStorage.setItem('k', '{}'); localStorage.setItem('k:pedido', '{"id":"r"}');
  clearPersistedFormDraft('k');
  expect(localStorage.getItem('k')).toBeNull();
  expect(localStorage.getItem('k:pedido')).toBeNull();
});
it('com keepRequest, o pedido fica', () => {
  localStorage.setItem('k', '{}'); localStorage.setItem('k:pedido', '{"id":"r"}');
  clearPersistedFormDraft('k', { keepRequest: true });
  expect(localStorage.getItem('k')).toBeNull();
  expect(localStorage.getItem('k:pedido')).toBe('{"id":"r"}');
});
