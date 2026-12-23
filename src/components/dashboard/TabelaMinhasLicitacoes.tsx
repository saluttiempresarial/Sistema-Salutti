// src/components/dashboard/TabelaMinhasLicitacoes.tsx
//
// Tabela "Minhas licitações" do Portal do Cliente, usada na página inicial
// (/cliente, com limite de linhas e link "Ver todas") e na tela Licitações
// (/cliente/licitacoes, completa). No computador largo é uma tabela; no tablet,
// uma lista de cartões. Ordenada pelo prazo interno mais próximo de vencer.
// Clicar numa licitação abre o detalhe (/cliente/licitacoes/:id).
// Na tela Licitações há também um campo de busca (23/12/2026): número do pregão / processo,
// órgão, cidade, UF, plataforma, UASG e objeto.
// 23/12/2026: colunas da tabela sem texto cortado (órgão, plataforma e número quebram em mais de
// uma linha) e com menos rolagem horizontal; na tela Licitações o título do cartão não se repete
// (a página já tem o título "Licitações").
// Nas licitações em que o cliente decidiu participar, o ícone do olho abre a
// proposta (/cliente/licitacoes/:id/proposta), igual ao que a equipe Salutti vê.

import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Etiqueta } from '@/components/dashboard/Etiqueta'
import { IconeDocumento, IconeOlho, IconeSetaDireita } from '@/components/icones'
import { DECISAO_CLIENTE_LABEL, type DecisaoCliente, type Licitacao } from '@/types/licitacao'
import type { TomEtiqueta } from '@/utils/eventosPainel'
import { formatarDataHora, formatarMoeda, calcularPrazoInterno, classificarUrgenciaPrazo } from '@/utils/prazoUtils'
import {
  prazoPropostaClienteInfo,
  situacaoAnaliseCliente,
  valorParticipacaoCliente,
  type SituacaoAnaliseCliente,
} from '@/utils/licitacaoCalculos'

type FiltroAnalise = SituacaoAnaliseCliente | 'participou' | 'nao_participou' | 'em_andamento' | 'todos'

// 23/12/2026: mesma lógica da tela do analista — "Todos" mostra tudo (inclusive as "Não participou"),
// "Em andamento" é o padrão ao abrir e esconde as "Não participou", que ficam por último.
const OPCOES_FILTRO: { valor: FiltroAnalise; rotulo: string }[] = [
  { valor: 'todos', rotulo: 'Todos' },
  { valor: 'em_andamento', rotulo: 'Em andamento' },
  { valor: 'pendente', rotulo: 'Pendente' },
  { valor: 'em_analise', rotulo: 'Em análise' },
  { valor: 'analisada', rotulo: 'Analisadas' },
  { valor: 'participou', rotulo: 'Participou' },
  { valor: 'nao_participou', rotulo: 'Não participou' },
]

/** Minúsculas e sem acento, para a busca não depender de maiúsculas nem de acentos. */
function normalizarTexto(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
}

/** Busca (23/12/2026): todas as palavras digitadas precisam aparecer em algum destes campos. */
function passaNaBusca(l: Licitacao, busca: string): boolean {
  const termos = normalizarTexto(busca).split(/\s+/).filter(Boolean)
  if (termos.length === 0) return true
  const texto = normalizarTexto(
    [l.numeroPregao, l.orgao, l.municipio, l.estado, l.portal, l.orgaoUasg, l.objeto].filter(Boolean).join(' '),
  )
  return termos.every((t) => texto.includes(t))
}

const URGENCIA_CLASSE: Record<string, string> = {
  vencido: 'font-medium text-red-600',
  atencao: 'font-medium text-brass',
  ok: 'font-medium text-forest-deep',
}

const TOM_DECISAO: Record<DecisaoCliente, TomEtiqueta> = {
  pendente: 'warning',
  participar: 'success',
  recusar: 'neutral',
}

