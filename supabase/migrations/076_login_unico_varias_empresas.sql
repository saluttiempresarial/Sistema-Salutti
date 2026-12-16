-- supabase/migrations/076_login_unico_varias_empresas.sql
--
-- ETAPA 2 do "login único para várias empresas" (dez/2026).
-- Contexto: a mesma pessoa atende mais de uma empresa-cliente (CNPJs diferentes)
-- e precisa entrar com um só e-mail e uma só senha. Esta migração prepara o BANCO;
-- sozinha ela NÃO muda nada para quem usa hoje (todos continuam com uma empresa só).
--
-- O QUE MUDA
--   1) usuarios_cliente: a regra UNIQUE (email) é trocada por UNIQUE (cliente_id, email).
--      Assim o mesmo e-mail pode existir em empresas diferentes, mas não duas vezes
--      na mesma empresa.
--   2) As funções relatorio_indicadores_cliente, relatorio_disputas_cliente e
--      relatorio_operadores_responsavel passam a aceitar a empresa escolhida
--      (p_cliente_id, opcional). Antes elas escolhiam "uma empresa qualquer" do login.
--        - Com p_cliente_id: usam essa empresa (o login precisa ter cadastro ativo nela).
--        - Sem p_cliente_id e login com UMA empresa: funcionam como antes.
--        - Sem p_cliente_id e login com MAIS de uma empresa: devolvem nulo (sem acesso),
--          nunca dados de uma empresa escolhida ao acaso.
--   Mesmas regras de liberação, mesmo SECURITY DEFINER, mesmos filtros de antes.
--
-- O QUE NÃO MUDA
--   cliente_acessa(), cliente_ids_do_usuario(), usuario_e_gestor_do_cliente() e as
--   regras (RLS) já aceitam vários cadastros por login e não são tocadas.
--
-- ATENÇÃO / RISCOS
--   - Faça o backup do Supabase antes de rodar.
--   - Depois desta migração, um login ligado a duas empresas só verá os relatórios
--     corretamente quando o site (etapa 5) passar a empresa escolhida às funções.
--     Até lá, ninguém tem login em duas empresas, então nada muda na prática.
--   - Com mais de uma empresa no mesmo login, o banco libera a leitura dos dados das
--     duas (a tela mostra uma por vez). Combine isso com as empresas envolvidas.
--
-- COMO DESFAZER
--   a) Funções: apague as três novas (drop function public.<nome>(uuid);) e reaplique
--      a seção 3 e 4 da migração 060 (indicadores e operadores) e a migração 071
--      (disputas).
--   b) Regra de e-mail: só volte para UNIQUE (email) se NÃO houver e-mail repetido:
--        alter table public.usuarios_cliente drop constraint usuarios_cliente_cliente_id_email_key;
--        alter table public.usuarios_cliente add constraint usuarios_cliente_email_key unique (email);

-- ---------------------------------------------------------------------------
-- 1. E-mail único por empresa (e não mais único no sistema inteiro)
-- ---------------------------------------------------------------------------
alter table public.usuarios_cliente
  drop constraint if exists usuarios_cliente_email_key;

alter table public.usuarios_cliente
  add constraint usuarios_cliente_cliente_id_email_key unique (cliente_id, email);

-- ---------------------------------------------------------------------------
-- 2. Funções de relatório com a empresa escolhida
--    (as versões sem parâmetro são removidas para não ficarem duas com o mesmo nome)
-- ---------------------------------------------------------------------------
drop function if exists public.relatorio_disputas_cliente();
drop function if exists public.relatorio_indicadores_cliente();
drop function if exists public.relatorio_operadores_responsavel();

