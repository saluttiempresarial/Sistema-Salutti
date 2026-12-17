import { supabase } from '@/lib/supabaseClient'
import type { AuthUser, EmpresaDoLogin, LoginCredentials, UserRole } from '@/types/auth'
import {
  gravarEmpresaEscolhida,
  lerEmpresaEscolhida,
  limparEmpresaEscolhida,
} from '@/utils/empresaEscolhida'

/**
 * Camada de serviço de autenticação — conectada ao Supabase Auth de verdade.
 *
 * Um login (supabase.auth) por si só não diz qual PERFIL a pessoa tem no
 * sistema — por isso, depois de autenticar, sempre buscamos o cadastro
 * correspondente: primeiro em `funcionarios` (Admin/Funcionário), e se não
 * achar, em `usuarios_cliente` (Cliente). É esse cadastro que carrega o
 * "role" e os ids usados pelas permissões (ver usePermissoes.ts).
 */

interface CadastroClienteDoLogin {
  usuarioClienteId: string
  clienteId: string
  nomeUsuario: string
  perfil: 'gestor' | 'operador'
  status: string
  forcarTrocaSenha: boolean
  nomeEmpresa: string
}

/** Todos os cadastros de usuário de cliente do login (uma linha por empresa — login único
 *  para várias empresas). Os nomes das empresas vêm da função `empresas_do_login()`
 *  (migração 078); se ela ainda não existir no banco, usa só a consulta direta e as empresas
 *  ficam sem nome ("Empresa 1", "Empresa 2"…). */
async function buscarCadastrosDeCliente(supabaseUserId: string): Promise<CadastroClienteDoLogin[]> {
  const { data: linhas } = await supabase
    .from('usuarios_cliente')
    .select('id, nome, cliente_id, perfil, status, forcar_troca_senha')
    .eq('auth_user_id', supabaseUserId)

  const cadastros = (linhas ?? []) as {
    id: string
    nome: string
    cliente_id: string
    perfil: 'gestor' | 'operador'
    status: string
    forcar_troca_senha: boolean
  }[]
  if (cadastros.length === 0) return []

  const nomes = new Map<string, string>()
  const { data: empresas, error } = await supabase.rpc('empresas_do_login')
  if (!error && Array.isArray(empresas)) {
    for (const e of empresas as { usuario_cliente_id: string; nome: string }[]) {
      nomes.set(e.usuario_cliente_id, e.nome)
    }
  }

  return cadastros.map((c, i) => ({
    usuarioClienteId: c.id,
    clienteId: c.cliente_id,
    nomeUsuario: c.nome,
    perfil: c.perfil,
    status: c.status,
    forcarTrocaSenha: c.forcar_troca_senha,
    nomeEmpresa: nomes.get(c.id) ?? `Empresa ${i + 1}`,
  }))
}

async function montarAuthUser(supabaseUserId: string, email: string): Promise<AuthUser | null> {
  const { data: funcionario } = await supabase
    .from('funcionarios')
    .select('id, nome_completo, perfil, status, forcar_troca_senha')
    .eq('auth_user_id', supabaseUserId)
    .maybeSingle()

  if (funcionario) {
    if (funcionario.status !== 'ativo') return null
    return {
      id: supabaseUserId,
      name: funcionario.nome_completo,
      email,
      role: funcionario.perfil as UserRole, // 'admin' | 'funcionario'
      funcionarioId: funcionario.id,
      forcarTrocaSenha: funcionario.forcar_troca_senha,
    }
  }

  // Usuário de cliente. Um login pode ter cadastro em VÁRIAS empresas (login único):
  //  - uma empresa ativa só: entra direto, como sempre foi;
  //  - mais de uma: usa a empresa já escolhida nesta aba, ou fica "precisando escolher"
  //    (o ProtectedRoute leva à tela /escolher-empresa).
  const cadastros = await buscarCadastrosDeCliente(supabaseUserId)
  const ativos = cadastros.filter((c) => c.status === 'ativo')
  if (ativos.length > 0) {
    // A troca de senha obrigatória vale para o login inteiro (é uma senha só).
    const forcarTrocaSenha = ativos.some((c) => c.forcarTrocaSenha)

    if (ativos.length === 1) {
      limparEmpresaEscolhida()
      const unico = ativos[0]
      return {
        id: supabaseUserId,
        name: unico.nomeUsuario,
        email,
        role: 'cliente',
        clienteId: unico.clienteId,
        usuarioClienteId: unico.usuarioClienteId,
        forcarTrocaSenha,
      }
    }

    const empresas: EmpresaDoLogin[] = ativos.map((c) => ({
      usuarioClienteId: c.usuarioClienteId,
      clienteId: c.clienteId,
      nome: c.nomeEmpresa,
      perfil: c.perfil,
    }))
    const guardada = lerEmpresaEscolhida()
    const escolhida =
      guardada && guardada.authUserId === supabaseUserId
        ? ativos.find((c) => c.usuarioClienteId === guardada.usuarioClienteId)
        : undefined

    if (!escolhida) limparEmpresaEscolhida()

    return {
      id: supabaseUserId,
      name: (escolhida ?? ativos[0]).nomeUsuario,
      email,
      role: 'cliente',
      clienteId: escolhida?.clienteId,
      usuarioClienteId: escolhida?.usuarioClienteId,
      forcarTrocaSenha,
      empresas,
      nomeEmpresa: escolhida?.nomeEmpresa,
      precisaEscolherEmpresa: !escolhida,
    }
  }

  // Login existe no Supabase Auth, mas não está vinculado a nenhum
  // cadastro ativo (funcionário ou usuário de cliente) — trata como
  // "sem acesso", em vez de deixar a pessoa entrar sem perfil nenhum.
  return null
}

