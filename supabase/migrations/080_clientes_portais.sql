-- supabase/migrations/080_clientes_portais.sql
--
-- Portais de compras do cliente (18/12/2026): no cadastro do cliente, a Salutti registra, para cada
-- portal da lista (Compras.gov.br, BLL Compras, Portal de Compras Públicas, BBMNET, Licitações-e,
-- Licitanet, ComprasBR, Fiorilli, BNC Compras, Licitar Digital e "Outro / portal próprio"),
-- se o cadastro do cliente está ATIVO ou INATIVO.
--
-- Guarda tudo numa coluna jsonb em `clientes`, neste formato:
--   { "status": { "compras_gov_br": "ativo", "bll_compras": "inativo", ... }, "outroNome": "texto" }
-- Portal sem chave = "Não informado". Quem pode ler ou gravar é quem já pode ler ou gravar o
-- cadastro do cliente (as regras de segurança da própria tabela valem para a coluna nova).
-- Só acrescenta uma coluna vazia; não altera nem apaga dados. Pode ser executada mais de uma vez.
--
-- COMO DESFAZER: alter table public.clientes drop column if exists portais;

alter table public.clientes
  add column if not exists portais jsonb;

comment on column public.clientes.portais is
  'Portais de compras do cliente: {"status": {"<portal>": "ativo"|"inativo"}, "outroNome": texto}. Ver src/types/cliente.ts (PORTAIS_CLIENTE).';
