-- supabase/migrations/070_reestrutura_disputas.sql
--
-- Reestruturação da tela DISPUTAS (Etapa 2 do plano). Depende das migrações
-- 021, 036, 054, 059, 064 e 065.
--
-- PRINCÍPIO: migração ADITIVA e COMPATÍVEL com o sistema atual.
--   * Só acrescenta colunas e valores permitidos. NADA é apagado e nenhum valor
--     antigo deixa de ser aceito. Por isso o sistema publicado hoje continua
--     salvando normalmente depois deste script.
--   * A conversão dos dados antigos para os novos valores e a retirada dos
--     valores antigos ficam para uma migração posterior (071), depois que o
--     formulário novo e os relatórios estiverem publicados (Etapas 4 a 6).
--
-- O QUE MUDA
--   1. disputas
--        participou                    "Participamos?" (Sim/Não) — campo PRÓPRIO da
--                                      disputa, independente da decisão do cliente
--        motivo_nao_participacao       mesma lista de motivos já usada no sistema
--                                      (migração 064); só se participou = false
--        motivo_nao_participacao_outro texto livre quando o motivo for "outro"
--        motivo_cancelamento           fracassada, deserta, revogada ou anulada
--        selo_resultado                selo calculado pelo sistema (nunca digitado):
--                                      nao_participou, cancelada, aguardando, ganhou,
--                                      parcial, perdeu
--        situacao_processo             passa a aceitar também em_analise, em_recurso
--                                      e cancelada (os valores antigos continuam aceitos)
--        acao_pendente                 passa a aceitar também assinar_ata_contrato
--   2. disputa_itens (uma linha por LOTE ou por ITEM, conforme a estrutura da licitação)
--        valor_ofertado_total          último lance total do lote/item
--        precos_unitarios_itens        preço final unitário opcional por item, nas
--                                      disputas por grupo (JSON: {"<id do item>": 12.34})
--        resultado_item                passa a aceitar também arrematado, nao_arrematado,
--                                      desclassificado e inabilitado
--        motivo_perda_habilitacao      passa a aceitar também desclass_amostra,
--                                      desclass_especificacao, inabil_qualificacao_tecnica,
--                                      inabil_qualificacao_economica e outro
--        motivo_perda_evitavel         passa a aceitar também fora_de_mercado
--        índices únicos                impedem duas linhas do mesmo lote/item na mesma disputa
--   3. Não há tabela nova: a disputa_itens (migração 021) já é a tabela filha.
--
-- NÃO ALTERADO DE PROPÓSITO
--   * Policies de RLS: a policy disputa_itens_all (função funcionario_acessa_licitacao)
--     e as policies da tabela disputas não estão nas migrações do repositório (foram
--     criadas pela interface do Supabase). Por isso o bloco 5 só CONFERE e mostra o
--     que existe; nada é recriado às cegas.
--   * vitoria_por_convocacao continua existindo (os relatórios atuais a leem). A
--     regra nova (arrematado + posição final >= 2º) será aplicada no código.
--
-- ATENÇÃO
--   * Faça o backup do Supabase antes de rodar.
--   * Rode ANTES de publicar arquivos novos do sistema.
--   * Se algum comando der erro, pare e me envie a mensagem completa.
--
-- COMO DESFAZER (só se necessário; as colunas novas estão vazias até o sistema novo ser publicado)
--   alter table public.disputas
--     drop column if exists participou, drop column if exists motivo_nao_participacao,
--     drop column if exists motivo_nao_participacao_outro, drop column if exists motivo_cancelamento,
--     drop column if exists selo_resultado;
--   alter table public.disputa_itens
--     drop column if exists valor_ofertado_total, drop column if exists precos_unitarios_itens;
--   drop index if exists public.disputa_itens_disputa_item_uidx;
--   drop index if exists public.disputa_itens_disputa_grupo_uidx;
--   (e recriar as constraints abaixo com a lista de valores da migração 059/054,
--    depois de trocar eventuais valores novos pelos antigos nas linhas existentes)

