import { describe, it, expect, vi } from 'vitest';
import { showUndoToast } from './undoToast';

describe('showUndoToast', () => {
  it('se anular falhar, o aviso do erro traz o «Anular» outra vez, até dar', async () => {
    const showToast = vi.fn();
    const undo = vi.fn().mockResolvedValueOnce(false).mockRejectedValueOnce(new Error('rede')).mockResolvedValue(true);
    showUndoToast(showToast, 'Feito.', undo, { haptic: 'success' });
    for (let i = 0; i < 2; i += 1) {
      await showToast.mock.calls.at(-1)[1].action.onClick();
      expect(showToast).toHaveBeenLastCalledWith('Não consegui anular. Tenta outra vez.', { type: 'error', action: expect.objectContaining({ label: 'Anular' }) });
    }
    await showToast.mock.calls.at(-1)[1].action.onClick();
    expect(showToast).toHaveBeenLastCalledWith('Anulado.');
    expect(undo).toHaveBeenCalledTimes(3);
  });
});
