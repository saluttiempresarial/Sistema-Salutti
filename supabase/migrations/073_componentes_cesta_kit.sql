-- supabase/migrations/073_componentes_cesta_kit.sql
--
-- Cesta básica / kit (edital 79, item 6.3: marca e fabricante do produto
-- comercializado): o item continua sendo UM só (com o valor unitário do kit),
-- mas passa a ter uma lista de COMPONENTES. Cada componente tem descrição,
-- quantidade por kit, unidade e, preenchidos pelo cliente na Proposta
-- Comercial, marca e modelo. Componente NÃO tem valor.
--
-- O QUE ESTA MIGRAÇÃO FAZ
--
-- 1. Coluna itens_licitacao.componentes (jsonb, opcional):
--      [{"descricao","quantidade","unidade","marca","modelo"}, ...]
--    Quem lê itens com select('*') já recebe o campo, e a RLS (segurança por
--    linha) da tabela vale para ele.
--
-- 2. Função auxiliar limpar_marca_modelo_componentes(jsonb): zera marca e
--    modelo mantendo descrição, quantidade e unidade.
--
-- 3. definir_componentes_item(p_item_id, p_componentes): SÓ Administrador ou
--    Analista da licitação. Define a lista (descrição, quantidade, unidade).
--    Mantém a marca e o modelo já informados quando o componente da mesma
--    posição tem a mesma descrição. Lista vazia remove os componentes.
--
-- 4. atualizar_composicao_proposta_item_cliente(p_item_id, p_marcas_modelos):
--    grava a marca e o modelo de cada componente (mesma ordem e mesmo número
--    de componentes). Mesmas regras de permissão e prazo da proposta do item
--    (trava definitiva, prazo normal, liberação manual e bloqueio ME/EPP).
--
-- 5. atualizar_proposta_item_cliente (versão da 061, 9 parâmetros): ÚNICA
--    mudança — quando o item tem componentes, a marca e o modelo do item
--    principal deixam de ser obrigatórios (ficam nos componentes). O restante
--    é idêntico à 061 (prazos, trava, ME/EPP, serviços).
--
-- 6. desistir_licitacao_cliente (versão da 061): ÚNICA mudança — a desistência
--    também zera a marca e o modelo dos componentes.
--
-- ANTES DE RODAR: faça backup (o Supabase é de produção).
--
-- ROLLBACK
--   a) Reexecutar as funções atualizar_proposta_item_cliente e
--      desistir_licitacao_cliente da migração 061 (copiar de lá).
--   b) drop function if exists public.atualizar_composicao_proposta_item_cliente(uuid, jsonb);
--      drop function if exists public.definir_componentes_item(uuid, jsonb);
--      drop function if exists public.limpar_marca_modelo_componentes(jsonb);
--   c) alter table public.itens_licitacao drop constraint if exists itens_licitacao_componentes_check;
--      alter table public.itens_licitacao drop column if exists componentes;
--
-- Se a migração 072 antiga (disputa_itens.composicao_itens) foi rodada, a coluna
-- está vazia e não é usada: pode ser apagada com
--   alter table public.disputa_itens drop column if exists composicao_itens;

-- ---------------------------------------------------------------------------
-- 1. Coluna
-- ---------------------------------------------------------------------------
alter table public.itens_licitacao add column if not exists componentes jsonb;

alter table public.itens_licitacao drop constraint if exists itens_licitacao_componentes_check;
alter table public.itens_licitacao
  add constraint itens_licitacao_componentes_check
  check (
    componentes is null
    or (jsonb_typeof(componentes) = 'array' and jsonb_array_length(componentes) <= 60)
  );

-- ---------------------------------------------------------------------------
-- 2. Auxiliar
-- ---------------------------------------------------------------------------
create or replace function public.limpar_marca_modelo_componentes(p_componentes jsonb)
returns jsonb
language sql
immutable
as $function$
  select case
    when p_componentes is null or jsonb_typeof(p_componentes) <> 'array' then p_componentes
    else coalesce(
      (select jsonb_agg(c - 'marca' - 'modelo' order by ord)
         from jsonb_array_elements(p_componentes) with ordinality as t(c, ord)),
      '[]'::jsonb)
  end;
$function$;

