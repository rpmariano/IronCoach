import React from 'react';
import { render, screen, act, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';
vi.mock('./lib/supabase', () => {
  const chain = new Proxy({}, { get: (_t, prop) => (prop === 'then' ? undefined : () => chain) });
  return {
    supabase: {
      auth: { getSession: () => Promise.resolve({ data: { session: null }, error: null }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }), signInWithPassword: vi.fn(), signUp: vi.fn(), signInWithOAuth: vi.fn() },
      from: () => chain, storage: { from: () => chain }, channel: () => ({ on() { return this; }, subscribe() { return this; } }), removeChannel: () => {},
    },
    logAppEvent: vi.fn(), sendPendingAppLogs: vi.fn(), invokeEdgeFunctionWithTimeout: vi.fn(async () => ({ data: null, error: null })),
  };
});
import App from './App';
import { useAppStore } from './store';
import { setDesignV2 } from './utils/designV2';
Element.prototype.scrollIntoView = () => {};
window.scrollTo = () => {};
const L = { timeout: 15000 };
const dlg = () => [...document.querySelectorAll('[role="dialog"]')].map((d) => (d.getAttribute('aria-label') || d.textContent).slice(0, 80));
const back = () => act(async () => { window.dispatchEvent(new PopStateEvent('popstate')); await new Promise((r) => setTimeout(r, 300)); });
const espera = (ms) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const st = () => { const s = useAppStore.getState(); return { tab: s.activeTab, mode: s.openCreationMode, race: s.editingRaceId, guard: !!s.navGuard }; };
async function arranca() {
  localStorage.clear(); setDesignV2(true);
  window.history.replaceState(null, '', '/?demo=true');
  const r = render(<App />);
  await waitFor(() => expect(screen.queryByTestId('boot-splash')).toBeNull(), L);
  await screen.findByTestId('home-v2', {}, L);
  for (let i = 0; i < 20 && !document.querySelector('[role="dialog"]'); i += 1) await espera(100);
  const b = [...document.querySelectorAll('[role="dialog"] button')];
  const f = b.find((x) => /fechar/i.test(x.getAttribute('aria-label') || x.textContent)) || b[0];
  if (f) fireEvent.click(f);
  await espera(900);
  return r;
}
/* 5.ª revisão da 19.ª: o «voltar» que o Perfil recusou (alterações por guardar) e depois se confirmou com
   «Sair sem guardar» é um recuo: não deixa uma entrada a mais, e o «voltar» seguinte não volta ao Perfil. */
describe('o «voltar» recusado e depois confirmado', () => {
  let r;
  afterEach(() => { r?.unmount(); act(() => useAppStore.setState({ openCreationMode: null, editingRaceId: null, navGuard: null, activeTab: 'home' })); window.history.replaceState(null, '', '/'); });
  const suja = async () => {
    const campo = [...document.querySelectorAll('main input')].find((i) => ['text', 'number', ''].includes(i.type) && !i.disabled && !i.readOnly);
    fireEvent.change(campo, { target: { value: '77' } }); await espera(100);
  };
  const botao = async (re) => { const b = [...document.querySelectorAll('[role="dialog"] button, [role="alertdialog"] button')].find((x) => re.test(x.textContent)); fireEvent.click(b); await espera(700); };
  const irPerfil = async () => { fireEvent.click(screen.getAllByRole('button', { name: /Perfil/ })[0]); await espera(1200); await screen.findByTestId('screen-title-perfil', {}, L); };

  it('Início → Perfil com alterações → «voltar» três vezes → «Sair sem guardar» → «voltar»: fica no Início', async () => {
    r = await arranca(); await irPerfil(); await suja();
    for (let i = 0; i < 3; i += 1) { await back(); await espera(900); }
    await botao(/Sair sem guardar/i);
    expect(st().tab).toBe('home');
    await back();
    expect(st().tab).toBe('home');
  }, 90000);
  it('o mesmo com um só «voltar»', async () => {
    r = await arranca(); await irPerfil(); await suja(); await back(); await espera(600); await botao(/Sair sem guardar/i);
    await back();
    expect(st().tab).toBe('home');
  }, 90000);
});
