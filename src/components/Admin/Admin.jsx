import React, { useState, useEffect } from 'react';
import { supabase } from '../../lib/supabase';
import { useAppStore } from '../../store';
import { LayoutGrid, Users, BarChart3, CircleDollarSign, ScrollText, CheckCircle2, ShieldAlert, Utensils, MessageCircle, FileQuestion, Eye, Check, Bug, RotateCcw, Send, Hourglass, XCircle, Trophy, Trash2, ToggleRight } from 'lucide-react';
import PremiumModal from '../shared/PremiumModal';
import CompetitionsTab from './Competitions';
import CostsTab from './CostsTab';
import FeaturesTab from './FeaturesTab';
import UnknownAppPhoto, { UNKNOWN_APP_BUCKET } from './UnknownAppPhoto';
import { isVideoAttachment } from '../../utils/reportImages';
import '../../styles/v2-components.css';
import '../../styles/v2-folhas.css';
import '../../styles/v2-admin.css';
import { reportServerError } from '../../utils/serverError';

/* O Admin no v2 (lote 3, 2026-12-07): as peças em v2-admin.css (.v2-adm-*), os diálogos com as
   de v2-folhas.css (.v2-fol-*). Os separadores, os relatórios de erros, as imagens desconhecidas,
   as métricas e os registos; os custos, as competições e as funcionalidades vivem à parte. */

const ADMIN_TABS = [
  { key: 'overview', label: 'Visão geral', icon: LayoutGrid },
  { key: 'users', label: 'Utilizadores', icon: Users },
  { key: 'bug_reports', label: 'Relatórios de erros', icon: Bug },
  { key: 'unknown_apps', label: 'Imagens desconhecidas', icon: FileQuestion },
  { key: 'metrics', label: 'Métricas', icon: BarChart3 },
  { key: 'costs', label: 'Custos da IA', icon: CircleDollarSign },
  { key: 'logs', label: 'Registos', icon: ScrollText },
  // Backoffice do Troféu de Cascais e futuras competições por jornadas
  // (specs/trofeu.md §6, Fase 1b) — só is_admin; bug_reviewer nunca vê esta
  // lista (visibleTabs, abaixo, filtra tudo menos 'bug_reports' para ele).
  { key: 'competitions', label: 'Competições', icon: Trophy },
  // Os interruptores por funcionalidade (v1 lite, 2026-11-22) — só is_admin, como o resto.
  { key: 'features', label: 'Funcionalidades', icon: ToggleRight },
];

// Identificador curto e legível do bug ("Bug-001"), a partir do número
// sequencial atribuído pela BD (bug_reports.bug_number) — mais fácil de
// comunicar do que o uuid completo ou um prefixo dele.
function formatBugNumber(n) {
  return `Bug-${String(n).padStart(3, '0')}`;
}

// O plano de cada utilizador, em português (a coluna guarda 'free' / 'pro').
const TIER_LABEL = { free: 'Gratuito', pro: 'Pro' };
// O nível de cada registo (app_logs.level) no ponto da etiqueta.
const LOG_TONE = { error: 'is-danger', success: 'is-ok', warn: 'is-warn', warning: 'is-warn' };

function rangeBounds(rangeStr) {
  const end = new Date().toISOString().slice(0, 10);
  let d = new Date();
  if (rangeStr === 'semana') d.setDate(d.getDate() - 7);
  else if (rangeStr === 'mes') d.setDate(d.getDate() - 30);
  const start = d.toISOString().slice(0, 10);
  return { start, end };
}

