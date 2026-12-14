import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, join } from 'node:path';
import PremiumModal from './PremiumModal';
import ChipPicker from './registration/ChipPicker';
import { MUSCLE_GROUPS, muscleGroupLabel } from '../../utils/exerciseLocker';
import { planItemTitle } from '../../utils/homeModels';
import { describePlanItem } from '../../utils/planPrefill';

/* 11.ª crítica, os menores: maiúsculas, aspas, a legenda do Calendário e o título do diálogo. */
const css = (f) => readFileSync(resolve(__dirname, '../../styles', f), 'utf8');
const regra = (texto, seletor) => texto.slice(texto.indexOf(`\n${seletor} {`) + 1).match(/^[^}]*\}/)[0];
const px = (r) => Number(r.match(/(\d+(?:\.\d+)?)px/)[1]);

describe('maiúscula só na primeira palavra', () => {
  it('os grupos musculares mostram-se assim, e o valor gravado não muda', () => {
    const picked = [];
    render(<ChipPicker id="g" label="Grupos" options={MUSCLE_GROUPS} selected={['Pernas Superiores']} onToggle={(c) => picked.push(c)} labelOf={muscleGroupLabel} />);
    screen.getByRole('button', { name: 'Pernas superiores' }).click();
    expect(picked).toEqual(['Pernas Superiores']);
    for (const g of MUSCLE_GROUPS) expect(muscleGroupLabel(g)).not.toMatch(/ [A-ZÁÉÍÓÚÂÊÔ]/);
    expect(describePlanItem({ categories: ['Pernas Inferiores'], target_duration_min: 45 })).toBe('Pernas inferiores · 45 min');
    expect(planItemTitle({ kind: 'ginasio', categories: ['Pernas Inferiores'] })).toMatch(/Pernas inferiores/);
  });
});

describe('aspas « » nos exemplos da interface', () => {
  const ficheiros = (d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? ficheiros(p) : /\.jsx$/.test(f) && !/test/.test(f) ? [p] : []; });
  it('nenhum «ex.: "…"» nos registos', () => {
    const maus = ['Body', 'Nutrition', 'Gym', 'Run'].flatMap((d) => ficheiros(resolve(__dirname, '..', d)))
      .filter((p) => /ex\.: "/.test(readFileSync(p, 'utf8').replace(/\{?\/\*[\s\S]*?\*\/\}?/g, '').replace(/^\s*\/\/.*$/gm, '')));
    expect(maus).toEqual([]);
  });
});

describe('a legenda do Calendário e o título do diálogo', () => {
  it('«no plano» é um traço, «por registar» um anel: a forma distingue-os, e não o brilho', () => {
    const plano = regra(css('v2-calendar.css'), '.v2-cal-mark.is-hollow.is-planned');
    expect(plano).toMatch(/height: 2px/);
    expect(plano).not.toMatch(/opacity/);
  });
  it('o título do diálogo é maior do que o corpo', () => {
    render(<PremiumModal isOpen onClose={() => {}} title="Tens alterações por guardar" variant="dialog"><p>Corpo</p></PremiumModal>);
    expect(screen.getByRole('heading', { name: 'Tens alterações por guardar' })).toHaveClass('v2-modal-t');
    const titulo = Number(regra(css('v2.css'), '.v2-modal-t').match(/font-size: (\d+)px/)[1]);
    expect(titulo).toBeGreaterThan(px(regra(css('v2-folhas.css'), '.v2-fol-p')));
  });
  it('na janela da Carol, o título de cada aviso é maior do que o texto', () => {
    const fonte = readFileSync(resolve(__dirname, '../BI/CoachInsightModal.jsx'), 'utf8');
    expect(fonte).toMatch(/id=\{titleId\} className="v2-notice-t"/);
    const corpo = Number(fonte.match(/<p className="text-\[([\d.]+)px\]/)[1]);
    expect(Number(regra(css('v2.css'), '.v2-notice-t').match(/font-size: (\d+)px/)[1])).toBeGreaterThan(corpo);
  });
  it('«Dispensar» num aviso do Início tem o aspeto de uma ação', () => {
    expect(regra(css('v2-components.css'), '.v2-conflict .v2-act:not(.is-acc)')).toMatch(/text-decoration: underline/);
  });
});
