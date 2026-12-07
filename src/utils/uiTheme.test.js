import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  UI_THEME_KEY, UI_THEME_EVENT, applyUiTheme, currentUiTheme, getStoredUiTheme, normalizeUiTheme,
  syncUiThemeFromProfile, UI_THEMES,
} from './uiTheme';
import { chartColors, chartGrid, chartInk, applyChartTheme, chartTooltip, chartAccent, chartAccentHex } from './chartTheme';
import { cssVar, hexToRgb } from './cssVars';

beforeEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute('data-ui-theme');
  document.documentElement.style.cssText = '';
  document.head.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.remove());
});

describe('uiTheme', () => {
  it('três temas, com os nomes do Perfil, e a Ardósia por omissão', () => {
    expect(UI_THEMES.map((t) => [t.id, t.name])).toEqual([['ardosia', 'Ardósia'], ['cinza', 'Cinza'], ['claro', 'Claro']]);
    expect(normalizeUiTheme(undefined)).toBe('ardosia');
    expect(normalizeUiTheme('roxo')).toBe('ardosia');
    // Só chaves próprias: o que vem do protótipo não é tema.
    expect(normalizeUiTheme('constructor')).toBe('ardosia');
    expect(normalizeUiTheme('__proto__')).toBe('ardosia');
    expect(normalizeUiTheme('toString')).toBe('ardosia');
    expect(getStoredUiTheme()).toBe('ardosia');
  });

  it('aplicar: o atributo no <html>, o theme-color, o localStorage e o aviso', () => {
    const heard = vi.fn();
    window.addEventListener(UI_THEME_EVENT, heard);
    applyUiTheme('claro');
    window.removeEventListener(UI_THEME_EVENT, heard);
    expect(document.documentElement.getAttribute('data-ui-theme')).toBe('claro');
    expect(document.querySelector('meta[name="theme-color"]').getAttribute('content')).toBe('#e6e8eb');
    expect(localStorage.getItem(UI_THEME_KEY)).toBe('claro');
    expect(heard).toHaveBeenCalledTimes(1);
    expect(currentUiTheme()).toBe('claro');
    applyUiTheme('cinza', { persist: false });
    expect(localStorage.getItem(UI_THEME_KEY)).toBe('claro');
    expect(document.querySelector('meta[name="theme-color"]').getAttribute('content')).toBe('#26292d');
  });

  it('o tema do perfil manda quando chega; sem valor válido fica o do dispositivo', () => {
    applyUiTheme('cinza');
    let state = { profile: null };
    const subs = new Set();
    const store = { getState: () => state, subscribe: (fn) => { subs.add(fn); return () => subs.delete(fn); } };
    const stop = syncUiThemeFromProfile(store);
    const set = (s) => { state = s; subs.forEach((fn) => fn(state)); };
    set({ profile: { id: 'u1' } });
    expect(currentUiTheme()).toBe('cinza');
    set({ profile: { id: 'u1', ui_theme: 'claro' } });
    expect(currentUiTheme()).toBe('claro');
    expect(localStorage.getItem(UI_THEME_KEY)).toBe('claro');
    set({ profile: { id: 'u1', ui_theme: 'xpto' } });
    expect(currentUiTheme()).toBe('claro');
    // Depois de chegar, uma cópia antiga do perfil não desfaz a escolha feita no Aspeto.
    applyUiTheme('cinza');
    set({ profile: { id: 'u1', ui_theme: 'claro' } });
    expect(currentUiTheme()).toBe('cinza');
    // Outra conta no mesmo telemóvel: o tema dela.
    set({ profile: { id: 'u2', ui_theme: 'ardosia' } });
    expect(currentUiTheme()).toBe('ardosia');
    stop();
  });
});

describe('chartTheme', () => {
  it('sem o CSS carregado, as cores da Ardósia', () => {
    expect(chartColors()).toEqual({ text: '#c6cfda', tick: '#a9b4c1', grid: 'rgba(243, 246, 249, 0.08)' });
    expect(chartInk(0.5)).toBe('rgba(243, 246, 249, 0.5)');
  });

  it('lê os tokens do tema ativo (a grelha mais forte no claro)', () => {
    const html = document.documentElement;
    html.style.setProperty('--v2-ink', '#121417');
    html.style.setProperty('--v2-ink2', '#3f4650');
    html.style.setProperty('--text-4', '#535a64');
    html.setAttribute('data-ui-theme', 'claro');
    expect(cssVar('--v2-ink')).toBe('#121417');
    expect(chartColors()).toEqual({ text: '#3f4650', tick: '#535a64', grid: 'rgba(18, 20, 23, 0.1)' });
    expect(chartGrid()).toBe('rgba(18, 20, 23, 0.1)');
  });

  it('applyChartTheme põe as cores nos defaults e redesenha os gráficos abertos', () => {
    const update = vi.fn();
    const ChartJS = { defaults: { color: '', scale: { grid: { color: '' }, ticks: { color: '' } } }, instances: { 1: { update } } };
    applyChartTheme(ChartJS);
    expect(ChartJS.defaults.color).toBe('#c6cfda');
    expect(ChartJS.defaults.scale.ticks.color).toBe('#a9b4c1');
    expect(ChartJS.defaults.scale.grid.color).toBe('rgba(243, 246, 249, 0.08)');
    expect(update).toHaveBeenCalledWith('none');
  });

  it('o tooltip e os acentos saem dos tokens (Ardósia sem CSS, o tema quando há)', () => {
    expect(chartTooltip()).toEqual({
      backgroundColor: '#2a3441', titleColor: '#f3f6f9', bodyColor: '#f3f6f9', borderColor: '#475466', borderWidth: 1,
    });
    expect(chartAccent('--gym', 0.5)).toBe('rgba(158, 195, 210, 0.5)');
    expect(chartAccentHex('--ok')).toBe('#34d399');
    const html = document.documentElement;
    html.style.setProperty('--v2-panel', '#ffffff');
    html.style.setProperty('--v2-ink', '#121417');
    html.style.setProperty('--v2-rule', '#c4cad1');
    html.style.setProperty('--gym', '#2f6577');
    expect(chartTooltip()).toEqual({
      backgroundColor: '#ffffff', titleColor: '#121417', bodyColor: '#121417', borderColor: '#c4cad1', borderWidth: 1,
    });
    expect(chartAccent('--gym', 1)).toBe('rgba(47, 101, 119, 1)');
  });

  it('hexToRgb', () => {
    expect(hexToRgb('#c2a252')).toBe('194, 162, 82');
    expect(hexToRgb('#fff')).toBe('255, 255, 255');
    expect(hexToRgb('rgb(1,2,3)')).toBeNull();
  });
});
