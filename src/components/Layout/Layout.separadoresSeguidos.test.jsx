import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, within, act, waitFor } from '@testing-library/react';
import { useAppStore } from '../../store';
import { setDesignV2 } from '../../utils/designV2';
import Layout from './Layout';

vi.mock('../shared/ReportIssueButton', () => ({ default: () => null }));
vi.mock('../shared/BugNotificationsHandler', () => ({ default: () => null }));

/* 4.ª revisão da 19.ª: tocar noutro separador enquanto o primeiro ainda repõe o scroll não deixa o
   segundo com o scroll do primeiro (um pedido de cada vez). */

const BASE = {
  activeTab: 'provas', openCreationMode: null, editingRaceId: null, editingRunId: null,
  runRacePrefill: null, runRegistrationReturn: null, navGuard: null,
};
beforeEach(() => {
  window.localStorage.clear();
  useAppStore.setState(BASE);
});
afterEach(() => act(() => setDesignV2(false)));

describe('o sítio do separador, com dois toques seguidos', () => {
  it('dois toques seguidos: o segundo ecrã não fica com o scroll do primeiro', async () => {
    act(() => setDesignV2(true)); window.scrollTo = () => {};
    render(<Layout><div /></Layout>);
    const main = document.querySelector('main');
    const b = (n) => screen.getByRole('button', { name: n });
    const w = (ms) => act(() => new Promise((r) => setTimeout(r, ms)));
    main.scrollTop = 700; fireEvent.click(b('Início')); await w(400);
    expect(main.scrollTop).toBe(0);
    fireEvent.click(b('Provas')); await w(100); fireEvent.click(b('Perfil')); await w(800);
    expect(useAppStore.getState().activeTab).toBe('perfil');
    expect(main.scrollTop).toBe(0);
  });
});
