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
import { StatusPill, StatusTone } from '../../../components/StatusPill';
import { DisputaFormModal } from './DisputaFormModal';
import { disputaService } from '../../../services/disputaService';
import { licitacaoService } from '../../../services/licitacaoService';
import { clienteService } from '../../../services/clienteService';
import {
  Disputa,
  DisputaFormData,
  SeloResultado,
  SELO_RESULTADO_LABEL,
  SITUACAO_PROCESSO_LABEL,
  SITUACOES_PROCESSO_NOVAS,
  ACAO_PENDENTE_LABEL,
  calcularSeloResultado,
  classeDoResultadoLote,
  situacaoDaDisputa,
  situacaoSemAcaoPendente,
} from '../../../types/disputa';
import { Licitacao } from '../../../types/licitacao';
import { rotuloDoMotivo } from '../../../types/motivoNaoParticipacao';
import { formatarDataHora, formatarMoeda } from '../../../utils/prazoUtils';

/** Selo exibido quando a disputa ainda não tem nenhum lote com resultado. */
type SeloExibido = SeloResultado | 'sem_resultado';

const SELO_TONE: Record<SeloExibido, StatusTone> = {
  nao_participou: 'neutral',
  cancelada: 'danger',
  aguardando: 'warning',
  ganhou: 'success',
  parcial: 'info',
  perdeu: 'danger',
  sem_resultado: 'neutral',
};

type SituacaoProcessoTipo = NonNullable<Disputa['situacaoProcesso']>;