-- ---------------------------------------------------------------------------
-- 1. disputas — colunas novas
-- ---------------------------------------------------------------------------
alter table public.disputas
  add column if not exists participou boolean,
  add column if not exists motivo_nao_participacao text,
  add column if not exists motivo_nao_participacao_outro text,
  add column if not exists motivo_cancelamento text,
  add column if not exists selo_resultado text;

alter table public.disputas
  drop constraint if exists disputas_motivo_nao_participacao_check;
alter table public.disputas
  add constraint disputas_motivo_nao_participacao_check
  check (motivo_nao_participacao is null
         or motivo_nao_participacao in (
              'preco_referencia_baixo', 'margem_insuficiente', 'prazo_entrega', 'frete_distancia',
              'produto_nao_trabalha', 'especificacao_nao_atende', 'fornecedor_nao_localizado', 'outro'));

alter table public.disputas
  drop constraint if exists disputas_motivo_cancelamento_check;
alter table public.disputas
  add constraint disputas_motivo_cancelamento_check
  check (motivo_cancelamento is null
         or motivo_cancelamento in ('fracassada', 'deserta', 'revogada', 'anulada'));

alter table public.disputas
  drop constraint if exists disputas_selo_resultado_check;
alter table public.disputas
  add constraint disputas_selo_resultado_check
  check (selo_resultado is null
         or selo_resultado in ('nao_participou', 'cancelada', 'aguardando', 'ganhou', 'parcial', 'perdeu'));

-- ---------------------------------------------------------------------------
-- 2. disputas — valores novos aceitos (os antigos continuam valendo)
-- ---------------------------------------------------------------------------
alter table public.disputas
  drop constraint if exists disputas_situacao_processo_check;
alter table public.disputas
  add constraint disputas_situacao_processo_check
  check (situacao_processo is null
         or situacao_processo in (
              -- novos
              'em_analise', 'em_recurso', 'cancelada',
              -- mantidos (comuns)
              'homologada', 'suspensa',
              -- antigos (saem na migração 071)
              'em_julgamento', 'em_habilitacao', 'em_fase_recursal', 'adjudicada',
              'deserta', 'fracassada', 'revogada', 'anulada'));

alter table public.disputas
  drop constraint if exists disputas_acao_pendente_check;
alter table public.disputas
  add constraint disputas_acao_pendente_check
  check (acao_pendente is null
         or acao_pendente in ('nenhuma', 'enviar_proposta_ajustada', 'enviar_amostra',
                              'responder_diligencia', 'enviar_documentos_complementares',
                              'apresentar_recurso', 'apresentar_contrarrazoes',
                              'assinar_ata_contrato'));

-- ---------------------------------------------------------------------------
-- 3. disputa_itens — colunas novas
-- ---------------------------------------------------------------------------
alter table public.disputa_itens
  add column if not exists valor_ofertado_total numeric,
  add column if not exists precos_unitarios_itens jsonb;

alter table public.disputa_itens
  drop constraint if exists disputa_itens_valor_ofertado_total_check;
alter table public.disputa_itens
  add constraint disputa_itens_valor_ofertado_total_check
  check (valor_ofertado_total is null or valor_ofertado_total >= 0);

alter table public.disputa_itens
  drop constraint if exists disputa_itens_precos_unitarios_check;
alter table public.disputa_itens
  add constraint disputa_itens_precos_unitarios_check
  check (precos_unitarios_itens is null or jsonb_typeof(precos_unitarios_itens) = 'object');

-- Uma linha por lote (grupo) ou por item, por disputa.
create unique index if not exists disputa_itens_disputa_item_uidx
  on public.disputa_itens (disputa_id, item_id) where item_id is not null;
create unique index if not exists disputa_itens_disputa_grupo_uidx
  on public.disputa_itens (disputa_id, grupo_id) where grupo_id is not null;

