// src/utils/visaoPainel.ts
//
// "Visões" dos quatro cartões da tela inicial interna (Administrador e Funcionário).
// Cada cartão leva à tela Licitações com ?visao=<id>, e a lista mostra exatamente as
// licitações que o cartão contou (21/12/2026, Márcio). A regra fica num lugar só para o
// número do cartão e a lista não divergirem.
//
// Base de todas: licitações em andamento (sem ganho/perdido) e já liberadas ao cliente.

import type { Licitacao } from '@/types/licitacao'
import { classificarUrgenciaPrazo } from '@/utils/prazoUtils'

export type VisaoPainel = 'ativas' | 'prazos_vencidos' | 'prazos_proximos' | 'aguardando_decisao'

export const VISOES_PAINEL: Record<VisaoPainel, string> = {
  ativas: 'Licitações ativas (em andamento)',
  prazos_vencidos: 'Prazos vencidos (o cliente não altera mais)',
  prazos_proximos: 'Prazos próximos (vencem até o próximo dia útil)',
  aguardando_decisao: 'Aguardando decisão do cliente',
}

/** Valida o valor vindo do endereço; devolve null se não for uma visão conhecida. */
export function visaoPainelDaUrl(valor: string | null): VisaoPainel | null {
  return valor && valor in VISOES_PAINEL ? (valor as VisaoPainel) : null
}

/** Endereço da tela Licitações já com a visão aplicada. */
export function enderecoVisaoPainel(visao: VisaoPainel): string {
  return `/admin/licitacoes?visao=${visao}`
}

/** A licitação entra na visão? (`l` já deve ser uma licitação em andamento.) */
export function licitacaoNaVisao(l: Licitacao, visao: VisaoPainel): boolean {
  if (l.status === 'ganho' || l.status === 'perdido' || l.status === 'nao_participou') return false
  if (!l.liberadaAoClienteEm) return false
  switch (visao) {
    case 'ativas':
      return true
    case 'aguardando_decisao':
      return l.decisaoCliente === 'pendente'
    case 'prazos_vencidos':
      return classificarUrgenciaPrazo(l.dataEfetivaLicitacao || l.dataLicitacao) === 'vencido'
    case 'prazos_proximos':
      return classificarUrgenciaPrazo(l.dataEfetivaLicitacao || l.dataLicitacao) === 'atencao'
  }
}
