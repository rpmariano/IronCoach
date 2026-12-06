-- ============================================================================
-- O tema da app escolhido no Perfil (2026-12-06)
-- ============================================================================
--
-- profiles.ui_theme: 'ardosia' (o de sempre), 'cinza' ou 'claro'. O atleta
-- escreve-a no próprio perfil — a política own profile já cobre o UPDATE —, e
-- não entra no guard_profile_privilege_columns (é uma preferência dele, como
-- accent_color). O export-my-data leva-a sem mais nada: export_user_data
-- exporta todas as colunas do perfil menos as da lista de fora.
--
-- Não confundir com profiles.theme, a coluna antiga, que fica como está.
-- ============================================================================

alter table public.profiles
  add column if not exists ui_theme text not null default 'ardosia';

alter table public.profiles
  drop constraint if exists profiles_ui_theme_check;
alter table public.profiles
  add constraint profiles_ui_theme_check check (ui_theme in ('ardosia', 'cinza', 'claro'));

comment on column public.profiles.ui_theme is
  'O tema da app escolhido no Perfil: ardosia (por omissão), cinza ou claro. '
  'O atleta escreve-o no próprio perfil.';
