// supabase/functions/atualizar-email-usuario/index.ts
//
// Troca o e-mail de LOGIN (Supabase Auth) de um funcionário ou de um usuário de
// cliente. Criada em 16/12/2026 porque a troca do e-mail no cadastro não alterava o
// login real, e a pessoa continuava entrando só com o e-mail antigo.
//
// Só o Administrador (funcionário ativo com perfil "admin") pode chamar. Esta função
// só mexe no Supabase Auth; quem grava o e-mail na tabela é o front-end (o fluxo normal
// de salvar o cadastro), depois que esta função responder com sucesso.
//
// Variáveis de ambiente (fornecidas automaticamente pelo runtime do Supabase):
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
//
// 16/12/2026 (login único para várias empresas): para 'usuarios_cliente', o e-mail novo
// também é gravado em TODOS os cadastros que usam o mesmo login (a mesma pessoa em mais de
// uma empresa), para o e-mail nunca ficar diferente entre as empresas. Se essa gravação
// falhar, o e-mail do login é devolvido ao valor anterior.
//
// Chamada: POST /functions/v1/atualizar-email-usuario
//   body: { tabela: 'funcionarios' | 'usuarios_cliente', registroId: string, email: string }

import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function resposta(corpo: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return resposta({ erro: 'Método não permitido.' }, 405);

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  });

  // 1) Quem está chamando precisa ser Administrador ativo.
  const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!jwt) return resposta({ erro: 'Sessão não encontrada. Entre novamente.' }, 401);
  const { data: sessao, error: erroSessao } = await admin.auth.getUser(jwt);
  if (erroSessao || !sessao?.user) return resposta({ erro: 'Sessão inválida. Entre novamente.' }, 401);

  const { data: chamador } = await admin
    .from('funcionarios')
    .select('id')
    .eq('auth_user_id', sessao.user.id)
    .eq('perfil', 'admin')
    .eq('status', 'ativo')
    .maybeSingle();
  if (!chamador) return resposta({ erro: 'Somente o Administrador pode alterar o e-mail de login.' }, 403);

  // 2) Valida o pedido.
  let corpo: { tabela?: string; registroId?: string; email?: string };
  try {
    corpo = await req.json();
  } catch {
    return resposta({ erro: 'Pedido inválido.' }, 400);
  }
  const { tabela, registroId } = corpo;
  const email = (corpo.email ?? '').trim().toLowerCase();
  if (tabela !== 'funcionarios' && tabela !== 'usuarios_cliente') return resposta({ erro: 'Tabela inválida.' }, 400);
  if (!registroId) return resposta({ erro: 'Cadastro não informado.' }, 400);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return resposta({ erro: 'E-mail inválido.' }, 400);

  // 3) Localiza o login vinculado ao cadastro.
  const { data: registro, error: erroRegistro } = await admin
    .from(tabela)
    .select('auth_user_id')
    .eq('id', registroId)
    .maybeSingle();
  if (erroRegistro || !registro) return resposta({ erro: 'Cadastro não encontrado.' }, 404);
  if (!registro.auth_user_id) {
    // Cadastro sem login criado: não há o que trocar no Auth.
    return resposta({ ok: true, semLogin: true });
  }

  // 4) Troca o e-mail no Auth (já confirmado, para a pessoa poder entrar de imediato).
  const { data: atual } = await admin.auth.admin.getUserById(registro.auth_user_id);
  const emailAnterior = atual?.user?.email ?? null;
  const { error } = await admin.auth.admin.updateUserById(registro.auth_user_id, { email, email_confirm: true });
  if (error) {
    const jaExiste = /already|registered|exists|duplicate/i.test(error.message);
    return resposta(
      { erro: jaExiste ? 'Já existe um login com este e-mail.' : `Não foi possível alterar o login: ${error.message}` },
      400
    );
  }

  // 5) Mesma pessoa em várias empresas: mantém o e-mail igual em todos os cadastros do login.
  if (tabela === 'usuarios_cliente') {
    const { error: erroCadastros } = await admin
      .from('usuarios_cliente')
      .update({ email })
      .eq('auth_user_id', registro.auth_user_id);
    if (erroCadastros) {
      if (emailAnterior) {
        await admin.auth.admin.updateUserById(registro.auth_user_id, { email: emailAnterior, email_confirm: true });
      }
      return resposta({ erro: `Não foi possível atualizar o e-mail nos cadastros: ${erroCadastros.message}` }, 500);
    }
  }
  return resposta({ ok: true });
});
