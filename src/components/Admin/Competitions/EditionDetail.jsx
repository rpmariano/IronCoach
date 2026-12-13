import React, { useState } from 'react';
import { Lock, Megaphone, ExternalLink, EyeOff } from 'lucide-react';
import PremiumModal from '../../shared/PremiumModal';
import { setEditionStatus, closeEdition, closeEditionBlocker, editionTodayISO } from '../../../utils/cupAdmin';
import { StatusBadge } from './index';
import RoundsPanel from './RoundsPanel';
import TeamsPanel from './TeamsPanel';
import ClassificationPanel from './ClassificationPanel';
import '../../../styles/v2-folhas.css';
import '../../../styles/v2-admin.css';
import { reportServerError } from '../../../utils/serverError';

const SUB_TABS = [
  { key: 'jornadas', label: 'Jornadas' },
  { key: 'clubes', label: 'Clubes' },
  { key: 'classificacao', label: 'Classificação' },
];

const SPIN = <span className="v2-adm-spin is-current" aria-hidden="true" />;

/* Cabeçalho da edição (competição, edição, época, estado) + as ações de
   estado (§6.1: "Publicar edição", "Voltar a 'por anunciar'" e "Fechar
   edição", as duas últimas com confirmação) + os separadores internos
   Jornadas/Clubes/Classificação. Aberta ↔ Por anunciar alterna-se quantas
   vezes for preciso (pedido do dono, 2026-09-27); Encerrada não tem volta.

   A GUARDA DO FECHO (decisão do dono, 2026-09-27; Fase 4): "Fechar edição"
   fica desativado — com o porquê à vista e ligado ao botão — enquanto a
   edição não tiver jornadas, a última não tiver data ou ainda não tiver
   passado (closeEditionBlocker, a mesma regra do close_edition da M2; o
   servidor recusa na mesma, e o erro dele aparece no diálogo). As jornadas
   chegam do separador Jornadas (o que abre primeiro), a cada leitura dele.
   Classificação (§6.4, §7): o link da geral, a leitura automática, o estado
   do job, os clubes por ligar e o ensaio (ClassificationPanel). */
