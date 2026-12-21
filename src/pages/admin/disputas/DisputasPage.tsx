// src/pages/admin/disputas/DisputasPage.tsx
//
// Tela de Disputas (/admin/disputas). Lista o resultado de cada disputa já
// registrada, com destaque visual para ganhos/perdas e link direto para a
// ata no SIGA Pregão, quando informado.
//
// REESTRUTURADO em 28/09: o resultado deixou de ser um valor único pra
// disputa inteira (Nossa oferta/Valor vencedor/Vencedor) e virou uma
// tabela por item/grupo dentro do DisputaFormModal.
//
// AJUSTADO em 26/10/2026: a lista virou painel de ACOMPANHAMENTO ("Situação
// do processo" e "Ação pendente" com o prazo; quem tem ação pendente aparece
// primeiro, pelo prazo mais próximo).
//
// REESTRUTURADO em dez/2026 (Etapa 5 do plano de reestruturação de Disputas):
//   - 4 cards no topo, que respeitam os filtros;
//   - filtros: Cliente, Resultado (selo), Situação, Próxima ação e Período
//     da sessão (de/até);
//   - colunas: Sessão, Cliente, Licitação, Participou, Lotes/itens, Situação,
//     Próxima ação, Valor arrematado, Resultado (selo) e Ações;
//   - o "Resultado" agora é o SELO calculado pelo sistema (gravado em
//     disputas.selo_resultado); disputas do modelo anterior, sem o selo
//     gravado, têm o selo calculado na hora, a partir dos lotes já salvos;
//   - tabela com rolagem horizontal em telas estreitas.
// Mantidos: permissões (Funcionário só vê a carteira dele), o seletor
// "+ Registrar disputa para...", o link da ata e o uso do modal.

import { useEffect, useState, useCallback, useMemo } from 'react';
import { useAuth } from '../../../context/AuthContext';
import { usePermissoes } from '../../../hooks/usePermissoes';
import { limparCacheAcoesDisputa } from '../../../hooks/useAcoesDisputa';
import { DisputaFormModal } from './DisputaFormModal';
import { disputaService } from '../../../services/disputaService';
import { licitacaoService } from '../../../services/licitacaoService';
import { clienteService } from '../../../services/clienteService';
import {
  Disputa,
  DisputaFormData,
  SeloResultado,
  SELO_RESULTADO_LABEL,
  MOTIVO_CANCELAMENTO_LABEL,
  SITUACAO_PROCESSO_LABEL,
  SITUACOES_PROCESSO_NOVAS,
  ACAO_PENDENTE_LABEL,
  calcularSeloResultado,
  classeDoResultadoLote,
  rotuloMotivoDisputa,
  situacaoDaDisputa,
  situacaoSemAcaoPendente,
} from '../../../types/disputa';
import { Licitacao } from '../../../types/licitacao';
import { rotuloDoMotivo } from '../../../types/motivoNaoParticipacao';
import { formatarDataHora, formatarMoeda } from '../../../utils/prazoUtils';

/** Selo exibido quando a disputa ainda não tem nenhum lote com resultado. */
type SeloExibido = SeloResultado | 'sem_resultado';

const SELO_ESTILO: Record<SeloExibido, string> = {
  nao_participou: 'bg-paper-2 text-ink-soft',
  cancelada: 'bg-paper-2 text-ink-soft',
  aguardando: 'bg-brass-pale text-brass',
  ganhou: 'bg-forest-mist text-forest-deep',
  parcial: 'bg-sky-50 text-sky-800',
  perdeu: 'bg-red-50 text-red-700',
  sem_resultado: 'bg-paper-2 text-ink-soft',
};

/** Abrevia só para exibição: "Pregão Eletrônico nº 11/2026 — Processo nº 7872/2026"
 *  vira "PE 11/2026" e "Proc. 7872/2026". O texto original não é alterado. */