create or replace function public.relatorio_indicadores_cliente(p_cliente_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_usuario_id uuid;
  v_perfil text;
begin
  -- Login ligado a mais de uma empresa e nenhuma informada: ambíguo. Devolve
  -- nulo (sem acesso) em vez de escolher uma empresa qualquer.
  if p_cliente_id is null and (
    select count(distinct u2.cliente_id)
      from usuarios_cliente u2
     where u2.auth_user_id = auth.uid()
       and u2.status = 'ativo'
  ) > 1 then
    return null;
  end if;

  select u.id, u.perfil
    into v_usuario_id, v_perfil
  from usuarios_cliente u
  where u.auth_user_id = auth.uid()
    and u.status = 'ativo'
    and (p_cliente_id is null or u.cliente_id = p_cliente_id)
  limit 1;

  -- Não é usuário ativo de cliente.
  if v_usuario_id is null then
    return null;
  end if;

  return coalesce((
    select jsonb_agg(c.indicador order by c.indicador)
    from relatorio_liberacao_perfil c
    where c.perfil = 'cliente'
      and c.liberado
      and (
        v_perfil = 'gestor'
        or (
          not (c.indicador = any (public.relatorio_indicadores_vetados_operador()))
          and coalesce(
                (select o.liberado
                   from relatorio_liberacao_operador o
                  where o.usuario_id = v_usuario_id
                    and o.indicador = c.indicador),
                c.indicador in ('funil', 'taxa_vitoria', 'volume_periodo', 'familias', 'orgaos')
              )
        )
      )
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.relatorio_indicadores_cliente(uuid) from public, anon;
grant execute on function public.relatorio_indicadores_cliente(uuid) to authenticated;

create or replace function public.relatorio_operadores_responsavel(p_cliente_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_cliente_id uuid;
  v_indicadores jsonb;
begin
  -- Login ligado a mais de uma empresa e nenhuma informada: ambíguo. Devolve
  -- nulo (sem acesso) em vez de escolher uma empresa qualquer.
  if p_cliente_id is null and (
    select count(distinct u2.cliente_id)
      from usuarios_cliente u2
     where u2.auth_user_id = auth.uid()
       and u2.status = 'ativo'
  ) > 1 then
    return null;
  end if;

  select u.cliente_id
    into v_cliente_id
  from usuarios_cliente u
  where u.auth_user_id = auth.uid()
    and u.status = 'ativo'
    and u.perfil = 'gestor'
    and (p_cliente_id is null or u.cliente_id = p_cliente_id)
  limit 1;

  if v_cliente_id is null then
    return null;
  end if;

  -- Só entram na tela o que o Administrador liberou ao Cliente E que o
  -- documento permite repassar a um funcionário.
  select coalesce(jsonb_agg(c.indicador order by c.indicador), '[]'::jsonb)
    into v_indicadores
  from relatorio_liberacao_perfil c
  where c.perfil = 'cliente'
    and c.liberado
    and not (c.indicador = any (public.relatorio_indicadores_vetados_operador()));

  return jsonb_build_object(
    'indicadores', v_indicadores,
    'operadores', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'usuario_id', op.id,
          'nome', op.nome,
          'email', op.email,
          'liberacoes', coalesce((
            select jsonb_object_agg(
              c.indicador,
              coalesce(
                (select o.liberado
                   from relatorio_liberacao_operador o
                  where o.usuario_id = op.id
                    and o.indicador = c.indicador),
                c.indicador in ('funil', 'taxa_vitoria', 'volume_periodo', 'familias', 'orgaos')
              )
            )
            from relatorio_liberacao_perfil c
            where c.perfil = 'cliente'
              and c.liberado
              and not (c.indicador = any (public.relatorio_indicadores_vetados_operador()))
          ), '{}'::jsonb)
        )
        order by op.nome
      )
      from usuarios_cliente op
      where op.cliente_id = v_cliente_id
        and op.perfil = 'operador'
        and op.status = 'ativo'
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.relatorio_operadores_responsavel(uuid) from public, anon;
grant execute on function public.relatorio_operadores_responsavel(uuid) to authenticated;

create or replace function public.relatorio_disputas_cliente(p_cliente_id uuid default null)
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
  -- Login ligado a mais de uma empresa e nenhuma informada: ambíguo. Devolve
  -- nulo (sem acesso) em vez de escolher uma empresa qualquer.
  if p_cliente_id is null and (
    select count(distinct u2.cliente_id)
      from usuarios_cliente u2
     where u2.auth_user_id = auth.uid()
       and u2.status = 'ativo'
  ) > 1 then
    return null;
  end if;

  select u.cliente_id
    into v_cliente_id
  from usuarios_cliente u
  where u.auth_user_id = auth.uid()
    and u.status = 'ativo'
    and (p_cliente_id is null or u.cliente_id = p_cliente_id)
  limit 1;

  -- Não é usuário ativo de cliente.
  if v_cliente_id is null then
    return null;
  end if;

  v_chaves := relatorio_indicadores_cliente(v_cliente_id);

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

revoke all on function public.relatorio_disputas_cliente(uuid) from public, anon;
grant execute on function public.relatorio_disputas_cliente(uuid) to authenticated;
