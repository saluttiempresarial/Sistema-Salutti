-- 075_motivos_nao_participacao_disputa.sql
--
-- Disputa: nova lista de motivos para "Participamos? Não" (disputas.motivo_nao_participacao):
--   sem_cadastro_portal      "Sem cadastro no portal"
--   licitacao_nao_cadastrada "Licitação não cadastrada"
--   suspensa                 "Suspensa"
--   outro                    "Outros" (abre a observação, em motivo_nao_participacao_outro)
--
-- A restrição do banco (070) só aceitava as 8 chaves da lista do cliente. Esta migração
-- troca a restrição para aceitar as 4 novas E MANTER as 8 antigas, para não invalidar
-- disputas que já tenham um motivo antigo gravado (a tela continua mostrando o motivo
-- antigo ao reabrir). Só a tabela disputas é afetada; a lista que o cliente vê ao
-- recusar uma licitação (licitacoes.motivo_nao_participacao, migração 052) NÃO muda.
--
-- ROLLBACK (falha se já houver disputa com uma das chaves novas; limpe antes):
--   alter table public.disputas drop constraint if exists disputas_motivo_nao_participacao_check;
--   alter table public.disputas add constraint disputas_motivo_nao_participacao_check
--     check (motivo_nao_participacao is null or motivo_nao_participacao in (
--       'preco_referencia_baixo', 'margem_insuficiente', 'prazo_entrega', 'frete_distancia',
--       'produto_nao_trabalha', 'especificacao_nao_atende', 'fornecedor_nao_localizado', 'outro'));

begin;

alter table public.disputas
  drop constraint if exists disputas_motivo_nao_participacao_check;
alter table public.disputas
  add constraint disputas_motivo_nao_participacao_check
  check (motivo_nao_participacao is null
         or motivo_nao_participacao in (
              'sem_cadastro_portal', 'licitacao_nao_cadastrada', 'suspensa', 'outro',
              'preco_referencia_baixo', 'margem_insuficiente', 'prazo_entrega', 'frete_distancia',
              'produto_nao_trabalha', 'especificacao_nao_atende', 'fornecedor_nao_localizado'));

commit;

-- Conferência: deve listar a restrição com as 11 chaves.
select conname, pg_get_constraintdef(oid) as definicao
from pg_constraint
where conrelid = 'public.disputas'::regclass and conname = 'disputas_motivo_nao_participacao_check';
