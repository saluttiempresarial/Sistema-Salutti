import { supabase } from '@/lib/supabaseClient'
import type { UsuarioCliente, UsuarioClienteFormData } from '@/types/usuarioCliente'
import { loginUsuarioService } from '@/services/loginUsuarioService'

/**
 * Camada de serviço dos usuários (gestor/operador) de cada Cliente —
 * tabela `usuarios_cliente` no Supabase.
 *
 * Login de verdade (Supabase Auth + auth_user_id) é criado/redefinido via
 * a Edge Function `gerenciar-login-usuario` (ver loginUsuarioService) —
 * ela é quem tem acesso à service_role key, nunca este arquivo.
 */

export interface UsuarioClienteListResult {
  data: UsuarioCliente[]
}

interface UsuarioClienteRow {
  id: string
  cliente_id: string
  nome: string
  email: string
  cargo: string | null
  whatsapp: string | null
  telefone: string | null
  perfil: 'gestor' | 'operador'
  status: 'ativo' | 'inativo'
  forcar_troca_senha: boolean
  criado_em: string
  atualizado_em: string
}

function paraUsuarioCliente(row: UsuarioClienteRow): UsuarioCliente {
  return {
    id: row.id,
    clienteId: row.cliente_id,
    nome: row.nome,
    email: row.email,
    cargo: row.cargo ?? '',
    whatsapp: row.whatsapp ?? '',
    telefone: row.telefone ?? '',
    perfil: row.perfil,
    status: row.status,
    forcarTrocaSenha: row.forcar_troca_senha,
    criadoEm: row.criado_em,
    atualizadoEm: row.atualizado_em,
  }
}

function paraColunas(clienteId: string, formData: UsuarioClienteFormData) {
  return {
    cliente_id: clienteId,
    nome: formData.nome,
    email: formData.email,
    cargo: formData.cargo,
    whatsapp: formData.whatsapp,
    telefone: formData.telefone,
    perfil: formData.perfil,
    status: formData.status,
  }
}

