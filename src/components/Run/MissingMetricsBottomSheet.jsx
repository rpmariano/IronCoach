import React from 'react';
import { Sparkles, ImagePlus, PencilLine, ArrowRight, HeartPulse, Zap, Navigation, Droplet, Footprints, Activity, Split } from 'lucide-react';
import Button from '../shared/Button';
import PremiumModal from '../shared/PremiumModal';
import { useDesignV2 } from '../../utils/designV2';
import { agruparCamposPorEcra, appDaFonte } from '../../../supabase/functions/_shared/sourceApps.ts';

export const METRIC_CONFIGS = {
  distance_km: { label: 'Distância da corrida (km)', icon: <Navigation className="w-4 h-4 text-[var(--run)]" /> },
  duration_seconds: { label: 'Duração total da corrida', icon: <Zap className="w-4 h-4 text-[var(--run)]" /> },
  avg_heart_rate_bpm: { label: 'Frequência cardíaca (média e máxima)', icon: <HeartPulse className="w-4 h-4 text-[var(--run)]" /> },
  cadence_spm: { label: 'Cadência (passos por minuto)', icon: <Zap className="w-4 h-4 text-[var(--run)]" /> },
  elevation_gain_m: { label: 'Subida total (m)', icon: <Navigation className="w-4 h-4 text-[var(--run)]" /> },
  sweat_loss_ml: { label: 'Perda por transpiração (ml)', icon: <Droplet className="w-4 h-4 text-[var(--run)]" /> },
  biomechanics: { label: 'Métricas biomecânicas (contacto com o solo, oscilação, assimetria)', icon: <Activity className="w-4 h-4 text-[var(--run)]" /> },
  thresholds: { label: 'Limiares aeróbio e anaeróbio (batimentos por minuto)', icon: <HeartPulse className="w-4 h-4 text-[var(--run)]" /> },
  splits: { label: 'Parciais (voltas por km)', icon: <Split className="w-4 h-4 text-[var(--run)]" /> },
  hr_zones: { label: 'Zonas de frequência cardíaca', icon: <HeartPulse className="w-4 h-4 text-[var(--run)]" /> },
  total_steps: { label: 'Passos totais', icon: <Footprints className="w-4 h-4 text-[var(--run)]" /> },
};

/* Numa caminhada, "da Corrida" no rótulo estava errado. */
const WALK_LABELS = {
  distance_km: 'Distância da caminhada (km)',
  duration_seconds: 'Duração total da caminhada',
};

/* Uma linha por métrica em falta — o que o painel sempre mostrou. */
function LinhaMetrica({ chave, walk = false, v2 = false }) {
  const base = METRIC_CONFIGS[chave] || { label: chave, icon: <Sparkles className="w-4 h-4 text-[var(--text-3)]" /> };
  const cfg = walk && WALK_LABELS[chave] ? { ...base, label: WALK_LABELS[chave] } : base;
  return (
    <div className={v2 ? 'v2-mm-row' : 'flex items-center gap-2.5 bg-[var(--surface-soft)] rounded-xl px-3 py-2.5 text-xs font-medium text-[var(--text-2)] border border-[var(--border-faint)]'}>
      {cfg.icon}
      <span>{cfg.label}</span>
    </div>
  );
}

