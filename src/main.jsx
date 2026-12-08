import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import AppErrorBoundary from './components/shared/AppErrorBoundary';
import { useAppStore } from './store';
import { trackPageVisibility } from './utils/pageVisibility';
import { startAppUpdateWatcher, reloadFresh, resumeParams, isBusy } from './lib/appUpdate';
import { isScreenOpen } from './utils/navigationRestore';
import { startDailySummaryRefresh } from './utils/dailySummaryRefresh';
import './styles/globals.css';
import './styles/v2.css';
// Os botões do v2 (o conjunto fechado, .v2-btn e os apelidos) e as peças partilhadas: carregados à
// cabeça, para nenhum ecrã depender de outro os ter importado primeiro (r32, lote 2).
import './styles/v2-components.css';
import { bootPhase } from './utils/bootTrace';
import { applyDesignV2Class, forgetDesignV2Key } from './utils/designV2';
import { applyUiTheme, getStoredUiTheme, syncUiThemeFromProfile, watchUiThemeStorage } from './utils/uiTheme';

// O JavaScript da app chegou e corre (utils/bootTrace.js).
bootPhase('main');

window.useAppStore = useAppStore;

// O Design v2 (utils/designV2.js): a classe no <html> antes do primeiro render, para não piscar o
// design antigo. Uma leitura do localStorage e um classList — não espera por nada, não toca no
// logo do index.html (#boot-splash tem o seu próprio CSS, que o v2.css não mexe).
// Desde 2026-12-06 a v2 é o único UI: a classe põe-se sempre, e a chave do interruptor antigo sai.
applyDesignV2Class();
forgetDesignV2Key();

// O tema (utils/uiTheme.js): o index.html já o pôs antes do CSS; aqui confirma-se (e o theme-color),
// o do perfil manda quando o perfil chega, e outro separador que o mude muda este também.
applyUiTheme(getStoredUiTheme(), { persist: false });
syncUiThemeFromProfile(useAppStore);
watchUiThemeStorage();

// Marca `data-page-hidden` no <html> — o CSS pára os loops enquanto a
// página está em segundo plano (ver globals.css).
trackPageVisibility();

// Depois de um deploy, a app recarrega-se sozinha num momento seguro — ver
// src/lib/appUpdate.js. Só em produção (em dev o id do build é vazio).
// A recarga volta ao separador onde se estava, em vez de cair no Início.
// E nunca com um ecrã de registo ou edição aberto: são ecrãs inteiros, não
// folhas com role="dialog", e o isBusy sozinho não os via — voltar à app a
// meio de um registo, com uma versão nova publicada, recarregava-a e deitava
// o ecrã fora (relatado 2026-09-24).
startAppUpdateWatcher({
  reload: (build) => reloadFresh(build, window.location, resumeParams(useAppStore.getState().activeTab)),
  busy: () => isBusy(document) || isScreenOpen(useAppStore.getState()),
});

// O cartão da Carol no Início refaz-se quando entra um treino — senão,
// o resumo da meia-noite falava da corrida de hoje como estando por fazer.
startDailySummaryRefresh(useAppStore);

const container = document.getElementById('root');
const root = createRoot(container);

root.render(
  <React.StrictMode>
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  </React.StrictMode>
);