export default function EditionDetail({ edition, competition, onEditionChanged }) {
  const [subTab, setSubTab] = useState('jornadas');
  const [publishing, setPublishing] = useState(false);
  const [publishError, setPublishError] = useState(null);
  const [closing, setClosing] = useState(false);
  const [closeError, setCloseError] = useState(null);
  const [confirmClose, setConfirmClose] = useState(false);
  const [unpublishing, setUnpublishing] = useState(false);
  const [unpublishError, setUnpublishError] = useState(null);
  const [confirmUnpublish, setConfirmUnpublish] = useState(false);
  // As jornadas, para a guarda do fecho (null = ainda por ler). Chegam do
  // separador Jornadas (o de abertura), a cada leitura dele — sem uma
  // leitura a mais só para isto.
  const [rounds, setRounds] = useState(null);

  const handlePublish = async () => {
    setPublishing(true);
    setPublishError(null);
    const res = await setEditionStatus(edition.id, 'aberta');
    setPublishing(false);
    if (!res.ok) { setPublishError(reportServerError(res.error, 'admin_cup_editiondetail', 'Falha ao publicar a edição.')); return; }
    onEditionChanged?.(res.data);
  };

  // Voltar a esconder: as inscrições novas fecham (enroll_cup só aceita
  // 'aberta') e o convite some a quem não está inscrito; quem já está
  // inscrito continua com o Troféu (shouldShowCupDoor dá 'inscrito' fora de
  // 'encerrada'). Nada se apaga.
  const handleUnpublish = async () => {
    setUnpublishing(true);
    setUnpublishError(null);
    const res = await setEditionStatus(edition.id, 'por_anunciar');
    setUnpublishing(false);
    if (!res.ok) { setUnpublishError(reportServerError(res.error, 'admin_cup_editiondetail', 'Falha ao voltar a "por anunciar".')); return; }
    setConfirmUnpublish(false);
    onEditionChanged?.(res.data);
  };

  const handleClose = async () => {
    setClosing(true);
    setCloseError(null);
    const res = await closeEdition(edition.id);
    setClosing(false);
    if (!res.ok) { setCloseError(reportServerError(res.error, 'admin_cup_editiondetail', 'Falha ao fechar a edição.')); return; }
    setConfirmClose(false);
    onEditionChanged?.({ ...edition, status: 'encerrada', closed_at: res.data?.closed_at || new Date().toISOString() });
  };

  const isClosed = edition.status === 'encerrada';
  const roundLabel = competition?.round_label || 'Jornada';
  // Sem as jornadas lidas (a ler, ou a leitura falhou) o botão fica
  // desativado: fechar é irreversível, e a guarda do servidor só existe com a M2.
  const closeBlocker = rounds
    ? closeEditionBlocker(rounds, editionTodayISO(edition.time_zone), roundLabel)
    : `as ${roundLabel.toLowerCase()}s ainda não foram lidas`;

  return (
    <div className="v2-adm-stack">
      <section className="v2-adm-sec" aria-labelledby="cup-edition-h">
        <div className="v2-adm-row">
          <div className="v2-adm-grow">
            <h2 id="cup-edition-h" className="v2-sec-h is-big">{competition?.name}</h2>
            <p className="v2-adm-m">{edition.edition_no}.ª edição · {edition.season_label}</p>
          </div>
          <StatusBadge status={edition.status} />
        </div>

        {(edition.regulation_url || edition.standings_url || edition.entry_url) && (
          <div className="v2-adm-links">
            {edition.regulation_url && (
              <a href={edition.regulation_url} target="_blank" rel="noopener noreferrer" className="v2-adm-link is-ink">
                <ExternalLink size={14} aria-hidden="true" /> Regulamento
              </a>
            )}
            {edition.standings_url && (
              <a href={edition.standings_url} target="_blank" rel="noopener noreferrer" className="v2-adm-link is-ink">
                <ExternalLink size={14} aria-hidden="true" /> Classificação
              </a>
            )}
            {edition.entry_url && (
              <a href={edition.entry_url} target="_blank" rel="noopener noreferrer" className="v2-adm-link is-ink">
                <ExternalLink size={14} aria-hidden="true" /> Inscrições
              </a>
            )}
          </div>
        )}

        {edition.status === 'por_anunciar' && (
          <div className="v2-adm-stack is-tight">
            <div>
              <button type="button" className="v2-adm-btn is-primary" onClick={handlePublish} disabled={publishing}>
                {publishing ? SPIN : <Megaphone size={16} aria-hidden="true" />}
                {publishing ? 'A publicar…' : 'Publicar edição'}
              </button>
            </div>
            {publishError && <p className="v2-adm-err" role="alert">{publishError}</p>}
          </div>
        )}

        {edition.status === 'aberta' && (
          <div className="v2-adm-actions">
            <button type="button" className="v2-adm-btn" onClick={() => { setUnpublishError(null); setConfirmUnpublish(true); }}>
              <EyeOff size={16} aria-hidden="true" />
              Voltar a "por anunciar"
            </button>
            <button
              type="button"
              className="v2-adm-btn is-danger"
              onClick={() => { setCloseError(null); setConfirmClose(true); }}
              disabled={!!closeBlocker}
              aria-describedby={closeBlocker ? 'edition-close-blocker' : undefined}
              data-testid="edition-close"
            >
              <Lock size={16} aria-hidden="true" />
              Fechar edição
            </button>
          </div>
        )}
        {edition.status === 'aberta' && closeBlocker && (
          <p id="edition-close-blocker" data-testid="edition-close-blocker" className="v2-adm-small">
            Ainda não dá para fechar: {closeBlocker}.
          </p>
        )}

        {isClosed && edition.closed_at && (
          <p className="v2-adm-small">Encerrada a {new Date(edition.closed_at).toLocaleDateString('pt-PT')}.</p>
        )}
      </section>

      <div className="v2-seg" role="group" aria-label="Partes da edição">
        {SUB_TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setSubTab(t.key)}
            className={subTab === t.key ? 'is-on' : undefined}
            aria-current={subTab === t.key ? 'page' : undefined}
          >
            {t.label}
          </button>
        ))}
      </div>

      {subTab === 'jornadas' && (
        <RoundsPanel
          edition={edition}
          competition={competition}
          readOnly={isClosed}
          adapter={edition.results_source === 'adaptador' ? edition.results_adapter || null : null}
          onRoundsChanged={setRounds}
        />
      )}
      {subTab === 'clubes' && (
        <TeamsPanel edition={edition} readOnly={isClosed} />
      )}
      {subTab === 'classificacao' && (
        <ClassificationPanel edition={edition} readOnly={isClosed} onEditionChanged={onEditionChanged} />
      )}

      {confirmUnpublish && (
        <PremiumModal
          isOpen={confirmUnpublish}
          onClose={() => !unpublishing && setConfirmUnpublish(false)}
          title={'Voltar a "por anunciar"'}
          subtitle={`${competition?.short_name} · ${edition.edition_no}.ª edição`}
          icon={EyeOff}
          variant="dialog"
          maxWidth="max-w-sm"
        >
          <div className="v2-fol">
            <p className="v2-fol-p">
              O convite deixa de aparecer a quem ainda não se inscreveu e as inscrições novas
              ficam fechadas. Quem já está inscrito continua a ver o Troféu, as jornadas e a
              Carol: nada se apaga. Quem sair entretanto só se volta a inscrever quando
              publicares de novo.
            </p>
            {unpublishError && <p className="v2-adm-err" role="alert">{unpublishError}</p>}
            <div className="v2-adm-actions is-fill">
              <button type="button" className="v2-fol-btn is-quiet" onClick={() => setConfirmUnpublish(false)} disabled={unpublishing}>
                Cancelar
              </button>
              <button type="button" className="v2-fol-btn" onClick={handleUnpublish} disabled={unpublishing}>
                {unpublishing ? SPIN : <EyeOff size={16} aria-hidden="true" />}
                {unpublishing ? 'A esconder…' : 'Voltar a "por anunciar"'}
              </button>
            </div>
          </div>
        </PremiumModal>
      )}

      {confirmClose && (
        <PremiumModal
          isOpen={confirmClose}
          onClose={() => !closing && setConfirmClose(false)}
          title="Fechar edição"
          subtitle={`${competition?.short_name} · ${edition.edition_no}.ª edição`}
          icon={Lock}
          theme="danger"
          variant="dialog"
          maxWidth="max-w-sm"
        >
          <div className="v2-fol">
            <p className="v2-fol-p">
              Isto marca a edição como <strong>encerrada</strong>, passa as inscrições ativas a
              concluídas, guarda o resumo da época de cada uma e apaga os dorsais e os dados de
              correspondência com a classificação oficial. Não há volta atrás.
            </p>
            <p className="v2-fol-p">
              A classificação geral fica como estiver agora: fecha depois de a da última jornada estar estável (vê
              em Classificação).
            </p>
            {closeError && <p className="v2-adm-err" role="alert">{closeError}</p>}
            <div className="v2-adm-actions is-fill">
              <button type="button" className="v2-fol-btn is-quiet" onClick={() => setConfirmClose(false)} disabled={closing}>
                Cancelar
              </button>
              <button type="button" className="v2-fol-btn is-danger" onClick={handleClose} disabled={closing}>
                {closing ? SPIN : <Lock size={16} aria-hidden="true" />}
                {closing ? 'A fechar…' : 'Fechar edição'}
              </button>
            </div>
          </div>
        </PremiumModal>
      )}
    </div>
  );
}
