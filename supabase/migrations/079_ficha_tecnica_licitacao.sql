-- supabase/migrations/079_ficha_tecnica_licitacao.sql
--
-- Ficha técnica da licitação (18/12/2026) = o "Parecer da Licitação" da Salutti, escrito pelo
-- Analista/Administrador e lido também pelo Cliente no portal.
--
-- Guarda os textos numa única coluna jsonb em `licitacoes`, com estas chaves (todas texto):
--   lembrete, conclusao, oportunidade, analiseComercial, analiseFinanceira, estrategia,
--   proximosPassos.
-- Quem pode ler ou gravar é quem já pode ler ou gravar a licitação: a coluna segue as regras
-- de segurança (RLS) da própria tabela. Nada muda para as licitações existentes (a coluna
-- fica vazia até alguém preencher). Só acrescenta uma coluna; não altera nem apaga dados.
-- Pode ser executada mais de uma vez.
--
-- COMO DESFAZER: alter table public.licitacoes drop column if exists ficha_tecnica;

alter table public.licitacoes
  add column if not exists ficha_tecnica jsonb;

comment on column public.licitacoes.ficha_tecnica is
  'Ficha técnica (Parecer da Licitação): chaves lembrete, conclusao, oportunidade, analiseComercial, analiseFinanceira, estrategia, proximosPassos (texto livre).';
