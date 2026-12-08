-- 074_homologado_em_date.sql
--
-- disputas.homologado_em passa de timestamptz para date (dia do ato publicado),
-- igual a disputas.adjudicada_em (migração 059).
--
-- POR QUÊ: a tela só pede a DATA da homologação e gravava "meio-dia local"
-- (T12:00:00) para o dia não mudar na conversão de fuso. Como date, o dia fica
-- exato, sem depender de fuso.
--
-- APLICAR JUNTO com os arquivos src/pages/admin/disputas/DisputaFormModal.tsx
-- (grava AAAA-MM-DD e lê data pura sem new Date()). Se só o banco mudar, a tela
-- antiga continua enviando data com hora e o banco converte no fuso UTC: uma
-- homologação digitada depois das 21h (Brasília) cairia no dia seguinte.
--
-- Efeito nos relatórios (058, 060, 071): 'homologado_em' passa a vir como
-- "2026-12-03" em vez de um timestamp.
--
-- Dados existentes (1 registro conferido em 08/12/2026): 2026-12-03 15:00 UTC
-- (= 12:00 Brasília) vira 2026-12-03.
--
-- ROLLBACK (volta ao meio-dia de Brasília):
--   alter table public.disputas
--     alter column homologado_em type timestamptz
--     using ((homologado_em::timestamp + interval '12 hours') at time zone 'America/Sao_Paulo');

begin;

alter table public.disputas
  alter column homologado_em type date
  using (homologado_em at time zone 'America/Sao_Paulo')::date;

commit;

-- Conferência (deve mostrar data_type = date e o dia certo):
select column_name, data_type
from information_schema.columns
where table_schema = 'public' and table_name = 'disputas' and column_name = 'homologado_em';

select id, homologado_em from public.disputas where homologado_em is not null;