/** Regra de cada botão do filtro (21/12/2026). "Em andamento" (23/12) = tudo, menos as "Não participou".
 *  "Participou" = o cliente confirmou participação;
 *  "Não participou" = o cliente recusou ou a licitação já foi encerrada como "Não participou".
 *  Pendente / Em análise / Analisadas seguem a regra de 09/11. Os botões são filtros, não
 *  grupos exclusivos: uma licitação recusada conta em "Analisadas" e em "Não participou". */
function passaNoFiltro(l: Licitacao, filtro: FiltroAnalise): boolean {
  switch (filtro) {
    case 'todos':
      return true
    case 'em_andamento':
      return !(l.decisaoCliente === 'recusar' || l.status === 'nao_participou')
    case 'participou':
      return l.decisaoCliente === 'participar'
    case 'nao_participou':
      return l.decisaoCliente === 'recusar' || l.status === 'nao_participou'
    default:
      return situacaoAnaliseCliente(l) === filtro
  }
}

/** Ícone do olho: abre a proposta comercial (só quando o cliente decidiu participar). */
function LinkVerProposta({ licitacao }: { licitacao: Licitacao }) {
  return (
    <Link
      to={`/cliente/licitacoes/${licitacao.id}/proposta`}
      title="Ver proposta"
      aria-label={`Ver proposta da licitação ${licitacao.numeroPregao}`}
      className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-forest/40 bg-forest-mist text-forest-deep shadow-sm transition-colors hover:bg-forest hover:text-white"
    >
      <IconeOlho className="h-5 w-5" />
    </Link>
  )
}

/** Número do pregão em até duas linhas: a modalidade e o número em destaque e, abaixo,
 *  o processo (o texto vem como "Pregão Eletrônico nº 125/2026 — Processo nº 160/2026"). */
function NumeroPregao({ numero }: { numero: string }) {
  const [principal, ...resto] = (numero || '').split(' — ')
  return (
    <>
      <span className="block font-medium text-ink">{principal || '—'}</span>
      {resto.length > 0 && <span className="block text-xs text-ink-soft">{resto.join(' — ')}</span>}
    </>
  )
}

function PrazoProposta({ licitacao }: { licitacao: Licitacao }) {
  if (licitacao.decisaoCliente === 'recusar') return <span className="text-ink-soft">—</span>
  const info = prazoPropostaClienteInfo(licitacao)
  return <span className={URGENCIA_CLASSE[info.urgencia]}>{info.texto}</span>
}

function ValorParticipacao({ licitacao }: { licitacao: Licitacao }) {
  if (licitacao.decisaoCliente === 'recusar') return <span className="text-ink-soft">—</span>
  const valor = valorParticipacaoCliente(licitacao)
  return <span>{valor != null ? formatarMoeda(valor) : '—'}</span>
}

interface TabelaMinhasLicitacoesProps {
  licitacoes: Licitacao[]
  carregando: boolean
  /** Máximo de linhas mostradas (sem limite quando omitido). */
  limite?: number
  /** Quando há mais licitações que o limite, mostra este link ("Ver todas"). */
  linkVerTodas?: string
  /** Mostra o filtro Pendente / Em análise / Analisadas / Participou / Não participou / Todos (tela Licitações). */
  comFiltro?: boolean
}

