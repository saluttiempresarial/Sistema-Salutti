import { supabase } from '@/lib/supabaseClient'

/**
 * Chama a Edge Function `gerenciar-login-usuario` (supabase/functions/) —
 * a única forma seria pra criar/redefinir um login real (Supabase Auth)
 * a partir do site, já que isso exige a service_role key, que não pode
 * ficar no código do navegador.
 *
 * Usada por funcionarioService e usuarioClienteService — não chame essa
 * função diretamente de um componente de tela.
 */

// Quando a Edge Function responde com status de erro (4xx/5xx), o cliente
// do Supabase joga fora o corpo da resposta e só entrega uma mensagem
// genérica ("Edge Function returned a non-2xx status code") em
// `error.message` — a mensagem de verdade (o campo `erro` que a função
// manda) fica escondida dentro de `error.context`, que é o Response cru.
// Essa função lê esse Response e recupera a mensagem real.
async function extrairMensagemDeErro(error: unknown): Promise<string> {
  const contexto = (error as { context?: Response })?.context
  if (contexto && typeof contexto.json === 'function') {
    try {
      const corpo = await contexto.clone().json()
      if (corpo?.erro) return corpo.erro as string
    } catch {
      // corpo não era JSON — cai pro fallback abaixo
    }
  }
  return error instanceof Error ? error.message : 'Erro desconhecido ao falar com a função de login'
}

export const loginUsuarioService = {
  /** `opcoes.reaproveitarLogin` (só para `usuarios_cliente`): liga o novo cadastro ao
   *  login que o e-mail já tem em outra empresa, sem criar outro e sem trocar a senha
   *  (por isso a senha pode ficar vazia). Ver gerenciar-login-usuario, etapa 3. */
  async criar(
    tabela: 'funcionarios' | 'usuarios_cliente',
    registroId: string,
    email: string,
    senha: string,
    opcoes: { reaproveitarLogin?: boolean } = {}
  ) {
    const { data, error } = await supabase.functions.invoke('gerenciar-login-usuario', {
      body: { acao: 'criar', tabela, registroId, email, senha, reaproveitarLogin: opcoes.reaproveitarLogin === true },
    })
    if (error) throw new Error(await extrairMensagemDeErro(error))
    if (data?.erro) throw new Error(data.erro)
    return data as { ok: true; authUserId: string; reaproveitado?: boolean }
  },

  /** 16/12/2026: confere se o e-mail já tem login de cliente (e em quais empresas) ou se
   *  pertence a um funcionário, para a tela pedir a confirmação do vínculo. Só leitura. */
  async verificarEmail(email: string) {
    const { data, error } = await supabase.functions.invoke('gerenciar-login-usuario', {
      body: { acao: 'verificar_email', email },
    })
    if (error) throw new Error(await extrairMensagemDeErro(error))
    if (data?.erro) throw new Error(data.erro)
    if (!data?.ok) throw new Error('A função de login não respondeu como esperado. Confira se foi publicada com o código mais recente.')
    return data as { ok: true; loginDeClienteExiste: boolean; empresas: string[]; ehFuncionario: boolean }
  },

  /** 16/12/2026: troca o e-mail de LOGIN (Supabase Auth) pela Edge Function
   *  `atualizar-email-usuario`. Sem isso, mudar o e-mail no cadastro não alterava o
   *  e-mail com que a pessoa entra no sistema. */
  async atualizarEmail(tabela: 'funcionarios' | 'usuarios_cliente', registroId: string, email: string) {
    const { data, error } = await supabase.functions.invoke('atualizar-email-usuario', {
      body: { tabela, registroId, email },
    })
    if (error) throw new Error(await extrairMensagemDeErro(error))
    if (data?.erro) throw new Error(data.erro)
    // Só vale como sucesso se a função respondeu `ok: true`. Se publicarem uma função
    // errada (ex.: o código de exemplo do Supabase), nada foi trocado no login — melhor
    // avisar do que gravar o cadastro com um e-mail que o login não conhece.
    if (!data?.ok) {
      throw new Error('A função de troca de e-mail não respondeu como esperado. Confira se ela foi publicada com o código correto.')
    }
    return data as { ok: true; semLogin?: boolean }
  },

  async redefinirSenha(tabela: 'funcionarios' | 'usuarios_cliente', registroId: string, email: string, senha: string) {
    const { data, error } = await supabase.functions.invoke('gerenciar-login-usuario', {
      body: { acao: 'redefinir_senha', tabela, registroId, email, senha },
    })
    if (error) throw new Error(await extrairMensagemDeErro(error))
    if (data?.erro) throw new Error(data.erro)
    return data as { ok: true }
  },
}
