import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const mocks = vi.hoisted(() => ({ log: vi.fn() }));
vi.mock('../lib/supabase', () => ({ logAppEvent: (...a) => mocks.log(...a) }));

const { serverErrorText, reportServerError, isRawServerMessage, PERMISSION_TEXT, NETWORK_TEXT } = await import('./serverError');

beforeEach(() => mocks.log.mockReset());

/* Lote 7 (2026-12-08): o erro do servidor nunca chega cru ao ecrã. */
describe('serverError', () => {
  it('«permission denied for function admin_list_users» vira uma frase em PT-PT, sem o nome da função', () => {
    const err = { code: '42501', message: 'permission denied for function admin_list_users' };
    expect(serverErrorText(err, 'x')).toBe(PERMISSION_TEXT);
    expect(PERMISSION_TEXT).not.toMatch(/admin_list_users|permission/);
  });

  it('a falha de rede tem a sua frase; o resto técnico cai no texto de recurso de quem chama', () => {
    expect(serverErrorText(new TypeError('Failed to fetch'), 'x')).toBe(NETWORK_TEXT);
    expect(serverErrorText({ code: '23503', message: 'update or delete on table "cup_teams" violates foreign key constraint' }, 'Falha ao apagar.')).toBe('Falha ao apagar.');
  });

  it('as nossas mensagens (RAISE EXCEPTION em PT-PT) passam como estão, mesmo com 42501 ou 23503', () => {
    expect(serverErrorText({ code: '42501', message: 'Só para administradores' }, 'x')).toBe('Só para administradores');
    const nossa = 'Esta jornada já foi corrida por atletas da app: marca-a como cancelada em vez de a apagar';
    expect(isRawServerMessage({ code: '23503', message: nossa })).toBe(false);
    expect(serverErrorText({ code: '23503', message: nossa }, 'x')).toBe(nossa);
  });

  it('o original escondido vai para app_logs com nível error; a nossa mensagem não gera registo', () => {
    const err = { code: '42501', message: 'permission denied for function admin_list_users', hint: null };
    expect(reportServerError(err, 'admin_load', 'x')).toBe(PERMISSION_TEXT);
    expect(mocks.log).toHaveBeenCalledWith('error', 'server_error_hidden', 'permission denied for function admin_list_users', expect.objectContaining({ where: 'admin_load', code: '42501' }));
    mocks.log.mockReset();
    reportServerError({ code: 'P0001', message: 'Edição inexistente' }, 'admin_cup', 'x');
    expect(mocks.log).not.toHaveBeenCalled();
  });

  it('o meta guarda o código, a mensagem original, a função/tabela, a origem e o contexto de quem chama', () => {
    const err = Object.assign({ code: '23503', message: 'update or delete on table "cup_teams" violates foreign key constraint "cup_entries_team_fkey" on table "cup_entries"', details: 'Key (id)=(7) is still referenced.', hint: null }, { source: 'delete cup_teams' });
    reportServerError(err, 'admin_cup_teamspanel', 'x', { teamId: 7 });
    expect(mocks.log).toHaveBeenCalledWith('error', 'server_error_hidden', err.message, {
      where: 'admin_cup_teamspanel',
      code: '23503',
      message: err.message,
      details: 'Key (id)=(7) is still referenced.',
      hint: null,
      target: 'table cup_teams; constraint cup_entries_team_fkey; table cup_entries',
      source: 'delete cup_teams',
      teamId: 7,
    });
  });

  it('as funcionalidades: o store devolve o código do erro e o FeaturesTab passa a chave e o valor', () => {
    const slice = readFileSync(resolve(__dirname, '../store/featureFlagsSlice.js'), 'utf8');
    expect(slice).toMatch(/return \{ ok: false, message: error\?\.message \|\| 'Não consegui gravar\.', code: error\?\.code \?\? null, details: error\?\.details \?\? null, hint: error\?\.hint \?\? null \}/);
    const tab = readFileSync(resolve(__dirname, '../components/Admin/FeaturesTab.jsx'), 'utf8');
    expect(tab).toMatch(/reportServerError\(\{ \.\.\.res, source: 'upsert app_feature_flags' \}, 'admin_feature_flag', '', \{ key, enabled: !flags\[key\] \}\)/);
    const admin = readFileSync(resolve(__dirname, '../components/Admin/Admin.jsx'), 'utf8');
    expect(admin).toMatch(/fail\(usersRes\.error, 'rpc admin_list_users'\)/);
    expect(admin).toMatch(/\{ bugReportId: report\.id \}/);
  });

  it('o Admin e as Competições já não põem err.message nem res.error?.message no ecrã', () => {
    const src = (f) => readFileSync(resolve(__dirname, '../components/Admin', f), 'utf8');
    for (const f of ['Admin.jsx', 'FeaturesTab.jsx', 'Competitions/index.jsx', 'Competitions/RoundForm.jsx', 'Competitions/RoundsPanel.jsx', 'Competitions/TeamsPanel.jsx', 'Competitions/EditionDetail.jsx', 'Competitions/ClassificationPanel.jsx']) {
      const s = src(f);
      expect(s, f).not.toMatch(/\.error\?\.message \|\|/);
      expect(s, f).not.toMatch(/setError\(err\.message/);
      expect(s, f).toMatch(/reportServerError/);
    }
  });
});