export default function MissingMetricsBottomSheet({
  isOpen,
  missingKeys = [],
  sourceApp = null,
  walk = false,
  onAddPhotos,
  onGoManual,
  onProceedAnyway,
  onClose,
  // A corrida já ficou guardada (a análise dos prints grava-a): não se diz «não se guarda».
  saved = false,
}) {
  /* `sourceApp` é a chave gravada em `runs.details.source_app` pela extração
     (ver supabase/functions/_shared/sourceApps.ts). Uma chave que o catálogo
     não conheça — ou nenhuma, nas corridas anteriores a isto existir —
     devolve um grupo só, sem ecrã, que é o texto de hoje. */
  const app = appDaFonte(sourceApp);
  const grupos = agruparCamposPorEcra(sourceApp, missingKeys);
  const temEcras = grupos.some((g) => g.ecra);
  /* Design v2 (2.ª crítica, 2026-11-25): os tokens do v2 (sem caixas dentro de caixas, sem
     maiúsculas, raio 8), e sem a distância e o tempo não há «Prosseguir»: uma corrida sem eles não
     se grava. Na v1, a folha de sempre. */
  const v2 = useDesignV2();
  const semNucleo = v2 && (missingKeys.includes('distance_km') || missingKeys.includes('duration_seconds'));
  const nucleoFalta = missingKeys.includes('distance_km') && missingKeys.includes('duration_seconds')
    ? 'À mão: falta a distância e o tempo.'
    : missingKeys.includes('distance_km') ? 'À mão: falta a distância.' : 'À mão: falta o tempo.';
  const nucleoQue = missingKeys.includes('distance_km') && missingKeys.includes('duration_seconds')
    ? 'a distância e o tempo' : missingKeys.includes('distance_km') ? 'a distância' : 'o tempo';
  const nucleoMsg = saved
    ? `A corrida ficou guardada sem ${nucleoQue}. Junta um print que ${nucleoQue === 'a distância e o tempo' ? 'os' : nucleoQue === 'a distância' ? 'a' : 'o'} mostre ou preenche à mão para a completar.`
    : missingKeys.includes('distance_km') && missingKeys.includes('duration_seconds')
    ? 'Sem a distância e o tempo a corrida não se guarda. Junta um print que os mostre ou preenche à mão.'
    : missingKeys.includes('distance_km')
      ? 'Sem a distância a corrida não se guarda. Junta um print que a mostre ou preenche à mão.'
      : 'Sem o tempo a corrida não se guarda. Junta um print que o mostre ou preenche à mão.';

  return (
    <PremiumModal
      isOpen={isOpen}
      onClose={onClose}
      title="Métricas em falta"
      subtitle="Como gostarias de proceder?"
      icon={Sparkles}
      theme="run"
      variant="bottom-sheet"
      testId="missing-metrics-bottom-sheet"
    >
      {/* Sem zona que rola própria (revisão da análise ao guardar, 6): a 320 px o PremiumModal não a via, e o toque para
          subir nela fechava a folha. Rola a do PremiumModal, que sabe quando o texto está no topo. */}
      <div className="flex flex-col">
        <div data-testid="missing-metrics-body" className={v2 ? 'px-6 py-4 space-y-5 v2-mm-body' : 'px-6 py-4 space-y-5 bg-[var(--surface-soft)]'}>
          {/* Lista de Métricas em Falta */}
          {missingKeys.length > 0 && (
            <div className={v2 ? 'space-y-3' : 'bg-[var(--surface-faint)] border border-[var(--border-glass)] rounded-2xl p-4 space-y-3 shadow-sm'}>
              {v2 ? (
                <h3 className="v2-label v2-mm-t">Métricas sugeridas ({missingKeys.length})</h3>
              ) : (
              <span className="text-[11px] font-bold text-[var(--text-3)] block uppercase tracking-wider">
                Métricas sugeridas ({missingKeys.length}):
              </span>
              )}
              {temEcras ? (
                /* Fonte reconhecida: as métricas agrupam-se pelo PRINT que as
                   traz. O atleta não tem de perceber que a oscilação vertical
                   e o tempo de contacto no solo vivem no mesmo sítio — vê dois
                   ecrãs com nome, em vez de seis campos soltos. */
                <div className="space-y-4">
                  {grupos.map((grupo, i) => (
                    <div key={grupo.ecra ? grupo.ecra.id : `sem-ecra-${i}`} className="space-y-1.5">
                      <p className="text-[11px] text-[var(--text-3)] leading-snug">
                        {grupo.ecra ? (
                          <>
                            O ecrã <span className="font-bold text-[var(--text-2)]">{grupo.ecra.nome}</span>
                            {app ? ` da ${app.nome}` : ''} traz{' '}
                            {grupo.chaves.length === 1 ? 'esta' : `estas ${grupo.chaves.length}`}:
                          </>
                        ) : (
                          <>Estas não vêm de nenhum ecrã que eu conheça:</>
                        )}
                      </p>
                      <div className="space-y-1.5">
                        {grupo.chaves.map((key) => <LinhaMetrica key={key} chave={key} walk={walk} v2={v2} />)}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                /* Fonte desconhecida (ou registo antigo, sem fonte gravada):
                   exatamente o painel de sempre — nunca se inventa o nome de
                   um ecrã de uma app que o catálogo não conhece. */
                <div className="space-y-1.5">
                  {missingKeys.map((key) => <LinhaMetrica key={key} chave={key} walk={walk} v2={v2} />)}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Rodapé Fixo */}
        <div className={v2 ? 'p-4 border-t border-[var(--v2-rule)] shrink-0 flex flex-col gap-2 v2-mm-foot' : 'p-4 border-t border-[var(--border-glass)] bg-[var(--surface-faint)] shrink-0 flex flex-col gap-2'}>
          <div className="flex items-center gap-3">
            <Button
              variant="module"
              moduleColor="var(--mod-corrida-to)"
              onClick={() => {
                onAddPhotos();
                onClose();
              }}
              className="flex-1 text-sm py-3.5"
              icon={<ImagePlus size={18} />}
            >
              Mais prints
            </Button>

            <Button
              variant="light"
              onClick={() => {
                onGoManual();
                onClose();
              }}
              className="text-sm py-3.5 shrink-0 px-5"
              icon={<PencilLine size={16} />}
              aria-describedby={semNucleo ? 'missing-metrics-core-manual' : undefined}
            >
              Preencher à mão
            </Button>
          </div>
          {/* Design v2: junto de «Preencher à mão», qual dos dois falta. */}
          {semNucleo && (
            <p id="missing-metrics-core-manual" className="v2-mm-manual" data-testid="missing-metrics-core-manual">{nucleoFalta}</p>
          )}

          {semNucleo ? (
            <p className="v2-mm-block" role="status" data-testid="missing-metrics-core">{nucleoMsg}</p>
          ) : (
          <button
            type="button"
            onClick={() => {
              onProceedAnyway();
              onClose();
            }}
            className={v2 ? 'v2-mm-proceed' : 'w-full min-h-[44px] text-[var(--text-3)] font-semibold text-[11px] uppercase tracking-wider py-2 flex items-center justify-center gap-1.5 hover:text-[var(--text-2)] transition'}
          >
            <span>Prosseguir sem estas métricas</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
          )}
        </div>
      </div>
    </PremiumModal>
  );
}
