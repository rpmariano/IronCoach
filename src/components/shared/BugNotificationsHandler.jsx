import React, { useState, useEffect, useId } from 'react';
import { supabase } from '../../lib/supabase';
import { useAppStore } from '../../store';
import { AlertCircle, Mail, ThumbsUp, ThumbsDown, ChevronLeft, ChevronRight } from 'lucide-react';
import PremiumModal from './PremiumModal';
import '../../styles/v2-reportar.css';

/**
 * Gerencia notificações de bugs para utilizadores.
 * Mostra badge na homepage e modal com opção de responder (OK/Not OK).
 *
 * Cada notificação está sempre acompanhada do título + id do bug a que
 * pertence (join com bug_reports) — com várias mensagens por ler, o
 * utilizador precisa de saber de que bug se está a falar em cada uma.
 * Quando há mais do que uma notificação por ler, o modal ganha setas para
 * navegar entre elas sem ter de responder de imediato.
 */
export default function BugNotificationsHandler() {
  const { session } = useAppStore();
  const [notifications, setNotifications] = useState([]);
  const [loading, setLoading] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(null);
  const [responseStatus, setResponseStatus] = useState(null);
  const [responseMessage, setResponseMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const answerId = useId();

  useEffect(() => {
    if (!session?.user?.id) return;
    loadNotifications();
  }, [session?.user?.id]);

  const loadNotifications = async () => {
    if (!session?.user?.id) return;
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('bug_notifications')
        .select('*, bug_reports(id, title, bug_number)')
        .eq('user_id', session.user.id)
        .is('response_status', null)
        .order('created_at', { ascending: false });

      if (error) throw error;
      setNotifications(data || []);
    } catch (err) {
      console.error('[BugNotifications] Erro ao carregar:', err);
    } finally {
      setLoading(false);
    }
  };

  const selectedNotification = selectedIndex !== null ? notifications[selectedIndex] : null;
  const hasPrev = selectedIndex !== null && selectedIndex > 0;
  const hasNext = selectedIndex !== null && selectedIndex < notifications.length - 1;

  const goToIndex = (index) => {
    setSelectedIndex(index);
    setResponseStatus(null);
    setResponseMessage('');
  };

  const handleOpen = () => goToIndex(0);
  const handlePrev = () => hasPrev && goToIndex(selectedIndex - 1);
  const handleNext = () => hasNext && goToIndex(selectedIndex + 1);

  const handleCloseNotification = () => {
    setSelectedIndex(null);
    setResponseStatus(null);
    setResponseMessage('');
  };

  const handleSubmitResponse = async () => {
    if (!responseStatus) {
      alert('Seleciona uma opção antes de responder.');
      return;
    }
    if (responseStatus === 'not_ok' && !responseMessage.trim()) {
      alert('Descreve o que continua a falhar quando escolhes «Não funciona».');
      return;
    }

    if (!selectedNotification) return;

    setSubmitting(true);
    try {
      const { error } = await supabase
        .from('bug_notifications')
        .update({
          response_status: responseStatus,
          response_message: responseMessage.trim() || null,
          responded_at: new Date().toISOString(),
          read_at: new Date().toISOString(),
        })
        .eq('id', selectedNotification.id);

      if (error) throw error;

      // Remover da lista local e ajustar a posição — se ainda houver
      // notificações, fica a apontar para a que ocupou o lugar desta;
      // se não houver mais nenhuma, fecha o modal.
      const remaining = notifications.filter(n => n.id !== selectedNotification.id);
      setNotifications(remaining);
      if (remaining.length === 0) {
        handleCloseNotification();
      } else {
        goToIndex(Math.min(selectedIndex, remaining.length - 1));
      }
    } catch (err) {
      console.error('[BugNotifications] Erro ao responder:', err);
      alert('Falha ao responder à notificação.');
    } finally {
      setSubmitting(false);
    }
  };

  // Não renderizar se não há notificações
  if (notifications.length === 0) return null;

  const bugTitle = selectedNotification?.bug_reports?.title;
  const bugNumber = selectedNotification?.bug_reports?.bug_number;

  return (
    <>
      {/* O aviso no cabeçalho, junto ao «Perfil»: o ícone e o número lado a lado (num botão redondo
          de 44px não havia canto para um contador), no vermelho do tema com a tinta própria. */}
      <button
        type="button"
        onClick={handleOpen}
        aria-label={`${notifications.length} ${notifications.length === 1 ? 'notificação' : 'notificações'} por ler`}
        title="Mensagens da equipa"
        className="v2-rep-mail"
        data-testid="bug-notifications-button"
      >
        <Mail size={16} strokeWidth={2.5} aria-hidden="true" />
        <span className="v2-num">{notifications.length}</span>
      </button>

      {selectedNotification && (
        <PremiumModal
          isOpen={!!selectedNotification}
          onClose={handleCloseNotification}
          title="Mensagem da equipa"
          subtitle="Sobre um problema que reportaste"
          icon={AlertCircle}
          theme="warning"
          variant="dialog"
          maxWidth="max-w-lg"
        >
          <div className="v2-rep">
            {/* Navegação entre mensagens: só aparece com mais do que uma. */}
            {notifications.length > 1 && (
              <div className="v2-rep-nav">
                <button
                  type="button"
                  onClick={handlePrev}
                  disabled={!hasPrev || submitting}
                  aria-label="Notificação anterior"
                  className="v2-rep-x"
                >
                  <ChevronLeft size={18} aria-hidden="true" />
                </button>
                <span><span className="v2-num">{selectedIndex + 1}</span> de <span className="v2-num">{notifications.length}</span></span>
                <button
                  type="button"
                  onClick={handleNext}
                  disabled={!hasNext || submitting}
                  aria-label="Notificação seguinte"
                  className="v2-rep-x"
                >
                  <ChevronRight size={18} aria-hidden="true" />
                </button>
              </div>
            )}

            {/* O problema a que a mensagem se refere: o título e o número vão sempre com ela, para
                não haver dúvida de qual se trata. */}
            <div className="v2-rep-bug">
              <b>{bugTitle || 'Problema sem título'}</b>
              {bugNumber != null && (
                <span className="v2-num">Bug-{String(bugNumber).padStart(3, '0')}</span>
              )}
            </div>

            <p className="v2-rep-msg">{selectedNotification.message}</p>
            <p className="v2-rep-when">
              Recebida a {new Date(selectedNotification.created_at).toLocaleString('pt-PT')}
            </p>

            <div className="v2-rep-answer" role="group" aria-labelledby={answerId}>
              <span id={answerId} className="v2-rep-label">Já funciona?</span>
              <div className="v2-rep-choices">
                <button
                  type="button"
                  onClick={() => setResponseStatus('ok')}
                  aria-pressed={responseStatus === 'ok'}
                  className="v2-rep-choice is-ok"
                  disabled={submitting}
                >
                  <ThumbsUp size={16} aria-hidden="true" /> Funciona
                </button>
                <button
                  type="button"
                  onClick={() => setResponseStatus('not_ok')}
                  aria-pressed={responseStatus === 'not_ok'}
                  className="v2-rep-choice is-no"
                  disabled={submitting}
                >
                  <ThumbsDown size={16} aria-hidden="true" /> Não funciona
                </button>
              </div>

              {responseStatus && (
                <div className="v2-rep-field">
                  <label htmlFor={`${answerId}-msg`} className="v2-rep-label">
                    {responseStatus === 'not_ok' ? 'O que continua a falhar? (obrigatório)' : 'Mensagem (opcional)'}
                  </label>
                  <textarea
                    id={`${answerId}-msg`}
                    rows={2}
                    value={responseMessage}
                    onChange={(e) => setResponseMessage(e.target.value)}
                    placeholder={responseStatus === 'not_ok' ? 'O que continua a não funcionar…' : 'Deixa um comentário, se quiseres…'}
                    className="v2-rep-input"
                    disabled={submitting}
                  />
                </div>
              )}
            </div>

            {/* Em linha: «Responder» à esquerda, «Cancelar» à direita (2026-10-05, convenção única
                dos botões). */}
            <div className="v2-rep-acts">
              <button
                type="button"
                className="v2-rep-btn"
                onClick={handleSubmitResponse}
                disabled={submitting || !responseStatus}
                aria-busy={submitting ? 'true' : undefined}
              >
                {submitting && <span className="v2-rep-spin" aria-hidden="true" />}
                {submitting ? 'A responder…' : 'Responder'}
              </button>
              <button
                type="button"
                className="v2-rep-btn is-quiet"
                onClick={handleCloseNotification}
                disabled={submitting}
              >
                Cancelar
              </button>
            </div>
          </div>
        </PremiumModal>
      )}
    </>
  );
}
