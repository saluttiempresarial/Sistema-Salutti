-- supabase/migrations/072_disputa_itens_composicao.sql
--
-- Disputas: marca e modelo de cada componente de uma cesta básica / kit
-- (edital, item 6.3: "conter, em campo próprio do sistema, a marca e fabricante
-- do produto comercializado"). Depende da migração 070.
--
-- O QUE MUDA
--   disputa_itens.composicao_itens (jsonb, opcional): lista de objetos
--   { "descricao": "Arroz", "marca": "...", "modelo": "..." }.
--   Nada existente é alterado; linhas atuais ficam com a coluna vazia (null).
--
-- COMO DESFAZER
--   alter table public.disputa_itens drop constraint if exists disputa_itens_composicao_itens_check;
--   alter table public.disputa_itens drop column if exists composicao_itens;
--
-- ATENÇÃO: faça o backup do Supabase antes de rodar.

alter table public.disputa_itens
  add column if not exists composicao_itens jsonb;

alter table public.disputa_itens
  drop constraint if exists disputa_itens_composicao_itens_check;

alter table public.disputa_itens
  add constraint disputa_itens_composicao_itens_check
  check (
    composicao_itens is null
    or (
      jsonb_typeof(composicao_itens) = 'array'
      and jsonb_array_length(composicao_itens) <= 60
    )
  );

comment on column public.disputa_itens.composicao_itens is
  'Marca e modelo de cada componente de cesta/kit: [{descricao, marca, modelo}].';

-- Conferência (deve retornar true):
-- select exists (select 1 from information_schema.columns
--   where table_schema='public' and table_name='disputa_itens' and column_name='composicao_itens');
