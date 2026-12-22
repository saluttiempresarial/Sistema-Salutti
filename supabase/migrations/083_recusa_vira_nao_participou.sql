-- supabase/migrations/083_recusa_vira_nao_participou.sql
--
-- 22/12/2026, a pedido do Márcio: quando o cliente RECUSA participar, a licitação passa
-- sozinha ao status "Não participou" (não fica "Pendente" nem precisa ser registrada em
-- Disputas). Só vai para Disputas quem o cliente escolheu participar.
--
-- COMO FUNCIONA
--   Um gatilho (trigger) na tabela licitacoes acompanha a coluna decisao_cliente:
--     * decisão vira 'recusar'  -> status vira 'nao_participou' (exceto ganho/perdido);
--     * a decisão deixa de ser 'recusar' (reabertura pelo administrador) OU vira 'participar'
--       e o status era 'nao_participou' -> status volta a 'pendente'.
--   As funções registrar_decisao_cliente e reabrir_decisao_cliente NÃO são alteradas.
--
--   O encerramento de quem não retornou até o prazo ("Retorno até") é feito pelo sistema
--   (código da tela), só no STATUS; a decisão do cliente continua "sem retorno".
--
-- ORDEM: rode DEPOIS da 081 e da 082 (o status 'nao_participou' precisa existir).
--
-- ACERTO DO QUE JÁ EXISTE (item 2): licitações já recusadas e ainda em andamento passam
-- a 'nao_participou'.
--
-- COMO DESFAZER:
--   drop trigger if exists trg_status_por_decisao_cliente on public.licitacoes;
--   drop function if exists public.status_por_decisao_cliente();

-- 1. Gatilho
create or replace function public.status_por_decisao_cliente()
returns trigger
language plpgsql
as $$
begin
  if new.decisao_cliente is distinct from old.decisao_cliente then
    if new.decisao_cliente = 'recusar' then
      if new.status not in ('ganho', 'perdido', 'nao_participou') then
        new.status := 'nao_participou';
      end if;
    elsif new.status = 'nao_participou' then
      new.status := 'pendente';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_status_por_decisao_cliente on public.licitacoes;
create trigger trg_status_por_decisao_cliente
  before update of decisao_cliente on public.licitacoes
  for each row execute function public.status_por_decisao_cliente();

-- 2. Acerto do que já existe
update public.licitacoes
   set status = 'nao_participou'
 where decisao_cliente = 'recusar'
   and status not in ('ganho', 'perdido', 'nao_participou');
