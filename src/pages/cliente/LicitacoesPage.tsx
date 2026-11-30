// src/pages/cliente/LicitacoesPage.tsx
//
// Tela Licitações do Portal do Cliente (rota /cliente/licitacoes) — a tabela
// completa "Minhas licitações". Clicar numa licitação abre a tela de detalhes
// (/cliente/licitacoes/:id), onde ficam os botões de decisão.
//
// 19/10: os cartões, o calendário e "Próximos eventos" passaram para a página
// inicial (InicioPage.tsx, rota /cliente). Aqui ficam só a tabela (computador
// largo) ou a lista de cartões (tablet), ordenadas pelo prazo mais próximo.

import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useAuth } from '@/context/AuthContext'
import { licitacaoService } from '@/services/licitacaoService'
import { TabelaMinhasLicitacoes } from '@/components/dashboard/TabelaMinhasLicitacoes'
import type { Licitacao } from '@/types/licitacao'

export function LicitacoesPage() {
  const { user } = useAuth()
  const [licitacoes, setLicitacoes] = useState<Licitacao[]>([])
  const [carregando, setCarregando] = useState(true)

  // Atalho dos cartões do Início (30/11/2026): ?decisao=pendente mostra só as
  // licitações aguardando a decisão do cliente e ?decisao=participar só as que
  // ele escolheu participar. Sem o parâmetro, a lista segue completa.
  const [searchParams] = useSearchParams()
  const parametroDecisao = searchParams.get('decisao')
  const decisaoFiltrada = parametroDecisao === 'pendente' || parametroDecisao === 'participar' ? parametroDecisao : null
  const licitacoesVisiveis = decisaoFiltrada
    ? licitacoes.filter((l) => l.decisaoCliente === decisaoFiltrada)
    : licitacoes

  useEffect(() => {
    if (!user?.clienteId) {
      setCarregando(false)
      return
    }
    let ativo = true
    licitacaoService.listarPorClienteComItens(user.clienteId).then((itens) => {
      if (!ativo) return
      setLicitacoes(itens)
      setCarregando(false)
    })
    return () => {
      ativo = false
    }
  }, [user?.clienteId])

  const container = 'mx-auto w-full max-w-[1600px] px-4 py-6 sm:px-6 lg:px-8'

  if (!user?.clienteId) {
    return (
      <div className={container}>
        <h1 className="mb-4 font-display text-2xl font-semibold text-forest-deep sm:text-3xl">
          Bem-vindo, {user?.name ?? 'Cliente'}
        </h1>
        <div className="rounded-2xl border border-ink-soft/10 bg-white p-6 shadow-soft">
          <p className="font-body text-sm text-ink-soft">
            Este login não está vinculado a um registro de cliente ainda. Peça para a equipe Salutti
            associar seu usuário a um cliente cadastrado.
          </p>
        </div>
      </div>
    )
  }

  return (
    <div className={container}>
      <header className="mb-6">
        <h1 className="font-display text-2xl font-semibold text-forest-deep sm:text-3xl">Licitações</h1>
        <p className="font-body text-sm text-ink-soft">Todas as licitações atribuídas a você.</p>
      </header>

      {decisaoFiltrada && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-brass/30 bg-white px-4 py-3 font-body text-sm text-ink shadow-soft">
          <p>
            Mostrando apenas:{' '}
            <span className="font-semibold">
              {decisaoFiltrada === 'pendente' ? 'Aguardando sua decisão' : 'Participando'}
            </span>
            {!carregando && ` (${licitacoesVisiveis.length})`}
          </p>
          <Link to="/cliente/licitacoes" className="font-semibold text-forest hover:underline">
            Ver todas as licitações
          </Link>
        </div>
      )}

      <TabelaMinhasLicitacoes licitacoes={licitacoesVisiveis} carregando={carregando} comFiltro />
    </div>
  )
}