-- ---------------------------------------------------------------------------
-- 4. disputa_itens — valores novos aceitos (os antigos continuam valendo)
-- ---------------------------------------------------------------------------
alter table public.disputa_itens
  drop constraint if exists disputa_itens_resultado_item_check;
alter table public.disputa_itens
  add constraint disputa_itens_resultado_item_check
  check (resultado_item is null
         or resultado_item in (
              -- novos
              'arrematado', 'nao_arrematado', 'desclassificado', 'inabilitado',
              -- antigos (saem na migração 071)
              'ganho', 'perdido', 'fracassado', 'deserto', 'cancelado', 'perdido_habilitacao',
              'arrematado_analise', 'perdido_analise', 'convocado'));

alter table public.disputa_itens
  drop constraint if exists disputa_itens_motivo_perda_habilitacao_check;
alter table public.disputa_itens
  add constraint disputa_itens_motivo_perda_habilitacao_check
  check (motivo_perda_habilitacao is null
         or motivo_perda_habilitacao in (
              -- novos
              'desclass_amostra', 'desclass_especificacao',
              'inabil_qualificacao_tecnica', 'inabil_qualificacao_economica', 'outro',
              -- mantidos
              'desclass_documentacao_produto', 'desclass_erro_proposta',
              'inabil_documento_habilitacao', 'perdido_recurso',
              -- antigos agrupados (saem na migração 071)
              'desclass_amostra_especificacao', 'inabil_qualificacao'));

alter table public.disputa_itens
  drop constraint if exists disputa_itens_motivo_perda_evitavel_check;
alter table public.disputa_itens
  add constraint disputa_itens_motivo_perda_evitavel_check
  check (motivo_perda_evitavel is null
         or motivo_perda_evitavel in (
              'fora_de_mercado',
              'lance_nao_chegou_minimo', 'nao_classificado_etapa_fechada',
              'erro_cadastro_proposta', 'outro'));

-- ---------------------------------------------------------------------------
-- 5. Permissões: garante o GRANT (idempotente) e CONFERE as policies de RLS.
--    As policies NÃO são recriadas aqui (ver cabeçalho).
-- ---------------------------------------------------------------------------
grant select, insert, update, delete on table public.disputas to authenticated;
grant select, insert, update, delete on table public.disputa_itens to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Conferência (devolve true/false) — todos devem ser true
-- ---------------------------------------------------------------------------
select
  (select count(*) from information_schema.columns
    where table_schema = 'public' and table_name = 'disputas'
      and column_name in ('participou', 'motivo_nao_participacao', 'motivo_nao_participacao_outro',
                          'motivo_cancelamento', 'selo_resultado')) = 5 as colunas_disputas_ok,
  (select count(*) from information_schema.columns
    where table_schema = 'public' and table_name = 'disputa_itens'
      and column_name in ('valor_ofertado_total', 'precos_unitarios_itens')) = 2 as colunas_itens_ok,
  (select count(*) from pg_constraint
    where conname in ('disputas_motivo_nao_participacao_check', 'disputas_motivo_cancelamento_check',
                      'disputas_selo_resultado_check', 'disputas_situacao_processo_check',
                      'disputas_acao_pendente_check', 'disputa_itens_resultado_item_check',
                      'disputa_itens_motivo_perda_habilitacao_check',
                      'disputa_itens_motivo_perda_evitavel_check',
                      'disputa_itens_valor_ofertado_total_check',
                      'disputa_itens_precos_unitarios_check')) = 10 as constraints_ok,
  exists (select 1 from pg_proc where proname = 'is_admin_ativo')               as funcao_is_admin_ativo_existe,
  exists (select 1 from pg_proc where proname = 'funcionario_acessa_licitacao') as funcao_funcionario_acessa_existe;

-- Policies atuais (só leitura). Envie o resultado desta consulta na Etapa 2:
select schemaname, tablename, policyname, cmd, roles, qual, with_check
from pg_policies
where schemaname = 'public' and tablename in ('disputas', 'disputa_itens')
order by tablename, policyname;
