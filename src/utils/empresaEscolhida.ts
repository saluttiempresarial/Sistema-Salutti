// src/utils/empresaEscolhida.ts
//
// Login único para várias empresas (dez/2026): quando o mesmo login atende mais de uma
// empresa-cliente, a pessoa escolhe com qual empresa vai trabalhar. A escolha fica guardada
// só na aba do navegador (sessionStorage): fechar a aba ou sair do sistema apaga a escolha,
// e cada aba pode, se necessário, trabalhar com uma empresa. Guardamos junto o id do login
// para nunca reaproveitar a escolha de outra pessoa que tenha usado o mesmo computador.

const CHAVE = 'salutti_empresa_escolhida'

export interface EmpresaEscolhida {
  authUserId: string
  usuarioClienteId: string
  clienteId: string
}

export function lerEmpresaEscolhida(): EmpresaEscolhida | null {
  try {
    const bruto = sessionStorage.getItem(CHAVE)
    if (!bruto) return null
    const valor = JSON.parse(bruto) as Partial<EmpresaEscolhida>
    if (!valor.authUserId || !valor.usuarioClienteId || !valor.clienteId) return null
    return valor as EmpresaEscolhida
  } catch {
    return null
  }
}

export function gravarEmpresaEscolhida(escolha: EmpresaEscolhida): void {
  try {
    sessionStorage.setItem(CHAVE, JSON.stringify(escolha))
  } catch {
    // Sem sessionStorage (navegador restrito): a escolha vale só até recarregar a página.
  }
}

export function limparEmpresaEscolhida(): void {
  try {
    sessionStorage.removeItem(CHAVE)
  } catch {
    // nada a fazer
  }
}

/** Id da empresa escolhida — usado como `p_cliente_id` nas funções de relatório do banco.
 *  `null` quando o login tem uma empresa só (o banco descobre sozinho). */
export function clienteIdEscolhido(): string | null {
  return lerEmpresaEscolhida()?.clienteId ?? null
}
