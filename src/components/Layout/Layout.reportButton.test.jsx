import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import { useAppStore } from '../../store';
import { setDesignV2 } from '../../utils/designV2';
import Layout from './Layout';

/* Decisão do Rui (2026-12-02, v1 e v2): o 🐞 «Reportar um problema» só para testers — admin ou
   bug_reviewer. O botão em si (e o reporte) testa-se em ReportIssueButton.test.jsx; aqui só quem o vê. */
vi.mock('../shared/ReportIssueButton', () => ({ default: () => <button type="button" data-testid="report-issue-button">Reportar um problema</button> }));
vi.mock('../shared/BugNotificationsHandler', () => ({ default: () => null }));

beforeEach(() => {
  window.localStorage.clear();
  useAppStore.setState({ activeTab: 'home', openCreationMode: null, editingRaceId: null, navGuard: null, isAdmin: false, profile: { id: 'u1' } });
});
afterEach(() => act(() => setDesignV2(false)));

describe('O 🐞 «Reportar um problema» só para testers', () => {
  for (const v2 of [false, true]) {
    const nome = v2 ? 'v2' : 'v1';
    it(`${nome}: um atleta qualquer não o vê`, () => {
      act(() => setDesignV2(v2));
      render(<Layout><div /></Layout>);
      expect(screen.queryByTestId('report-issue-button')).toBeNull();
    });

    it(`${nome}: um admin vê-o`, () => {
      act(() => setDesignV2(v2));
      useAppStore.setState({ isAdmin: true, profile: { id: 'u1', is_admin: true } });
      render(<Layout><div /></Layout>);
      expect(screen.getByTestId('report-issue-button')).toBeInTheDocument();
    });

    it(`${nome}: um bug_reviewer vê-o`, () => {
      act(() => setDesignV2(v2));
      useAppStore.setState({ profile: { id: 'u1', bug_reviewer: true } });
      render(<Layout><div /></Layout>);
      expect(screen.getByTestId('report-issue-button')).toBeInTheDocument();
    });
  }
});
