import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import Chip from './Chip';
import RegistrationShell from './registration/RegistrationShell';
import RegistrationSection from './registration/RegistrationSection';
import WeekDoneRibbon from '../Home/WeekDoneRibbon';
import { scrollBehavior } from '../../utils/scrollBehavior';

/* A acessibilidade medida na 8.ª crítica do impeccable (2026-12-12). */

const css = (f) => readFileSync(resolve(__dirname, '../../styles', f), 'utf8');

describe('8.ª crítica · acessibilidade', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('um chip ativo escreve na tinta do tema, não na cor do módulo (contraste)', () => {
    for (const variant of ['run', 'gym', 'nutrition', 'body', 'coach']) {
      const { unmount } = render(<Chip active variant={variant}>Opção</Chip>);
      expect(screen.getByText('Opção').className).toContain('text-[var(--v2-ink)]');
      unmount();
    }
  });

  it('um registo tem um h1, e as secções são h2', () => {
    render(
      <RegistrationShell title="Nova corrida" accent="run" exit={{ requestClose: () => {}, showUnsaved: false }}>
        <RegistrationSection step={1} title="Que corrida foi">x</RegistrationSection>
      </RegistrationShell>,
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Nova corrida' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Que corrida foi' })).toBeInTheDocument();
  });

  it('a semana cumprida diz o dia por extenso', () => {
    const days = Array.from({ length: 7 }, (_, k) => ({
      dateISO: `2026-09-${14 + k}`, initial: 'STQQSSD'[k], state: k === 1 ? 'done' : 'rest', isToday: k === 2,
    }));
    render(<WeekDoneRibbon done={{ week: 3, count: 2, prova: null, weekStart: '2026-09-14', days }} />);
    expect(screen.getByLabelText('segunda: descanso')).toBeInTheDocument();
    expect(screen.getByLabelText('terça: treino feito')).toBeInTheDocument();
    expect(screen.getByLabelText('quarta, hoje: descanso')).toBeInTheDocument();
    expect(screen.getByLabelText('sábado: descanso')).toBeInTheDocument();
  });

  it('o scroll pedido em JS respeita o movimento reduzido', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    expect(scrollBehavior()).toBe('auto');
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    expect(scrollBehavior()).toBe('smooth');
  });

  it('o CSS prende os sr-only à página, a conversa não se desloca ao entrar e os diálogos param com movimento reduzido', () => {
    expect(css('globals.css')).toMatch(/\.tab-swipe-page \{[^}]*position: relative;/);
    expect(css('globals.css')).toMatch(/@keyframes tabEnterFade \{ from \{ opacity: 0; \} to \{ opacity: 1; \} \}/);
    expect(css('v2-partilhadas.css')).toMatch(/prefers-reduced-motion: reduce\) \{\s*\.v2-sh-scrim\.is-dialog, \.v2-sh-dialog \{ transition: none; \}/);
  });
});