function abreviarLicitacao(numeroPregao?: string): { principal: string; processo: string | null } {
  const texto = (numeroPregao ?? '').trim();
  if (!texto) return { principal: '—', processo: null };
  const partes = /^(.*?)\s*[—–-]\s*Processo\s+n[º°o.]*\s*(.+)$/i.exec(texto);
  const bruto = partes ? partes[1].trim() : texto;
  const principal = bruto.replace(/^Preg[ãa]o\s+Eletr[ôo]nico\s+n[º°o.]*\s*/i, 'PE ').trim();
  return { principal: principal || texto, processo: partes ? `Proc. ${partes[2].trim()}` : null };
}

type SituacaoProcessoTipo = NonNullable<Disputa['situacaoProcesso']>;

/** Janela de "prazo próximo" da Próxima ação (pedido da reestruturação: 3 dias). */
const DIAS_PRAZO_PROXIMO = 3;

/** Situação do processo da disputa; as antigas (sem o campo) deduzem pela
 *  data de homologação. */
function situacaoDoProcesso(d: Disputa): SituacaoProcessoTipo {
  return d.situacaoProcesso ?? (d.homologadoEm ? 'homologada' : 'em_julgamento');
}

/** Selo do resultado: o gravado pelo sistema; nas disputas do modelo
 *  anterior (sem selo gravado) é calculado na hora. */
function seloDaDisputa(d: Disputa): SeloExibido {
  return d.seloResultado ?? calcularSeloResultado(d) ?? 'sem_resultado';
}

function temAcaoPendente(d: Disputa): boolean {
  if (situacaoSemAcaoPendente(situacaoDoProcesso(d))) return false;
  return !!d.acaoPendente && d.acaoPendente !== 'nenhuma';
}

/** Urgência do prazo da ação: vencido, próximo (até 3 dias) ou normal. */
function urgenciaDoPrazo(prazoIso?: string): 'vencido' | 'proximo' | 'normal' | null {
  if (!prazoIso) return null;
  const prazo = new Date(prazoIso).getTime();
  if (isNaN(prazo)) return null;
  const agora = Date.now();
  if (prazo < agora) return 'vencido';
  if (prazo - agora <= DIAS_PRAZO_PROXIMO * 24 * 60 * 60 * 1000) return 'proximo';
  return 'normal';
}

/** Data (yyyy-mm-dd, no fuso local) usada pelo filtro de período: a sessão
 *  realizada e, se faltar, a data da licitação. */
function dataDaSessao(d: Disputa, licitacao?: Licitacao): string | null {
  const iso = d.dataSessaoRealizada ?? licitacao?.dataLicitacao;
  if (!iso) return null;
  const data = new Date(iso);
  if (isNaN(data.getTime())) return null;
  const mm = String(data.getMonth() + 1).padStart(2, '0');
  const dd = String(data.getDate()).padStart(2, '0');
  return `${data.getFullYear()}-${mm}-${dd}`;
}

/** Valor da linha: último lance total (modelo novo) ou total fechado (anterior). */
function valorDaLinha(l: Disputa['itens'][number]): number {
  return l.valorOfertadoTotal ?? l.totalFechado ?? 0;
}

/** Soma dos valores dos lotes/itens arrematados. */
function valorArrematado(d: Disputa): number {
  return d.itens
    .filter((l) => classeDoResultadoLote(l.resultadoItem, l.motivoPerdaHabilitacao) === 'arrematado')
    .reduce((soma, l) => soma + valorDaLinha(l), 0);
}

/** Resumo dos lotes: "2 lotes · 1 arrematado · 1 em 3º". */
function resumoDosLotes(d: Disputa): string {
  const total = d.itens.length;
  if (total === 0) return '—';
  const soItens = d.itens.every((l) => !!l.itemId);
  const unidade = soItens ? (total === 1 ? 'item' : 'itens') : total === 1 ? 'lote' : 'lotes';
  const partes: string[] = [`${total} ${unidade}`];

  const contagem = new Map<string, number>();
  const somar = (texto: string) => contagem.set(texto, (contagem.get(texto) ?? 0) + 1);
  for (const l of d.itens) {
    const classe = classeDoResultadoLote(l.resultadoItem, l.motivoPerdaHabilitacao);
    if (classe === 'arrematado') somar('arrematado');
    else if (classe === 'desclassificado') somar('desclassificado');
    else if (classe === 'inabilitado') somar('inabilitado');
    else if (classe === 'nao_arrematado') somar(l.posicao ? `em ${l.posicao}º` : 'não arrematado');
    else somar('sem resultado');
  }
  contagem.forEach((qtd, texto) => {
    const plural = qtd > 1 && /ado$/.test(texto) ? `${texto.slice(0, -1)}os` : texto;
    partes.push(`${qtd} ${plural}`);
  });
  return partes.join(' · ');
}

