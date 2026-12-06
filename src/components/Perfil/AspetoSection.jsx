import React, { useId, useState } from 'react';
import { useAppStore } from '../../store';
import { supabase } from '../../lib/supabase';
import { UI_THEMES, applyUiTheme, useUiTheme } from '../../utils/uiTheme';

/* Perfil › Pessoal › Aspeto (decisão do Rui, 2026-12-06): os três temas da v2, cada um com uma
   amostra e o nome. Grava ao tocar, fora do rascunho do Perfil (como os avisos do Troféu): aplica
   logo, guarda no dispositivo (o index.html usa-o antes do primeiro render) e em profiles.ui_theme,
   para seguir o atleta noutro telemóvel. Se a conta não gravar, o tema fica aplicado por agora mas
   diz-se que não ficou guardado (no arranque seguinte o perfil manda), e tocar outra vez no mesmo
   tema volta a tentar. */

export const ASPETO_SAVE_ERROR = 'Não consegui guardar. Tenta outra vez.';

function Amostra({ t }) {
  return (
    <span className="v2-aspeto-amostra" aria-hidden="true" style={{ background: t.bg, borderColor: t.id === 'claro' ? '#c4cad1' : t.panel }}>
      <span className="v2-aspeto-amostra-painel" style={{ background: t.panel }}>
        <span style={{ background: t.ink }} />
        <span style={{ background: t.accent }} />
      </span>
    </span>
  );
}

export default function AspetoSection({ className = 'v2-perfil-sec' }) {
  const theme = useUiTheme();
  const userId = useAppStore((s) => s.session?.user?.id);
  const [erro, setErro] = useState(null);
  const titleId = useId();

  const escolher = async (id) => {
    if (id === theme && !erro) return;
    applyUiTheme(id);
    setErro(null);
    if (!userId || userId === 'demo-user') return;
    try {
      const { error } = await supabase.from('profiles').update({ ui_theme: id }).eq('id', userId);
      if (error) throw error;
      const { profile, setProfile } = useAppStore.getState();
      if (profile && setProfile) setProfile({ ...profile, ui_theme: id });
    } catch {
      setErro(ASPETO_SAVE_ERROR);
    }
  };

  const onKeyDown = (e) => {
    const i = UI_THEMES.findIndex((t) => t.id === theme);
    let next = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = UI_THEMES[(i + 1) % UI_THEMES.length];
    if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = UI_THEMES[(i - 1 + UI_THEMES.length) % UI_THEMES.length];
    if (!next) return;
    e.preventDefault();
    escolher(next.id);
    e.currentTarget.querySelector(`[data-tema="${next.id}"]`)?.focus();
  };

  return (
    <div className={className} data-testid="perfil-aspeto">
      <h3 id={titleId} className="v2-perfil-h">Aspeto</h3>
      <div role="radiogroup" aria-labelledby={titleId} className="v2-aspeto" onKeyDown={onKeyDown}>
        {UI_THEMES.map((t) => {
          const on = t.id === theme;
          return (
            <button
              key={t.id}
              type="button"
              role="radio"
              aria-checked={on}
              tabIndex={on ? 0 : -1}
              data-tema={t.id}
              data-testid={`perfil-aspeto-${t.id}`}
              className={`v2-aspeto-op${on ? ' is-on' : ''}`}
              onClick={() => escolher(t.id)}
            >
              <Amostra t={t} />
              <span className="v2-aspeto-nome">{t.name}</span>
            </button>
          );
        })}
      </div>
      {erro && <p className="v2-perfil-note" role="status" data-testid="perfil-aspeto-erro">{erro}</p>}
    </div>
  );
}