export function TabelaMinhasLicitacoes({ licitacoes, carregando, limite, linkVerTodas, comFiltro }: TabelaMinhasLicitacoesProps) {
  const navigate = useNavigate()
  const [filtro, setFiltro] = useState<FiltroAnalise>('em_andamento')
  const [busca, setBusca] = useState('')

  const contagens = useMemo(() => {
    // 22/12/2026: as recusadas / sem retorno ("Não participou") saem dos botões de situação;
    // só aparecem em "Não participou" e em "Todos" (23/12: "Todos" mostra tudo).
    // Os números não mudam com a busca.
    const c: Record<FiltroAnalise, number> = {
      pendente: 0,
      em_analise: 0,
      analisada: 0,
      participou: 0,
      nao_participou: 0,
      em_andamento: 0,
      todos: licitacoes.length,
    }
    licitacoes.forEach((l) => {
      if (passaNoFiltro(l, 'nao_participou')) {
        c.nao_participou += 1
        return
      }
      c.em_andamento += 1
      c[situacaoAnaliseCliente(l)] += 1
      if (passaNoFiltro(l, 'participou')) c.participou += 1
    })
    return c
  }, [licitacoes])

  // Ordenada pelo prazo interno mais próximo de vencer primeiro.
  const ordenadas = useMemo(() => {
    // Lista principal: sem as "Não participou". Elas só aparecem no botão "Não participou".
    const emAndamento = licitacoes.filter((l) => !passaNoFiltro(l, 'nao_participou'))
    let base = emAndamento
    if (comFiltro) {
      if (filtro === 'todos') base = licitacoes
      else if (filtro === 'nao_participou') base = licitacoes.filter((l) => passaNoFiltro(l, 'nao_participou'))
      else base = emAndamento.filter((l) => passaNoFiltro(l, filtro))
      if (busca.trim()) base = base.filter((l) => passaNaBusca(l, busca))
    }
    return [...base].sort((a, b) => {
      const prazoA = calcularPrazoInterno(a.dataEfetivaLicitacao || a.dataLicitacao).getTime()
      const prazoB = calcularPrazoInterno(b.dataEfetivaLicitacao || b.dataLicitacao).getTime()
      return prazoA - prazoB
    })
  }, [licitacoes, comFiltro, filtro, busca])

  const visiveis = limite ? ordenadas.slice(0, limite) : ordenadas
  const restantes = ordenadas.length - visiveis.length

  return (
    <section className="rounded-2xl border border-ink-soft/10 bg-white p-4 shadow-soft sm:p-6">
      {/* Na tela Licitações (com filtro) a própria página já tem o título. */}
      {!comFiltro && (
        <header className="mb-4 flex items-center gap-2.5">
          <IconeDocumento className="h-6 w-6 text-forest" />
          <h2 className="font-display text-xl font-semibold text-forest-deep">Minhas licitações</h2>
        </header>
      )}

      {comFiltro && !carregando && licitacoes.length > 0 && (
        <div className="relative mb-4">
          <svg
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-soft"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <circle cx="11" cy="11" r="7" />
            <path d="M20 20l-3.5-3.5" />
          </svg>
          <input
            type="text"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar por número do pregão, órgão, cidade ou plataforma"
            aria-label="Buscar licitações"
            className="w-full rounded-xl border border-ink-soft/20 bg-white py-2.5 pl-9 pr-10 font-body text-sm text-ink placeholder:text-ink-soft focus:border-forest focus:outline-none focus:ring-1 focus:ring-forest"
          />
          {busca && (
            <button
              type="button"
              onClick={() => setBusca('')}
              aria-label="Limpar busca"
              className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-ink-soft hover:bg-paper-2 hover:text-ink"
            >
              ✕
            </button>
          )}
        </div>
      )}

      {comFiltro && !carregando && licitacoes.length > 0 && (
        <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="Filtrar licitações">
          {OPCOES_FILTRO.map((opcao) => (
            <button
              key={opcao.valor}
              type="button"
              onClick={() => setFiltro(opcao.valor)}
              aria-pressed={filtro === opcao.valor}
              className={`rounded-full border px-4 py-1.5 font-body text-sm transition-colors ${
                filtro === opcao.valor
                  ? 'border-forest bg-forest font-semibold text-white'
                  : 'border-ink-soft/20 bg-white text-ink hover:bg-paper-2'
              }`}
            >
              {opcao.rotulo} ({contagens[opcao.valor]})
            </button>
          ))}
        </div>
      )}

      {carregando && (
        <p className="py-8 text-center font-body text-sm text-ink-soft">Carregando suas licitações...</p>
      )}

      {!carregando && visiveis.length === 0 && (
        <div className="py-8 text-center font-body text-sm text-ink-soft">
          {comFiltro && licitacoes.length > 0 && busca.trim() ? (
            <>
              <p>
                Nenhum resultado para “{busca.trim()}” {filtro === 'todos' ? 'nas suas licitações.' : 'neste filtro.'}
              </p>
              {filtro !== 'todos' && (
                <button
                  type="button"
                  onClick={() => setFiltro('todos')}
                  className="mt-2 font-semibold text-forest hover:underline"
                >
                  Buscar em todas
                </button>
              )}
            </>
          ) : comFiltro && licitacoes.length > 0 && filtro !== 'todos' ? (
            <p>Nenhuma licitação nesta situação.</p>
          ) : (
            <p>Nenhuma licitação atribuída a você ainda.</p>
          )}
        </div>
      )}

      {!carregando && visiveis.length > 0 && (
        <>
          {/* Computador largo: tabela */}
          <div className="hidden overflow-x-auto rounded-xl border border-ink-soft/10 2xl:block">
            <table className="w-full table-auto font-body text-sm">
              <thead className="bg-paper-2 text-left text-xs uppercase tracking-wide text-ink-soft">
                <tr>
                  <th className="min-w-[170px] px-2.5 py-3 align-bottom">Órgão</th>
                  <th className="min-w-[100px] px-2 py-3 align-bottom leading-tight">Plataforma</th>
                  <th className="min-w-[200px] px-2 py-3 align-bottom leading-tight">Número</th>
                  <th className="min-w-[100px] px-2 py-3 align-bottom leading-tight">Cidade / UF</th>
                  <th className="px-2 py-3 align-bottom leading-tight text-right">Valor total</th>
                  <th className="px-2 py-3 align-bottom leading-tight text-right">Valor da participação</th>
                  <th className="min-w-[90px] px-2 py-3 align-bottom leading-tight">Data da licitação</th>
                  <th className="min-w-[90px] px-2 py-3 align-bottom leading-tight">Limite de retorno</th>
                  <th className="min-w-[90px] px-2 py-3 align-bottom leading-tight">Prazo para alteração</th>
                  <th className="px-2 py-3 align-bottom leading-tight">Decisão</th>
                  <th className="w-20 px-2 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-soft/10">
                {visiveis.map((licitacao) => {
                  const dataReferencia = licitacao.dataEfetivaLicitacao || licitacao.dataLicitacao
                  const urgencia = classificarUrgenciaPrazo(dataReferencia)
                  const prazo = calcularPrazoInterno(dataReferencia)
                  return (
                    <tr key={licitacao.id} className="align-top hover:bg-paper-2/50">
                      <td className="max-w-[260px] px-2.5 py-3">
                        <button
                          type="button"
                          onClick={() => navigate(`/cliente/licitacoes/${licitacao.id}`)}
                          className="block w-full break-words text-left font-medium text-ink hover:text-forest-deep hover:underline"
                        >
                          {licitacao.orgao}
                        </button>
                      </td>
                      <td className="max-w-[170px] break-words px-2 py-3 text-ink-soft">{licitacao.portal || '—'}</td>
                      <td className="max-w-[340px] px-2 py-3">
                        <NumeroPregao numero={licitacao.numeroPregao} />
                      </td>
                      <td className="px-2 py-3 text-ink-soft">
                        {[licitacao.municipio, licitacao.estado].filter(Boolean).join(' / ')}
                      </td>
                      <td className="whitespace-nowrap px-2 py-3 text-right text-ink-soft">
                        {licitacao.valorTotalLicitacao != null ? formatarMoeda(licitacao.valorTotalLicitacao) : 'Sigiloso'}
                      </td>
                      <td className="whitespace-nowrap px-2 py-3 text-right font-medium text-ink">
                        <ValorParticipacao licitacao={licitacao} />
                      </td>
                      <td className="px-2 py-3 text-ink-soft">{formatarDataHora(dataReferencia)}</td>
                      <td className={`px-2 py-3 ${URGENCIA_CLASSE[urgencia]}`}>
                        {formatarDataHora(prazo.toISOString())}
                      </td>
                      <td className="px-2 py-3">
                        <PrazoProposta licitacao={licitacao} />
                      </td>
                      <td className="px-2 py-3">
                        <Etiqueta rotulo={DECISAO_CLIENTE_LABEL[licitacao.decisaoCliente]} tom={TOM_DECISAO[licitacao.decisaoCliente]} />
                      </td>
                      <td className="px-2 py-3">
                        <div className="flex items-center justify-end gap-1">
                          {licitacao.decisaoCliente === 'participar' && <LinkVerProposta licitacao={licitacao} />}
                          <button
                            type="button"
                            onClick={() => navigate(`/cliente/licitacoes/${licitacao.id}`)}
                            aria-label={`Abrir ${licitacao.numeroPregao}`}
                            className="flex h-8 w-8 items-center justify-center rounded-lg text-ink-soft hover:bg-forest-mist hover:text-forest-deep"
                          >
                            <IconeSetaDireita className="h-5 w-5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          {/* Tablet e notebook: lista de cartões */}
          <ul className="grid gap-3 md:grid-cols-2 2xl:hidden">
            {visiveis.map((licitacao) => {
              const dataReferencia = licitacao.dataEfetivaLicitacao || licitacao.dataLicitacao
              const urgencia = classificarUrgenciaPrazo(dataReferencia)
              const prazo = calcularPrazoInterno(dataReferencia)
              return (
                <li key={licitacao.id}>
                  <button
                    type="button"
                    onClick={() => navigate(`/cliente/licitacoes/${licitacao.id}`)}
                    className="block w-full rounded-xl border border-ink-soft/10 p-4 text-left transition-colors hover:bg-paper-2/60"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-body text-sm font-semibold text-ink">{licitacao.numeroPregao}</p>
                        <p className="line-clamp-2 font-body text-sm text-ink-soft" title={licitacao.orgao}>
                          {licitacao.orgao}
                        </p>
                      </div>
                      <Etiqueta rotulo={DECISAO_CLIENTE_LABEL[licitacao.decisaoCliente]} tom={TOM_DECISAO[licitacao.decisaoCliente]} />
                    </div>
                    <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 font-body text-xs">
                      <div>
                        <dt className="text-ink-soft">Plataforma</dt>
                        <dd className="truncate text-ink">{licitacao.portal || '—'}</dd>
                      </div>
                      <div>
                        <dt className="text-ink-soft">Cidade / UF</dt>
                        <dd className="text-ink">{[licitacao.municipio, licitacao.estado].filter(Boolean).join(' / ') || '—'}</dd>
                      </div>
                      <div>
                        <dt className="text-ink-soft">Valor total</dt>
                        <dd className="text-ink">
                          {licitacao.valorTotalLicitacao != null ? formatarMoeda(licitacao.valorTotalLicitacao) : 'Sigiloso'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-ink-soft">Valor da participação</dt>
                        <dd className="text-ink">
                          <ValorParticipacao licitacao={licitacao} />
                        </dd>
                      </div>
                      <div>
                        <dt className="text-ink-soft">Data da licitação</dt>
                        <dd className="text-ink">{formatarDataHora(dataReferencia)}</dd>
                      </div>
                      <div>
                        <dt className="text-ink-soft">Limite de retorno</dt>
                        <dd className={URGENCIA_CLASSE[urgencia]}>{formatarDataHora(prazo.toISOString())}</dd>
                      </div>
                      <div className="col-span-2">
                        <dt className="text-ink-soft">Prazo para alteração</dt>
                        <dd>
                          <PrazoProposta licitacao={licitacao} />
                        </dd>
                      </div>
                    </dl>
                  </button>
                  {licitacao.decisaoCliente === 'participar' && (
                    <Link
                      to={`/cliente/licitacoes/${licitacao.id}/proposta`}
                      className="mt-1.5 inline-flex items-center gap-2 rounded-lg border border-forest/40 bg-forest-mist px-3 py-1.5 font-body text-sm font-semibold text-forest-deep transition-colors hover:bg-forest hover:text-white"
                    >
                      <IconeOlho className="h-5 w-5" />
                      Ver proposta
                    </Link>
                  )}
                </li>
              )
            })}
          </ul>
        </>
      )}

      {restantes > 0 && linkVerTodas && (
        <p className="mt-4 font-body text-sm text-ink-soft">
          e mais {restantes}.{' '}
          <Link to={linkVerTodas} className="font-semibold text-forest hover:underline">
            Ver todas as licitações
          </Link>
        </p>
      )}
    </section>
  )
}