export default function Admin() {
  const { profile } = useAppStore();
  const [activeTab, setActiveTab] = useState('overview');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // States for Metrics and Costs
  const [metricsRange, setMetricsRange] = useState('mes');
  const [selectedUserId, setSelectedUserId] = useState('');
  

  // States for Unknown Apps Image Logs
  const [unknownLogs, setUnknownLogs] = useState([]);
  const [unknownLoading, setUnknownLoading] = useState(false);
  const [unknownCategory, setUnknownCategory] = useState('todos');
  const [unknownStatus, setUnknownStatus] = useState('todos');
  const [selectedUnknownLog, setSelectedUnknownLog] = useState(null);
  const [savingLog, setSavingLog] = useState(false);
  const [modalNotes, setModalNotes] = useState('');
  const [modalStatus, setModalStatus] = useState('pending');

  // States for Bug Reports
  const [bugReports, setBugReports] = useState([]);
  const [bugReportsLoading, setBugReportsLoading] = useState(false);
  const [bugReportsStatusFilter, setBugReportsStatusFilter] = useState('open');
  const [selectedBugReport, setSelectedBugReport] = useState(null);
  const [bugReportUpdating, setBugReportUpdating] = useState(false);
  const [bugNotificationMessage, setBugNotificationMessage] = useState('');
  const [bugNotificationSending, setBugNotificationSending] = useState(false);
  const [bugNotifications, setBugNotifications] = useState([]);
  const [bugNotificationsLoading, setBugNotificationsLoading] = useState(false);
  const [bugAttachmentUrls, setBugAttachmentUrls] = useState([]);

  useEffect(() => {
    if (profile?.is_admin) { loadAdminData(); return; }
    // 2026-09-26: um bug_reviewer puro (sem is_admin) nunca chamava
    // loadAdminData — o ecrã ficava preso no spinner de "A carregar dados
    // de administração..." para sempre (canAccessAdmin deixa-o passar, mas
    // `loading` nunca virava false). A aba dele é sempre 'bug_reports', que
    // não olha para `data`; só precisa de `loading=false` para lá chegar,
    // sem pedir dados de admin (users, app_logs, meals, coach_messages) a
    // que não tem — nem devia ter — acesso.
    if (profile?.bug_reviewer) {
      setData({ users: [], logs: [], meals: [], coachMsgs: [] });
      setLoading(false);
    }
  }, [profile]);

  useEffect(() => {
    if (!profile?.is_admin || activeTab !== 'unknown_apps') return;
    loadUnknownLogs();
  }, [activeTab, profile]);

  useEffect(() => {
    if ((!profile?.is_admin && !profile?.bug_reviewer)) return;
    const bugReviewerMode = (profile?.bug_reviewer === true) && !profile?.is_admin;
    if (bugReviewerMode || activeTab === 'bug_reports') {
      loadBugReports();
    }
  }, [activeTab, profile]);

  const loadBugReports = async () => {
    setBugReportsLoading(true);
    try {
      const { data: reports, error } = await supabase
        .from('bug_reports')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(300);
      if (error) throw error;
      setBugReports(reports || []);
    } catch (err) {
      console.error('Error loading bug reports:', err);
      setBugReports([]);
    } finally {
      setBugReportsLoading(false);
    }
  };

  const loadBugNotifications = async (reportId) => {
    setBugNotificationsLoading(true);
    try {
      const { data: notifications, error } = await supabase
        .from('bug_notifications')
        .select('*')
        .eq('bug_report_id', reportId)
        .order('created_at', { ascending: false });
      if (error) throw error;
      setBugNotifications(notifications || []);
    } catch (err) {
      console.error('Error loading bug notifications:', err);
      setBugNotifications([]);
    } finally {
      setBugNotificationsLoading(false);
    }
  };

  // O bucket 'bug-report-photos' é privado (pode conter dados pessoais do
  // atleta) — attachment_urls guarda CAMINHOS no storage, não URLs
  // acessíveis diretamente. Aqui geram-se URLs assinadas, válidas por 1h,
  // só quando o admin/revisor abre o detalhe do report.
  const loadBugAttachments = async (paths) => {
    if (!paths || paths.length === 0) {
      setBugAttachmentUrls([]);
      return;
    }
    try {
      const results = await Promise.all(
        paths.map(path => supabase.storage.from('bug-report-photos').createSignedUrl(path, 3600))
      );
      // Com o caminho ao lado: um anexo antigo em vídeo mostra-se num <video>, não num <img>.
      setBugAttachmentUrls(results.map((r, i) => (r.data?.signedUrl ? { url: r.data.signedUrl, path: paths[i] } : null)).filter(Boolean));
    } catch (err) {
      console.error('Error creating signed urls for bug attachments:', err);
      setBugAttachmentUrls([]);
    }
  };

  const closeBugDetail = () => {
    setSelectedBugReport(null);
    setBugAttachmentUrls([]);
    setBugNotifications([]);
    setBugNotificationMessage('');
  };

  const handleToggleBugReportStatus = async (report) => {
    const nextStatus = report.status === 'resolved' ? 'open' : 'resolved';
    setBugReportUpdating(true);
    try {
      const patch = {
        status: nextStatus,
        resolved_at: nextStatus === 'resolved' ? new Date().toISOString() : null,
        resolved_by: nextStatus === 'resolved' ? (profile?.id || null) : null,
      };
      const { error } = await supabase.from('bug_reports').update(patch).eq('id', report.id);
      if (error) throw error;

      setBugReports(prev => prev.map(r => r.id === report.id ? { ...r, ...patch } : r));
      // Ação concluída: o detalhe fecha-se e o novo estado fica visível no
      // cartão da lista. Só fecha se o modal estiver aberto NESTE report —
      // o mesmo handler serve os botões da lista, onde não há nada aberto.
      setSelectedBugReport(prev => {
        if (prev && prev.id === report.id) {
          setBugAttachmentUrls([]);
          setBugNotifications([]);
          setBugNotificationMessage('');
          return null;
        }
        return prev;
      });
    } catch (err) {
      console.error('Error updating bug report:', err);
      alert('Falha ao atualizar o estado do report.');
    } finally {
      setBugReportUpdating(false);
    }
  };

  const handleSendBugNotification = async (report) => {
    const trimmed = bugNotificationMessage.trim();
    if (!trimmed) {
      alert('Escreve uma mensagem antes de enviar.');
      return;
    }
    if (!report.user_id) {
      alert('Não é possível enviar notificação a um utilizador eliminado.');
      return;
    }

    setBugNotificationSending(true);
    try {
      const { error } = await supabase.from('bug_notifications').insert({
        bug_report_id: report.id,
        user_id: report.user_id,
        message: trimmed,
        notification_type: 'request_testing',
      });
      if (error) {
        console.error('Supabase error details:', error);
        throw Object.assign(error, { source: 'insert bug_notifications' });
      }

      alert('Notificação enviada com sucesso!');
      // Mensagem enviada: o detalhe fecha-se, como no marcar-resolvido.
      closeBugDetail();
    } catch (err) {
      console.error('[BugNotification] Erro ao enviar:', err);
      alert(reportServerError(err, 'admin_bug_notification', 'Não consegui enviar a notificação. Tenta outra vez.', { bugReportId: report.id }));
    } finally {
      setBugNotificationSending(false);
    }
  };

  const loadUnknownLogs = async () => {
    setUnknownLoading(true);
    try {
      const { data: logs, error } = await supabase
        .from('unknown_app_image_logs')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(300);
      if (error) throw error;
      setUnknownLogs(logs || []);
    } catch (err) {
      console.error('Error loading unknown app logs:', err);
      setUnknownLogs([]);
    } finally {
      setUnknownLoading(false);
    }
  };

  const handleOpenUnknownModal = (logItem) => {
    setSelectedUnknownLog(logItem);
    setModalStatus(logItem.status || 'pending');
    setModalNotes(logItem.admin_notes || '');
  };

  const handleSaveUnknownLog = async () => {
    if (!selectedUnknownLog) return;
    setSavingLog(true);
    try {
      const { error } = await supabase
        .from('unknown_app_image_logs')
        .update({
          status: modalStatus,
          admin_notes: modalNotes,
        })
        .eq('id', selectedUnknownLog.id);
      if (error) throw error;

      setUnknownLogs(prev => prev.map(item => item.id === selectedUnknownLog.id ? { ...item, status: modalStatus, admin_notes: modalNotes } : item));
      setSelectedUnknownLog(null);
    } catch (err) {
      console.error('Error saving unknown log:', err);
      alert('Falha ao guardar alterações no log.');
    } finally {
      setSavingLog(false);
    }
  };

  /* Apagar um registo de app desconhecida (auditoria de segurança, 2026-11-14): sai também o
     print do storage — antes ficava lá para sempre, órfão. Primeiro a imagem: se falhar, a
     linha fica e o admin pode tentar de novo (ao contrário, um print com dados de saúde ficava
     no bucket sem nada que o apontasse). Uma imagem que já não existe não impede apagar. */
  const handleDeleteUnknownLog = async () => {
    const log = selectedUnknownLog;
    if (!log) return;
    if (!window.confirm('Apagar este registo e a imagem? Não dá para desfazer.')) return;
    setSavingLog(true);
    try {
      if (log.image_path) {
        const bucket = supabase.storage.from(UNKNOWN_APP_BUCKET);
        const { data: removed, error: removeError } = await bucket.remove([log.image_path]);
        if (removeError) throw removeError;
        /* A RLS a recusar o DELETE não dá erro: o remove devolve data: [] (revisão do 9a8b5e88).
           Sem o objeto na resposta, só se apaga a linha se a imagem já não existir — um URL
           assinado que falha com «not found». Se ela ainda lá está, a linha fica. */
        if (!Array.isArray(removed) || removed.length === 0) {
          const { error: signError } = await bucket.createSignedUrl(log.image_path, 60);
          const gone = signError && (String(signError.statusCode ?? signError.status ?? '') === '404' || /not.?found/i.test(String(signError.message || '')));
          if (!gone) throw new Error('A imagem não foi apagada do storage.');
        }
      }
      const { error } = await supabase.from('unknown_app_image_logs').delete().eq('id', log.id);
      if (error) throw error;
      setUnknownLogs(prev => prev.filter(item => item.id !== log.id));
      setSelectedUnknownLog(null);
    } catch (err) {
      console.error('Error deleting unknown log:', err);
      alert('Falha ao apagar o registo.');
    } finally {
      setSavingLog(false);
    }
  };

  const loadAdminData = async () => {
    setLoading(true);
    setError(null);
    try {
      // Carregar utilizadores via RPC e outras métricas
      const [usersRes, logsRes, mealsRes, coachRes] = await Promise.all([
        supabase.rpc('admin_list_users'),
        supabase.from('app_logs').select('*').order('created_at', { ascending: false }).limit(300),
        supabase.from('meals').select('id, user_id, date, meal_type, created_at'),
        supabase.from('coach_messages').select('id, user_id, role, created_at')
      ]);

      // De onde veio o erro (lote 7): vai para o meta do app_logs com o código e a mensagem.
      const fail = (e, source) => { throw Object.assign(e, { source }); };
      if (usersRes.error) fail(usersRes.error, 'rpc admin_list_users');
      if (logsRes.error) fail(logsRes.error, 'select app_logs');
      if (mealsRes.error) fail(mealsRes.error, 'select meals');
      if (coachRes.error) fail(coachRes.error, 'select coach_messages');

      setData({
        users: usersRes.data || [],
        logs: logsRes.data || [],
        meals: mealsRes.data || [],
        coachMsgs: coachRes.data || []
      });
    } catch (err) {
      console.error('Error loading admin data:', err);
      // Lote 7: nunca o erro cru do servidor («permission denied for function …»); o detalhe vai
      // para app_logs (nível 'error').
      setError(reportServerError(err, 'admin_load', 'Não consegui carregar a administração. Tenta outra vez.'));
    } finally {
      setLoading(false);
    }
  };

  // Verificar permissões: admin completo ou bug_reviewer
  const isBugReviewer = (profile?.bug_reviewer === true) && !profile?.is_admin;
  const canAccessAdmin = (profile?.is_admin === true) || (profile?.bug_reviewer === true);

  if (!canAccessAdmin) {
    return (
      <div className="v2-adm-gate">
        <ShieldAlert size={40} aria-hidden="true" />
        <p className="v2-adm-p">Acesso negado. Esta área é reservada a administradores e revisores.</p>
      </div>
    );
  }

  // Se for bug_reviewer, forçar aba de bugs
  const displayedTab = isBugReviewer ? 'bug_reports' : activeTab;

  if (loading) {
    return (
      <div className="v2-adm-gate" role="status">
        <span className="v2-adm-spin is-big" aria-hidden="true" />
        <p className="v2-adm-p">A carregar os dados de administração…</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="v2-adm">
        <section className="v2-adm-sec v2-adm-center" role="alert">
          <p className="v2-adm-err">{error}</p>
          <div><button type="button" onClick={loadAdminData} className="v2-adm-btn">Tentar novamente</button></div>
        </section>
      </div>
    );
  }

  const { users, logs, meals, coachMsgs } = data;

  // Overview calculations
  const today = new Date().toISOString().slice(0, 10);
  const logsToday = logs.filter(l => (l.created_at || '').slice(0, 10) === today);
  const errorsToday = logsToday.filter(l => l.level === 'error').length;
  const successToday = logsToday.filter(l => l.level === 'success').length;

  // Filtrar abas: bug_reviewer só vê bugs
  const visibleTabs = isBugReviewer
    ? ADMIN_TABS.filter(t => t.key === 'bug_reports')
    : ADMIN_TABS;

  return (
    <div className="v2-adm fade-in" data-testid="admin-screen">

      {/* Faixa do revisor de bugs */}
      {isBugReviewer && (
        <p className="v2-adm-banner">
          <i aria-hidden="true" />
          Modo revisor de bugs: acesso limitado aos relatórios de erros
        </p>
      )}

      {/* Os separadores (deslizam na horizontal) */}
      <nav className="v2-adm-tabs" aria-label="Secções da administração">
        {visibleTabs.map(t => (
          <button
            key={t.key}
            type="button"
            onClick={() => !isBugReviewer && setActiveTab(t.key)}
            disabled={isBugReviewer}
            className="v2-adm-tab"
            aria-current={displayedTab === t.key ? 'page' : undefined}
          >
            <t.icon size={16} aria-hidden="true" /> {t.label}
          </button>
        ))}
      </nav>

      {displayedTab === 'overview' && (
        <div className="v2-adm-stack">
          <div className="v2-adm-stats">
            <div className="v2-adm-stat">
              <span className="v2-adm-stat-l">Utilizadores registados</span>
              <b className="v2-num">{users.length}</b>
            </div>
            <div className="v2-adm-stat">
              <span className="v2-adm-stat-l">Refeições registadas</span>
              <b className="v2-num">{meals.length}</b>
            </div>
            <div className="v2-adm-stat">
              <span className="v2-adm-stat-l">Mensagens à Carol</span>
              <b className="v2-num">{coachMsgs.filter(m => m.role === 'user').length}</b>
            </div>
            <div className="v2-adm-stat">
              <span className="v2-adm-stat-l">Eventos hoje</span>
              <b className="v2-num">{logsToday.length}</b>
              <small><span className="v2-num">{successToday}</span> com sucesso · <span className="v2-num">{errorsToday}</span> com erro</small>
            </div>
          </div>

          <section className="v2-adm-sec">
            <div className="v2-adm-head">
              <div>
                <h2 className="v2-sec-h">Estado do sistema</h2>
                <span className="v2-adm-tag is-ok">
                  Operacional
                </span>
              </div>
              <button type="button" onClick={loadAdminData} className="v2-adm-btn">
                <RotateCcw size={16} aria-hidden="true" /> Atualizar
              </button>
            </div>
          </section>
        </div>
      )}

      {displayedTab === 'users' && (
        users.length === 0 ? (
          <p className="v2-adm-empty">Nenhum utilizador encontrado.</p>
        ) : (
          <ul className="v2-adm-list" aria-label="Utilizadores">
            {[...users].sort((a, b) => (b.created_at || '').localeCompare(a.created_at || '')).map(u => {
              const mealCount = meals.filter(m => m.user_id === u.id).length;
              const msgCount = coachMsgs.filter(m => m.user_id === u.id && m.role === 'user').length;

              return (
                <li key={u.id}>
                  <div className="v2-adm-row">
                    <div className="v2-adm-grow">
                      <p className="v2-adm-t v2-adm-trunc">{u.display_name || u.email}</p>
                      <p className="v2-adm-m v2-adm-trunc">{u.email}</p>
                      <p className="v2-adm-m">Criado a {new Date(u.created_at).toLocaleDateString('pt-PT')}</p>
                    </div>
                    <div className="v2-adm-side">
                      <span className={`v2-adm-tag ${u.tier === 'pro' ? 'is-ok' : ''}`}>{TIER_LABEL[u.tier] || u.tier || TIER_LABEL.free}</span>
                      <span className="v2-adm-meta">
                        <span title="Refeições"><Utensils size={12} aria-hidden="true" /> <span className="v2-num">{mealCount}</span><span className="sr-only"> refeições</span></span>
                        <span title="Mensagens à Carol"><MessageCircle size={12} aria-hidden="true" /> <span className="v2-num">{msgCount}</span><span className="sr-only"> mensagens à Carol</span></span>
                      </span>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )
      )}

      {displayedTab === 'bug_reports' && (() => {
        const filtered = bugReports.filter(item => bugReportsStatusFilter === 'todos' || item.status === bugReportsStatusFilter);
        const openCount = bugReports.filter(r => r.status !== 'resolved').length;
        const filters = [
          { key: 'open', label: `Abertos${openCount ? ` (${openCount})` : ''}` },
          { key: 'resolved', label: 'Resolvidos' },
          { key: 'todos', label: 'Todos' },
        ];

        return (
          <div className="v2-adm-stack">
            <div className="v2-seg v2-adm-seg" role="group" aria-label="Estado dos relatórios">
              {filters.map(s => (
                <button
                  key={s.key}
                  type="button"
                  onClick={() => setBugReportsStatusFilter(s.key)}
                  className={bugReportsStatusFilter === s.key ? 'is-on' : undefined}
                  aria-pressed={bugReportsStatusFilter === s.key}
                >
                  {s.label}
                </button>
              ))}
            </div>

            {bugReportsLoading ? (
              <p className="v2-adm-loading" role="status"><span className="v2-adm-spin" aria-hidden="true" /> A carregar os relatórios…</p>
            ) : filtered.length === 0 ? (
              <p className="v2-adm-empty">Nenhum relatório de erro com este filtro.</p>
            ) : (
              <ul className="v2-adm-list" aria-label="Relatórios de erros">
                {filtered.map(item => (
                  <li key={item.id}>
                    <div className="v2-adm-row">
                      <div className="v2-adm-grow">
                        <p className="v2-adm-t">
                          {item.title} <small className="v2-num">{formatBugNumber(item.bug_number)}</small>
                        </p>
                        <p className="v2-adm-m">
                          {item.user_name || item.user_email || 'Utilizador desconhecido'} · {item.page} · {new Date(item.created_at).toLocaleString('pt-PT')}
                        </p>
                      </div>
                      <span className={`v2-adm-tag ${item.status === 'resolved' ? 'is-ok' : 'is-warn'}`}>
                        {item.status === 'resolved' ? 'Resolvido' : 'Aberto'}
                      </span>
                    </div>

                    <p className="v2-adm-p v2-adm-clamp">{item.description}</p>

                    <div className="v2-adm-actions is-fill">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedBugReport(item);
                          loadBugNotifications(item.id);
                          loadBugAttachments(item.attachment_urls);
                        }}
                        className="v2-adm-btn"
                      >
                        <Eye size={16} aria-hidden="true" /> Ver detalhes
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleBugReportStatus(item)}
                        disabled={bugReportUpdating}
                        className="v2-adm-btn"
                      >
                        {item.status === 'resolved'
                          ? <><RotateCcw size={16} aria-hidden="true" /> Reabrir</>
                          : <><Check size={16} aria-hidden="true" /> Marcar como resolvido</>}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}

            {/* O detalhe de um relatório */}
            {selectedBugReport && (
              <PremiumModal
                isOpen={!!selectedBugReport}
                onClose={closeBugDetail}
                title={selectedBugReport.title}
                subtitle={
                  <>
                    {formatBugNumber(selectedBugReport.bug_number)} · {selectedBugReport.page} ·{' '}
                    {new Date(selectedBugReport.created_at).toLocaleString('pt-PT')} ·{' '}
                    <strong>
                      {selectedBugReport.user_email || selectedBugReport.user_name || 'desconhecido'}
                    </strong>
                  </>
                }
                icon={Bug}
                theme="warning"
                variant="dialog"
                maxWidth="max-w-lg"
              >
                <div className="v2-fol">
                  <div>
                    <p className="v2-fol-h">Descrição</p>
                    <p className="v2-adm-quote">{selectedBugReport.description}</p>
                  </div>

                  {selectedBugReport.attachment_urls && selectedBugReport.attachment_urls.length > 0 && (
                    <div className="v2-adm-stack is-tight">
                      <p className="v2-fol-h">Anexos (<span className="v2-num">{selectedBugReport.attachment_urls.length}</span>)</p>
                      {bugAttachmentUrls.length === 0 ? (
                        <p className="v2-fol-note">A gerar os links de acesso…</p>
                      ) : (
                        /* Auditoria M4: o anexo abre aqui, num <img>, e não numa aba nova com o
                           URL assinado (que ficava no histórico do browser). */
                        bugAttachmentUrls.map(({ url, path }, idx) => (
                          isVideoAttachment(path) ? (
                            <video key={idx} src={url} controls preload="metadata" aria-label={`Anexo ${idx + 1}`} data-testid="bug-attachment"
                              className="v2-adm-media" />
                          ) : (
                            <img key={idx} src={url} alt={`Anexo ${idx + 1} do relatório`} data-testid="bug-attachment" loading="lazy"
                              className="v2-adm-media" />
                          )
                        ))
                      )}
                    </div>
                  )}

                  {selectedBugReport.status === 'resolved' && selectedBugReport.resolved_at && (
                    <p className="v2-adm-okmsg">
                      Resolvido a {new Date(selectedBugReport.resolved_at).toLocaleString('pt-PT')}
                    </p>
                  )}

                  {/* Notificações enviadas e respostas */}
                  {bugNotifications.length > 0 && (
                    <div className="v2-adm-sep">
                      <p className="v2-fol-h">Notificações enviadas e respostas</p>
                      <ul className="v2-adm-rows v2-adm-history">
                        {bugNotifications.map(notif => (
                          <li key={notif.id}>
                            <p className="v2-adm-said"><Send size={13} aria-hidden="true" /> Notificação enviada</p>
                            <p className="v2-adm-p is-ink">{notif.message}</p>
                            <p className="v2-adm-small">{new Date(notif.created_at).toLocaleString('pt-PT')}</p>

                            {notif.response_status ? (
                              <>
                                <p className={`v2-adm-said ${notif.response_status === 'ok' ? 'is-ok' : 'is-danger'}`}>
                                  {notif.response_status === 'ok'
                                    ? <><CheckCircle2 size={13} aria-hidden="true" /> Funciona</>
                                    : <><XCircle size={13} aria-hidden="true" /> Não funciona</>}
                                </p>
                                {notif.response_message && <p className="v2-adm-p is-ink">{notif.response_message}</p>}
                                <p className="v2-adm-small">{new Date(notif.responded_at).toLocaleString('pt-PT')}</p>
                              </>
                            ) : (
                              <p className="v2-adm-said"><Hourglass size={13} aria-hidden="true" /> À espera de resposta</p>
                            )}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}


                  <div className="v2-adm-field v2-adm-sep">
                    <label htmlFor="bug-notify-msg" className="v2-adm-label">Pedir ao utilizador para testar de novo</label>
                    <textarea
                      id="bug-notify-msg"
                      rows={2}
                      value={bugNotificationMessage}
                      onChange={(e) => setBugNotificationMessage(e.target.value)}
                      placeholder="Ex.: Já corrigimos o problema. Podes testar de novo?"
                      className="v2-adm-input is-short"
                      disabled={bugNotificationSending || !selectedBugReport.user_id}
                    />
                    {!selectedBugReport.user_id && (
                      <p className="v2-adm-err">Utilizador eliminado: não é possível enviar a notificação.</p>
                    )}
                  </div>

                  <div className="v2-adm-actions is-fill">
                    <button
                      type="button"
                      className="v2-fol-btn is-quiet"
                      onClick={() => handleToggleBugReportStatus(selectedBugReport)}
                      disabled={bugReportUpdating}
                    >
                      {bugReportUpdating
                        ? <span className="v2-adm-spin is-current" aria-hidden="true" />
                        : (selectedBugReport.status === 'resolved' ? <RotateCcw size={16} aria-hidden="true" /> : <Check size={16} aria-hidden="true" />)}
                      {bugReportUpdating ? 'A atualizar…' : (selectedBugReport.status === 'resolved' ? 'Reabrir' : 'Marcar como resolvido')}
                    </button>
                    <button
                      type="button"
                      className="v2-fol-btn"
                      onClick={() => handleSendBugNotification(selectedBugReport)}
                      disabled={bugNotificationSending || !selectedBugReport.user_id || !bugNotificationMessage.trim()}
                    >
                      {bugNotificationSending ? <span className="v2-adm-spin is-current" aria-hidden="true" /> : <Send size={16} aria-hidden="true" />}
                      {bugNotificationSending ? 'A enviar…' : 'Enviar a notificação'}
                    </button>
                  </div>
                </div>
              </PremiumModal>
            )}
          </div>
        );
      })()}

      {displayedTab === 'unknown_apps' && (() => {
        const filtered = unknownLogs.filter(item => {
          if (unknownCategory !== 'todos' && item.category !== unknownCategory) return false;
          if (unknownStatus !== 'todos' && item.status !== unknownStatus) return false;
          return true;
        });

        const categoryLabels = { run: 'Corrida', gym: 'Ginásio', body: 'Corpo' };
        const statusLabels = { pending: 'Pendente', reviewed: 'Revisto', mapped: 'Mapeado', ignored: 'Ignorado' };
        const statusTone = { pending: 'is-warn', reviewed: 'is-run', mapped: 'is-ok', ignored: '' };

        return (
          <div className="v2-adm-stack">
            {/* Filtro da categoria */}
            <div className="v2-seg v2-adm-seg" role="group" aria-label="Categoria">
              {[
                { key: 'todos', label: 'Todas' },
                { key: 'run', label: 'Corrida' },
                { key: 'gym', label: 'Ginásio' },
                { key: 'body', label: 'Corpo' }
              ].map(c => (
                <button
                  key={c.key}
                  type="button"
                  onClick={() => setUnknownCategory(c.key)}
                  className={unknownCategory === c.key ? 'is-on' : undefined}
                  aria-pressed={unknownCategory === c.key}
                >
                  {c.label}
                </button>
              ))}
            </div>

            {/* Filtro do estado */}
            <div className="v2-seg v2-adm-seg" role="group" aria-label="Estado">
              {[
                { key: 'todos', label: 'Todos' },
                { key: 'pending', label: 'Pendentes' },
                { key: 'reviewed', label: 'Revistos' },
                { key: 'mapped', label: 'Mapeados' },
                { key: 'ignored', label: 'Ignorados' }
              ].map(s => (
                <button
                  key={s.key}
                  type="button"
                  onClick={() => setUnknownStatus(s.key)}
                  className={unknownStatus === s.key ? 'is-on' : undefined}
                  aria-pressed={unknownStatus === s.key}
                >
                  {s.label}
                </button>
              ))}
            </div>

            {unknownLoading ? (
              <p className="v2-adm-loading" role="status"><span className="v2-adm-spin" aria-hidden="true" /> A carregar as imagens de apps desconhecidas…</p>
            ) : filtered.length === 0 ? (
              <p className="v2-adm-empty">Nenhum print de app desconhecida com estes filtros.</p>
            ) : (
              <ul className="v2-adm-list" aria-label="Imagens desconhecidas">
                {filtered.map(item => (
                  <li key={item.id}>
                    <div className="v2-adm-row is-center">
                      <UnknownAppPhoto path={item.image_path} variant="thumb" />
                      <div className="v2-adm-grow">
                        <p className="v2-adm-t v2-adm-trunc">
                          {item.detected_app_guess ? `Palpite: ${item.detected_app_guess}` : 'App não identificada'}
                        </p>
                        <p className="v2-adm-m">
                          {categoryLabels[item.category] || item.category} · {new Date(item.created_at).toLocaleString('pt-PT')}
                        </p>
                        {item.admin_notes && (
                          <p className="v2-adm-m v2-adm-trunc">Nota: {item.admin_notes}</p>
                        )}
                      </div>
                      <span className={`v2-adm-tag ${statusTone[item.status] ?? statusTone.pending}`}>
                        {statusLabels[item.status] || item.status}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleOpenUnknownModal(item)}
                      className="v2-adm-btn is-wide"
                    >
                      <Eye size={16} aria-hidden="true" /> Ver a imagem e os detalhes
                    </button>
                  </li>
                ))}
              </ul>
            )}

            {/* A inspeção de uma imagem */}
            {selectedUnknownLog && (() => {
              return (
                <PremiumModal
                  isOpen={!!selectedUnknownLog}
                  onClose={() => setSelectedUnknownLog(null)}
                  title="Imagem desconhecida"
                  subtitle={`${categoryLabels[selectedUnknownLog.category] || selectedUnknownLog.category} · ${new Date(selectedUnknownLog.created_at).toLocaleString('pt-PT')}`}
                  icon={FileQuestion}
                  theme="info"
                  variant="dialog"
                  maxWidth="max-w-lg"
                >
                  <div className="v2-fol">
                    {/* O print */}
                    <div className="v2-adm-shot">
                      <UnknownAppPhoto path={selectedUnknownLog.image_path} variant="modal" />
                    </div>

                    {/* O que se conseguiu extrair */}
                    <div>
                      <p className="v2-fol-h">Resultado extraído (o melhor possível)</p>
                      <pre className="v2-adm-pre">
                        {JSON.stringify(selectedUnknownLog.best_effort_result, null, 2)}
                      </pre>
                    </div>

                    {/* O estado e as notas do admin */}
                    <div className="v2-adm-stack v2-adm-sep">
                      <div className="v2-adm-field">
                        <label htmlFor="unknown-log-status" className="v2-adm-label">Estado do mapeamento</label>
                        <select
                          id="unknown-log-status"
                          value={modalStatus}
                          onChange={(e) => setModalStatus(e.target.value)}
                          className="v2-adm-input"
                        >
                          <option value="pending">Pendente (à espera de revisão)</option>
                          <option value="reviewed">Revisto (analisado por um admin)</option>
                          <option value="mapped">Mapeado (padrão novo na base de dados)</option>
                          <option value="ignored">Ignorado (descartado)</option>
                        </select>
                      </div>

                      <div className="v2-adm-field">
                        <label htmlFor="unknown-log-notes" className="v2-adm-label">Notas da administração</label>
                        <textarea
                          id="unknown-log-notes"
                          rows={2}
                          value={modalNotes}
                          onChange={(e) => setModalNotes(e.target.value)}
                          placeholder="Ex.: Ecrã de resumo da app Suunto."
                          className="v2-adm-input is-short"
                        />
                      </div>

                      <button
                        type="button"
                        onClick={handleDeleteUnknownLog}
                        disabled={savingLog}
                        data-testid="unknown-log-delete"
                        className="v2-fol-btn is-danger-quiet"
                      >
                        <Trash2 size={16} aria-hidden="true" /> Apagar o registo e a imagem
                      </button>

                      <div className="v2-adm-actions is-fill">
                        <button type="button" className="v2-fol-btn is-quiet" onClick={() => setSelectedUnknownLog(null)}>
                          Cancelar
                        </button>
                        <button type="button" className="v2-fol-btn" onClick={handleSaveUnknownLog} disabled={savingLog}>
                          {savingLog ? <span className="v2-adm-spin is-current" aria-hidden="true" /> : <Check size={16} aria-hidden="true" />}
                          {savingLog ? 'A guardar…' : 'Guardar as alterações'}
                        </button>
                      </div>
                    </div>
                  </div>
                </PremiumModal>
              );
            })()}
          </div>
        );
      })()}

      {displayedTab === 'metrics' && (() => {
        const { start, end } = rangeBounds(metricsRange);
        const scopeMeals = meals.filter(m => m.date >= start && m.date <= end && (!selectedUserId || m.user_id === selectedUserId));
        const scopeMsgs = coachMsgs.filter(m => m.role === 'user' && (m.created_at || '').slice(0, 10) >= start && (m.created_at || '').slice(0, 10) <= end && (!selectedUserId || m.user_id === selectedUserId));
        const activeUsers = new Set(scopeMeals.map(m => m.user_id).concat(scopeMsgs.map(m => m.user_id))).size;

        return (
          <div className="v2-adm-stack">
            <div className="v2-seg" role="group" aria-label="Período">
              {['hoje', 'semana', 'mes'].map(r => (
                <button key={r} type="button" onClick={() => setMetricsRange(r)}
                  className={metricsRange === r ? 'is-on' : undefined} aria-pressed={metricsRange === r}>
                  {r === 'hoje' ? 'Hoje' : r === 'semana' ? 'Esta semana' : 'Este mês'}
                </button>
              ))}
            </div>

            <select value={selectedUserId} onChange={e => setSelectedUserId(e.target.value)}
              className="v2-adm-input" aria-label="Utilizador">
              <option value="">Todos os utilizadores</option>
              {users.map(u => (
                <option key={u.id} value={u.id}>{u.display_name || u.email}</option>
              ))}
            </select>

            <div className="v2-adm-stats is-3">
              <div className="v2-adm-stat">
                <b className="v2-num">{scopeMeals.length}</b>
                <span className="v2-adm-stat-l">Refeições</span>
              </div>
              <div className="v2-adm-stat">
                <b className="v2-num">{scopeMsgs.length}</b>
                <span className="v2-adm-stat-l">Mensagens à Carol</span>
              </div>
              <div className="v2-adm-stat">
                <b className="v2-num">{selectedUserId ? 1 : activeUsers}</b>
                <span className="v2-adm-stat-l">Utilizadores ativos</span>
              </div>
            </div>

            <section className="v2-adm-sec">
              <h2 className="v2-sec-h"><BarChart3 size={16} aria-hidden="true" /> Atividade por dia</h2>
              <p className="v2-adm-p">Ainda sem gráfico por dia. Por agora, vê os totais acima.</p>
            </section>
          </div>
        );
      })()}

      {/* Custos da IA: filtros, custo por utilizador e simulação de preço
          (auditoria de 2026-09-27, ver utils/aiCosts.js). */}
      {displayedTab === 'costs' && <CostsTab users={users} />}

      {displayedTab === 'competitions' && <CompetitionsTab />}

      {displayedTab === 'features' && <FeaturesTab users={users} />}

      {displayedTab === 'logs' && (
        logs.length === 0 ? (
          <p className="v2-adm-empty">Sem registos recentes.</p>
        ) : (
          <ul className="v2-adm-list" aria-label="Registos">
            {logs.map(l => (
              <li key={l.id}>
                <div className="v2-adm-row">
                  {/* A coluna é `event` (app_logs não tem `module`): o cabeçalho
                      saía "[]" em todas as linhas. */}
                  <span className={`v2-adm-tag ${LOG_TONE[l.level] || ''}`}>{l.event || 'sem evento'}</span>
                  <span className="v2-adm-small v2-num">{new Date(l.created_at).toLocaleTimeString('pt-PT')}</span>
                </div>
                <p className="v2-adm-log-msg">{l.message}</p>
                {l.meta && <p className="v2-adm-log-meta">{JSON.stringify(l.meta)}</p>}
              </li>
            ))}
          </ul>
        )
      )}
    </div>
  );
}
