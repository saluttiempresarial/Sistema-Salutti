// @ts-nocheck
// Este arquivo roda no runtime Deno do Supabase, não no Node/Vite do
// resto do projeto — por isso o VS Code mostra erros de tipo aqui (não
// reconhece `Deno.serve`, `Deno.env`, nem import direto de URL). O
// `@ts-nocheck` acima é só pra silenciar isso no editor; não afeta o
// `npm run build` (o tsconfig.json do projeto só inclui a pasta `src`).
//
// supabase/functions/gerenciar-login-usuario/index.ts
//
// Edge Function que faltava (pendência antiga): cria o login real
// (Supabase Auth) de um Funcionário ou Usuário do Cliente, e vincula o
// auth_user_id de volta na tabela certa. Também redefine senha quando o
// Admin preenche "Senha Temporária" na edição de um cadastro já
// existente.
//
// Por que isso precisa ser uma Edge Function e não código do site: criar
// um login exige a "service_role key" do Supabase — uma chave com
// poderes totais que NUNCA pode aparecer no código do navegador (qualquer
// pessoa que abrisse o "Inspecionar" do site conseguiria copiá-la). Rodando
// aqui dentro do Supabase, essa chave fica só no servidor, nunca é
// enviada pro navegador.
//
// Segurança: antes de fazer qualquer coisa, confere se quem está chamando
// é o Admin logado de verdade (usando o token de quem chamou, não a
// service_role) — sem isso, qualquer pessoa poderia criar login pra
// qualquer e-mail.
//
// Body esperado (JSON):
//   {
//     acao: 'criar' | 'redefinir_senha' | 'verificar_email',
//     tabela: 'funcionarios' | 'usuarios_cliente',
//     registroId: string,   // id da linha em funcionarios/usuarios_cliente
//     email: string,
//     senha: string,
//     reaproveitarLogin?: boolean,   // só para acao 'criar' em 'usuarios_cliente'
//   }
//
// 16/12/2026 — LOGIN ÚNICO PARA VÁRIAS EMPRESAS (etapa 3)
//   A mesma pessoa pode atender mais de uma empresa-cliente (CNPJs diferentes) com
//   um só e-mail e uma só senha. O Supabase Auth só aceita UM login por e-mail, então
//   cada cadastro de empresa (linha em usuarios_cliente) passa a poder apontar para o
//   MESMO login (mesmo auth_user_id). O que mudou nesta função:
//     - acao 'verificar_email' (nova, só leitura): diz se o e-mail já tem login de
//       cliente e em quais empresas, para a tela pedir confirmação ao Administrador.
//     - acao 'criar' em 'usuarios_cliente': se o e-mail já tem login de cliente,
//       NÃO cria outro nem apaga nada. Sem `reaproveitarLogin: true` devolve 409 com a
//       lista de empresas; com `reaproveitarLogin: true` apenas vincula o novo cadastro
//       ao login existente (a senha atual é mantida e a troca de senha não é exigida).
//     - Se o e-mail pertence a um funcionário, o vínculo é recusado.
//     - Em falha ao vincular, só é apagado o login que esta própria chamada criou:
//       um login reaproveitado nunca é apagado.
//   Tudo o mais (criar login novo, redefinir senha, checagem de Administrador) segue
//   igual. ATENÇÃO: 'redefinir_senha' troca a senha do LOGIN, ou seja, vale para todas
//   as empresas ligadas a ele.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.112.4'

const TABELAS_PERMITIDAS = ['funcionarios', 'usuarios_cliente']

// CORS: sem isso, o navegador bloqueia a chamada antes mesmo dela chegar
// aqui (o Supabase JS client mostra isso como "Failed to send a request
// to the Edge Function", sem detalhe nenhum do erro real). Toda resposta
// precisa desses cabeçalhos, incluindo a checagem "OPTIONS" que o
// navegador manda automaticamente antes do POST de verdade.
const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function jsonResponse(corpo: unknown, status = 200) {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  })
}

// Escapa os curingas do ilike (% e _) para comparar o e-mail como texto exato,
// sem diferenciar maiúsculas de minúsculas.
function escaparIlike(texto: string) {
  return texto.replace(/[\\%_]/g, (c) => '\\' + c)
}

