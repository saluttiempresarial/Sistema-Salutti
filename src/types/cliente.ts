export type ClienteStatus = 'ativo' | 'inativo'

export const CLIENTE_STATUS_LABEL: Record<ClienteStatus, string> = {
  ativo: 'Ativo',
  inativo: 'Inativo',
}

/** Porte da empresa — ME/EPP tem preferência legal em licitações (Lei
 *  Complementar 123/2006). No sistema, a regra é o inverso: um item
 *  marcado como exclusivo ME/EPP (ItemLicitacao.exclusivoMeEpp) bloqueia
 *  a Proposta Comercial apenas para clientes classificados como "demais"
 *  — participação de empresa "Demais" nesse item seria irregular. */
export type PorteEmpresa = 'me_epp' | 'demais'

export const PORTE_EMPRESA_LABEL: Record<PorteEmpresa, string> = {
  me_epp: 'ME/EPP',
  demais: 'Demais',
}

/** Portais de compras públicas em que o cliente pode ter cadastro (lista definida pela Salutti em
 *  18/12/2026). Para cada um registra-se se o cadastro do cliente está Ativo ou Inativo; sem
 *  marcação = "Não informado". */
export type StatusPortalCliente = 'ativo' | 'inativo'

export const STATUS_PORTAL_CLIENTE_LABEL: Record<StatusPortalCliente, string> = {
  ativo: 'Ativo',
  inativo: 'Inativo',
}

export const PORTAIS_CLIENTE = [
  { id: 'compras_gov_br', rotulo: 'Compras.gov.br' },
  { id: 'bll_compras', rotulo: 'BLL Compras' },
  { id: 'portal_compras_publicas', rotulo: 'Portal de Compras Públicas' },
  { id: 'bbmnet', rotulo: 'BBMNET' },
  { id: 'licitacoes_e', rotulo: 'Licitações-e (Banco do Brasil)' },
  { id: 'licitanet', rotulo: 'Licitanet' },
  { id: 'comprasbr', rotulo: 'ComprasBR' },
  { id: 'fiorilli', rotulo: 'Fiorilli (SCPI – Portal de Compras)' },
  { id: 'bnc_compras', rotulo: 'BNC Compras' },
  { id: 'licitar_digital', rotulo: 'Licitar Digital' },
  { id: 'outro', rotulo: 'Outro / portal próprio' },
] as const

export type PortalClienteId = (typeof PORTAIS_CLIENTE)[number]['id']

export interface ClientePortais {
  status: Partial<Record<PortalClienteId, StatusPortalCliente>>
  /** Nome do "Outro / portal próprio" (só faz sentido quando esse portal tem status). */
  outroNome: string
}

export function criarPortaisVazios(): ClientePortais {
  return { status: {}, outroNome: '' }
}

/** Aceita qualquer valor vindo do banco e devolve os portais completos e válidos. */
export function normalizarPortais(valor: unknown): ClientePortais {
  const resultado = criarPortaisVazios()
  if (!valor || typeof valor !== 'object') return resultado
  const origem = valor as { status?: unknown; outroNome?: unknown }
  if (origem.status && typeof origem.status === 'object') {
    const status = origem.status as Record<string, unknown>
    PORTAIS_CLIENTE.forEach(({ id }) => {
      const v = status[id]
      if (v === 'ativo' || v === 'inativo') resultado.status[id] = v
    })
  }
  if (typeof origem.outroNome === 'string') resultado.outroNome = origem.outroNome
  return resultado
}

export interface ClienteDadosEmpresa {
  razaoSocial: string
  nomeFantasia: string
  cnpj: string
  segmento: string
  inscricaoEstadual: string
  site: string
  porte: PorteEmpresa
  /** Portais de compras em que o cliente tem cadastro (ativo/inativo). */
  portais: ClientePortais
}

export interface ClienteEndereco {
  cep: string
  endereco: string
  numero: string
  complemento: string
  bairro: string
  cidade: string
  estado: string
}

export interface ClienteContato {
  responsavel: string
  cargo: string
  whatsapp: string
  telefone: string
  email: string
}

/**
 * Login de usuários do cliente NÃO fica mais aqui — um cliente pode ter
 * vários usuários (gestor + operadores), gerenciados separadamente em
 * src/types/usuarioCliente.ts e src/services/usuarioClienteService.ts.
 */
export interface Cliente {
  id: string
  empresa: ClienteDadosEmpresa
  endereco: ClienteEndereco
  contato: ClienteContato
  status: ClienteStatus
  observacoes: string
  criadoEm: string
  atualizadoEm: string
}

export interface ClienteFormData {
  empresa: ClienteDadosEmpresa
  endereco: ClienteEndereco
  contato: ClienteContato
  status: ClienteStatus
  observacoes: string
}

export function criarClienteFormVazio(): ClienteFormData {
  return {
    empresa: {
      razaoSocial: '',
      nomeFantasia: '',
      cnpj: '',
      segmento: '',
      inscricaoEstadual: '',
      site: '',
      porte: 'demais',
      portais: criarPortaisVazios(),
    },
    endereco: {
      cep: '',
      endereco: '',
      numero: '',
      complemento: '',
      bairro: '',
      cidade: '',
      estado: '',
    },
    contato: {
      responsavel: '',
      cargo: '',
      whatsapp: '',
      telefone: '',
      email: '',
    },
    status: 'ativo',
    observacoes: '',
  }
}

export function clienteParaFormData(cliente: Cliente): ClienteFormData {
  return {
    empresa: {
      ...cliente.empresa,
      portais: { status: { ...cliente.empresa.portais?.status }, outroNome: cliente.empresa.portais?.outroNome ?? '' },
    },
    endereco: { ...cliente.endereco },
    contato: { ...cliente.contato },
    status: cliente.status,
    observacoes: cliente.observacoes,
  }
}

export const SEGMENTOS_DISPONIVEIS = [
  'Serviços Gerais',
  'Higiene e Sanitizantes',
  'Máquinas e Ferramentas',
  'Materiais de Construção',
  'Alimentos',
  'Tecnologia e Informática',
  'Outros',
]

export const ESTADOS_BRASILEIROS = [
  'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS',
  'MG', 'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC',
  'SP', 'SE', 'TO',
]