export const usuarioClienteService = {
  async listarPorCliente(clienteId: string): Promise<UsuarioCliente[]> {
    const { data, error } = await supabase
      .from('usuarios_cliente')
      .select('*')
      .eq('cliente_id', clienteId)
      .order('perfil', { ascending: true }) // gestor antes de operador
      .order('nome', { ascending: true })
    if (error) throw new Error(error.message)
    return (data as UsuarioClienteRow[]).map(paraUsuarioCliente)
  },

  /** `opcoes.reaproveitarLogin`: login único para várias empresas (16/12/2026). O e-mail
   *  já tem login em outra empresa; o novo cadastro é ligado a esse mesmo login, mantendo
   *  a senha da pessoa (sem senha temporária e sem troca obrigatória). */
  async create(
    clienteId: string,
    formData: UsuarioClienteFormData,
    opcoes: { reaproveitarLogin?: boolean } = {}
  ): Promise<UsuarioCliente> {
    const reaproveitar = opcoes.reaproveitarLogin === true
    const { data, error } = await supabase
      .from('usuarios_cliente')
      // Senha temporária definida pelo Administrador: a pessoa será levada à
      // tela de troca de senha no primeiro acesso (migração 041).
      .insert({
        ...paraColunas(clienteId, formData),
        forcar_troca_senha: reaproveitar ? false : Boolean(formData.senhaTemporaria),
      })
      .select()
      .single()
    if (error) throw new Error(error.message)

    const row = data as UsuarioClienteRow

    if (formData.senhaTemporaria || reaproveitar) {
      try {
        await loginUsuarioService.criar('usuarios_cliente', row.id, formData.email, formData.senhaTemporaria, {
          reaproveitarLogin: reaproveitar,
        })
      } catch (erroLogin) {
        // Ver o mesmo comentário em funcionarioService.create — sem isso,
        // uma falha na criação do login deixa um cadastro "órfão" pra
        // trás, travando o e-mail pra uma nova tentativa.
        await supabase.from('usuarios_cliente').delete().eq('id', row.id)
        throw erroLogin
      }
    }

    return paraUsuarioCliente(row)
  },

  async update(id: string, formData: UsuarioClienteFormData): Promise<UsuarioCliente> {
    // 16/12/2026: se o e-mail mudou, troca primeiro o login real (Supabase Auth). A função
    // também atualiza o e-mail nos cadastros das outras empresas da mesma pessoa. Se falhar,
    // nada é gravado aqui e a mensagem de erro aparece.
    const { data: atual, error: erroAtual } = await supabase
      .from('usuarios_cliente')
      .select('email')
      .eq('id', id)
      .maybeSingle()
    if (erroAtual) throw new Error(erroAtual.message)
    const emailNovo = formData.email.trim().toLowerCase()
    if (atual && emailNovo && (atual.email ?? '').trim().toLowerCase() !== emailNovo) {
      await loginUsuarioService.atualizarEmail('usuarios_cliente', id, emailNovo)
    }

    const { data, error } = await supabase
      .from('usuarios_cliente')
      .update({
        nome: formData.nome,
        email: formData.email,
        cargo: formData.cargo,
        whatsapp: formData.whatsapp,
        telefone: formData.telefone,
        perfil: formData.perfil,
        status: formData.status,
        // Nova senha temporária: exige nova troca no próximo acesso.
        ...(formData.senhaTemporaria ? { forcar_troca_senha: true } : {}),
      })
      .eq('id', id)
      .select()
      .single()
    if (error) throw new Error(error.message)

    if (formData.senhaTemporaria) {
      // Cadastro sem login ainda (auth_user_id vazio): cria o login. Se já
      // existe, só redefine a senha.
      const jaTemLogin = Boolean((data as { auth_user_id?: string | null }).auth_user_id)
      if (jaTemLogin) {
        await loginUsuarioService.redefinirSenha('usuarios_cliente', id, formData.email, formData.senhaTemporaria)
      } else {
        await loginUsuarioService.criar('usuarios_cliente', id, formData.email, formData.senhaTemporaria)
      }
    }

    return paraUsuarioCliente(data as UsuarioClienteRow)
  },

  async remove(id: string): Promise<void> {
    const { error } = await supabase.from('usuarios_cliente').delete().eq('id', id)
    if (error) throw new Error(error.message)
  },

  /** Com `clienteId`, só considera repetido o e-mail já usado NA MESMA empresa — a mesma
   *  pessoa pode ter cadastro em empresas diferentes (login único, 16/12/2026). Sem
   *  `clienteId`, mantém o comportamento antigo (qualquer empresa). */
  async emailJaCadastrado(email: string, ignorarId?: string, clienteId?: string): Promise<boolean> {
    let query = supabase.from('usuarios_cliente').select('id').eq('email', email.trim().toLowerCase())
    if (ignorarId) query = query.neq('id', ignorarId)
    if (clienteId) query = query.eq('cliente_id', clienteId)
    const { data, error } = await query
    if (error) throw new Error(error.message)
    return (data?.length ?? 0) > 0
  },

  /** Busca só a foto de perfil do usuário do Cliente logado — usado pelo
   *  ClienteSidebar para exibir o avatar, sem precisar carregar o
   *  cadastro inteiro (nome, e-mail etc., que o próprio AuthUser já tem). */
  async buscarFotoPropria(usuarioClienteId: string): Promise<string | undefined> {
    const { data, error } = await supabase
      .from('usuarios_cliente')
      .select('foto_url')
      .eq('id', usuarioClienteId)
      .maybeSingle()
    if (error) throw new Error(error.message)
    return (data as { foto_url: string | null } | null)?.foto_url ?? undefined
  },

  /** Envia (ou substitui) a foto de perfil do usuário do Cliente logado.
   *  Mesmo padrão de funcionarioService.uploadFoto: caminho no Storage
   *  usa o próprio auth_user_id como pasta, upsert sempre sobrescreve o
   *  mesmo arquivo, e a URL salva ganha um parâmetro de versão para
   *  evitar foto antiga em cache no navegador.
   *
   *  IMPORTANTE: salva via a função atualizar_foto_propria_cliente() no
   *  banco, não com um update direto na tabela — a RLS de
   *  usuarios_cliente só libera UPDATE para Admin/Funcionário, então um
   *  update direto seria silenciosamente ignorado quando quem chama é o
   *  próprio usuário do Cliente (ver 028_foto_propria_usuario_cliente.sql). */
  async uploadFoto(authUserId: string, arquivo: File): Promise<string> {
    const extensao = arquivo.name.split('.').pop() ?? 'jpg'
    const caminho = `${authUserId}/foto.${extensao}`

    const { error: erroUpload } = await supabase.storage
      .from('usuarios-cliente-fotos')
      .upload(caminho, arquivo, { upsert: true })
    if (erroUpload) throw new Error(erroUpload.message)

    const { data } = supabase.storage.from('usuarios-cliente-fotos').getPublicUrl(caminho)
    const fotoUrl = `${data.publicUrl}?t=${Date.now()}`

    const { error: erroRpc } = await supabase.rpc('atualizar_foto_propria_cliente', { nova_url: fotoUrl })
    if (erroRpc) throw new Error(erroRpc.message)

    return fotoUrl
  },
}
