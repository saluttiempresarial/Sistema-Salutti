-- supabase/migrations/078_empresas_do_login.sql
--
-- ETAPA 5 do "login único para várias empresas" (dez/2026).
-- Cria a função public.empresas_do_login(): devolve as empresas (cadastros ativos ou não)
-- do login que está conectado, já com o nome da empresa. O site usa essa função logo
-- depois do login para saber se a pessoa tem uma só empresa (entra direto) ou várias
-- (aparece a tela "Escolha a empresa").
--
-- Por que uma função e não uma consulta direta: o nome da empresa vem da tabela
-- `clientes`, e o usuário de cliente pode não ter permissão de leitura nela. A função
-- (SECURITY DEFINER) lê só as empresas DO PRÓPRIO login (auth.uid()) e devolve apenas
-- o necessário: ids, nome, perfil, status e a marca de troca de senha obrigatória.
--
-- Só leitura; não altera dados. Pode ser executada mais de uma vez.
-- Se esta função não existir, o site continua funcionando para quem tem UMA empresa
-- (usa uma consulta direta de reserva), mas não mostra o nome das empresas.
--
-- COMO DESFAZER: drop function public.empresas_do_login();

create or replace function public.empresas_do_login()
returns table (
  usuario_cliente_id uuid,
  cliente_id uuid,
  nome text,
  perfil text,
  status text,
  forcar_troca_senha boolean
)
language sql
stable
security definer
set search_path = public
as $$
  select
    u.id,
    u.cliente_id,
    coalesce(nullif(btrim(c.nome_fantasia), ''), c.razao_social)::text,
    u.perfil::text,
    u.status::text,
    u.forcar_troca_senha
  from public.usuarios_cliente u
  join public.clientes c on c.id = u.cliente_id
  where u.auth_user_id = auth.uid()
  order by coalesce(nullif(btrim(c.nome_fantasia), ''), c.razao_social);
$$;

revoke all on function public.empresas_do_login() from public;
revoke all on function public.empresas_do_login() from anon;
grant execute on function public.empresas_do_login() to authenticated;