// Procura onde o e-mail já está em uso no sistema: logins de cliente (com as empresas)
// e cadastros de funcionário. Só leitura.
async function buscarUsoDoEmail(supabaseAdmin: any, emailNormalizado: string) {
  const padrao = escaparIlike(emailNormalizado)

  const { data: usuarios, error: erroUsuarios } = await supabaseAdmin
    .from('usuarios_cliente')
    .select('auth_user_id, cliente_id')
    .ilike('email', padrao)
  if (erroUsuarios) throw new Error(erroUsuarios.message)

  const { data: funcionarios, error: erroFuncionarios } = await supabaseAdmin
    .from('funcionarios')
    .select('id')
    .ilike('email', padrao)
  if (erroFuncionarios) throw new Error(erroFuncionarios.message)

  const comLogin = (usuarios ?? []).filter((u: any) => u.auth_user_id)
  const authUserIds = Array.from(new Set(comLogin.map((u: any) => u.auth_user_id)))

  const idsEmpresas = Array.from(new Set((usuarios ?? []).map((u: any) => u.cliente_id)))
  let empresas: string[] = []
  if (idsEmpresas.length > 0) {
    const { data: clientes, error: erroClientes } = await supabaseAdmin
      .from('clientes')
      .select('id, nome_fantasia')
      .in('id', idsEmpresas)
    if (erroClientes) throw new Error(erroClientes.message)
    empresas = (clientes ?? []).map((c: any) => c.nome_fantasia)
  }

  return {
    authUserIds,
    empresas,
    ehFuncionario: (funcionarios ?? []).length > 0,
  }
}

