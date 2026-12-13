import React, { useEffect, useState } from 'react';
import { format, parseISO } from 'date-fns';
import { pt } from 'date-fns/locale';
import { useAppStore } from '../../store';
import { FEATURES } from '../../store/featureFlagsSlice';
import '../../styles/v2-admin.css';
import { haptic } from '../../utils/haptics';
import { reportServerError } from '../../utils/serverError';

/* Admin · Funcionalidades («v1 lite», aprovado pelo Rui, 2026-11-22). Um interruptor por chave de
   app_feature_flags, com o nome e o que esconde. A mudança grava logo (setFeatureFlag: upsert, a
   RLS só deixa o admin) e diz quando e por quem foi feita. A app dos atletas apanha-a no arranque
   seguinte ou ao voltar ao foco (App.jsx, loadFeatureFlags). Só aparece a admins (Admin.jsx). */

function whenText(iso) {
  try { return format(parseISO(iso), "d MMM yyyy 'às' HH:mm", { locale: pt }); } catch { return null; }
}

export default function FeaturesTab({ users = [] }) {
  const flags = useAppStore((s) => s.featureFlags);
  const rows = useAppStore((s) => s.featureFlagRows);
  const source = useAppStore((s) => s.featureFlagsSource);
  const loadFeatureFlags = useAppStore((s) => s.loadFeatureFlags);
  const setFeatureFlag = useAppStore((s) => s.setFeatureFlag);
  const [busyKey, setBusyKey] = useState(null);
  const [error, setError] = useState(null);

  // Ao abrir, relê do servidor (o que está no store pode ser da cache).
  useEffect(() => { loadFeatureFlags?.(); }, [loadFeatureFlags]);

  const nameOf = (id) => {
    if (!id) return null;
    const u = (users || []).find((x) => x?.id === id);
    return u?.display_name || u?.name || u?.email || 'um admin';
  };

  const toggle = async (key) => {
    if (busyKey) return;
    setBusyKey(key);
    setError(null);
    const res = await setFeatureFlag(key, !flags[key]);
    setBusyKey(null);
    if (!res?.ok) {
      const nome = FEATURES.find((f) => f.key === key)?.label;
      const motivo = res?.message
        ? reportServerError({ ...res, source: 'upsert app_feature_flags' }, 'admin_feature_flag', '', { key, enabled: !flags[key] })
        : '';
      // Uma frase de cada coisa (nota do hook): o que ficou e porquê. Era «Não consegui gravar «X».
      // Não consegui gravar.», e com a rede «Não consegui… Não consegui falar com o servidor…».
      setError(`«${nome}» ficou como estava. ${motivo || 'Não consegui guardar. Tenta outra vez.'}`);
    }
  };

  return (
    <div className="v2-adm-stack" data-testid="admin-features">
      <p className="v2-adm-p">
        Ligar ou desligar partes da app para todos os atletas. O código não se apaga: o que está desligado
        só se esconde. Os atletas veem a mudança quando abrem a app ou voltam a ela.
        {source !== 'server' && ' (A mostrar a cópia guardada. A leitura do servidor ainda não chegou.)'}
      </p>
      {error && <p role="alert" className="v2-adm-err">{error}</p>}
      <ul className="v2-adm-list" aria-label="Funcionalidades">
        {FEATURES.map((f) => {
          const on = !!flags[f.key];
          const row = (rows || []).find((r) => r.key === f.key);
          const when = row?.updated_at ? whenText(row.updated_at) : null;
          const who = nameOf(row?.updated_by);
          return (
            <li key={f.key} data-testid={`feature-${f.key}`}>
              <div className="v2-adm-row">
                <div className="v2-adm-grow">
                  <p className="v2-adm-t">{f.label}</p>
                  <p className="v2-adm-m">{f.description}</p>
                  <p className="v2-adm-m" data-testid={`feature-${f.key}-meta`}>
                    {when ? `Mudado a ${when}${who ? ` por ${who}` : ''}.` : `Por omissão: ${f.default ? 'ligado' : 'desligado'}.`}
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={on}
                  aria-label={`${f.label}: ${on ? 'ligado' : 'desligado'}`}
                  disabled={!!busyKey}
                  onClick={() => { haptic('select'); toggle(f.key); }}
                  data-testid={`feature-${f.key}-switch`}
                  className="v2-adm-switch"
                >
                  <i aria-hidden="true" />
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
