import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

/* 15.ª crítica, P1: o zoom estava bloqueado (maximum-scale=1, user-scalable=0). Os campos já têm 16 px ou
   mais (visto no browser a 390 px: registos, Perfil, calculadora, Carol), por isso o iOS não amplia ao
   focar. */
describe('o zoom', () => {
  it('o viewport deixa ampliar', () => {
    const html = readFileSync(resolve(process.cwd(), 'index.html'), 'utf8');
    const meta = html.match(/<meta name="viewport" content="([^"]*)"/)[1];
    expect(meta).not.toMatch(/maximum-scale/);
    expect(meta).not.toMatch(/user-scalable/);
    expect(meta).toMatch(/width=device-width/);
  });
  it('nenhum campo de texto ou seletor abaixo de 16 px (o iOS ampliava ao focar)', () => {
    const dir = resolve(process.cwd(), 'src/styles');
    const pequenos = [];
    for (const f of readdirSync(dir).filter((n) => n.endsWith('.css'))) {
      const css = readFileSync(resolve(dir, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
      for (const [, sel, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const fs = body.match(/font(?:-size)?:[^;]*?\b([\d.]+)(px|rem)\b/);
        if (!fs) continue;
        const px = Number(fs[1]) * (fs[2] === 'rem' ? 16 : 1);
        const campo = /\binput\b|textarea|\bselect\b|-input\b/i.test(sel) || body.includes('input-bg');
        if (px < 16 && campo && !/::placeholder|\[type="?(checkbox|radio|range|file)/.test(sel)) pequenos.push(`${f}: ${sel.trim()}`);
      }
    }
    expect(pequenos).toEqual([]);
  });
});

/* 15.ª crítica, P3: «opcional» duas vezes (a secção e o campo), e «Horários e dias» duas vezes no passo 5. */
import React from 'react';
import { render, screen, within, act } from '@testing-library/react';
import { setDesignV2 } from '../../utils/designV2';
import { StepMemorias } from '../Onboarding/OnboardingSteps';

describe('o que se dizia duas vezes', () => {
  it('nos registos, nenhum campo repete o «opcional» da secção', () => {
    const fontes = {
      'src/components/Gym/GymRegistration.jsx': /Métricas do relógio \(opcional\)/,
      'src/components/Nutrition/MealRegistration.jsx': /Observações \(opcional\)/,
      'src/components/Body/BodyRegistration.jsx': /Renpho Health \(opcional\)|Observações \(opcional\)/,
    };
    for (const [f, re] of Object.entries(fontes)) expect(readFileSync(resolve(process.cwd(), f), 'utf8')).not.toMatch(re);
  });
  it('arranque, memórias: o nome da categoria só no botão dela', () => {
    act(() => setDesignV2(true));
    render(<StepMemorias draft={{ coach_notes_list: [] }} set={() => {}} />);
    expect(screen.getAllByText('Horários e dias')).toHaveLength(1);
    act(() => setDesignV2(false));
  });
});

/* 15.ª crítica, P3: fechar a edição da corrida, o «Marcar prova» ou sair pelo diálogo de descartar levava o
   foco ao título, e não ao botão que abriu o ecrã (que sai com ele e volta como outro elemento). */
import { fireEvent, waitFor } from '@testing-library/react';
import { useReturnFocusToOpener } from '../../utils/usefulFocus';

function Ecra() {
  const [aberto, setAberto] = React.useState(false);
  useReturnFocusToOpener(aberto);
  return aberto ? (
    <div><h1 tabIndex={-1}>Editar corrida</h1><button type="button" onClick={() => setAberto(false)}>Fechar</button></div>
  ) : (
    <div><h1 tabIndex={-1}>Calendário</h1><button type="button">Outro</button><button type="button" onClick={() => setAberto(true)}>Editar</button></div>
  );
}

describe('o foco volta ao botão que abriu o ecrã', () => {
  it('fechado o ecrã, o «Editar» (outro elemento, o mesmo botão) recebe o foco', async () => {
    render(<Ecra />);
    fireEvent.click(screen.getByRole('button', { name: 'Editar' }));
    const fechar = screen.getByRole('button', { name: 'Fechar' });
    fechar.focus();
    fireEvent.click(fechar);
    // O que fazia a app: o título por baixo.
    screen.getByRole('heading', { name: 'Calendário' }).focus();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Editar' })).toHaveFocus());
  });
  it('com vários «Editar» iguais, volta ao que abriu (o segundo), mesmo remontado', async () => {
    function Lista() {
      const [aberto, setAberto] = React.useState(false);
      useReturnFocusToOpener(aberto);
      return aberto ? (
        <div><h1 tabIndex={-1}>Editar corrida</h1><button type="button" onClick={() => setAberto(false)}>Fechar</button></div>
      ) : (
        <ul><h1 tabIndex={-1}>Calendário</h1>{['a', 'b', 'c'].map((k) => <li key={k} data-row={k}><button type="button" onClick={() => setAberto(true)}>Editar</button></li>)}</ul>
      );
    }
    render(<Lista />);
    fireEvent.click(screen.getAllByRole('button', { name: 'Editar' })[1]);
    fireEvent.click(screen.getByRole('button', { name: 'Fechar' }));
    screen.getByRole('heading', { name: 'Calendário' }).focus();
    await waitFor(() => expect(document.activeElement?.closest('li')?.dataset.row).toBe('b'));
  });
  it('um campo ou botão que já tem o foco fica com ele', async () => {
    render(<Ecra />);
    fireEvent.click(screen.getByRole('button', { name: 'Editar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Fechar' }));
    screen.getByRole('button', { name: 'Outro' }).focus();
    await new Promise((r) => setTimeout(r, 200));
    expect(screen.getByRole('button', { name: 'Outro' })).toHaveFocus();
  });
});

/* 15.ª crítica, P3: «▲ 2 corridas face a 1 – 14 nov» lia-se «2 contra 1». */
import DeltaVsPrevious from '../BI/period/DeltaVsPrevious';

describe('o delta diz contra quê', () => {
  it('um intervalo de datas é «o período de … a …»; um nome fica como está', () => {
    const { unmount } = render(<DeltaVsPrevious current={3} previous={1} unit="corridas" previousLabel="1 – 14 nov" />);
    expect(screen.getByTestId('delta-vs-previous').firstChild.textContent).toBe('▲ 2 corridas face ao período de 1 a 14 nov');
    unmount();
    render(<DeltaVsPrevious current={3} previous={1} unit="corridas" previousLabel="outubro" />);
    expect(screen.getByTestId('delta-vs-previous').firstChild.textContent).toBe('▲ 2 corridas face a outubro');
  });
});

/* 15.ª crítica, P3: a Carol do arranque comentava valores que não servem («Dá 150 km por saída»). */
import { StepComoCorres } from '../Onboarding/OnboardingSteps';

describe('a Carol do arranque não comenta valores errados', () => {
  it('com um valor fora do possível, nenhuma fala; corrigido, volta', () => {
    act(() => setDesignV2(true));
    const { rerender } = render(<StepComoCorres draft={{ experience_level: 'medio', weekly_km: '9000', days_per_week: '3' }} set={() => {}} />);
    expect(document.body.textContent).not.toMatch(/por saída/);
    rerender(<StepComoCorres draft={{ experience_level: 'medio', weekly_km: '90', days_per_week: '3' }} set={() => {}} />);
    expect(document.body.textContent).toMatch(/Dá 30 km por saída/);
    act(() => setDesignV2(false));
  });
});
