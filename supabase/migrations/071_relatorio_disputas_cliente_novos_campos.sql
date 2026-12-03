-- supabase/migrations/071_relatorio_disputas_cliente_novos_campos.sql
--
-- Etapa 6 da reestruturação de Disputas (dez/2026). Depende da migração 070.
--
-- O QUE MUDA
--   Substitui relatorio_disputas_cliente() (versão da migração 060) para que o
--   painel do CLIENTE receba os campos criados na 070:
--     - disputas: situacao_processo, participou, selo_resultado;
--     - disputa_itens: valor_ofertado_total (nas disputas por lote/grupo o
--       total ofertado fica nessa coluna, e valor_fechado fica vazio).
--   Sem valor_ofertado_total o relatório do cliente mostraria valor zerado nos
--   lotes/grupos do modelo novo.
--   Nada mais muda: mesmas chaves de liberação, mesmas regras do vencedor,
--   mesmo SECURITY DEFINER, mesmo filtro (só licitações já liberadas).
--
-- COMO DESFAZER
--   Reaplicar a função da migração 060 (seção 5).
--
-- ATENÇÃO: faça o backup do Supabase antes de rodar.

create or replace function public.relatorio_disputas_cliente()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_cliente_id uuid;
  v_chaves jsonb;
  v_mostrar_valor_vencedor boolean;
  v_mostrar_nome_vencedor boolean;
begin
  select u.cliente_id
    into v_cliente_id
  from usuarios_cliente u
  where u.auth_user_id = auth.uid()
    and u.status = 'ativo'
  limit 1;

  -- Não é usuário ativo de cliente.
  if v_cliente_id is null then
    return null;
  end if;

  v_chaves := relatorio_indicadores_cliente();

  -- Nada liberado a este usuário.
  if v_chaves is null or jsonb_array_length(v_chaves) = 0 then
    return '[]'::jsonb;
  end if;

  -- O valor do vencedor é necessário para concorrentes, perdas evitáveis,
  -- fora de mercado e distância da derrota. O NOME só para concorrentes e
  -- perdas evitáveis.
  v_mostrar_valor_vencedor := v_chaves ?| array[
    'concorrentes', 'perdas_evitaveis', 'fora_de_mercado', 'distancia_derrota'
  ];
  v_mostrar_nome_vencedor := v_chaves ?| array[
    'concorrentes', 'perdas_evitaveis'
  ];

  return coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'id', d.id,
        'licitacao_id', d.licitacao_id,
        'data_sessao_realizada', d.data_sessao_realizada,
        'resultado', d.resultado,
        'homologado_em', d.homologado_em,
        'situacao_processo', d.situacao_processo,
        'participou', d.participou,
        'selo_resultado', d.selo_resultado,
        'criado_em', d.criado_em,
        'atualizado_em', d.atualizado_em,
        'itens', coalesce((
          select jsonb_agg(
            jsonb_build_object(
              'id', di.id,
              'disputa_id', di.disputa_id,
              'item_id', di.item_id,
              'grupo_id', di.grupo_id,
              'posicao', di.posicao,
              'valor_fechado', di.valor_fechado,
              'total_fechado', di.total_fechado,
              'valor_ofertado_total', di.valor_ofertado_total,
              'resultado_item', di.resultado_item,
              'valor_vencedor', case when v_mostrar_valor_vencedor then di.valor_vencedor end,
              'nome_vencedor', case when v_mostrar_nome_vencedor then di.nome_vencedor end,
              'cnpj_vencedor', case when v_mostrar_nome_vencedor then di.cnpj_vencedor end,
              'motivo_perda_evitavel', case when v_mostrar_nome_vencedor then di.motivo_perda_evitavel end,
              'motivo_perda_habilitacao', di.motivo_perda_habilitacao,
              'motivo_perda', di.motivo_perda,
              'vitoria_por_convocacao', di.vitoria_por_convocacao,
              'criado_em', di.criado_em,
              'atualizado_em', di.atualizado_em
            )
          )
          from disputa_itens di
          where di.disputa_id = d.id
        ), '[]'::jsonb)
      )
    )
    from disputas d
    join licitacoes l on l.id = d.licitacao_id
    where l.cliente_id = v_cliente_id
      and l.liberada_ao_cliente_em is not null
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.relatorio_disputas_cliente() from public, anon;
grant execute on function public.relatorio_disputas_cliente() to authenticated;

-- Conferência: deve devolver true (a função nova existe e é SECURITY DEFINER).
select prosecdef as security_definer
  from pg_proc
 where proname = 'relatorio_disputas_cliente'
   and pronamespace = 'public'::regnamespace;
