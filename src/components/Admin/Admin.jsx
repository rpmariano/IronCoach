import React, { useState, useEffect } from 'react';
import { supabase } from '../../lib/supabase';
import { useAppStore } from '../../store';
import { LayoutGrid, Users, BarChart3, CircleDollarSign, ScrollText, CheckCircle2, ShieldAlert, Utensils, Activity, FileQuestion, Eye, Check, Filter, Bug, RotateCcw, Send, User, Hourglass, XCircle, Trophy, Trash2, ToggleRight } from 'lucide-react';
import CarolIcon from '../Coach/CarolIcon';
import PremiumModal from '../shared/PremiumModal';
import Button from '../shared/Button';
import CompetitionsTab from './Competitions';
import CostsTab from './CostsTab';
import FeaturesTab from './FeaturesTab';
import UnknownAppPhoto, { UNKNOWN_APP_BUCKET } from './UnknownAppPhoto';
import { isVideoAttachment } from '../../utils/reportImages';

const ADMIN_TABS = [
  { key: 'overview', label: 'Visão Geral', icon: LayoutGrid },
  { key: 'users', label: 'Utilizadores', icon: Users },
  { key: 'bug_reports', label: 'Reports de Erros', icon: Bug },
  { key: 'unknown_apps', label: 'Imagens Desconhecidas', icon: FileQuestion },
  { key: 'metrics', label: 'Métricas', icon: BarChart3 },
  { key: 'costs', label: 'Custos API', icon: CircleDollarSign },
  { key: 'logs', label: 'Logs', icon: ScrollText },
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
        throw new Error(error.message || 'Erro ao inserir notificação');
      }

      alert('Notificação enviada com sucesso!');
      // Mensagem enviada: o detalhe fecha-se, como no marcar-resolvido.
      closeBugDetail();
    } catch (err) {
      console.error('[BugNotification] Erro ao enviar:', err);
      alert(`Falha ao enviar notificação: ${err.message || 'Erro desconhecido'}`);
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

      if (usersRes.error) throw usersRes.error;
      if (logsRes.error) throw logsRes.error;
      if (mealsRes.error) throw mealsRes.error;
      if (coachRes.error) throw coachRes.error;

      setData({
        users: usersRes.data || [],
        logs: logsRes.data || [],
        meals: mealsRes.data || [],
        coachMsgs: coachRes.data || []
      });
    } catch (err) {
      console.error('Error loading admin data:', err);
      setError(err.message || 'Erro ao carregar dados de administração.');
    } finally {
      setLoading(false);
    }
  };

  // Verificar permissões: admin completo ou bug_reviewer
  const isBugReviewer = (profile?.bug_reviewer === true) && !profile?.is_admin;
  const canAccessAdmin = (profile?.is_admin === true) || (profile?.bug_reviewer === true);

  if (!canAccessAdmin) {
    return (
      <div className="flex flex-col items-center justify-center h-full text-[var(--text-3)] mt-20 fade-in">
        <ShieldAlert size={48} className="text-[var(--danger)] mb-4" />
        <p>Acesso negado. Esta área é reservada a administradores e revisores.</p>
      </div>
    );
  }

  // Se for bug_reviewer, forçar aba de bugs
  const displayedTab = isBugReviewer ? 'bug_reports' : activeTab;

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center h-full text-[var(--text-3)] mt-20 fade-in">
        <div className="w-8 h-8 border-4 border-[var(--border-glass)] border-t-slate-400 rounded-full animate-spin mb-4" />
        <p className="text-xs">A carregar dados de administração...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-2xl border border-[var(--tint-danger-bd)] bg-[var(--tint-danger-bg)] p-4 text-center space-y-3 m-4 fade-in">
        <p className="text-xs text-[var(--danger)]">{error}</p>
        <button onClick={loadAdminData} className="tap-h-44 text-[11px] text-[var(--danger)] underline">Tentar novamente</button>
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
    <div className="space-y-4 fade-in pb-8">
      {/* Banner para Bug Reviewer */}
      {isBugReviewer && (
        <div className="bg-[var(--tint-run-bg)] border border-[var(--tint-run-bd)] rounded-2xl p-3 text-center">
          <p className="text-xs font-semibold text-[var(--run)] flex items-center justify-center gap-1.5">
            <User size={13} className="shrink-0" />
            Modo Revisor de Bugs: acesso limitado a relatórios de erros apenas
          </p>
        </div>
      )}

      {/* Scrollable Tabs */}
      <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1 px-1">
        {visibleTabs.map(t => (
          <button
            key={t.key}
            onClick={() => !isBugReviewer && setActiveTab(t.key)}
            disabled={isBugReviewer}
            className={`shrink-0 flex items-center gap-1.5 min-h-[44px] border border-[var(--border-glass-strong)] rounded-xl py-2 px-3 text-xs font-semibold transition ${
              displayedTab === t.key ? 'bg-[var(--coach)] shadow-md' : 'text-[var(--text-3)] hover:text-[var(--text-2)] bg-[var(--surface-glass)]'
            } ${isBugReviewer ? 'cursor-default' : ''}`}
            style={displayedTab === t.key ? { color: 'var(--coach-ink)' } : undefined}
          >
            <t.icon size={14} /> {t.label}
          </button>
        ))}
      </div>

      {displayedTab === 'overview' && (
        <div className="space-y-3 fade-in">
          <div className="grid grid-cols-2 gap-3">
            <div className="card rounded-2xl p-4 bg-[var(--surface-glass)] border border-[var(--border-glass)]">
              <div className="flex items-center gap-2 mb-1.5 text-[var(--text-3)]">
                <Users size={16} />
                <span className="text-xs">Utilizadores registados</span>
              </div>
              <p className="text-2xl font-bold leading-none">{users.length}</p>
            </div>
            
            <div className="card rounded-2xl p-4 bg-[var(--surface-glass)] border border-[var(--border-glass)]">
              <div className="flex items-center gap-2 mb-1.5 text-[var(--text-3)]">
                <Utensils size={16} />
                <span className="text-xs">Refeições registadas</span>
              </div>
              <p className="text-2xl font-bold leading-none">{meals.length}</p>
            </div>

            <div className="card rounded-2xl p-4 bg-[var(--surface-glass)] border border-[var(--border-glass)]">
              <div className="flex items-center gap-2 mb-1.5 text-[var(--text-3)]">
                <CarolIcon size={16} />
                <span className="text-xs">Mensagens à Carol</span>
              </div>
              <p className="text-2xl font-bold leading-none">{coachMsgs.filter(m => m.role === 'user').length}</p>
            </div>

            <div className="card rounded-2xl p-4 bg-[var(--surface-glass)] border border-[var(--border-glass)]">
              <div className="flex items-center gap-2 mb-1.5 text-[var(--text-3)]">
                <Activity size={16} />
                <span className="text-xs">Eventos hoje</span>
              </div>
              <p className="text-2xl font-bold leading-none">{logsToday.length}</p>
              <p className="text-[11px] text-[var(--text-3)] mt-1">{successToday} sucesso · {errorsToday} erro</p>
            </div>
          </div>
          
          <div className="card rounded-2xl p-4 bg-[var(--surface-glass)] border border-[var(--border-glass)] flex items-center justify-between">
            <div>
              <p className="text-[11px] uppercase font-bold text-[var(--text-3)] mb-1">Estado do Sistema</p>
              <div className="flex items-center gap-1.5 text-sm font-semibold text-[var(--ok)]">
                <CheckCircle2 size={16} /> Operacional
              </div>
            </div>
            <button onClick={loadAdminData} className="tap-h-44 text-[11px] bg-[var(--surface-strong)] px-3 py-1.5 rounded-lg text-[var(--text-3)] font-semibold active:scale-95">
              Atualizar
            </button>
          </div>
        </div>
      )}

      {displayedTab === 'users' && (
        <div className="space-y-2 fade-in">
          {[...users].sort((a, b) => (b.created_at || '').localeCompare(a.created_at || '')).map(u => {
            const mealCount = meals.filter(m => m.user_id === u.id).length;
            const msgCount = coachMsgs.filter(m => m.user_id === u.id && m.role === 'user').length;
            
            return (
              <div key={u.id} className="card rounded-2xl p-4 bg-[var(--surface-glass)] border border-[var(--border-glass)] flex justify-between items-center">
                <div className="min-w-0 pr-3">
                  <p className="text-sm font-bold truncate">{u.display_name || u.email}</p>
                  <p className="text-[11px] text-[var(--text-3)] truncate">{u.email}</p>
                  <p className="text-[11px] text-[var(--text-3)] mt-1.5">
                    Criado a {new Date(u.created_at).toLocaleDateString('pt-PT')}
                  </p>
                </div>
                <div className="shrink-0 flex flex-col items-end gap-1.5">
                  <span className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                    u.tier === 'pro' ? 'bg-[var(--tint-ok-bg)] text-[var(--ok)] border border-[var(--tint-ok-bd)]' : 'bg-[var(--surface-strong)] text-[var(--text-3)]'
                  }`}>
                    {u.tier?.toUpperCase() || 'FREE'}
                  </span>
                  <div className="flex items-center gap-2 mt-1">
                    <span className="flex items-center gap-1 text-[11px] text-[var(--text-3)]" title="Refeições">
                      <Utensils size={10} /> {mealCount}
                    </span>
                    <span className="flex items-center gap-1 text-[11px] text-[var(--text-3)]" title="Mensagens à Carol">
                      <CarolIcon size={10} /> {msgCount}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
          {users.length === 0 && <p className="text-xs text-[var(--text-3)] text-center py-4">Nenhum utilizador encontrado.</p>}
        </div>
      )}

      {displayedTab === 'bug_reports' && (() => {
        const filtered = bugReports.filter(item => bugReportsStatusFilter === 'todos' || item.status === bugReportsStatusFilter);
        const openCount = bugReports.filter(r => r.status !== 'resolved').length;

        return (
          <div className="space-y-4 fade-in">
            <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1">
              {[
                { key: 'open', label: `Abertos${openCount ? ` (${openCount})` : ''}` },
                { key: 'resolved', label: 'Resolvidos' },
                { key: 'todos', label: 'Todos' },
              ].map(s => (
                <button
                  key={s.key}
                  onClick={() => setBugReportsStatusFilter(s.key)}
                  className={`shrink-0 min-h-[44px] text-[11px] px-2.5 py-1 rounded-lg border transition ${
                    bugReportsStatusFilter === s.key ? 'bg-[var(--surface-strong)] text-[var(--danger)] border-[var(--tint-danger-bd)] font-semibold' : 'text-[var(--text-3)] border-[var(--border-glass)] hover:border-[var(--border-glass-strong)]'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>

            {bugReportsLoading ? (
              <div className="flex items-center justify-center py-12 text-[var(--text-3)] text-xs gap-2">
                <div className="w-4 h-4 border-2 border-[var(--border-glass)] border-t-slate-400 rounded-full animate-spin" /> A carregar reports...
              </div>
            ) : filtered.length === 0 ? (
              <div className="card rounded-2xl p-8 text-center bg-[var(--surface-soft)] border border-[var(--border-glass)] text-[var(--text-3)] text-xs">
                Nenhum report de erro com o filtro selecionado.
              </div>
            ) : (
              <div className="space-y-2.5">
                {filtered.map(item => (
                  <div key={item.id} className="card rounded-2xl p-4 bg-[var(--surface-glass)] border border-[var(--border-glass)] space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <p className="text-xs font-semibold text-[var(--text-1)] truncate">{item.title}</p>
                          <span className="shrink-0 text-[11px] font-mono text-[var(--text-3)]">{formatBugNumber(item.bug_number)}</span>
                        </div>
                        <p className="text-[11px] text-[var(--text-3)] truncate">
                          {item.user_name || item.user_email || 'Utilizador desconhecido'} · {item.page} · {new Date(item.created_at).toLocaleString('pt-PT')}
                        </p>
                      </div>
                      <span className={`shrink-0 text-[11px] font-semibold px-2 py-0.5 rounded border ${
                        item.status === 'resolved' ? 'bg-[var(--tint-ok-bg)] text-[var(--ok)] border-[var(--tint-ok-bd)]' : 'bg-[var(--tint-warn-bg)] text-[var(--warn)] border-[var(--tint-warn-bd)]'
                      }`}>
                        {item.status === 'resolved' ? 'Resolvido' : 'Aberto'}
                      </span>
                    </div>

                    <p className="text-xs text-[var(--text-3)] line-clamp-3">{item.description}</p>

                    <div className="flex gap-2">
                      <button
                        onClick={() => {
                          setSelectedBugReport(item);
                          loadBugNotifications(item.id);
                          loadBugAttachments(item.attachment_urls);
                        }}
                        className="flex-1 flex items-center justify-center gap-1.5 min-h-[44px] bg-[var(--surface-strong)] hover:bg-[var(--surface-glass-hover)] active:scale-98 text-xs font-semibold py-2 px-3 rounded-xl text-[var(--text-2)] transition border border-[var(--border-glass-strong)]"
                      >
                        <Eye size={14} /> Ver detalhes
                      </button>
                      <button
                        onClick={() => handleToggleBugReportStatus(item)}
                        disabled={bugReportUpdating}
                        className={`flex-1 flex items-center justify-center gap-1.5 min-h-[44px] active:scale-98 text-xs font-semibold py-2 px-3 rounded-xl transition border disabled:opacity-50 ${
                          item.status === 'resolved'
                            ? 'bg-[var(--surface-strong)] hover:bg-[var(--surface-glass-hover)] text-[var(--text-3)] border-[var(--border-glass-strong)]'
                            : 'bg-[var(--tint-ok-bg)] hover:bg-[var(--tint-ok-bg-hover)] text-[var(--ok-soft)] border-[var(--tint-ok-bd)]'
                        }`}
                      >
                        {item.status === 'resolved' ? <><RotateCcw size={14} /> Reabrir</> : <><Check size={14} /> Marcar resolvido</>}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Detail Modal */}
            {selectedBugReport && (
              <PremiumModal
                isOpen={!!selectedBugReport}
                onClose={closeBugDetail}
                title={selectedBugReport.title}
                subtitle={
                  <>
                    {formatBugNumber(selectedBugReport.bug_number)} · {selectedBugReport.page} ·{' '}
                    {new Date(selectedBugReport.created_at).toLocaleString('pt-PT')} ·{' '}
                    <strong className="font-bold">
                      {selectedBugReport.user_email || selectedBugReport.user_name || 'desconhecido'}
                    </strong>
                  </>
                }
                icon={Bug}
                theme="warning"
                variant="dialog"
                maxWidth="max-w-lg"
              >
                <div className="p-6 space-y-5 bg-[var(--bg-sheet)] text-[var(--text-2)]">
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-[var(--text-3)] uppercase tracking-wide">Descrição</label>
                    <div className="bg-[var(--bg-app)] rounded-2xl p-3 border border-[var(--border-glass)] text-xs text-[var(--text-2)] whitespace-pre-wrap break-words">
                      {selectedBugReport.description}
                    </div>
                  </div>

                  {selectedBugReport.attachment_urls && selectedBugReport.attachment_urls.length > 0 && (
                    <div className="space-y-1">
                      <label className="text-[11px] font-semibold text-[var(--text-3)] uppercase tracking-wide">Anexos ({selectedBugReport.attachment_urls.length})</label>
                      <div className="space-y-2">
                        {bugAttachmentUrls.length === 0 ? (
                          <p className="text-[11px] text-[var(--text-3)]">A gerar links de acesso...</p>
                        ) : (
                          /* Auditoria M4: o anexo abre aqui, num <img>, e não numa aba nova com o
                             URL assinado (que ficava no histórico do browser). */
                          bugAttachmentUrls.map(({ url, path }, idx) => (
                            isVideoAttachment(path) ? (
                              <video key={idx} src={url} controls preload="metadata" aria-label={`Anexo ${idx + 1}`} data-testid="bug-attachment"
                                className="w-full max-h-72 rounded-xl border border-[var(--border-glass)] bg-[var(--bg-app)]" />
                            ) : (
                              <img key={idx} src={url} alt={`Anexo ${idx + 1} do report`} data-testid="bug-attachment" loading="lazy"
                                className="w-full max-h-96 object-contain rounded-xl border border-[var(--border-glass)] bg-[var(--bg-app)]" />
                            )
                          ))
                        )}
                      </div>
                    </div>
                  )}

                  {selectedBugReport.status === 'resolved' && selectedBugReport.resolved_at && (
                    <p className="text-[11px] text-[var(--ok)] text-center">
                      Resolvido a {new Date(selectedBugReport.resolved_at).toLocaleString('pt-PT')}
                    </p>
                  )}

                  {/* Notificações Enviadas e Respostas */}
                  {bugNotifications.length > 0 && (
                    <div className="space-y-2 border-t border-[var(--border-glass)] pt-4">
                      <label className="text-[11px] font-semibold text-[var(--text-3)] uppercase tracking-wide">Histórico de Notificações e Respostas</label>
                      <div className="space-y-2 max-h-40 overflow-y-auto">
                        {bugNotifications.map(notif => (
                          <div key={notif.id} className="bg-[var(--bg-app)] rounded-lg p-2.5 border border-[var(--border-glass)] space-y-1.5 text-[11px]">
                            {/* Notificação Enviada */}
                            <div className="space-y-1">
                              <p className="text-[var(--text-3)] font-semibold flex items-center gap-1.5"><Send size={11} className="shrink-0" /> Notificação Enviada:</p>
                              <p className="text-[var(--text-3)] italic">{notif.message}</p>
                              <p className="text-[var(--text-3)] text-[11px]">{new Date(notif.created_at).toLocaleString('pt-PT')}</p>
                            </div>

                            {/* Resposta do Utilizador */}
                            {notif.response_status && (
                              <div className="space-y-1 border-t border-[var(--border-glass-strong)] pt-1.5">
                                <p className={`font-semibold flex items-center gap-1.5 ${notif.response_status === 'ok' ? 'text-[var(--ok)]' : 'text-[var(--danger)]'}`}>
                                  {notif.response_status === 'ok'
                                    ? <><CheckCircle2 size={11} className="shrink-0" /> OK - Funciona</>
                                    : <><XCircle size={11} className="shrink-0" /> Não Funciona</>}
                                </p>
                                {notif.response_message && (
                                  <p className="text-[var(--text-3)]">{notif.response_message}</p>
                                )}
                                <p className="text-[var(--text-3)] text-[11px]">{new Date(notif.responded_at).toLocaleString('pt-PT')}</p>
                              </div>
                            )}
                            {!notif.response_status && (
                              <div className="text-[var(--text-3)] italic flex items-center gap-1.5"><Hourglass size={11} className="shrink-0" /> À espera de resposta...</div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="space-y-2 border-t border-[var(--border-glass)] pt-4">
                    <label className="text-xs font-semibold text-[var(--text-3)]">Notificar utilizador para testar novamente</label>
                    <textarea
                      rows={2}
                      value={bugNotificationMessage}
                      onChange={(e) => setBugNotificationMessage(e.target.value)}
                      placeholder="Ex: Já corrigimos o problema. Podes testar novamente?"
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-glass-strong)] rounded-xl py-2 px-3 text-xs text-[var(--text-2)] outline-none resize-none"
                      disabled={bugNotificationSending || !selectedBugReport.user_id}
                    />
                    {!selectedBugReport.user_id && (
                      <p className="text-[11px] text-[var(--danger)]">Utilizador eliminado, não é possível enviar notificação.</p>
                    )}
                  </div>

                  <div className="flex gap-2 pt-2">
                    <Button
                      variant={selectedBugReport.status === 'resolved' ? 'light' : 'module'}
                      moduleColor="var(--mod-coach-to)"
                      onClick={() => handleToggleBugReportStatus(selectedBugReport)}
                      disabled={bugReportUpdating}
                      className="flex-1"
                      icon={bugReportUpdating
                        ? <div className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
                        : (selectedBugReport.status === 'resolved' ? <RotateCcw size={16} /> : <Check size={16} />)}
                    >
                      {bugReportUpdating ? 'A atualizar…' : (selectedBugReport.status === 'resolved' ? 'Reabrir' : 'Resolvido')}
                    </Button>
                    <Button
                      variant="primary"
                      onClick={() => handleSendBugNotification(selectedBugReport)}
                      disabled={bugNotificationSending || !selectedBugReport.user_id || !bugNotificationMessage.trim()}
                      className="flex-1"
                      icon={bugNotificationSending ? <div className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" /> : <Send size={16} />}
                    >
                      {bugNotificationSending ? 'A enviar…' : 'Notificar'}
                    </Button>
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
        const statusLabels = { pending: 'Pendente', reviewed: 'Revisado', mapped: 'Mapeado', ignored: 'Ignorado' };
        const statusBadgeColors = {
          pending: 'bg-[var(--tint-warn-bg)] text-[var(--warn)] border-[var(--tint-warn-bd)]',
          reviewed: 'bg-[var(--tint-run-bg)] text-[var(--run)] border-[var(--tint-run-bd)]',
          mapped: 'bg-[var(--tint-ok-bg)] text-[var(--ok-soft)] border-[var(--tint-ok-bd)]',
          ignored: 'bg-[var(--surface-strong)] text-[var(--text-3)] border-[var(--border-glass)]'
        };

        return (
          <div className="space-y-4 fade-in">
            {/* Category Filter */}
            <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1">
              {[
                { key: 'todos', label: 'Todas as Categorias' },
                { key: 'run', label: 'Corrida' },
                { key: 'gym', label: 'Ginásio' },
                { key: 'body', label: 'Corpo' }
              ].map(c => (
                <button
                  key={c.key}
                  onClick={() => setUnknownCategory(c.key)}
                  className={`shrink-0 min-h-[44px] text-xs px-3 py-1.5 rounded-xl border transition ${
                    unknownCategory === c.key ? 'bg-[var(--surface-strong)] text-[var(--text-1)] border-[var(--border-glass-strong)] font-semibold' : 'text-[var(--text-3)] border-[var(--border-glass)] hover:border-[var(--border-glass-strong)]'
                  }`}
                >
                  {c.label}
                </button>
              ))}
            </div>

            {/* Status Filter */}
            <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1">
              {[
                { key: 'todos', label: 'Todos os Estados' },
                { key: 'pending', label: 'Pendentes' },
                { key: 'reviewed', label: 'Revisados' },
                { key: 'mapped', label: 'Mapeados' },
                { key: 'ignored', label: 'Ignorados' }
              ].map(s => (
                <button
                  key={s.key}
                  onClick={() => setUnknownStatus(s.key)}
                  className={`shrink-0 min-h-[44px] text-[11px] px-2.5 py-1 rounded-lg border transition ${
                    unknownStatus === s.key ? 'bg-[var(--surface-strong)] text-[var(--danger)] border-[var(--tint-danger-bd)] font-semibold' : 'text-[var(--text-3)] border-[var(--border-glass)] hover:border-[var(--border-glass-strong)]'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>

            {unknownLoading ? (
              <div className="flex items-center justify-center py-12 text-[var(--text-3)] text-xs gap-2">
                <div className="w-4 h-4 border-2 border-[var(--border-glass)] border-t-slate-400 rounded-full animate-spin" /> Carregando imagens de apps desconhecidas...
              </div>
            ) : filtered.length === 0 ? (
              <div className="card rounded-2xl p-8 text-center bg-[var(--surface-soft)] border border-[var(--border-glass)] text-[var(--text-3)] text-xs">
                Nenhum screenshot de app desconhecida registado com os filtros selecionados.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {filtered.map(item => {
                  return (
                    <div key={item.id} className="card rounded-2xl p-4 bg-[var(--surface-glass)] border border-[var(--border-glass)] space-y-3 flex flex-col justify-between">
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] uppercase font-bold tracking-wider px-2 py-0.5 rounded bg-[var(--surface-strong)] text-[var(--text-3)]">
                            {categoryLabels[item.category] || item.category}
                          </span>
                          <span className={`text-[11px] font-semibold px-2 py-0.5 rounded border ${statusBadgeColors[item.status] || statusBadgeColors.pending}`}>
                            {statusLabels[item.status] || item.status}
                          </span>
                        </div>

                        <div className="flex gap-3 items-center">
                          <UnknownAppPhoto path={item.image_path} variant="thumb" />
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-semibold text-[var(--text-2)] truncate">
                              {item.detected_app_guess ? `Palpite: ${item.detected_app_guess}` : 'App não identificada'}
                            </p>
                            <p className="text-[11px] text-[var(--text-3)] mt-0.5">
                              {new Date(item.created_at).toLocaleString('pt-PT')}
                            </p>
                            {item.admin_notes && (
                              <p className="text-[11px] italic mt-1 line-clamp-1" style={{ color: 'var(--warn)', opacity: .8 }}>
                                Nota: {item.admin_notes}
                              </p>
                            )}
                          </div>
                        </div>
                      </div>

                      <button
                        onClick={() => handleOpenUnknownModal(item)}
                        className="w-full flex items-center justify-center gap-1.5 min-h-[44px] bg-[var(--surface-strong)] hover:bg-[var(--surface-glass-hover)] active:scale-98 text-xs font-semibold py-2 px-3 rounded-xl text-[var(--text-2)] transition border border-[var(--border-glass-strong)]"
                      >
                        <Eye size={14} /> Consultar Imagem & Detalhes
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Inspection Modal */}
            {selectedUnknownLog && (() => {
              return (
                <PremiumModal
                  isOpen={!!selectedUnknownLog}
                  onClose={() => setSelectedUnknownLog(null)}
                  title="Inspeção de Imagem Desconhecida"
                  subtitle={`${categoryLabels[selectedUnknownLog.category] || selectedUnknownLog.category} · ${new Date(selectedUnknownLog.created_at).toLocaleString('pt-PT')}`}
                  icon={FileQuestion}
                  theme="info"
                  variant="dialog"
                  maxWidth="max-w-lg"
                >
                  <div className="p-6 space-y-5 bg-[var(--bg-sheet)] text-[var(--text-2)]">
                    {/* Screenshot Preview */}
                    <div className="flex justify-center bg-[var(--bg-app)] rounded-2xl p-2 border border-[var(--border-glass)] max-h-72 overflow-hidden">
                      <UnknownAppPhoto path={selectedUnknownLog.image_path} variant="modal" />
                    </div>

                    {/* Extracted Best Effort Result */}
                    <div className="space-y-1.5">
                      <label className="text-[11px] font-semibold text-[var(--text-3)] uppercase tracking-wide">
                        Resultado Extraído (Best Effort)
                      </label>
                      <div className="bg-[var(--bg-app)] rounded-2xl p-3 border border-[var(--border-glass)] max-h-40 overflow-y-auto text-[11px] font-mono text-[var(--ok)]">
                        <pre className="whitespace-pre-wrap break-words">
                          {JSON.stringify(selectedUnknownLog.best_effort_result, null, 2)}
                        </pre>
                      </div>
                    </div>

                    {/* Admin Status & Notes Form */}
                    <div className="space-y-3 pt-2 border-t border-[var(--border-glass)]">
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-[var(--text-3)]">Estado de Mapeamento</label>
                        <select
                          value={modalStatus}
                          onChange={(e) => setModalStatus(e.target.value)}
                          className="w-full bg-[var(--bg-app)] border border-[var(--border-glass-strong)] rounded-xl py-2 px-3 text-xs text-[var(--text-2)] outline-none"
                        >
                          <option value="pending">Pendente (a aguardar revisão)</option>
                          <option value="reviewed">Revisado (analisado por admin)</option>
                          <option value="mapped">Mapeado (novo padrão adicionado à BD)</option>
                          <option value="ignored">Ignorado (descartado)</option>
                        </select>
                      </div>

                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-[var(--text-3)]">Notas de Administração</label>
                        <textarea
                          rows={2}
                          value={modalNotes}
                          onChange={(e) => setModalNotes(e.target.value)}
                          placeholder="Ex: Identificado como Suunto App ecrã de resumo..."
                          className="w-full bg-[var(--bg-app)] border border-[var(--border-glass-strong)] rounded-xl py-2 px-3 text-xs text-[var(--text-2)] outline-none resize-none"
                        />
                      </div>

                      <button
                        type="button"
                        onClick={handleDeleteUnknownLog}
                        disabled={savingLog}
                        data-testid="unknown-log-delete"
                        className="w-full flex items-center justify-center gap-1.5 min-h-[44px] text-xs font-semibold rounded-xl border transition disabled:opacity-50"
                        style={{ color: 'var(--danger)', borderColor: 'var(--tint-danger-bd)' }}
                      >
                        <Trash2 size={14} /> Apagar registo e imagem
                      </button>

                      <div className="flex gap-2 pt-2">
                        <Button
                          variant="light"
                          onClick={() => setSelectedUnknownLog(null)}
                          className="flex-1"
                        >
                          Cancelar
                        </Button>
                        <Button
                          variant="module"
                          moduleColor="var(--mod-coach-to)"
                          onClick={handleSaveUnknownLog}
                          disabled={savingLog}
                          className="flex-1"
                          icon={savingLog ? <div className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" /> : <Check size={16} />}
                        >
                          {savingLog ? 'A guardar…' : 'Guardar alterações'}
                        </Button>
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
          <div className="space-y-3 fade-in">
            <div className="flex gap-2">
              {['hoje', 'semana', 'mes'].map(r => (
                <button key={r} onClick={() => setMetricsRange(r)}
                  className={`flex-1 min-h-[44px] border border-[var(--border-glass-strong)] rounded-xl py-2 text-xs font-semibold transition ${metricsRange === r ? 'bg-[var(--coach)] text-[var(--coach-ink)]' : 'text-[var(--text-3)]'}`}
                >
                  {r === 'hoje' ? 'Hoje' : r === 'semana' ? 'Esta Semana' : 'Este Mês'}
                </button>
              ))}
            </div>

            <select value={selectedUserId} onChange={e => setSelectedUserId(e.target.value)}
              className="w-full bg-[var(--bg-sheet)] border border-[var(--border-glass-strong)] rounded-xl py-2.5 px-3 text-xs text-[var(--text-2)] outline-none">
              <option value="">Todos os utilizadores</option>
              {users.map(u => (
                <option key={u.id} value={u.id}>{u.display_name || u.email}</option>
              ))}
            </select>

            <div className="grid grid-cols-3 gap-3">
              <div className="card rounded-2xl p-3 text-center bg-[var(--surface-glass)] border border-[var(--border-glass)]">
                <p className="text-lg font-bold">{scopeMeals.length}</p>
                <p className="text-[11px] text-[var(--text-3)] mt-0.5">Refeições</p>
              </div>
              <div className="card rounded-2xl p-3 text-center bg-[var(--surface-glass)] border border-[var(--border-glass)]">
                <p className="text-lg font-bold">{scopeMsgs.length}</p>
                <p className="text-[11px] text-[var(--text-3)] mt-0.5">Msgs Carol</p>
              </div>
              <div className="card rounded-2xl p-3 text-center bg-[var(--surface-glass)] border border-[var(--border-glass)]">
                <p className="text-lg font-bold">{selectedUserId ? 1 : activeUsers}</p>
                <p className="text-[11px] text-[var(--text-3)] mt-0.5">Utiliz. ativos</p>
              </div>
            </div>

            <div className="card rounded-2xl p-4 bg-[var(--surface-glass)] border border-[var(--border-glass)]">
              <div className="flex items-center gap-2 mb-3">
                <BarChart3 size={16} className="text-[var(--coach)]" />
                <h2 className="text-sm font-semibold">Atividade por Dia</h2>
              </div>
              <p className="text-xs text-[var(--text-3)] text-center py-6">Os gráficos detalhados requerem a biblioteca chart.js.<br/>Por agora, consulta os totais acima.</p>
            </div>
          </div>
        );
      })()}

      {/* Custos API — filtros, custo por utilizador e simulação de preço
          (auditoria de 2026-09-27, ver utils/aiCosts.js). */}
      {displayedTab === 'costs' && <CostsTab users={users} />}

      {displayedTab === 'competitions' && <CompetitionsTab />}

      {displayedTab === 'features' && <FeaturesTab users={users} />}

      {displayedTab === 'logs' && (
        <div className="space-y-2 fade-in">
          {logs.map(l => (
            <div key={l.id} className={`rounded-lg p-2.5 text-[11px] font-mono border ${
              l.level === 'error' ? 'bg-[var(--tint-danger-bg)] border-[var(--tint-danger-bd)] text-[var(--danger)]' :
              l.level === 'success' ? 'bg-[var(--tint-ok-bg)] border-[var(--tint-ok-bd)] text-[var(--ok-soft)]' :
              'bg-[var(--bg-sheet)] border-[var(--border-glass)] text-[var(--text-3)]'
            }`}>
              <div className="flex justify-between items-start gap-2 mb-1">
                {/* A coluna é `event` (app_logs não tem `module`): o cabeçalho
                    saía "[]" em todas as linhas. */}
                <span className="font-bold opacity-75">[{(l.event || '').toUpperCase()}]</span>
                <span className="opacity-50 shrink-0">{new Date(l.created_at).toLocaleTimeString('pt-PT')}</span>
              </div>
              <p className="whitespace-pre-wrap break-words">{l.message}</p>
              {l.meta && <p className="mt-1 opacity-50 break-words">{JSON.stringify(l.meta)}</p>}
            </div>
          ))}
          {logs.length === 0 && <p className="text-xs text-[var(--text-3)] text-center py-4">Sem logs recentes.</p>}
        </div>
      )}
    </div>
  );
}
