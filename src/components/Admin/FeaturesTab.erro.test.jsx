import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useAppStore } from '../../store';
import { FEATURES } from '../../store/featureFlagsSlice';
import { NETWORK_TEXT } from '../../utils/serverError';
import FeaturesTab from './FeaturesTab';

vi.mock('../../lib/supabase', async (orig) => ({ ...(await orig()), logAppEvent: vi.fn() }));

/* Nota do hook (2026-12-08): a falha ao gravar dizia a mesma coisa duas vezes («Não consegui gravar
   «X». Não consegui gravar.»). Agora: o que ficou, e porquê, uma vez cada. */
const f = FEATURES[0];
const falhaCom = (res) => {
  useAppStore.setState({ loadFeatureFlags: vi.fn(), setFeatureFlag: vi.fn().mockResolvedValue({ ok: false, ...res }) });
  render(<FeaturesTab users={[]} />);
  fireEvent.click(screen.getByTestId(`feature-${f.key}-switch`));
};
const semRepetir = (t) => expect((t.match(/Não consegui/g) || []).length).toBeLessThanOrEqual(1);

beforeEach(() => useAppStore.setState({ featureFlags: {}, featureFlagRows: [], featureFlagsSource: 'server' }));

describe('Admin › Funcionalidades: a falha ao gravar', () => {
  it('sem mensagem do servidor: uma só frase de recurso', async () => {
    falhaCom({ message: null });
    const alerta = await screen.findByRole('alert');
    expect(alerta).toHaveTextContent(`«${f.label}» ficou como estava. Não consegui guardar. Tenta outra vez.`);
    semRepetir(alerta.textContent);
  });

  it('com a rede em baixo: a frase da rede, sem outro «Não consegui» antes', async () => {
    falhaCom({ message: 'Failed to fetch' });
    const alerta = await screen.findByRole('alert');
    await waitFor(() => expect(alerta).toHaveTextContent(`«${f.label}» ficou como estava. ${NETWORK_TEXT}`));
    semRepetir(alerta.textContent);
  });
});