export const authService = {
  async signIn(credentials: LoginCredentials): Promise<{ user: AuthUser | null; error?: string }> {
    const { data, error } = await supabase.auth.signInWithPassword({
      email: credentials.email.trim(),
      password: credentials.password,
    })

    if (error || !data.user) {
      return { user: null, error: 'E-mail ou senha inválidos.' }
    }

    const user = await montarAuthUser(data.user.id, data.user.email ?? credentials.email)
    if (!user) {
      // Desfaz o login no Supabase — a pessoa não tem cadastro ativo aqui.
      await supabase.auth.signOut()
      return {
        user: null,
        error: 'Este login não está vinculado a nenhum cadastro ativo no sistema.',
      }
    }

    return { user }
  },

  async signOut(): Promise<void> {
    limparEmpresaEscolhida()
    await supabase.auth.signOut()
  },

  /** Login com várias empresas: guarda a empresa escolhida (só nesta aba) e devolve o
   *  AuthUser já com essa empresa. Confere no banco que o login tem cadastro ATIVO nela. */
  async escolherEmpresa(usuarioClienteId: string): Promise<{ user: AuthUser | null; error?: string }> {
    const { data } = await supabase.auth.getSession()
    const supabaseUser = data.session?.user
    if (!supabaseUser) return { user: null, error: 'Sessão expirada. Entre novamente.' }

    const cadastros = await buscarCadastrosDeCliente(supabaseUser.id)
    const alvo = cadastros.find((c) => c.usuarioClienteId === usuarioClienteId && c.status === 'ativo')
    if (!alvo) return { user: null, error: 'Esta empresa não está disponível para o seu login.' }

    gravarEmpresaEscolhida({
      authUserId: supabaseUser.id,
      usuarioClienteId: alvo.usuarioClienteId,
      clienteId: alvo.clienteId,
    })
    const user = await montarAuthUser(supabaseUser.id, supabaseUser.email ?? '')
    return { user }
  },

  /** "Trocar de empresa": esquece a escolha desta aba e remonta o usuário (que volta a
   *  ficar "precisando escolher"). */
  async trocarEmpresa(): Promise<AuthUser | null> {
    limparEmpresaEscolhida()
    return this.getSession()
  },

  /** Recupera a sessão atual do Supabase (se houver) e monta o AuthUser
   *  correspondente — usado ao recarregar a página. */
  async getSession(): Promise<AuthUser | null> {
    const { data } = await supabase.auth.getSession()
    const supabaseUser = data.session?.user
    if (!supabaseUser) return null
    return montarAuthUser(supabaseUser.id, supabaseUser.email ?? '')
  },

  /** Troca a senha do usuário atualmente logado. Não pede a senha atual —
   *  o Supabase exige apenas uma sessão válida (já garantida pelo login).
   *  Retorna erro amigável em português para exibir no formulário. */
  async updatePassword(novaSenha: string): Promise<{ success: boolean; error?: string }> {
    const { error } = await supabase.auth.updateUser({ password: novaSenha })
    if (error) {
      return { success: false, error: 'Não foi possível alterar a senha. Tente novamente.' }
    }
    return { success: true }
  },

  /** Zera forcar_troca_senha de quem está logado, via função no banco
   *  (security definer). Necessário porque a RLS de UPDATE em `funcionarios`
   *  e em `usuarios_cliente` não libera a própria pessoa; a função é a única
   *  exceção controlada e só mexe na linha do usuário logado.
   *  - Funcionário/Admin: desativar_troca_senha_obrigatoria()
   *  - Usuário de cliente: desativar_troca_senha_obrigatoria_cliente()
   *    (migração 041). */
  async limparForcarTrocaSenha(): Promise<void> {
    const { data: sessao } = await supabase.auth.getSession()
    const authUserId = sessao.session?.user.id
    if (!authUserId) throw new Error('Sessão expirada. Entre novamente.')

    const { data: funcionario } = await supabase
      .from('funcionarios')
      .select('id')
      .eq('auth_user_id', authUserId)
      .maybeSingle()

    const funcao = funcionario
      ? 'desativar_troca_senha_obrigatoria'
      : 'desativar_troca_senha_obrigatoria_cliente'

    const { error } = await supabase.rpc(funcao)
    if (error) throw new Error(error.message)
  },
}
