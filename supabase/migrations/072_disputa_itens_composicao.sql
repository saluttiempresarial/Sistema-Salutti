-- supabase/migrations/072_disputa_itens_marcas_itens.sql
--
-- Disputas por lote/grupo (ex.: cesta básica): marca e modelo de cada item do
-- grupo (edital, item 6.3: "conter, em campo próprio do sistema, a marca e
-- fabricante do produto comercializado"). Depende da migração 070.
--
-- O QUE MUDA
--   disputa_itens.marcas_itens (jsonb, opcional), no mesmo padrão de
--   precos_unitarios_itens:
--     { "<id do item>": { "marca": "...", "modelo": "..." }, ... }
--   Nada existente é alterado; as linhas atuais ficam com a coluna vazia (null).
--
-- COMO DESFAZER
--   alter table public.disputa_itens drop constraint if exists disputa_itens_marcas_itens_check;
--   alter table public.disputa_itens drop column if exists marcas_itens;
--
-- ATENÇÃO: faça o backup do Supabase antes de rodar.

alter table public.disputa_itens
  add column if not exists marcas_itens jsonb;

alter table public.disputa_itens
  drop constraint if exists disputa_itens_marcas_itens_check;

alter table public.disputa_itens
  add constraint disputa_itens_marcas_itens_check
  check (marcas_itens is null or jsonb_typeof(marcas_itens) = 'object');

comment on column public.disputa_itens.marcas_itens is
  'Marca e modelo por item de um lote/grupo: { itemId: { marca, modelo } }.';

-- Conferência (deve retornar true):
-- select exists (select 1 from information_schema.columns
--   where table_schema='public' and table_name='disputa_itens' and column_name='marcas_itens');
