-- supabase/migrations/082_backfill_nao_participou.sql
--
-- RODAR DEPOIS da 081, em uma execução separada (um valor novo de ENUM só pode ser usado
-- depois que a execução anterior termina).
--
-- Acerta as licitações que já têm disputa com "Participamos? Não": passam a 'nao_participou',
-- exceto as que já estão ganhas ou perdidas.
update public.licitacoes l
   set status = 'nao_participou'
 where l.status not in ('ganho', 'perdido', 'nao_participou')
   and exists (
     select 1 from public.disputas d
      where d.licitacao_id = l.id and d.participou = false
   );
