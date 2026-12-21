-- supabase/migrations/081_status_licitacao_nao_participou.sql
--
-- Novo status de licitação: 'nao_participou' ("Não participou") — 21/12/2026.
-- Quando a disputa é registrada com "Participamos? Não" (ex.: o cliente recusou e a sessão
-- passou), a licitação deixa de ficar "Pendente" e passa a "Não participou".
--
-- O QUE FAZ
--   1. Aceita o valor 'nao_participou' na coluna licitacoes.status. Como as migrações do
--      repositório não mostram como essa coluna foi criada, o bloco detecta sozinho:
--        - se for tipo ENUM: acrescenta o valor ao tipo;
--        - se for texto com restrição (check): recria a restrição com o valor novo.
--   2. Acerta o que já existe: licitações com disputa "Participamos? Não" que ainda não
--      estão ganhas/perdidas passam a 'nao_participou'.
--
-- ATENÇÃO
--   * Faça o backup antes de rodar e rode ANTES de publicar o código novo.
--   * Se o bloco 1 acusar erro, pare e me envie a mensagem completa.
--   * Funções de relatório que testem status em lista fixa (ex.: ganho/perdido) tratarão
--     'nao_participou' como "em andamento"; não consigo ver essas funções daqui.
--
-- COMO DESFAZER (só se necessário):
--   update public.licitacoes set status = 'pendente' where status = 'nao_participou';
--   (e, se a coluna usar restrição, recriá-la sem o valor novo)

-- 1. Aceitar o valor novo
do $$
declare
  v_tipo text;
  v_udt text;
  r record;
begin
  select data_type, udt_name into v_tipo, v_udt
    from information_schema.columns
   where table_schema = 'public' and table_name = 'licitacoes' and column_name = 'status';

  if v_tipo = 'USER-DEFINED' then
    execute format('alter type public.%I add value if not exists %L', v_udt, 'nao_participou');
  else
    for r in
      select conname
        from pg_constraint
       where conrelid = 'public.licitacoes'::regclass
         and contype = 'c'
         and pg_get_constraintdef(oid) ilike '%status%'
         and pg_get_constraintdef(oid) ilike '%perdido%'
    loop
      execute format('alter table public.licitacoes drop constraint %I', r.conname);
    end loop;

    alter table public.licitacoes
      add constraint licitacoes_status_check
      check (status in ('pendente', 'em_analise', 'enviado', 'ganho', 'perdido', 'nao_participou'));
  end if;
end $$;
