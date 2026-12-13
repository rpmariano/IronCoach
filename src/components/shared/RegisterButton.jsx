import React from 'react';

/* O «Registar» de uma linha (10.ª crítica, P2): era uma ligação sublinhada no Início, texto a negrito
   n'O plano e um botão âmbar nas Provas. Um só, com filete e 44 px de alvo, seja um treino ou uma
   prova: o âmbar fica para a ação principal de um ecrã de prova. `as="span"`: dentro de um painel que
   já é o botão. `what`: o que regista, para o nome acessível. */
export default function RegisterButton({ as: El = 'button', what = null, className = '', children = 'Registar', ...rest }) {
  return (
    <El
      {...(El === 'button' ? { type: 'button' } : { 'aria-hidden': true })}
      aria-label={what ? `Registar: ${what}` : undefined}
      className={`v2-btn is-quiet is-sm is-auto v2-reg-btn ${className}`.trim()}
      {...rest}
    >
      {children}
    </El>
  );
}
