import { useSyncExternalStore } from 'react';

/* Os temas da v2 (decisão do Rui, 2026-12-06): «Ardósia» (o padrão), «Cinza» e «Claro». Os tokens
   vivem em styles/v2.css; aqui só se escolhe qual, com o atributo data-ui-theme no <html>.

   Onde fica a escolha: em profiles.ui_theme (segue o atleta entre dispositivos) e no localStorage
   (para o index.html o aplicar antes do primeiro render, até no ecrã de entrada, sem piscar o
   tema padrão). O script do index.html repete a validação e as cores do theme-color: mudar aqui é
   mudar lá. */

export const UI_THEME_KEY = 'ironcoach.uiTheme';
export const UI_THEME_ATTR = 'data-ui-theme';
export const UI_THEME_EVENT = 'ironcoach:ui-theme';
export const DEFAULT_UI_THEME = 'ardosia';

export const UI_THEMES = [
  { id: 'ardosia', name: 'Ardósia', bg: '#1b222c', panel: '#2a3441', ink: '#f3f6f9', accent: '#22d3ee' },
  { id: 'cinza', name: 'Cinza', bg: '#26292d', panel: '#383c42', ink: '#f7f8f9', accent: '#3ee0f7' },
  { id: 'claro', name: 'Claro', bg: '#e6e8eb', panel: '#ffffff', ink: '#121417', accent: '#0b6a83' },
];

const BY_ID = Object.fromEntries(UI_THEMES.map((t) => [t.id, t]));
// Só as chaves próprias: 'constructor' ou '__proto__' vindos do storage não passam por tema.
const has = (value) => typeof value === 'string' && Object.prototype.hasOwnProperty.call(BY_ID, value);

export function normalizeUiTheme(value) {
  return has(value) ? value : DEFAULT_UI_THEME;
}

export function isUiTheme(value) {
  return has(value);
}

export function uiThemeInfo(id) {
  return BY_ID[normalizeUiTheme(id)];
}

export function getStoredUiTheme() {
  try {
    return normalizeUiTheme(window.localStorage?.getItem(UI_THEME_KEY));
  } catch {
    return DEFAULT_UI_THEME;
  }
}

/** O tema que está aplicado agora (o atributo no <html>; sem ele, o guardado). */
export function currentUiTheme() {
  try {
    const attr = document.documentElement.getAttribute(UI_THEME_ATTR);
    if (isUiTheme(attr)) return attr;
  } catch { /* sem DOM */ }
  return getStoredUiTheme();
}

function setThemeColor(hex) {
  try {
    let meta = document.querySelector('meta[name="theme-color"]');
    if (!meta) {
      meta = document.createElement('meta');
      meta.setAttribute('name', 'theme-color');
      document.head.appendChild(meta);
    }
    meta.setAttribute('content', hex);
  } catch { /* sem DOM */ }
}

/** Aplica o tema: o atributo no <html>, a cor da barra do sistema (theme-color) e, com `persist`,
 *  o localStorage. Avisa quem ouve (os gráficos redesenham-se). */
export function applyUiTheme(theme, { persist = true } = {}) {
  const id = normalizeUiTheme(theme);
  try {
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute(UI_THEME_ATTR, id);
      setThemeColor(BY_ID[id].bg);
    }
  } catch { /* sem DOM */ }
  if (persist) {
    try { window.localStorage?.setItem(UI_THEME_KEY, id); } catch { /* storage bloqueado */ }
  }
  try { window.dispatchEvent(new CustomEvent(UI_THEME_EVENT, { detail: id })); } catch { /* idem */ }
  return id;
}

/** O tema do perfil manda quando o perfil chega (outro dispositivo pode tê-lo mudado), uma vez por
 *  conta: depois disso quem muda é o Aspeto, e um setProfile com uma cópia antiga do perfil (o
 *  Perfil grava o rascunho com `{ ...profile, ...updates }`) não volta a pôr o tema de antes. Sem
 *  valor válido no perfil (a coluna ainda por criar, ou um perfil parcial), fica o do dispositivo. */
export function syncUiThemeFromProfile(store) {
  if (!store?.subscribe) return () => {};
  let doneFor = null;
  const check = (s) => {
    const p = s?.profile;
    const t = p?.ui_theme;
    if (!p?.id || p.id === doneFor || !isUiTheme(t)) return;
    doneFor = p.id;
    if (t !== currentUiTheme()) applyUiTheme(t);
  };
  check(store.getState?.());
  return store.subscribe(check);
}

/** Outro separador mudou o tema: aplica-o aqui também. Corre uma vez, no main.jsx. */
export function watchUiThemeStorage() {
  if (typeof window === 'undefined') return () => {};
  const onStorage = (e) => {
    if (e?.key === UI_THEME_KEY) applyUiTheme(e.newValue, { persist: false });
  };
  window.addEventListener('storage', onStorage);
  return () => window.removeEventListener('storage', onStorage);
}

function subscribe(cb) {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener(UI_THEME_EVENT, cb);
  return () => window.removeEventListener(UI_THEME_EVENT, cb);
}

export function useUiTheme() {
  return useSyncExternalStore(subscribe, currentUiTheme, () => DEFAULT_UI_THEME);
}
