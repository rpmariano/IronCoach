import React, { useState } from 'react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { V2ComposerRow } from '../Coach/CoachV2Parts';
import { useFocusTitleOnOpen } from '../../utils/usefulFocus';

vi.mock('../../lib/supabase', () => ({ supabase: { from: vi.fn() }, invokeEdgeFunctionWithTimeout: vi.fn() }));

const ler = (f) => readFileSync(resolve(__dirname, '../..', f), 'utf8');

/* Os pontos menores da 9.ª crítica que não têm ecrã próprio para os testar. */
describe('menores da 9.ª crítica', () => {
  it('«Enviar» desativado diz porquê ao leitor de ecrã', () => {
    const base = { photosCount: 0, coachLoading: false, photoBusy: false, onSelectPhotos: () => {}, onChange: () => {}, onSend: () => {}, value: '' };
    const { rerender } = render(<V2ComposerRow {...base} />);
    const enviar = screen.getByRole('button', { name: 'Enviar pergunta à Carol' });
    expect(enviar).toHaveAccessibleDescription('Escreve uma mensagem ou junta uma foto.');
    rerender(<V2ComposerRow {...base} value="Olá" coachLoading />);
    expect(enviar).toHaveAccessibleDescription('Espera pela resposta da Carol.');
    rerender(<V2ComposerRow {...base} value="Olá" />);
    expect(enviar).toBeEnabled();
    expect(enviar).not.toHaveAttribute('aria-describedby');
  });

  it('ao abrir um registo o foco vai para o título dele, sem roubar um campo já focado', async () => {
    function Registo({ campo }) {
      useFocusTitleOnOpen();
      return <main><h1>Nova corrida</h1>{campo && <input aria-label="Nome" autoFocus />}</main>;
    }
    function Ecra({ campo }) {
      const [aberto, setAberto] = useState(false);
      return <><button type="button" onClick={() => setAberto(true)}>Registar</button>{aberto && <Registo campo={campo} />}</>;
    }
    const { unmount } = render(<Ecra />);
    screen.getByRole('button').focus();
    fireEvent.click(screen.getByRole('button'));
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Nova corrida' })).toHaveFocus());
    unmount();
    render(<Ecra campo />);
    fireEvent.click(screen.getByRole('button'));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByLabelText('Nome')).toHaveFocus();
  });

  it('a moldura dos registos e a «Nova prova» usam-no', () => {
    expect(ler('components/shared/registration/RegistrationShell.jsx')).toMatch(/useFocusTitleOnOpen\(\)/);
    expect(ler('components/Run/RunAgenda.jsx')).toMatch(/useFocusTitleOnOpen\(\)/);
  });

  it('o ⓘ dos ritmos tem 44 px, e a receção não tem letra abaixo dos 12 px', () => {
    expect(ler('styles/v2-components.css')).toMatch(/\.v2-info \{[^}]*width: 44px; height: 44px;/);
    for (const m of ler('styles/v2-carol-welcome.css').matchAll(/(?:font-size:|font:)[^;]*?([\d.]+)px/g)) expect(Number(m[1])).toBeGreaterThanOrEqual(12);
  });

  it('o Perfil diz onde estão as restrições, sem «agora vivem»', () => {
    expect(ler('components/Perfil/Perfil.jsx')).not.toMatch(/agora vivem/);
  });
});