-- ---------------------------------------------------------------------------
-- 3. definir_componentes_item (Administrador/Analista)
-- ---------------------------------------------------------------------------
create or replace function public.definir_componentes_item(
  p_item_id uuid,
  p_componentes jsonb
) returns void
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_licitacao_id uuid;
  v_atuais jsonb;
  v_novos jsonb := '[]'::jsonb;
  v_elem jsonb;
  v_ord int;
  v_desc text;
  v_unid text;
  v_qtd numeric;
  v_antigo jsonb;
  v_novo jsonb;
begin
  select licitacao_id, componentes into v_licitacao_id, v_atuais
  from itens_licitacao
  where id = p_item_id;

  if v_licitacao_id is null then
    raise exception 'Item não encontrado';
  end if;

  if not (is_admin_ativo() or funcionario_acessa_licitacao(v_licitacao_id)) then
    raise exception 'Somente o Administrador ou o Analista da licitação pode definir os componentes do item';
  end if;

  if p_componentes is null or jsonb_typeof(p_componentes) <> 'array'
     or jsonb_array_length(p_componentes) = 0 then
    update itens_licitacao set componentes = null where id = p_item_id;
    return;
  end if;

  if jsonb_array_length(p_componentes) > 60 then
    raise exception 'Informe no máximo 60 componentes por item';
  end if;

  for v_elem, v_ord in
    select e, o::int from jsonb_array_elements(p_componentes) with ordinality as t(e, o)
  loop
    v_desc := nullif(btrim(coalesce(v_elem ->> 'descricao', '')), '');
    v_unid := nullif(btrim(coalesce(v_elem ->> 'unidade', '')), '');
    if v_desc is null then
      raise exception 'Todo componente precisa de descrição (componente %)', v_ord;
    end if;
    if length(v_desc) > 200 then
      raise exception 'A descrição do componente % pode ter no máximo 200 caracteres', v_ord;
    end if;
    if v_unid is not null and length(v_unid) > 20 then
      raise exception 'A unidade do componente % pode ter no máximo 20 caracteres', v_ord;
    end if;
    begin
      v_qtd := (v_elem ->> 'quantidade')::numeric;
    exception when others then
      raise exception 'Quantidade inválida no componente %', v_ord;
    end;
    if v_qtd is null or v_qtd <= 0 then
      raise exception 'A quantidade do componente % deve ser maior que zero', v_ord;
    end if;

    v_novo := jsonb_build_object('descricao', v_desc, 'quantidade', v_qtd);
    if v_unid is not null then
      v_novo := v_novo || jsonb_build_object('unidade', v_unid);
    end if;

    -- Preserva marca/modelo já informados na mesma posição e com a mesma descrição.
    if v_atuais is not null and jsonb_typeof(v_atuais) = 'array' then
      v_antigo := v_atuais -> (v_ord - 1);
      if v_antigo is not null and (v_antigo ->> 'descricao') = v_desc then
        if nullif(btrim(coalesce(v_antigo ->> 'marca', '')), '') is not null then
          v_novo := v_novo || jsonb_build_object('marca', v_antigo ->> 'marca');
        end if;
        if nullif(btrim(coalesce(v_antigo ->> 'modelo', '')), '') is not null then
          v_novo := v_novo || jsonb_build_object('modelo', v_antigo ->> 'modelo');
        end if;
      end if;
    end if;

    v_novos := v_novos || jsonb_build_array(v_novo);
  end loop;

  update itens_licitacao set componentes = v_novos where id = p_item_id;
end;
$function$;

