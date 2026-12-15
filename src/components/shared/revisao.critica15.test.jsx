import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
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
