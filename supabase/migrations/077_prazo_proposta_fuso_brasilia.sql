-- 077_prazo_proposta_fuso_brasilia.sql
--
-- Corrige o fuso horário do prazo da Proposta Comercial / confirmação de participação.
--
-- PROBLEMA: as funções do banco calculam o limite com
--     date_trunc('day', subtrair_dias_uteis(sessao, N)) + interval '18 hours 30 minutes'
-- sem fuso. O banco do Supabase está em UTC (confirmado em 07/12/2026), então o limite
-- "18h30" caía às 18h30 UTC = 15h30 de Brasília. A tela (navegador) usa 18h30 de Brasília.
-- Entre 15h30 e 18h30 de Brasília do dia-limite, a tela deixava editar e o banco recusava
-- com "O prazo ... já encerrou ... peça à Salutti para liberar novamente".
--
-- SOLUÇÃO: em vez de reescrever cada função (11 versões ao longo das migrações), cada função
-- que calcula esse limite recebe a configuração `SET timezone = 'America/Sao_Paulo'`.
-- Durante a execução dela, date_trunc('day', ...), o dia da semana (sábado/domingo) e
-- current_date passam a ser os de Brasília. O corpo das funções NÃO muda; só essa configuração.
-- O fuso global do banco continua UTC (nada mais é afetado).
--
-- O QUE ESTA MIGRAÇÃO FAZ:
--   1. Cria public.limite_prazo_proposta(sessao, dias_uteis): o mesmo cálculo, em Brasília
--      (serve para conferência e para migrações futuras).
--   2. Aplica o fuso em subtrair_dias_uteis e em toda função de public cujo código contém
--      '18 hours 30 minutes' (as versões VIGENTES no banco; descobertas automaticamente).
--
-- ATENÇÃO — ORDEM E FUTURO:
--   * Rode DEPOIS da 073. Se alguma migração posterior recriar uma dessas funções com
--     `create or replace`, a configuração de fuso se perde (o create or replace a zera):
--     inclua `set timezone = 'America/Sao_Paulo'` na nova definição ou rode de novo o
--     bloco do passo 2.
--   * Não considera feriados (só sábado e domingo), como já era.
--
-- ROLLBACK (volta ao comportamento anterior, em UTC):
--   do $$ declare r record; begin
--     for r in select p.oid::regprocedure as f from pg_proc p
--       join pg_namespace n on n.oid = p.pronamespace
--      where n.nspname = 'public' and p.proconfig::text like '%America/Sao_Paulo%'
--     loop execute format('alter function %s reset timezone', r.f); end loop;
--   end $$;
--   drop function if exists public.limite_prazo_proposta(timestamptz, int);

begin;

create or replace function public.limite_prazo_proposta(p_data_sessao timestamptz, p_dias_uteis int)
returns timestamptz
language sql
stable
set timezone = 'America/Sao_Paulo'
as $$
  select date_trunc('day', public.subtrair_dias_uteis(p_data_sessao, p_dias_uteis))
         + interval '18 hours 30 minutes'
$$;

do $$
declare
  r record;
  v_total int := 0;
begin
  for r in
    select p.oid::regprocedure as f
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.prokind = 'f'
      and (p.proname = 'subtrair_dias_uteis' or p.prosrc like '%18 hours 30 minutes%')
  loop
    execute format('alter function %s set timezone to %L', r.f, 'America/Sao_Paulo');
    raise notice 'fuso aplicado: %', r.f;
    v_total := v_total + 1;
  end loop;
  raise notice 'total de funções ajustadas: %', v_total;
end $$;

commit;

-- CONFERÊNCIA 1 — funções com o fuso aplicado (esperado: subtrair_dias_uteis,
-- limite_prazo_proposta e as funções de proposta, decisão, liberação e desistência):
select p.oid::regprocedure as funcao, p.proconfig
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proconfig::text like '%America/Sao_Paulo%'
order by 1::text;

-- CONFERÊNCIA 2 — para a sessão de 11/12/2026 09:00 (Brasília):
--   limite normal (4 dias úteis antes)  -> 2026-12-07 18:30
--   trava absoluta (1 dia útil antes)   -> 2026-12-10 18:30
select public.limite_prazo_proposta('2026-12-11 09:00-03'::timestamptz, 4) at time zone 'America/Sao_Paulo' as limite_normal_brasilia,
       public.limite_prazo_proposta('2026-12-11 09:00-03'::timestamptz, 1) at time zone 'America/Sao_Paulo' as trava_absoluta_brasilia;