grant execute on function public.definir_componentes_item(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. atualizar_composicao_proposta_item_cliente (marca e modelo por componente)
-- ---------------------------------------------------------------------------
create or replace function public.atualizar_composicao_proposta_item_cliente(
  p_item_id uuid,
  p_marcas_modelos jsonb
) returns void
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_licitacao_id uuid;
  v_exclusivo_me_epp boolean;
  v_componentes jsonb;
  v_cliente_id uuid;
  v_porte_cliente text;
  v_data_sessao timestamptz;
  v_limite_absoluto timestamptz;
  v_limite_normal timestamptz;
  v_prazo_liberado boolean;
  v_prazo_liberado_ate timestamptz;
  v_eh_staff boolean;
  v_comp jsonb;
  v_mm jsonb;
  v_ord int;
  v_marca text;
  v_modelo text;
  v_resultado jsonb := '[]'::jsonb;
begin
  select licitacao_id, exclusivo_me_epp, componentes
    into v_licitacao_id, v_exclusivo_me_epp, v_componentes
  from itens_licitacao
  where id = p_item_id;

  if v_licitacao_id is null then
    raise exception 'Item não encontrado';
  end if;

  if v_componentes is null or jsonb_typeof(v_componentes) <> 'array'
     or jsonb_array_length(v_componentes) = 0 then
    raise exception 'Este item não tem componentes';
  end if;

  select cliente_id, coalesce(data_efetiva_licitacao, data_licitacao),
         prazo_proposta_liberado, prazo_proposta_liberado_ate
    into v_cliente_id, v_data_sessao, v_prazo_liberado, v_prazo_liberado_ate
  from licitacoes
  where id = v_licitacao_id;

  v_eh_staff := is_admin_ativo() or funcionario_acessa_licitacao(v_licitacao_id);

  if not (v_eh_staff or cliente_acessa(v_cliente_id)) then
    raise exception 'Sem permissão para editar a proposta deste item';
  end if;

  -- 1. Trava absoluta — depois dela, SOMENTE o Administrador grava
  -- (migração 045). Analista e Cliente continuam bloqueados.
  v_limite_absoluto := date_trunc('day', subtrair_dias_uteis(v_data_sessao, 1)) + interval '18 hours 30 minutes';
  if now() > v_limite_absoluto and not is_admin_ativo() then
    raise exception 'Prazo encerrado definitivamente (1 dia útil antes da sessão, 18h30) — somente o Administrador pode editar esta proposta';
  end if;

  -- 2. Antes da trava absoluta, Admin/Analista sempre podem gravar. Só o
  -- Cliente tem uma checagem adicional (prazo normal ou liberação manual).
  if not v_eh_staff then
    v_limite_normal := date_trunc('day', subtrair_dias_uteis(v_data_sessao, 4)) + interval '18 hours 30 minutes';

    if not (
      now() <= v_limite_normal
      or (coalesce(v_prazo_liberado, false) and v_prazo_liberado_ate is not null and now() <= v_prazo_liberado_ate)
    ) then
      raise exception 'O prazo para editar a proposta já encerrou (4 dias úteis antes da sessão, 18h30) — peça à Salutti para liberar novamente';
    end if;
  end if;

  -- Bloqueio ME/EPP: só se aplica quando quem está chamando é o próprio
  -- Cliente (não bloqueia Admin/Analista editando em nome de ninguém).
  if not v_eh_staff and v_exclusivo_me_epp then
    select porte into v_porte_cliente from clientes where id = v_cliente_id;

    if v_porte_cliente is distinct from 'me_epp' then
      raise exception 'Este item é exclusivo para participação de empresas ME/EPP';
    end if;
  end if;

  if p_marcas_modelos is null or jsonb_typeof(p_marcas_modelos) <> 'array'
     or jsonb_array_length(p_marcas_modelos) <> jsonb_array_length(v_componentes) then
    raise exception 'Informe a marca e o modelo de todos os componentes do item';
  end if;

  for v_comp, v_ord in
    select e, o::int from jsonb_array_elements(v_componentes) with ordinality as t(e, o)
  loop
    v_mm := p_marcas_modelos -> (v_ord - 1);
    v_marca := nullif(btrim(coalesce(v_mm ->> 'marca', '')), '');
    v_modelo := nullif(btrim(coalesce(v_mm ->> 'modelo', '')), '');

    if length(coalesce(v_marca, '')) > 80 then
      raise exception 'A marca do componente % pode ter no máximo 80 caracteres', v_ord;
    end if;
    if length(coalesce(v_modelo, '')) > 80 then
      raise exception 'O modelo do componente % pode ter no máximo 80 caracteres', v_ord;
    end if;

    v_comp := v_comp - 'marca' - 'modelo';
    if v_marca is not null then
      v_comp := v_comp || jsonb_build_object('marca', v_marca);
    end if;
    if v_modelo is not null then
      v_comp := v_comp || jsonb_build_object('modelo', v_modelo);
    end if;
    v_resultado := v_resultado || jsonb_build_array(v_comp);
  end loop;

  update itens_licitacao set componentes = v_resultado where id = p_item_id;
end;
$function$;

grant execute on function public.atualizar_composicao_proposta_item_cliente(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. atualizar_proposta_item_cliente (versão da 061; única mudança: componentes)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.atualizar_proposta_item_cliente(p_item_id uuid, p_codigo_interno text, p_descricao_produto text, p_marca text, p_modelo text, p_preco_minimo numeric, p_marcas_composicao text[] DEFAULT NULL, p_categoria_servico text DEFAULT NULL, p_observacoes text DEFAULT NULL)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_licitacao_id uuid;
  v_exclusivo_me_epp boolean;
  v_cliente_id uuid;
  v_porte_cliente text;
  v_data_sessao timestamptz;
  v_limite_absoluto timestamptz;
  v_limite_normal timestamptz;
  v_prazo_liberado boolean;
  v_prazo_liberado_ate timestamptz;
  v_eh_staff boolean;
  v_objeto text;
  v_eh_servico boolean;
  v_tem_componentes boolean;
begin
  select licitacao_id, exclusivo_me_epp,
         (componentes is not null and jsonb_typeof(componentes) = 'array' and jsonb_array_length(componentes) > 0)
    into v_licitacao_id, v_exclusivo_me_epp, v_tem_componentes
  from itens_licitacao
  where id = p_item_id;

  if v_licitacao_id is null then
    raise exception 'Item não encontrado';
  end if;

  select cliente_id, coalesce(data_efetiva_licitacao, data_licitacao),
         prazo_proposta_liberado, prazo_proposta_liberado_ate, objeto
    into v_cliente_id, v_data_sessao, v_prazo_liberado, v_prazo_liberado_ate, v_objeto
  from licitacoes
  where id = v_licitacao_id;

  v_eh_staff := is_admin_ativo() or funcionario_acessa_licitacao(v_licitacao_id);

  if not (v_eh_staff or cliente_acessa(v_cliente_id)) then
    raise exception 'Sem permissão para editar a proposta deste item';
  end if;

  -- 1. Trava absoluta — depois dela, SOMENTE o Administrador grava
  -- (migração 045). Analista e Cliente continuam bloqueados.
  v_limite_absoluto := date_trunc('day', subtrair_dias_uteis(v_data_sessao, 1)) + interval '18 hours 30 minutes';
  if now() > v_limite_absoluto and not is_admin_ativo() then
    raise exception 'Prazo encerrado definitivamente (1 dia útil antes da sessão, 18h30) — somente o Administrador pode editar esta proposta';
  end if;

  -- 2. Antes da trava absoluta, Admin/Analista sempre podem gravar. Só o
  -- Cliente tem uma checagem adicional (prazo normal ou liberação manual).
  if not v_eh_staff then
    v_limite_normal := date_trunc('day', subtrair_dias_uteis(v_data_sessao, 4)) + interval '18 hours 30 minutes';

    if not (
      now() <= v_limite_normal
      or (coalesce(v_prazo_liberado, false) and v_prazo_liberado_ate is not null and now() <= v_prazo_liberado_ate)
    ) then
      raise exception 'O prazo para editar a proposta já encerrou (4 dias úteis antes da sessão, 18h30) — peça à Salutti para liberar novamente';
    end if;
  end if;

  -- Bloqueio ME/EPP: só se aplica quando quem está chamando é o próprio
  -- Cliente (não bloqueia Admin/Analista editando em nome de ninguém).
  if not v_eh_staff and v_exclusivo_me_epp then
    select porte into v_porte_cliente from clientes where id = v_cliente_id;

    if v_porte_cliente is distinct from 'me_epp' then
      raise exception 'Este item é exclusivo para participação de empresas ME/EPP';
    end if;
  end if;

  -- Licitação de serviços (061): item de serviço não tem marca nem modelo;
  -- no lugar, a categoria do serviço é obrigatória em todo item com valor.
  -- Produto (e qualquer outro objeto) mantém a regra da 048: marca/fabricante
  -- e modelo/versão obrigatórios. Item sem valor não exige nada.
  v_eh_servico := translate(lower(btrim(coalesce(v_objeto, ''))), 'çõãáâéêíóôú', 'coaaaeeioou') = 'servicos';

  if p_preco_minimo is not null then
    if v_eh_servico then
      if nullif(btrim(coalesce(p_categoria_servico, '')), '') is null then
        raise exception 'Informe a categoria do serviço de todos os itens com valor preenchido';
      end if;
    elsif not coalesce(v_tem_componentes, false)
          and (nullif(btrim(coalesce(p_marca, '')), '') is null
               or nullif(btrim(coalesce(p_modelo, '')), '') is null) then
      raise exception 'Informe a marca/fabricante e o modelo/versão de todos os itens com valor preenchido';
    end if;
  end if;

  if length(coalesce(p_categoria_servico, '')) > 120 then
    raise exception 'A categoria do serviço pode ter no máximo 120 caracteres';
  end if;
  if length(coalesce(p_observacoes, '')) > 1000 then
    raise exception 'As observações do serviço podem ter no máximo 1000 caracteres';
  end if;

  update itens_licitacao
  set
    proposta_codigo_interno = p_codigo_interno,
    proposta_descricao = p_descricao_produto,
    proposta_marca = p_marca,
    proposta_modelo = p_modelo,
    proposta_preco_minimo = p_preco_minimo,
    proposta_marcas_composicao = normalizar_marcas_composicao(p_marcas_composicao),
    proposta_categoria_servico = nullif(btrim(p_categoria_servico), ''),
    proposta_observacoes = nullif(btrim(p_observacoes), '')
  where id = p_item_id;
end;
$function$;

grant execute on function public.atualizar_proposta_item_cliente(uuid, text, text, text, text, numeric, text[], text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. desistir_licitacao_cliente (versão da 061; única mudança: componentes)
-- ---------------------------------------------------------------------------
create or replace function public.desistir_licitacao_cliente(
  p_licitacao_id uuid,
  p_usuario text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (
    select 1 from licitacoes l
    where l.id = p_licitacao_id
    and (is_admin_ativo() or cliente_acessa(l.cliente_id))
  ) then
    raise exception 'Sem permissão para desistir desta licitação';
  end if;

  update itens_licitacao
  set
    proposta_codigo_interno = null,
    proposta_descricao = null,
    proposta_marca = null,
    proposta_modelo = null,
    proposta_preco_minimo = null,
    proposta_marcas_composicao = null,
    proposta_categoria_servico = null,
    proposta_observacoes = null,
    componentes = limpar_marca_modelo_componentes(componentes)
  where licitacao_id = p_licitacao_id;

  update licitacoes
  set
    decisao_cliente = 'pendente',
    decisao_cliente_em = null,
    motivo_recusa_cliente = null,
    motivo_nao_participacao = null,
    cobrar_frete = false,
    percentual_frete = null,
    status_proposta = 'rascunho'
  where id = p_licitacao_id;

  insert into historico_acoes (entidade_tipo, entidade_id, descricao, usuario)
  values ('licitacao', p_licitacao_id, 'Cliente desistiu da licitação — proposta comercial apagada', p_usuario);
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. Conferência — deve listar 6 linhas, todas com ok = true.
-- ---------------------------------------------------------------------------
select 'coluna itens_licitacao.componentes' as item,
       exists (select 1 from information_schema.columns
                where table_schema = 'public' and table_name = 'itens_licitacao'
                  and column_name = 'componentes') as ok
union all
select 'definir_componentes_item existe',
       exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                where n.nspname = 'public' and p.proname = 'definir_componentes_item')
union all
select 'atualizar_composicao_proposta_item_cliente existe',
       exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                where n.nspname = 'public' and p.proname = 'atualizar_composicao_proposta_item_cliente')
union all
select 'atualizar_proposta_item_cliente: só a versão de 9 parâmetros e com componentes',
       (select count(*) = 1 and bool_and(p.pronargs = 9 and p.prosrc ilike '%v_tem_componentes%')
          from pg_proc p join pg_namespace n on n.oid = p.pronamespace
         where n.nspname = 'public' and p.proname = 'atualizar_proposta_item_cliente')
union all
select 'desistir_licitacao_cliente limpa os componentes',
       exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                where n.nspname = 'public' and p.proname = 'desistir_licitacao_cliente'
                  and p.prosrc ilike '%limpar_marca_modelo_componentes%')
union all
select 'limpar_marca_modelo_componentes existe',
       exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                where n.nspname = 'public' and p.proname = 'limpar_marca_modelo_componentes');