// Tom do selo da situação do processo: andamento = neutro/azul; adjudicada e
// homologada = verde; encerradas sem vencedor = vermelho; suspensa = âmbar.
const SITUACAO_PROCESSO_TONE: Record<SituacaoProcessoTipo, StatusTone> = {
  em_analise: 'info',
  em_recurso: 'info',
  cancelada: 'danger',
  em_julgamento: 'info',
  em_habilitacao: 'info',
  em_fase_recursal: 'info',
  adjudicada: 'success',
  homologada: 'success',
  suspensa: 'warning',
  deserta: 'danger',
  fracassada: 'danger',
  revogada: 'danger',
  anulada: 'danger',
};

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
    return licitacoes.filter((l) => !idsComDisputa.has(l.id) && l.decisaoCliente === 'participar');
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

  return (
    <div className="min-h-screen bg-paper p-4 sm:p-8">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold text-forest-deep sm:text-3xl">Disputas</h1>
        </div>
        {podeEditar && licitacoesSemDisputa.length > 0 && (
          <select
            onChange={(e) => {
              const licitacao = licitacoesSemDisputa.find((l) => l.id === e.target.value);
              if (licitacao) abrirNova(licitacao);
              e.target.value = '';
            }}
            defaultValue=""
            className="rounded-md bg-forest px-4 py-2.5 font-body text-sm font-medium text-paper shadow-soft"
          >
            <option value="" disabled className="bg-white text-ink-soft">
              + Registrar disputa para...
            </option>
            {licitacoesSemDisputa.map((l) => (
              <option key={l.id} value={l.id} className="bg-white text-ink">
                {l.numeroPregao} — {l.orgao}
              </option>
            ))}
          </select>
        )}
      </header>

      {/* Cards (respeitam os filtros) */}
      <section
        aria-label="Resumo das disputas"
        className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4"
        data-testid="cards-disputas"
      >
        <div className="rounded-xl border border-charcoal-3/10 bg-white p-4 shadow-soft">
          <p className="font-body text-xs uppercase tracking-wide text-ink-soft">Disputas no período</p>
          <p className="mt-1 font-display text-2xl font-semibold text-forest-deep">{cards.total}</p>
          <p className="mt-1 font-body text-xs text-ink-soft">
            {cards.comParticipacao} com participação ({percentual(cards.comParticipacao, cards.total)})
          </p>
        </div>
        <div className="rounded-xl border border-charcoal-3/10 bg-white p-4 shadow-soft">
          <p className="font-body text-xs uppercase tracking-wide text-ink-soft">Aguardando homologação</p>
          <p className="mt-1 font-display text-2xl font-semibold text-forest-deep">{cards.aguardando}</p>
          <p className="mt-1 font-body text-xs text-ink-soft">Lotes arrematados em análise, recurso ou suspensa</p>
        </div>
        <div className="rounded-xl border border-charcoal-3/10 bg-white p-4 shadow-soft">
          <p className="font-body text-xs uppercase tracking-wide text-ink-soft">Ganhas (homologadas)</p>
          <p className="mt-1 font-display text-2xl font-semibold text-forest-deep">{cards.ganhas}</p>
          <p className="mt-1 font-body text-xs text-ink-soft">
            Taxa de vitória: {taxaVitoria} (ganhas ÷ ganhas + perdidas, só resultados definitivos)
          </p>
        </div>
        <div className="rounded-xl border border-charcoal-3/10 bg-white p-4 shadow-soft">
          <p className="font-body text-xs uppercase tracking-wide text-ink-soft">Valor homologado</p>
          <p className="mt-1 font-display text-2xl font-semibold text-forest-deep">
            {formatarMoeda(cards.valorHomologado)}
          </p>
          <p className="mt-1 font-body text-xs text-ink-soft">Soma dos valores ofertados dos lotes ganhos</p>
        </div>
      </section>

      {/* Filtros */}
      <div className="mb-4 flex flex-wrap items-end gap-3 font-body text-sm">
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
        <label className="flex flex-col text-xs text-ink-soft">
          Sessão de
          <input
            type="date"
            value={filtroDe}
            onChange={(e) => setFiltroDe(e.target.value)}
            className={`${CLASSE_CAMPO} mt-1 text-sm text-ink`}
          />
        </label>
        <label className="flex flex-col text-xs text-ink-soft">
          Sessão até
          <input
            type="date"
            value={filtroAte}
            onChange={(e) => setFiltroAte(e.target.value)}
            className={`${CLASSE_CAMPO} mt-1 text-sm text-ink`}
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

      <div className="overflow-x-auto rounded-xl border border-charcoal-3/10 bg-white shadow-soft">
        <table className="w-full min-w-[1200px] font-body text-sm">
          <thead className="bg-paper-2 text-left text-xs uppercase tracking-wide text-ink-soft">
            <tr>
              <th className="px-4 py-3">Sessão</th>
              <th className="px-4 py-3">Cliente</th>
              <th className="px-4 py-3">Licitação</th>
              <th className="px-4 py-3">Participou</th>
              <th className="px-4 py-3">Lotes/itens</th>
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
                const motivoNao =
                  disputa.participou === false
                    ? disputa.motivoNaoParticipacao === 'outro' && disputa.motivoNaoParticipacaoOutro
                      ? disputa.motivoNaoParticipacaoOutro
                      : rotuloDoMotivo(disputa.motivoNaoParticipacao)
                    : null;
                return (
                  <tr key={disputa.id} className="hover:bg-paper-2/60">
                    <td className="whitespace-nowrap px-4 py-3 text-ink-soft">
                      {disputa.dataSessaoRealizada
                        ? formatarDataHora(disputa.dataSessaoRealizada)
                        : licitacao?.dataLicitacao
                          ? formatarDataHora(licitacao.dataLicitacao)
                          : '—'}
                    </td>
                    <td className="px-4 py-3 text-ink">
                      {licitacao ? (nomesClientes[licitacao.clienteId] ?? '—') : '—'}
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-ink">{licitacao?.numeroPregao ?? '—'}</p>
                      <p className="text-xs text-ink-soft">
                        {[licitacao?.portal, licitacao?.orgao].filter(Boolean).join(' · ')}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      {disputa.participou === true && <span className="text-ink">Sim</span>}
                      {disputa.participou === false && (
                        <>
                          <span className="font-medium text-ink">Não</span>
                          {motivoNao && <p className="text-xs text-ink-soft">{motivoNao}</p>}
                        </>
                      )}
                      {disputa.participou === undefined && <span className="text-ink-soft">—</span>}
                    </td>
                    <td className="px-4 py-3 text-ink-soft">{resumoDosLotes(disputa)}</td>
                    <td className="px-4 py-3">
                      {disputa.participou === false && !disputa.situacaoProcesso ? (
                        <span className="text-ink-soft">—</span>
                      ) : (
                        <StatusPill label={SITUACAO_PROCESSO_LABEL[situacao]} tone={SITUACAO_PROCESSO_TONE[situacao]} />
                      )}
                      {situacaoDaDisputa(disputa) === 'definitiva' && disputa.homologadoEm && (
                        <p className="mt-1 text-xs text-ink-soft">
                          Homologada em {formatarDataSimples(disputa.homologadoEm)}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {temAcaoPendente(disputa) ? (
                        <>
                          <p className="font-medium text-ink">{ACAO_PENDENTE_LABEL[disputa.acaoPendente!]}</p>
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
                              {urgencia === 'vencido' ? 'Vencido em ' : 'Prazo: '}
                              {formatarDataHora(disputa.prazoAcao)}
                            </p>
                          )}
                        </>
                      ) : (
                        <span className="text-ink-soft">—</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right text-ink">
                      {valor > 0 ? formatarMoeda(valor) : <span className="text-ink-soft">—</span>}
                    </td>
                    <td className="px-4 py-3">
                      <StatusPill
                        label={selo === 'sem_resultado' ? 'Sem resultado' : SELO_RESULTADO_LABEL[selo]}
                        tone={SELO_TONE[selo]}
                      />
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
                          className="text-forest-deep hover:underline"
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