/** "yyyy-mm-dd" → "dd/mm/aaaa" sem passar por Date (evita o recuo de um dia
 *  por fuso horário que acontece com datas sem horário). */
function formatarDataSimples(valor: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(valor);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  return new Date(valor).toLocaleDateString('pt-BR');
}

function percentual(parte: number, total: number): string {
  if (total === 0) return '—';
  return `${Math.round((parte / total) * 100)}%`;
}

const CLASSE_CAMPO =
  'rounded-md border border-charcoal-3/20 bg-white px-3 py-2 focus:border-forest focus:outline-none focus:ring-2 focus:ring-forest/20';

export function DisputasPage() {
  const { user } = useAuth();
  const { carregando: carregandoPermissoes, restricaoDados, podeAcessarModulo } = usePermissoes();
  const usuarioAtual = user?.name ?? 'Usuário atual';
  const podeEditar = podeAcessarModulo('disputas', 'editar');

  const [disputas, setDisputas] = useState<Disputa[]>([]);
  const [licitacoes, setLicitacoes] = useState<Licitacao[]>([]);
  const [nomesClientes, setNomesClientes] = useState<Record<string, string>>({});
  const [carregando, setCarregando] = useState(true);
  const [filtroCliente, setFiltroCliente] = useState('');
  const [filtroResultado, setFiltroResultado] = useState('');
  const [filtroSituacao, setFiltroSituacao] = useState('');
  const [filtroAcao, setFiltroAcao] = useState('');
  const [filtroDe, setFiltroDe] = useState('');
  const [filtroAte, setFiltroAte] = useState('');
  // 30/09, a pedido do Márcio: um erro no carregamento (ex.: falha de
  // permissão/consulta no Supabase) deixava a tela travada em "Carregando
  // disputas..." pra sempre, porque setCarregando(false) só rodava no
  // caminho de sucesso. Agora sempre desliga o carregando e mostra o erro.
  const [erroCarregar, setErroCarregar] = useState<string | null>(null);

  const [modalAberto, setModalAberto] = useState(false);
  const [disputaEmEdicao, setDisputaEmEdicao] = useState<Disputa | null>(null);
  const [licitacaoSelecionada, setLicitacaoSelecionada] = useState<Licitacao | null>(null);

  const carregar = useCallback(async () => {
    if (carregandoPermissoes) return;
    setCarregando(true);
    setErroCarregar(null);
    try {
      const [todasDisputas, resultadoLicitacoes] = await Promise.all([
        disputaService.listarTodas(),
        licitacaoService.listar({ pageSize: 1000, ...restricaoDados }),
      ]);
      // Licitações já vêm filtradas pela permissão — restringe as disputas às
      // que pertencem a uma dessas licitações (evita expor disputa de um
      // cliente fora da carteira do funcionário).
      const idsLicitacoesPermitidas = new Set(resultadoLicitacoes.itens.map((l) => l.id));
      setDisputas(todasDisputas.filter((d) => idsLicitacoesPermitidas.has(d.licitacaoId)));
      setLicitacoes(resultadoLicitacoes.itens);
    } catch (erro) {
      setErroCarregar(erro instanceof Error ? erro.message : 'Erro desconhecido ao carregar as disputas.');
    } finally {
      setCarregando(false);
    }
    // Nomes dos clientes: consulta separada — se falhar, a lista continua
    // funcionando e a coluna Cliente mostra "—" (não derruba a tela).
    try {
      const resultadoClientes = await clienteService.list({ page: 1, pageSize: 200 });
      const mapa: Record<string, string> = {};
      resultadoClientes.data.forEach((c) => {
        mapa[c.id] = c.empresa.nomeFantasia || c.empresa.razaoSocial;
      });
      setNomesClientes(mapa);
    } catch {
      setNomesClientes({});
    }
  }, [carregandoPermissoes, restricaoDados]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  const licitacaoPorId = useMemo(() => {
    const mapa = new Map<string, Licitacao>();
    licitacoes.forEach((l) => mapa.set(l.id, l));
    return mapa;
  }, [licitacoes]);

  // Licitações que ainda não têm disputa registrada — candidatas a "nova disputa"
  const licitacoesSemDisputa = useMemo(() => {
    const idsComDisputa = new Set(disputas.map((d) => d.licitacaoId));
    // Quem realmente indica "o cliente topou, essa licitação vai a disputa" é
    // decisaoCliente (setado por registrar_decisao_cliente quando o cliente
    // clica "Quero Participar") — corrigido em 29/09; "status" é um campo
    // separado, editado manualmente.
    // 21/12/2026: também entram as que o cliente RECUSOU e cuja sessão já passou — para o
    // analista/administrador registrar a disputa e marcar "Participamos? Não" (motivo opcional).
    // Antes elas não apareciam aqui e ficavam para sempre como "Pendente".
    const agora = Date.now();
    return licitacoes.filter((l) => {
      if (idsComDisputa.has(l.id)) return false;
      if (l.decisaoCliente === 'participar') return true;
      return l.decisaoCliente === 'recusar' && new Date(l.dataEfetivaLicitacao || l.dataLicitacao).getTime() <= agora;
    });
  }, [disputas, licitacoes]);

  // Clientes que aparecem nas disputas listadas (opções do filtro "Cliente").
  const clientesDasDisputas = useMemo(() => {
    const ids = new Set<string>();
    disputas.forEach((d) => {
      const clienteId = licitacaoPorId.get(d.licitacaoId)?.clienteId;
      if (clienteId) ids.add(clienteId);
    });
    return Array.from(ids)
      .map((id) => ({ id, nome: nomesClientes[id] ?? 'Cliente sem nome' }))
      .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  }, [disputas, licitacaoPorId, nomesClientes]);

  const disputasFiltradas = useMemo(() => {
    const filtradas = disputas.filter((d) => {
      const licitacao = licitacaoPorId.get(d.licitacaoId);
      if (filtroCliente && licitacao?.clienteId !== filtroCliente) return false;
      if (filtroResultado && seloDaDisputa(d) !== filtroResultado) return false;
      if (filtroSituacao && situacaoDoProcesso(d) !== filtroSituacao) return false;
      if (filtroAcao === 'com_acao' && !temAcaoPendente(d)) return false;
      if (filtroAcao === 'prazo') {
        const urgencia = temAcaoPendente(d) ? urgenciaDoPrazo(d.prazoAcao) : null;
        if (urgencia !== 'vencido' && urgencia !== 'proximo') return false;
      }
      if (filtroDe || filtroAte) {
        const data = dataDaSessao(d, licitacao);
        if (!data) return false;
        if (filtroDe && data < filtroDe) return false;
        if (filtroAte && data > filtroAte) return false;
      }
      return true;
    });
    // Quem tem ação pendente vem primeiro, pelo prazo mais próximo; o restante
    // mantém a ordem original (mais recentemente atualizadas primeiro).
    return [...filtradas].sort((a, b) => {
      const aAcao = temAcaoPendente(a);
      const bAcao = temAcaoPendente(b);
      if (aAcao !== bAcao) return aAcao ? -1 : 1;
      if (!aAcao) return 0;
      const aPrazo = a.prazoAcao ? new Date(a.prazoAcao).getTime() : Number.MAX_SAFE_INTEGER;
      const bPrazo = b.prazoAcao ? new Date(b.prazoAcao).getTime() : Number.MAX_SAFE_INTEGER;
      return aPrazo - bPrazo;
    });
  }, [disputas, licitacaoPorId, filtroCliente, filtroResultado, filtroSituacao, filtroAcao, filtroDe, filtroAte]);

  // Cards do topo — calculados sobre as disputas JÁ filtradas.
  const cards = useMemo(() => {
    const total = disputasFiltradas.length;
    const comParticipacao = disputasFiltradas.filter((d) => d.participou !== false).length;
    let aguardando = 0;
    let ganhas = 0;
    let perdidas = 0;
    let valorHomologado = 0;
    for (const d of disputasFiltradas) {
      const selo = seloDaDisputa(d);
      if (selo === 'aguardando') aguardando += 1;
      if (selo === 'ganhou' || selo === 'parcial') {
        ganhas += 1;
        // Valor homologado: lotes ganhos de disputas já homologadas.
        valorHomologado += valorArrematado(d);
      }
      if (selo === 'perdeu') perdidas += 1;
    }
    return { total, comParticipacao, aguardando, ganhas, perdidas, valorHomologado };
  }, [disputasFiltradas]);

  const temFiltro = !!(filtroCliente || filtroResultado || filtroSituacao || filtroAcao || filtroDe || filtroAte);

  function limparFiltros() {
    setFiltroCliente('');
    setFiltroResultado('');
    setFiltroSituacao('');
    setFiltroAcao('');
    setFiltroDe('');
    setFiltroAte('');
  }

  function abrirNova(licitacao: Licitacao) {
    setLicitacaoSelecionada(licitacao);
    setDisputaEmEdicao(null);
    setModalAberto(true);
  }

  function abrirEdicao(disputa: Disputa) {
    const licitacao = licitacaoPorId.get(disputa.licitacaoId);
    if (!licitacao) return;
    setLicitacaoSelecionada(licitacao);
    setDisputaEmEdicao(disputa);
    setModalAberto(true);
  }

  async function salvar(dados: DisputaFormData) {
    if (disputaEmEdicao) {
      await disputaService.atualizar(disputaEmEdicao.id, dados, usuarioAtual);
    } else {
      await disputaService.criar(dados, usuarioAtual);
    }
    limparCacheAcoesDisputa();
    await carregar();
  }

  const TOTAL_COLUNAS = 10;
  const taxaVitoria = percentual(cards.ganhas, cards.ganhas + cards.perdidas);

  const CLASSE_ROTULO_FILTRO = 'font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-soft';
  const CLASSE_CARTAO = 'rounded-xl border border-charcoal-3/10 bg-white p-4 shadow-soft';
  const CLASSE_ROTULO_CARTAO = 'font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-soft';

  return (
    <div className="min-h-screen bg-paper p-4 sm:p-8">
      <header className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold text-forest-deep sm:text-3xl">Disputas</h1>
          <p className="mt-1 font-body text-sm text-ink-soft">Participação e resultado das licitações</p>
        </div>
        {podeEditar && licitacoesSemDisputa.length > 0 && (
          <select
            onChange={(e) => {
              const licitacao = licitacoesSemDisputa.find((l) => l.id === e.target.value);
              if (licitacao) abrirNova(licitacao);
              e.target.value = '';
            }}
            defaultValue=""
            aria-label="Registrar disputa"
            className="rounded-md bg-forest px-4 py-2.5 font-body text-sm font-semibold text-paper shadow-soft"
          >
            <option value="" disabled className="bg-white text-ink-soft">
              + Registrar disputa
            </option>
            {licitacoesSemDisputa.map((l) => (
              <option key={l.id} value={l.id} className="bg-white text-ink">
                {l.numeroPregao} — {l.orgao}
                {l.decisaoCliente === 'recusar' ? ' (cliente recusou)' : ''}
              </option>
            ))}
          </select>
        )}
      </header>

      {/* Cards (respeitam os filtros) */}
      <section
        aria-label="Resumo das disputas"
        className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4"
        data-testid="cards-disputas"
      >
        <div className={CLASSE_CARTAO}>
          <p className={CLASSE_ROTULO_CARTAO}>Disputas no período</p>
          <p className="mt-1 font-display text-3xl font-semibold text-forest-deep">{cards.total}</p>
          <p className="mt-1 font-body text-xs text-ink-soft">
            {cards.comParticipacao} com participação ({percentual(cards.comParticipacao, cards.total)})
          </p>
        </div>
        <div className={CLASSE_CARTAO}>
          <p className={CLASSE_ROTULO_CARTAO}>Aguardando homologação</p>
          <p className="mt-1 font-display text-3xl font-semibold text-brass">{cards.aguardando}</p>
          <p className="mt-1 font-body text-xs text-ink-soft">Em análise, recurso ou suspensas</p>
        </div>
        <div className={CLASSE_CARTAO}>
          <p className={CLASSE_ROTULO_CARTAO}>Ganhas (homologadas)</p>
          <p className="mt-1 font-display text-3xl font-semibold text-forest-deep">{cards.ganhas}</p>
          <p className="mt-1 font-body text-xs text-ink-soft">
            Taxa de vitória: {taxaVitoria} (ganhas ÷ ganhas + perdidas, só resultados definitivos)
          </p>
        </div>
        <div className="rounded-xl bg-forest-deep p-4 text-paper shadow-soft">
          <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-paper/70">Valor homologado</p>
          <p className="mt-1 font-display text-3xl font-semibold">{formatarMoeda(cards.valorHomologado)}</p>
          <p className="mt-1 font-body text-xs text-paper/70">Base para faturamento</p>
        </div>
      </section>

      {/* Filtros */}
      <div className="mb-5 font-body text-sm">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <label className="flex flex-col gap-1">
            <span className={CLASSE_ROTULO_FILTRO}>Cliente</span>
            <select
              value={filtroCliente}
              onChange={(e) => setFiltroCliente(e.target.value)}
              aria-label="Filtrar por cliente"
              className={CLASSE_CAMPO}
            >
              <option value="">Todos os clientes</option>
              {clientesDasDisputas.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nome}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className={CLASSE_ROTULO_FILTRO}>Resultado</span>
            <select
              value={filtroResultado}
              onChange={(e) => setFiltroResultado(e.target.value)}
              aria-label="Filtrar por resultado"
              className={CLASSE_CAMPO}
            >
              <option value="">Todos os resultados</option>
              {(Object.keys(SELO_RESULTADO_LABEL) as SeloResultado[]).map((value) => (
                <option key={value} value={value}>
                  {SELO_RESULTADO_LABEL[value]}
                </option>
              ))}
              <option value="sem_resultado">Sem resultado informado</option>
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className={CLASSE_ROTULO_FILTRO}>Situação</span>
            <select
              value={filtroSituacao}
              onChange={(e) => setFiltroSituacao(e.target.value)}
              aria-label="Filtrar por situação do processo"
              className={CLASSE_CAMPO}
            >
              <option value="">Todas as situações do processo</option>
              {SITUACOES_PROCESSO_NOVAS.map((value) => (
                <option key={value} value={value}>
                  {SITUACAO_PROCESSO_LABEL[value]}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className={CLASSE_ROTULO_FILTRO}>Próxima ação</span>
            <select
              value={filtroAcao}
              onChange={(e) => setFiltroAcao(e.target.value)}
              aria-label="Filtrar por próxima ação"
              className={CLASSE_CAMPO}
            >
              <option value="">Próxima ação: todas</option>
              <option value="com_acao">Com ação pendente</option>
              <option value="prazo">Prazo vencido ou próximo</option>
            </select>
          </label>
        </div>
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <label className="flex min-w-[200px] flex-1 flex-col gap-1">
            <span className={CLASSE_ROTULO_FILTRO}>Período da sessão — de</span>
            <input
              type="date"
              value={filtroDe}
              onChange={(e) => setFiltroDe(e.target.value)}
              aria-label="Sessão de"
              className={CLASSE_CAMPO}
            />
          </label>
          <label className="flex min-w-[200px] flex-1 flex-col gap-1">
            <span className={CLASSE_ROTULO_FILTRO}>até</span>
            <input
              type="date"
              value={filtroAte}
              onChange={(e) => setFiltroAte(e.target.value)}
              aria-label="Sessão até"
              className={CLASSE_CAMPO}
            />
          </label>
          {temFiltro && (
            <button
              type="button"
              onClick={limparFiltros}
              className="rounded-md border border-charcoal-3/20 bg-white px-3 py-2 text-ink-soft hover:bg-paper-2"
            >
              Limpar filtros
            </button>
          )}
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border border-charcoal-3/10 bg-white shadow-soft">
        <table className="w-full min-w-[1200px] font-body text-sm">
          <thead className="bg-paper-2 text-left font-mono text-[11px] uppercase tracking-[0.06em] text-ink-soft">
            <tr>
              <th className="px-4 py-3">Sessão</th>
              <th className="px-4 py-3">Cliente</th>
              <th className="px-4 py-3">Licitação</th>
              <th className="px-4 py-3">Participou</th>
              <th className="px-4 py-3">Lotes / itens</th>
              <th className="px-4 py-3">Situação</th>
              <th className="px-4 py-3">Próxima ação</th>
              <th className="px-4 py-3 text-right">Valor arrematado</th>
              <th className="px-4 py-3">Resultado</th>
              <th className="px-4 py-3 text-right">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-charcoal-3/10">
            {carregando && (
              <tr>
                <td colSpan={TOTAL_COLUNAS} className="px-4 py-8 text-center text-ink-soft">
                  Carregando disputas...
                </td>
              </tr>
            )}
            {!carregando && erroCarregar && (
              <tr>
                <td colSpan={TOTAL_COLUNAS} className="px-4 py-8 text-center text-red-700">
                  Não foi possível carregar as disputas: {erroCarregar}
                </td>
              </tr>
            )}
            {!carregando && !erroCarregar && disputasFiltradas.length === 0 && (
              <tr>
                <td colSpan={TOTAL_COLUNAS} className="px-4 py-8 text-center text-ink-soft">
                  {disputas.length > 0
                    ? 'Nenhuma disputa encontrada com esses filtros.'
                    : 'Nenhuma disputa registrada ainda.'}
                </td>
              </tr>
            )}
            {!carregando &&
              disputasFiltradas.map((disputa) => {
                const licitacao = licitacaoPorId.get(disputa.licitacaoId);
                const selo = seloDaDisputa(disputa);
                const situacao = situacaoDoProcesso(disputa);
                const valor = valorArrematado(disputa);
                const urgencia = temAcaoPendente(disputa) ? urgenciaDoPrazo(disputa.prazoAcao) : null;
                const nomeLicitacao = abreviarLicitacao(licitacao?.numeroPregao);
                const motivoNao =
                  disputa.participou === false
                    ? disputa.motivoNaoParticipacao === 'outro' && disputa.motivoNaoParticipacaoOutro
                      ? disputa.motivoNaoParticipacaoOutro
                      : rotuloMotivoDisputa(disputa.motivoNaoParticipacao) || rotuloDoMotivo(disputa.motivoNaoParticipacao)
                    : null;
                const dataSessao = disputa.dataSessaoRealizada ?? licitacao?.dataLicitacao;
                return (
                  <tr key={disputa.id} className="align-top hover:bg-paper-2/60">
                    <td className="whitespace-nowrap px-4 py-3 text-ink">
                      {dataSessao ? formatarDataHora(dataSessao).split(/[\s,]+/)[0] : '—'}
                    </td>
                    <td className="px-4 py-3 font-semibold text-ink">
                      {licitacao ? (nomesClientes[licitacao.clienteId] ?? '—') : '—'}
                    </td>
                    <td className="px-4 py-3" title={licitacao?.numeroPregao}>
                      <p className="font-semibold text-ink">{nomeLicitacao.principal}</p>
                      <p className="text-xs text-ink-soft">
                        {[nomeLicitacao.processo, licitacao?.portal, licitacao?.orgao].filter(Boolean).join(' · ')}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      {disputa.participou === true && <span className="text-ink">Sim</span>}
                      {disputa.participou === false && (
                        <>
                          <span className="text-ink">Não</span>
                          {motivoNao && <p className="text-xs text-ink-soft">{motivoNao}</p>}
                        </>
                      )}
                      {disputa.participou === undefined && <span className="text-ink-soft">—</span>}
                    </td>
                    <td className="px-4 py-3 text-ink">{resumoDosLotes(disputa)}</td>
                    <td className="px-4 py-3 text-ink">
                      {disputa.participou === false && !disputa.situacaoProcesso ? (
                        <span className="text-ink-soft">—</span>
                      ) : (
                        <>
                          {SITUACAO_PROCESSO_LABEL[situacao]}
                          {situacao === 'cancelada' && disputa.motivoCancelamento && (
                            <p className="text-xs text-ink-soft">{MOTIVO_CANCELAMENTO_LABEL[disputa.motivoCancelamento]}</p>
                          )}
                          {situacaoDaDisputa(disputa) === 'definitiva' && disputa.homologadoEm && (
                            <p className="text-xs text-ink-soft">
                              Homologada em {formatarDataSimples(disputa.homologadoEm)}
                            </p>
                          )}
                        </>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {temAcaoPendente(disputa) ? (
                        <>
                          <p className="font-semibold text-ink">
                            <span
                              aria-hidden="true"
                              className={
                                urgencia === 'vencido'
                                  ? 'text-red-700'
                                  : urgencia === 'proximo'
                                    ? 'text-brass'
                                    : 'text-ink-soft'
                              }
                            >
                              ●{' '}
                            </span>
                            {ACAO_PENDENTE_LABEL[disputa.acaoPendente!]}
                          </p>
                          {disputa.prazoAcao && (
                            <p
                              className={`text-xs ${
                                urgencia === 'vencido'
                                  ? 'font-semibold text-red-700'
                                  : urgencia === 'proximo'
                                    ? 'font-semibold text-brass'
                                    : 'text-ink-soft'
                              }`}
                            >
                              {urgencia === 'vencido' ? 'venceu em ' : 'até '}
                              {formatarDataHora(disputa.prazoAcao)}
                            </p>
                          )}
                        </>
                      ) : (
                        <span className="text-ink-soft">—</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-semibold text-ink">
                      {valor > 0 ? formatarMoeda(valor) : <span className="font-normal text-ink-soft">—</span>}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-block whitespace-nowrap rounded-full px-2.5 py-1 font-mono text-[11px] font-bold uppercase tracking-wide ${SELO_ESTILO[selo]}`}
                      >
                        {selo === 'sem_resultado' ? 'Sem resultado' : SELO_RESULTADO_LABEL[selo]}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right">
                      {disputa.linkAtaSigaPregao && (
                        <a
                          href={disputa.linkAtaSigaPregao}
                          target="_blank"
                          rel="noreferrer"
                          className="mr-3 text-forest-deep hover:underline"
                        >
                          Ver ata ↗
                        </a>
                      )}
                      {podeEditar && (
                        <button
                          type="button"
                          onClick={() => abrirEdicao(disputa)}
                          className="font-semibold text-forest-deep hover:underline"
                        >
                          Editar
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
          </tbody>
        </table>
      </div>

      <p className="mt-3 font-body text-xs text-ink-soft">
        <span className="text-red-700">●</span> Prazo vencido &nbsp; <span className="text-brass">●</span> Prazo nos
        próximos {DIAS_PRAZO_PROXIMO} dias &nbsp;&nbsp; O selo "Resultado" é calculado automaticamente pelo sistema.
      </p>

      {licitacaoSelecionada && (
        <DisputaFormModal
          isOpen={modalAberto}
          onClose={() => setModalAberto(false)}
          onSave={salvar}
          licitacaoId={licitacaoSelecionada.id}
          numeroPregaoReferencia={licitacaoSelecionada.numeroPregao}
          disputaEmEdicao={disputaEmEdicao}
        />
      )}
    </div>
  );
}
