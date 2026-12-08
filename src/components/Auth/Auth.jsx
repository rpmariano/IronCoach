import React, { useState } from 'react';
import { supabase } from '../../lib/supabase';
import BrandMark from '../shared/BrandMark';
import { FieldInput } from '../shared/registration/Field';
import { authErrorText } from '../../utils/authNetwork';
import { demoHref, DEMO_VARIANTS } from '../../utils/demoLinks';
import '../../styles/v2-components.css';
import '../../styles/v2-arranque.css';

/* A entrada, no Design v2 (lote 2 da migração): um painel plano sobre o fundo, o logótipo e o nome
   da app, os dois campos, «Entrar» e «Entrar com Google». Os estilos estão em v2-arranque.css
   (.v2-arr-*); os botões são os .v2-btn de v2-components.css. */
export default function Auth() {
  const [authMode, setAuthMode] = useState('signin'); // 'signin' | 'signup'
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState(null);
  const [infoMsg, setInfoMsg] = useState(null);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!email.trim() || !password) {
      setErrorMsg('Preenche o email e a palavra-passe.');
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    setInfoMsg(null);

    try {
      if (authMode === 'signin') {
        const { error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password
        });
        if (error) throw error;
      } else {
        const { error } = await supabase.auth.signUp({
          email: email.trim(),
          password
        });
        if (error) throw error;
        setInfoMsg('Conta criada. Se for pedido, confirma o email e depois entra.');
        setAuthMode('signin');
      }
    } catch (err) {
      // Sem rede: uma frase clara, nunca «Failed to fetch» (2026-11-09).
      setErrorMsg(authErrorText(err, 'Erro ao efetuar autenticação.'));
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleLogin = async () => {
    try {
      const redirectUrl = window.location.origin + (import.meta.env.BASE_URL || '/');
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: redirectUrl
        }
      });
      if (error) throw error;
    } catch (err) {
      setErrorMsg(authErrorText(err, 'Erro ao autenticar com o Google.'));
    }
  };

  const signin = authMode === 'signin';

  return (
    <div className="v2-arr v2-arr-auth fade-in" data-testid="auth-screen">
      <div className="v2-arr-auth-panel">
        <div className="v2-arr-brand">
          <BrandMark variant="icon" size={64} alt="" />
          <h1 className="v2-arr-word">IronCoach</h1>
        </div>
        <p className="v2-arr-lead">
          {signin ? 'Entra na tua conta' : 'Cria a tua conta'}
        </p>

        {infoMsg && (
          <p role="status" className="v2-arr-msg is-ok">
            {infoMsg}
          </p>
        )}
        {errorMsg && (
          <p id="auth-error" role="alert" className="v2-arr-msg is-danger">
            {errorMsg}
          </p>
        )}

        <form onSubmit={handleSubmit} className="v2-arr-form">
          <div>
            <label htmlFor="auth-email" className="v2-arr-label">Email</label>
            <FieldInput
              id="auth-email"
              type="email"
              className="v2-arr-input"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="exemplo@email.com"
              required
              autoComplete="email"
              autoCapitalize="none"
              spellCheck={false}
              aria-describedby={errorMsg ? 'auth-error' : undefined}
            />
          </div>

          <div>
            <label htmlFor="auth-password" className="v2-arr-label">Palavra-passe</label>
            <FieldInput
              id="auth-password"
              type="password"
              className="v2-arr-input"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              required
              autoComplete="current-password"
              aria-describedby={errorMsg ? 'auth-error' : undefined}
            />
          </div>

          <button type="submit" className="v2-btn" disabled={loading} aria-busy={loading || undefined}>
            {loading ? (signin ? 'A entrar…' : 'A criar a conta…') : (signin ? 'Entrar' : 'Criar conta')}
          </button>
        </form>

        <div className="v2-arr-or" aria-hidden="true">ou</div>

        <button type="button" className="v2-btn is-quiet v2-arr-btn-ic" onClick={handleGoogleLogin}>
          {/* O «G» do Google leva as cores da marca dele (as regras de marca do Google não o deixam
              noutras cores); é a única cor fixa deste ecrã. */}
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
            <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/>
            <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
            <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/>
            <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
          </svg>
          Entrar com Google
        </button>

        <button
          type="button"
          className="v2-arr-link"
          onClick={() => {
            setAuthMode(signin ? 'signup' : 'signin');
            setErrorMsg(null);
            setInfoMsg(null);
          }}
        >
          {signin ? 'Ainda não tens conta? Criar conta' : 'Já tens conta? Entrar'}
        </button>

        {/* O modo demo sem credenciais (pedido do Rui, 2026-12-08): só em dev. No build de produção
            import.meta.env.DEV é false e o bloco nem chega ao código servido. */}
        {import.meta.env.DEV && <DemoEntry />}
      </div>
    </div>
  );
}

function DemoEntry() {
  return (
    <section className="v2-arr-dev" aria-label="Modo demo" data-testid="auth-demo">
      <p className="v2-arr-dev-note">Só em desenvolvimento: a app com dados fictícios, sem conta.</p>
      {/* Uma ligação, como as variantes: é navegação (abre noutro separador, copia-se o endereço). */}
      <a className="v2-btn is-quiet" href={demoHref()} data-testid="auth-demo-enter">Entrar em modo demo</a>
      <div className="v2-arr-dev-variants">
        {DEMO_VARIANTS.map((v) => (
          <a key={v.key} className="v2-arr-link is-ghost" href={demoHref(v.key)} data-testid={`auth-demo-${v.key}`}>{v.label}</a>
        ))}
      </div>
    </section>
  );
}