Deno.serve(async (req: Request) => {
  // Requisição de checagem que o navegador manda sozinho antes do POST —
  // só precisa responder OK com os cabeçalhos de CORS, sem lógica nenhuma.
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS_HEADERS })
  }

  if (req.method !== 'POST') {
    return jsonResponse({ erro: 'Método não permitido' }, 405)
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')!
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!

  const authHeader = req.headers.get('Authorization')
  if (!authHeader) {
    return jsonResponse({ erro: 'Não autenticado' }, 401)
  }

  // Cliente "fraco" (chave pública), mas usando o token de quem chamou —
  // só serve pra confirmar que quem está pedindo isso é mesmo o Admin.
  const supabaseComoChamador = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
  })

  const { data: ehAdmin, error: erroChecagem } = await supabaseComoChamador.rpc('is_admin_ativo')
  if (erroChecagem || !ehAdmin) {
    return jsonResponse({ erro: 'Só o Administrador pode criar ou redefinir logins' }, 403)
  }

  let corpo: {
    acao?: string
    tabela?: string
    registroId?: string
    email?: string
    senha?: string
    reaproveitarLogin?: boolean
  }
  try {
    corpo = await req.json()
  } catch {
    return jsonResponse({ erro: 'Corpo da requisição inválido' }, 400)
  }

  const { acao, tabela, registroId, email, senha } = corpo
  const reaproveitarLogin = corpo.reaproveitarLogin === true

  // 'verificar_email' só precisa do e-mail; as demais ações seguem exigindo tudo.
  if (acao === 'verificar_email') {
    if (!email) return jsonResponse({ erro: 'Campos obrigatórios faltando' }, 400)
  } else {
    if (!acao || !tabela || !registroId || !email) {
      return jsonResponse({ erro: 'Campos obrigatórios faltando' }, 400)
    }
    if (!TABELAS_PERMITIDAS.includes(tabela)) {
      return jsonResponse({ erro: 'Tabela inválida' }, 400)
    }
    // A senha só pode faltar quando o login existente está sendo reaproveitado.
    const senhaDispensada = acao === 'criar' && tabela === 'usuarios_cliente' && reaproveitarLogin
    if (!senha && !senhaDispensada) {
      return jsonResponse({ erro: 'Campos obrigatórios faltando' }, 400)
    }
  }
  if (senha && senha.length < 6) {
    return jsonResponse({ erro: 'Senha precisa ter pelo menos 6 caracteres' }, 400)
  }

  // Cliente "forte" (service_role) — só a partir daqui, e só depois de já
  // termos confirmado que quem chamou é Admin.
  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey)
  const emailNormalizado = String(email).trim().toLowerCase()

  if (acao === 'verificar_email') {
    try {
      const uso = await buscarUsoDoEmail(supabaseAdmin, emailNormalizado)
      return jsonResponse({
        ok: true,
        loginDeClienteExiste: uso.authUserIds.length > 0,
        empresas: uso.empresas,
        ehFuncionario: uso.ehFuncionario,
      })
    } catch (erroUso) {
      return jsonResponse({ erro: `Falha ao verificar o e-mail: ${erroUso.message}` }, 500)
    }
  }

  if (acao === 'criar') {
    // Login único para várias empresas: se o e-mail já tem login de cliente, só vincula.
    if (tabela === 'usuarios_cliente') {
      let uso
      try {
        uso = await buscarUsoDoEmail(supabaseAdmin, emailNormalizado)
      } catch (erroUso) {
        return jsonResponse({ erro: `Falha ao verificar o e-mail: ${erroUso.message}` }, 500)
      }

      if (uso.ehFuncionario) {
        return jsonResponse(
          { erro: 'Este e-mail pertence a um funcionário da Salutti e não pode ser usado em cadastro de cliente.' },
          409
        )
      }

      if (uso.authUserIds.length > 1) {
        // Não deveria acontecer: o mesmo e-mail com logins diferentes. Melhor parar do que escolher um.
        return jsonResponse(
          { erro: 'Este e-mail aparece ligado a mais de um login. Corrija no Supabase antes de continuar.' },
          409
        )
      }

      if (uso.authUserIds.length === 1) {
        if (!reaproveitarLogin) {
          return jsonResponse(
            {
              erro: `Este e-mail já tem login no sistema (empresa(s): ${uso.empresas.join(', ')}). Se for a mesma pessoa, confirme o vínculo.`,
              codigo: 'EMAIL_JA_EXISTE',
              empresas: uso.empresas,
            },
            409
          )
        }

        const authUserIdExistente = uso.authUserIds[0]

        // O cadastro novo precisa existir, ter o mesmo e-mail e ainda não ter login.
        const { data: cadastro, error: erroCadastro } = await supabaseAdmin
          .from('usuarios_cliente')
          .select('email, auth_user_id')
          .eq('id', registroId)
          .single()
        if (erroCadastro || !cadastro) {
          return jsonResponse({ erro: 'Cadastro não encontrado' }, 404)
        }
        if (String(cadastro.email ?? '').trim().toLowerCase() !== emailNormalizado) {
          return jsonResponse({ erro: 'O e-mail do cadastro é diferente do informado' }, 400)
        }
        if (cadastro.auth_user_id) {
          return jsonResponse({ erro: 'Este cadastro já tem login vinculado' }, 400)
        }

        // Mantém a senha atual da pessoa: sem troca obrigatória neste cadastro.
        const { error: erroVinculo } = await supabaseAdmin
          .from('usuarios_cliente')
          .update({ auth_user_id: authUserIdExistente, forcar_troca_senha: false })
          .eq('id', registroId)
        if (erroVinculo) {
          // Login reaproveitado: nunca apagar.
          return jsonResponse({ erro: `Falha ao vincular login: ${erroVinculo.message}` }, 500)
        }

        return jsonResponse({ ok: true, authUserId: authUserIdExistente, reaproveitado: true })
      }
    }

    const { data: novoUsuario, error: erroCriar } = await supabaseAdmin.auth.admin.createUser({
      email,
      password: senha,
      email_confirm: true, // não depende de e-mail de confirmação
    })
    if (erroCriar) {
      return jsonResponse({ erro: `Falha ao criar login: ${erroCriar.message}` }, 400)
    }

    const { error: erroVincular } = await supabaseAdmin
      .from(tabela)
      .update({ auth_user_id: novoUsuario.user.id })
      .eq('id', registroId)

    if (erroVincular) {
      // Login foi criado mas não conseguimos vincular — desfaz o login
      // criado pra não deixar um usuário "órfão" no Supabase Auth.
      await supabaseAdmin.auth.admin.deleteUser(novoUsuario.user.id)
      return jsonResponse({ erro: `Falha ao vincular login: ${erroVincular.message}` }, 500)
    }

    return jsonResponse({ ok: true, authUserId: novoUsuario.user.id })
  }

  if (acao === 'redefinir_senha') {
    const { data: registro, error: erroBuscar } = await supabaseAdmin
      .from(tabela)
      .select('auth_user_id')
      .eq('id', registroId)
      .single()

    if (erroBuscar || !registro?.auth_user_id) {
      return jsonResponse(
        { erro: 'Este cadastro ainda não tem login vinculado — use a ação "criar" primeiro' },
        400
      )
    }

    const { error: erroSenha } = await supabaseAdmin.auth.admin.updateUserById(registro.auth_user_id, {
      password: senha,
    })
    if (erroSenha) {
      return jsonResponse({ erro: `Falha ao redefinir senha: ${erroSenha.message}` }, 400)
    }

    return jsonResponse({ ok: true })
  }

  return jsonResponse({ erro: 'Ação inválida' }, 400)
})
