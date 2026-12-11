// src/pages/admin/disputas/DisputaFormModal.tsx
//
// Registra o resultado de uma sessão de disputa já realizada no SIGA Pregão.
//
// REESTRUTURADO em dez/2026 (Etapa 4 do plano de reestruturação de Disputas,
// a pedido do Márcio). O formulário agora tem 5 blocos:
//   1. Participação      — "Participamos?" (Sim/Não), motivo, data/hora da sessão
//   2. Resultado por lote/item — um card por UNIDADE DE RESULTADO
//   3. Resumo geral      — calculado
//   4. Andamento         — só aparece se algum lote foi arrematado
//   5. Observação
// O selo do resultado (Não participou, Cancelada, Aguardando, Ganhou, Parcial,
// Perdeu) é CALCULADO por calcularSeloResultado (types/disputa.ts) e gravado
// pelo disputaService; nunca é digitado.
//
// REGRA DA UNIDADE DE RESULTADO (definida pelo Márcio em 03/12/2026 e válida
// SÓ para a Disputa — o cadastro da licitação e a Proposta Comercial não mudam):
//   1. Edital que disputa por ITEM (estrutura "Item")      → cada item é um ITEM.
//   2. Lote/grupo com UM único item                         → ITEM.
//   3. Lote/grupo com DOIS ou mais itens                    → GRUPO (um resultado
//      para o lote inteiro; os itens ficam em "Ver itens").
//   4. A nomenclatura e a numeração do edital ("Lote 3", "Grupo 1", "Item 12")
//      são sempre preservadas na tela.
// Disputa já salva: vale o que foi gravado (linha com grupoId = GRUPO; linha com
// itemId = ITEM); a regra só define o padrão de uma disputa nova.
//
// VALORES: no ITEM o "Valor ofertado" é o preço UNITÁRIO (como no portal e como
// os relatórios por item leem em valor_fechado); o total do item (unitário ×
// quantidade) é calculado e gravado em valor_ofertado_total. No GRUPO o valor
// ofertado é o TOTAL do lote.
// CESTA/KIT (item único com componentes): igual ao grupo, o analista escolhe "Valor total
// da cesta" (só o lance unitário) ou "Soma dos componentes" (preço unitário de cada
// componente × quantidade por cesta; o valor ofertado unitário é a soma). Os preços dos
// componentes são gravados em disputa_itens.precos_unitarios_itens, com a posição do
// componente na lista ("0", "1", …) como chave — sem migração nova. Na cesta por
// componentes, TODOS os componentes precisam de preço para salvar (no grupo, não).
//
// REMOVIDO da tela (autorizado): "Adjudicada em" (o dado já gravado é
// preservado), o seletor "Como a disputa aconteceu", o selo "Resultado
// provisório", as situações Em julgamento/Em habilitação/Em fase recursal e as
// opções "Ganho (homologado)"/"Perdido (homologado)".
//
// PRESERVADO da versão anterior: só aparecem os itens que o Cliente preencheu
// na Proposta Comercial; regra de 06/10 (lote acima da referência fica fora da
// disputa; item avulso acima da referência só com liberação); resultado já
// gravado continua visível; data/hora da sessão vem da licitação; mensagem de
// erro ao salvar; ação pendente + prazo (alerta no sino e no painel).
// Exige a migração 070.

import { useEffect, useMemo, useState } from 'react';
import { Modal } from '../../../components/Modal';
import { Button } from '../../../components/Button';
import {
  Disputa,
  DisputaFormData,
  DisputaResultadoLinha,
  DisputaResultadoLinhaFormData,
  ClasseResultadoLote,
  ResultadoItemDisputa,
  MotivoPerdaEvitavel,
  MOTIVO_PERDA_EVITAVEL_LABEL,
  MotivoPerdaHabilitacao,
  MOTIVO_PERDA_HABILITACAO_LABEL,
  SituacaoProcesso,
  SITUACOES_PROCESSO_NOVAS,
  SITUACAO_PROCESSO_LABEL,
  situacaoSemAcaoPendente,
  AcaoPendente,
  ACAO_PENDENTE_LABEL,
  MotivoCancelamento,
  MOTIVO_CANCELAMENTO_LABEL,
  SeloResultado,
  SELO_RESULTADO_LABEL,
  calcularSeloResultado,
  classeDoResultadoLote,
  ehVitoriaPorConvocacao,
  MOTIVOS_NAO_PARTICIPACAO_DISPUTA,
} from '../../../types/disputa';
import { rotuloDoMotivo } from '../../../types/motivoNaoParticipacao';
import { Licitacao, ItemLicitacao, ComponenteItem } from '../../../types/licitacao';
import { CampoDataHora } from '../../../components/CampoDataHora';
import { licitacaoService } from '../../../services/licitacaoService';
import { clienteService } from '../../../services/clienteService';
import { calcularAnaliseItem } from '../../../utils/licitacaoCalculos';
import { formatarNumero, formatarMoeda } from '../../../utils/prazoUtils';

// ---------------------------------------------------------------------------
// Utilitários de formatação (mantidos da versão anterior)
// ---------------------------------------------------------------------------

// Valor em dinheiro dentro do campo de digitação: "R$ 4,50" (sempre 2 casas).
function numeroParaCampoMoeda(valor: number | null | undefined): string {
  if (valor == null) return '';
  return formatarMoeda(valor).replace(/\u00a0/g, ' ');
}

function campoParaNumeroDecimal(texto: string, casas: number): number | undefined {
  // Aceita o texto com "R$" e espaços (campos de dinheiro).
  const limpo = texto.replace(/R\$|\s|\u00a0/g, '');
  if (!limpo) return undefined;
  const semSeparadorMilhar = limpo.includes(',')
    ? limpo.replace(/\./g, '').replace(',', '.')
    : /^[1-9]\d{0,2}(\.\d{3})+$/.test(limpo)
      ? limpo.replace(/\./g, '')
      : limpo;
  const numero = parseFloat(semSeparadorMilhar);
  if (isNaN(numero)) return undefined;
  const fator = Math.pow(10, casas);
  return Math.round(numero * fator) / fator;
}

// Data (yyyy-mm-dd) no fuso local a partir de um ISO — campo "Homologada em".
function isoParaDataLocal(iso?: string): string {
  if (!iso) return '';
  // Coluna `date` (migração 074): já vem como AAAA-MM-DD. NÃO passar por new Date(),
  // que leria a data como UTC e mostraria o dia anterior em Brasília.
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

// Data e hora (yyyy-mm-ddThh:mm) no fuso local — "Data/hora da sessão" e "Prazo da ação".
function isoParaDataHoraLocal(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

function formatarPercentual(valor: number | null, comSinal: boolean): string {
  if (valor == null || !isFinite(valor)) return '—';
  const texto = valor.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return `${comSinal && valor > 0 ? '+' : ''}${texto}%`;
}

// Especificação de item cheia demais para mostrar de cara ("ver mais/ver menos").

// ---------------------------------------------------------------------------
// Estilos (layout "Tela Disputa – Resultado", mantidos)
// ---------------------------------------------------------------------------
const CLASSE_ROTULO = 'font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-soft';
const CLASSE_CAMPO =
  'box-border h-11 w-full rounded-md border border-ink-soft/25 bg-white px-3 text-sm text-ink focus:border-forest focus:outline-none disabled:bg-paper-2/60 disabled:text-ink-soft';
const CLASSE_LEITURA =
  'box-border flex h-11 items-center rounded-md border border-ink-soft/25 bg-white px-3 text-sm font-semibold text-ink';
const CLASSE_BOTAO_BASE = 'min-h-11 rounded-md border px-4 text-[13px]';
const CLASSE_BOTAO_OFF = 'border-ink-soft/25 bg-white text-ink';
const CLASSE_BOTAO_ON = 'border-forest bg-forest font-bold text-white';
const CLASSE_BOTAO_ON_PERDA = 'border-red-700 bg-red-700 font-bold text-white';

const SELO_ESTILO: Record<SeloResultado, string> = {
  nao_participou: 'bg-paper-2 text-ink-soft',
  cancelada: 'bg-red-50 text-red-700',
  aguardando: 'bg-brass-pale text-brass',
  ganhou: 'bg-forest-mist text-forest-deep',
  parcial: 'bg-brass-pale text-brass',
  perdeu: 'bg-red-50 text-red-700',
};

const RESULTADOS_LOTE_BOTOES: { valor: ClasseResultadoLote; rotulo: string }[] = [
  { valor: 'arrematado', rotulo: 'Arrematado' },
  { valor: 'nao_arrematado', rotulo: 'Não arrematado' },
  { valor: 'desclassificado', rotulo: 'Desclassificado' },
  { valor: 'inabilitado', rotulo: 'Inabilitado' },
];

// Ordem do "Motivo/origem" (Desclassificado ou Inabilitado).
const MOTIVOS_HABILITACAO_ORDEM: MotivoPerdaHabilitacao[] = [
  'desclass_documentacao_produto',
  'desclass_amostra',
  'desclass_especificacao',
  'desclass_erro_proposta',
  'inabil_documento_habilitacao',
  'inabil_qualificacao_tecnica',
  'inabil_qualificacao_economica',
  'perdido_recurso',
  'outro',
];

const ORDEM_PERDA_EVITAVEL: MotivoPerdaEvitavel[] = [
  'fora_de_mercado',
  'lance_nao_chegou_minimo',
  'nao_classificado_etapa_fechada',
  'erro_cadastro_proposta',
  'outro',
];

// ---------------------------------------------------------------------------
// Unidades de resultado (ITEM ou GRUPO) — ver a regra no topo do arquivo
// ---------------------------------------------------------------------------
interface ItemDaUnidade {
  item: ItemLicitacao;
  minimoUnitario: number; // preço mínimo c/ frete, unitário (0 = não preenchido)
}

interface UnidadeResultado {
  chave: string; // itemId (ITEM) ou grupoId (GRUPO)
  tipo: 'item' | 'grupo';
  rotulo: string; // nomenclatura do edital: "Lote 3", "Grupo 1", "Item 12"
  itens: ItemDaUnidade[];
  totalReferencia: number;
  totalMinimo: number | null; // soma (mínimo unitário × quantidade); null se nenhum preenchido
  aviso?: string;
}

interface UnidadesDaDisputa {
  unidades: UnidadeResultado[];
  foraDaDisputa: string[];
}

function construirUnidades(
  licitacao: Licitacao,
  chavesSalvas: { itens: Set<string>; grupos: Set<string> },
): UnidadesDaDisputa {
  const taxaFrete = licitacao.percentualFrete ?? 0;
  const disputaPorItem = licitacao.estrutura === 'item';
  const unidades: UnidadeResultado[] = [];
  const foraDaDisputa: string[] = [];

  function itemDaUnidade(item: ItemLicitacao): ItemDaUnidade {
    // precoComFrete = preço mínimo unitário já com frete (mesma base da versão anterior).
    return { item, minimoUnitario: calcularAnaliseItem(item, taxaFrete, true).precoComFrete ?? 0 };
  }

  function montar(chave: string, tipo: 'item' | 'grupo', rotulo: string, itens: ItemLicitacao[], aviso?: string): UnidadeResultado {
    const itensDaUnidade = itens.map(itemDaUnidade);
    const totalReferencia = itensDaUnidade.reduce((soma, i) => soma + i.item.precoReferencia * i.item.quantidade, 0);
    const algumMinimo = itensDaUnidade.some((i) => i.minimoUnitario > 0);
    const totalMinimo = algumMinimo
      ? itensDaUnidade.reduce((soma, i) => soma + i.minimoUnitario * i.item.quantidade, 0)
      : null;
    return { chave, tipo, rotulo, itens: itensDaUnidade, totalReferencia, totalMinimo, aviso };
  }

  const participou = (item: ItemLicitacao) => item.propostaCliente?.precoMinimo != null;

  licitacao.grupos.forEach((grupo) => {
    const grupoRotulo = grupo.nome?.trim() ? grupo.nome : `Grupo ${grupo.numero}`;
    const itensDoGrupo = licitacao.itens.filter((item) => item.grupoId === grupo.id);

    // Regra de 06/10: lote acima da referência só dá para medir com o lote 100%
    // preenchido (mesma regra da Proposta Comercial) — e fica fora da disputa.
    const grupoCompleto = itensDoGrupo.length > 0 && itensDoGrupo.every(participou);
    const totalReferencia = itensDoGrupo.reduce((soma, item) => soma + item.precoReferencia * item.quantidade, 0);
    const totalProposta = itensDoGrupo.reduce(
      (soma, item) => soma + (calcularAnaliseItem(item, taxaFrete, true).valorTotal ?? 0),
      0,
    );
    const grupoAcimaDaReferencia = grupoCompleto && totalReferencia > 0 && totalProposta > totalReferencia;
    const temGrupoSalvo = chavesSalvas.grupos.has(grupo.id);
    const temItemSalvo = itensDoGrupo.some((item) => chavesSalvas.itens.has(item.id));

    if (grupoAcimaDaReferencia && !temGrupoSalvo && !temItemSalvo) {
      foraDaDisputa.push(`${grupoRotulo} (lote acima da referência)`);
      return;
    }

    // O que já foi gravado vale; senão, aplica a regra de classificação.
    const tipo: 'item' | 'grupo' = temGrupoSalvo
      ? 'grupo'
      : temItemSalvo
        ? 'item'
        : disputaPorItem
          ? 'item'
          : itensDoGrupo.length >= 2
            ? 'grupo'
            : 'item';

    if (tipo === 'grupo') {
      const preenchidos = itensDoGrupo.filter(participou).length;
      if (preenchidos === 0 && !temGrupoSalvo) return;
      const aviso =
        preenchidos < itensDoGrupo.length
          ? `Proposta do lote incompleta: ${preenchidos} de ${itensDoGrupo.length} itens preenchidos pelo cliente.`
          : undefined;
      unidades.push(montar(grupo.id, 'grupo', grupoRotulo, itensDoGrupo, aviso));
      return;
    }

    itensDoGrupo.forEach((item) => {
      if (!participou(item) && !chavesSalvas.itens.has(item.id)) return;
      unidades.push(montar(item.id, 'item', `${grupoRotulo} · Item ${item.numero}`, [item]));
    });
  });

  licitacao.itens
    .filter((item) => !item.grupoId)
    .forEach((item) => {
      if (!participou(item) && !chavesSalvas.itens.has(item.id)) return;

      // Regra de 06/10: item avulso acima da referência só entra se liberado.
      const percentual = calcularAnaliseItem(item, taxaFrete, true).percentualDiferenca;
      const acimaDaReferencia = percentual != null && percentual > 0;
      if (acimaDaReferencia && item.decisaoAcimaReferencia !== 'liberado' && !chavesSalvas.itens.has(item.id)) {
        foraDaDisputa.push(
          `Item ${item.numero} (${item.decisaoAcimaReferencia === 'barrado' ? 'não participar — decisão do analista' : 'acima da referência, aguardando decisão'})`,
        );
        return;
      }
      unidades.push(montar(item.id, 'item', `Item ${item.numero}`, [item]));
    });

  return { unidades, foraDaDisputa };
}

// ---------------------------------------------------------------------------
// Valores digitados por unidade
// ---------------------------------------------------------------------------
interface ValoresLote {
  posicaoTexto: string;
  // ITEM: preço unitário. GRUPO: total do lote.
  valorOfertadoTexto: string;
  resultado: ClasseResultadoLote | '';
  valorVencedorTexto: string;
  nomeVencedor: string;
  cnpjVencedor: string;
  marcaVencedor: string;
  motivoPerdaEvitavel: MotivoPerdaEvitavel | '';
  motivoHabilitacao: MotivoPerdaHabilitacao | '';
  // Justificativa quando o motivo/origem é "Outro" (gravada em disputa_itens.observacao).
  justificativaOutro: string;
  // GRUPO: preço final unitário por item (itemId → texto).
  precosUnitarios: Record<string, string>;
  // GRUPO: como o valor do grupo é considerado. 'total' = só o lance do grupo inteiro
  // (sem preço por item); 'itens' = preço de cada item e o total é a soma dos preenchidos.
  // Não tem coluna própria: ao reabrir, vale 'itens' quando há preços por item gravados.
  modoPreco: 'total' | 'itens';
}

const VALORES_VAZIOS: ValoresLote = {
  posicaoTexto: '',
  valorOfertadoTexto: '',
  resultado: '',
  valorVencedorTexto: '',
  nomeVencedor: '',
  cnpjVencedor: '',
  marcaVencedor: '',
  motivoPerdaEvitavel: '',
  motivoHabilitacao: '',
  justificativaOutro: '',
  precosUnitarios: {},
  modoPreco: 'total',
};

/** Componentes da cesta/kit quando a unidade é um item único com composição; senão, lista vazia. */
function componentesDaUnidade(unidade: UnidadeResultado): ComponenteItem[] {
  return unidade.tipo === 'item' ? (unidade.itens[0]?.item.componentes ?? []) : [];
}

/** GRUPO ou CESTA/KIT: soma (preço unitário × quantidade) dos itens/componentes que já têm preço. */
function somaPrecosItens(
  unidade: UnidadeResultado,
  valores: ValoresLote | undefined,
): { valor: number; preenchidos: number; total: number } | null {
  if (unidade.tipo !== 'grupo') {
    // CESTA/KIT (item único com componentes): preço unitário de cada componente × a
    // quantidade dele por cesta. Chave do preço = posição do componente na lista.
    const componentes = componentesDaUnidade(unidade);
    if (componentes.length === 0) return null;
    let somaCesta = 0;
    let preenchidosCesta = 0;
    componentes.forEach((c, i) => {
      const unit = campoParaNumeroDecimal(valores?.precosUnitarios[String(i)] ?? '', 2);
      if (unit == null) return;
      preenchidosCesta++;
      somaCesta += unit * c.quantidade;
    });
    return { valor: Math.round(somaCesta * 100) / 100, preenchidos: preenchidosCesta, total: componentes.length };
  }
  let soma = 0;
  let preenchidos = 0;
  unidade.itens.forEach(({ item }) => {
    const unit = campoParaNumeroDecimal(valores?.precosUnitarios[item.id] ?? '', 2);
    if (unit == null) return;
    preenchidos++;
    soma += unit * item.quantidade;
  });
  return { valor: Math.round(soma * 100) / 100, preenchidos, total: unidade.itens.length };
}

/** Valor ofertado que vale: no GRUPO por itens (ou na CESTA por componentes), a soma dos preenchidos; nos demais, o digitado. */
function valorOfertadoEfetivo(unidade: UnidadeResultado, valores: ValoresLote | undefined): number | null {
  if (valores?.modoPreco === 'itens') {
    const soma = somaPrecosItens(unidade, valores);
    if (soma) return soma.preenchidos > 0 ? soma.valor : null;
  }
  return campoParaNumeroDecimal(valores?.valorOfertadoTexto ?? '', 2) ?? null;
}

function totalOfertadoDaUnidade(unidade: UnidadeResultado, valores: ValoresLote | undefined): number | null {
  const digitado = valorOfertadoEfetivo(unidade, valores);
  if (digitado == null) return null;
  if (unidade.tipo === 'grupo') return digitado;
  return Math.round(digitado * (unidade.itens[0]?.item.quantidade ?? 1) * 100) / 100;
}

/** Situação do processo no modelo anterior → modelo novo (só para abrir disputas antigas). */
function situacaoParaModeloNovo(
  situacao: SituacaoProcesso | undefined,
  temHomologacao: boolean,
): { situacao: SituacaoProcesso; motivoCancelamento: MotivoCancelamento | '' } {
  switch (situacao) {
    case undefined:
      return { situacao: temHomologacao ? 'homologada' : 'em_analise', motivoCancelamento: '' };
    case 'em_julgamento':
    case 'em_habilitacao':
    case 'adjudicada':
      return { situacao: 'em_analise', motivoCancelamento: '' };
    case 'em_fase_recursal':
      return { situacao: 'em_recurso', motivoCancelamento: '' };
    case 'fracassada':
    case 'revogada':
    case 'anulada':
    case 'deserta':
      return { situacao: 'cancelada', motivoCancelamento: situacao };
    default:
      return { situacao, motivoCancelamento: '' };
  }
}

function criarFormularioVazio(licitacaoId: string): DisputaFormData {
  return {
    licitacaoId,
    dataSessaoRealizada: undefined,
    resultado: 'em_andamento', // provisório: o disputaService recalcula a partir do selo
    homologadoEm: undefined,
    situacaoProcesso: 'em_analise',
    acaoPendente: 'nenhuma',
    prazoAcao: undefined,
    adjudicadaEm: undefined,
    observacoes: '',
    linkAtaSigaPregao: '',
    itens: [],
  };
}

// ---------------------------------------------------------------------------
// Card de resultado de uma unidade (ITEM ou GRUPO)
// ---------------------------------------------------------------------------
interface CartaoLoteProps {
  unidade: UnidadeResultado;
  valores: ValoresLote;
  onChange: <K extends keyof ValoresLote>(campo: K, valor: ValoresLote[K]) => void;
  onChangePrecoUnitario: (itemId: string, texto: string) => void;
  itensAbertos: boolean;
  onAlternarItens: () => void;
}

// Descrição do item em uma linha só (reticências); passando o mouse, o texto completo aparece.
function DescricaoUmaLinha({ texto }: { texto: string }) {
  return (
    <span className="block truncate" title={texto}>
      {texto}
    </span>
  );
}

// Cesta básica/kit (migração 073): componentes do item com a quantidade por cesta e a
// marca e o modelo informados pelo cliente na Proposta Comercial. Só leitura.
function ComponentesDaCesta({
  componentes,
  aberta,
  onAlternar,
  modoSoma,
  precos,
  onChangePreco,
}: {
  componentes: ComponenteItem[];
  aberta: boolean;
  onAlternar: () => void;
  modoSoma: boolean;
  precos: Record<string, string>;
  onChangePreco: (chave: string, texto: string) => void;
}) {
  const semMarcaOuModelo = componentes.filter((c) => !(c.marca ?? '').trim() || !(c.modelo ?? '').trim()).length;
  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        onClick={onAlternar}
        aria-expanded={aberta}
        className="flex min-h-11 items-center gap-2 self-start rounded-md border border-forest/40 bg-white px-4 py-2 text-left text-sm font-semibold text-forest-deep hover:bg-forest-mist"
      >
        <span aria-hidden="true">{aberta ? '▾' : '▸'}</span>
        Componentes da cesta ({componentes.length})
        {semMarcaOuModelo > 0 && (
          <span className="font-normal text-red-700">· {semMarcaOuModelo} sem marca ou modelo</span>
        )}
      </button>
      {aberta && (
        <div className="overflow-x-auto rounded-lg border border-forest/20 bg-white">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-ink-soft/15 text-[11px] uppercase tracking-wide text-ink-soft">
                <th className="px-3 py-2">Componente</th>
                <th className="px-3 py-2">Quantidade</th>
                <th className="px-3 py-2">Marca</th>
                <th className="px-3 py-2">Modelo</th>
                {modoSoma && <th className="px-3 py-2">Preço unitário</th>}
                {modoSoma && <th className="px-3 py-2">Total na cesta</th>}
              </tr>
            </thead>
            <tbody>
              {componentes.map((c, i) => (
                <tr key={i} className="border-b border-ink-soft/10 last:border-b-0">
                  <td className="px-3 py-2 text-ink">{c.descricao}</td>
                  <td className="px-3 py-2 text-ink-soft">
                    {formatarNumero(c.quantidade)}
                    {c.unidade ? ` ${c.unidade}` : ''}
                  </td>
                  <td className="px-3 py-2 text-ink">{c.marca || '—'}</td>
                  <td className="px-3 py-2 text-ink">{c.modelo || '—'}</td>
                  {modoSoma && (
                    <td className="px-3 py-2">
                      <input
                        type="text"
                        inputMode="decimal"
                        aria-label={`Preço unitário do componente ${i + 1}`}
                        value={precos[String(i)] ?? ''}
                        onChange={(e) => onChangePreco(String(i), e.target.value)}
                        onBlur={() =>
                          onChangePreco(String(i), numeroParaCampoMoeda(campoParaNumeroDecimal(precos[String(i)] ?? '', 2)))
                        }
                        placeholder="R$ 0,00"
                        className={`${CLASSE_CAMPO} min-w-[130px]`}
                      />
                    </td>
                  )}
                  {modoSoma && (
                    <td className="px-3 py-2 font-semibold text-forest-deep">
                      {(() => {
                        const u = campoParaNumeroDecimal(precos[String(i)] ?? '', 2);
                        return u != null ? formatarMoeda(u * c.quantidade) : '—';
                      })()}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="border-t border-ink-soft/10 px-3 py-2 text-xs text-ink-soft">
            Marca e modelo vêm da Proposta Comercial do cliente. Para alterar, edite a proposta.
          </p>
        </div>
      )}
    </div>
  );
}

function CartaoLote({
  unidade,
  valores,
  onChange,
  onChangePrecoUnitario,
  itensAbertos,
  onAlternarItens,
}: CartaoLoteProps) {
  const ehItem = unidade.tipo === 'item';
  const itemUnico = ehItem ? unidade.itens[0] : undefined;
  const referencia = ehItem ? (itemUnico?.item.precoReferencia ?? 0) : unidade.totalReferencia;
  const minimo = ehItem
    ? itemUnico && itemUnico.minimoUnitario > 0
      ? itemUnico.minimoUnitario
      : null
    : unidade.totalMinimo;
  const baseTexto = ehItem ? 'unitário' : 'total';

  const posicao = valores.posicaoTexto && Number(valores.posicaoTexto) > 0 ? Number(valores.posicaoTexto) : null;
  const componentes = componentesDaUnidade(unidade);
  const ehCesta = ehItem && componentes.length > 0;
  const temComposicao = !ehItem || ehCesta;
  const nomePartes = ehCesta ? 'componentes' : 'itens';
  const qtdPartes = ehCesta ? componentes.length : unidade.itens.length;
  const modoItens = temComposicao && valores.modoPreco === 'itens';
  const ofertado = valorOfertadoEfetivo(unidade, valores);
  const totalDoItem = ehItem ? totalOfertadoDaUnidade(unidade, valores) : null;
  const desagio = referencia > 0 && ofertado != null ? (1 - ofertado / referencia) * 100 : null;
  const acimaDoMinimo = minimo != null && minimo > 0 && ofertado != null ? (ofertado / minimo - 1) * 100 : null;

  const vencedor = campoParaNumeroDecimal(valores.valorVencedorTexto, 2);
  const emPrimeiro = posicao === 1;
  const atrasDoPrimeiro = posicao != null && posicao >= 2;
  // Diferença p/ vencedor (modelo anterior): quanto o nosso último lance ficou
  // acima do valor do vencedor, na mesma base (unitário ou total).
  const diferencaVencedor =
    atrasDoPrimeiro && vencedor != null && vencedor > 0 && ofertado != null ? (ofertado / vencedor - 1) * 100 : null;
  // Perda evitável (modelo anterior): o vencedor ficou igual ou acima do nosso
  // mínimo (c/ frete) — mesma regra do card "Perdas evitáveis" dos Indicadores.
  const vencedorAcimaDoMinimo =
    vencedor != null && vencedor > 0 && minimo != null && minimo > 0 ? vencedor >= minimo : null;
  // Soma dos itens do GRUPO (preço unitário × quantidade), quando informados.
  const somaItens = somaPrecosItens(unidade, valores);
  const resultado = valores.resultado;
  const perdaPorHabilitacao = resultado === 'desclassificado' || resultado === 'inabilitado';

  const estiloCard = emPrimeiro
    ? 'border-forest/20 bg-forest-mist/40'
    : atrasDoPrimeiro
      ? 'border-red-200 bg-red-50/60'
      : 'border-ink-soft/15 bg-white';

  // GRUPO (lote): moldura verde e cabeçalho em faixa verde-clara, igual à aba Itens da
  // licitação — separa os grupos dos itens individuais. Só o fundo segue a posição.
  // No cabeçalho verde-claro do grupo, os selos ficam brancos para não sumirem.
  const fundoPilula = ehItem ? 'bg-forest-mist' : 'bg-white';
  const estiloFundo = emPrimeiro ? 'bg-forest-mist/40' : atrasDoPrimeiro ? 'bg-red-50/60' : 'bg-white';

  // Motivo/origem: se o valor salvo é de um motivo agrupado (modelo anterior),
  // ele continua aparecendo para não sumir ao reabrir.
  const motivosDisponiveis: MotivoPerdaHabilitacao[] =
    valores.motivoHabilitacao && !MOTIVOS_HABILITACAO_ORDEM.includes(valores.motivoHabilitacao)
      ? [...MOTIVOS_HABILITACAO_ORDEM, valores.motivoHabilitacao]
      : MOTIVOS_HABILITACAO_ORDEM;

  const posicaoSelect = valores.posicaoTexto && Number(valores.posicaoTexto) >= 5 ? '5' : valores.posicaoTexto;

  return (
    <div
      className={`flex flex-col gap-4 overflow-hidden p-[18px] font-body ${
        ehItem ? `rounded-[10px] border ${estiloCard}` : `rounded-xl border-2 border-forest ${estiloFundo}`
      }`}
    >
      <div
        className={`flex flex-wrap items-start justify-between gap-2 ${
          ehItem ? '' : '-mx-[18px] -mt-[18px] border-b border-forest/30 bg-forest-mist px-[18px] py-3'
        }`}
      >
        <div className="min-w-0 flex-1">
          <div className="text-[15px] font-semibold text-ink">{unidade.rotulo}</div>
          <div className="mt-0.5 text-[13px] text-ink-soft">
            {ehItem
              ? itemUnico?.item.componentes && itemUnico.item.componentes.length > 0
                ? `Cesta/kit com ${itemUnico.item.componentes.length} componentes · Qtd. ${formatarNumero(itemUnico.item.quantidade ?? 0)}`
                : `Qtd. ${formatarNumero(itemUnico?.item.quantidade ?? 0)}`
              : `Lote com ${unidade.itens.length} itens`}
          </div>
          {ehItem && itemUnico && (
            <div className="mt-1 text-[13px] text-ink">
              <DescricaoUmaLinha texto={itemUnico.item.descricao} />
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className={`rounded-full ${fundoPilula} px-4 py-2 text-sm font-semibold text-forest-deep`}>
            Deságio s/ referência: {formatarPercentual(desagio, false)}
          </span>
          <span
            className={`rounded-full px-4 py-2 text-sm font-semibold ${
              diferencaVencedor != null ? 'bg-red-50 text-red-700' : `${fundoPilula} text-forest-deep`
            }`}
          >
            {diferencaVencedor != null ? 'Diferença p/ vencedor' : 'Acima do mínimo'}:{' '}
            {formatarPercentual(diferencaVencedor != null ? diferencaVencedor : acimaDoMinimo, true)}
          </span>
          {emPrimeiro && (
            <span className={`rounded-full ${fundoPilula} px-4 py-2 text-sm font-bold text-forest-deep`}>Cliente em 1º</span>
          )}
          {atrasDoPrimeiro && (
            <span className="rounded-full bg-red-50 px-4 py-2 text-sm font-bold text-red-700">Cliente em {posicao}º</span>
          )}
        </div>
      </div>

      {unidade.aviso && (
        <div className="rounded-lg border border-brass/40 bg-brass-pale px-3 py-2 text-xs text-brass">{unidade.aviso}</div>
      )}

      {temComposicao && (
        <div className="flex flex-col gap-1.5">
          <span className={CLASSE_ROTULO}>Como considerar o valor {ehCesta ? 'da cesta' : 'do grupo'}? *</span>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              aria-pressed={!modoItens}
              onClick={() => onChange('modoPreco', 'total')}
              className={`${CLASSE_BOTAO_BASE} ${!modoItens ? CLASSE_BOTAO_ON : CLASSE_BOTAO_OFF}`}
            >
              Valor total {ehCesta ? 'da cesta' : 'do grupo'}
            </button>
            <button
              type="button"
              aria-pressed={modoItens}
              onClick={() => {
                onChange('modoPreco', 'itens');
                // Ao lançar por itens, abre a lista para preencher os preços.
                if (!itensAbertos) onAlternarItens();
              }}
              className={`${CLASSE_BOTAO_BASE} ${modoItens ? CLASSE_BOTAO_ON : CLASSE_BOTAO_OFF}`}
            >
              Soma dos {nomePartes}
            </button>
          </div>
          <span className="text-[11px] text-ink-soft">
            {modoItens
              ? `Informe o preço de cada ${ehCesta ? 'componente' : 'item'} ${ehCesta ? 'na tabela abaixo' : 'abaixo'}. O valor ${
                  ehCesta ? 'da cesta' : 'total do grupo'
                } é a soma dos ${nomePartes} preenchidos.${ehCesta ? ' Todos os componentes são obrigatórios.' : ''}`
              : ehCesta
                ? 'Informe só o lance unitário da cesta. Os preços por componente não são preenchidos.'
                : 'Informe só o lance do grupo inteiro. Os preços por item não são preenchidos.'}
          </span>
        </div>
      )}

      {ehCesta && itemUnico?.item.componentes && (
        <ComponentesDaCesta
          componentes={itemUnico.item.componentes}
          aberta={itensAbertos}
          onAlternar={onAlternarItens}
          modoSoma={modoItens}
          precos={valores.precosUnitarios}
          onChangePreco={onChangePrecoUnitario}
        />
      )}

      <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-3.5">
        <div className="flex flex-col gap-1.5">
          <span className={CLASSE_ROTULO}>Valor de referência ({baseTexto})</span>
          <div className={CLASSE_LEITURA}>{referencia > 0 ? formatarMoeda(referencia) : '—'}</div>
        </div>
        <div className="flex flex-col gap-1.5">
          <span className={CLASSE_ROTULO}>Mínimo c/ frete ({baseTexto})</span>
          <div className={CLASSE_LEITURA}>{minimo != null && minimo > 0 ? formatarMoeda(minimo) : '—'}</div>
        </div>
        <div className="flex flex-col gap-1.5">
          <span className={CLASSE_ROTULO}>
            Valor ofertado {ehItem ? '(unitário)' : 'total'} *
          </span>
          {modoItens ? (
            <div aria-label="Valor ofertado" className={CLASSE_LEITURA}>
              {ofertado != null ? formatarMoeda(ofertado) : '—'}
            </div>
          ) : (
            <input
              type="text"
              inputMode="decimal"
              aria-label="Valor ofertado"
              value={valores.valorOfertadoTexto}
              onChange={(e) => onChange('valorOfertadoTexto', e.target.value)}
              onBlur={() =>
                onChange('valorOfertadoTexto', numeroParaCampoMoeda(campoParaNumeroDecimal(valores.valorOfertadoTexto, 2)))
              }
              placeholder="R$ 0,00"
              className={CLASSE_CAMPO}
            />
          )}
          <span
            className={`text-[11px] ${
              modoItens && (somaItens?.preenchidos ?? 0) < qtdPartes
                ? 'font-semibold text-red-700'
                : 'text-ink-soft'
            }`}
          >
            {modoItens
              ? somaItens && somaItens.preenchidos > 0
                ? `soma dos ${nomePartes} preenchidos (${somaItens.preenchidos} de ${qtdPartes})${
                    somaItens.preenchidos < somaItens.total ? ' — faltam preços; só os preenchidos entram na soma' : ''
                  }${totalDoItem != null ? ` · total do item: ${formatarMoeda(totalDoItem)}` : ''}`
                : ''
              : ehItem
                ? totalDoItem != null
                  ? `último lance · total do item: ${formatarMoeda(totalDoItem)}`
                  : 'último lance (preço unitário)'
                : 'último lance do lote inteiro'}
          </span>

        </div>
        <div className="flex flex-col gap-1.5">
          <span className={CLASSE_ROTULO}>Posição final *</span>
          <select
            aria-label="Posição final"
            value={posicaoSelect}
            onChange={(e) => onChange('posicaoTexto', e.target.value)}
            className={CLASSE_CAMPO}
          >
            <option value="">Selecione</option>
            <option value="1">1º</option>
            <option value="2">2º</option>
            <option value="3">3º</option>
            <option value="4">4º</option>
            <option value="5">{valores.posicaoTexto && Number(valores.posicaoTexto) > 5 ? `5º ou mais (${valores.posicaoTexto}º)` : '5º ou mais'}</option>
          </select>
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <span className={CLASSE_ROTULO}>Resultado *</span>
        <div className="flex flex-wrap gap-2">
          {RESULTADOS_LOTE_BOTOES.map((opcao) => (
            <button
              key={opcao.valor}
              type="button"
              aria-pressed={resultado === opcao.valor}
              onClick={() => onChange('resultado', opcao.valor)}
              className={`${CLASSE_BOTAO_BASE} ${
                resultado === opcao.valor
                  ? opcao.valor === 'arrematado'
                    ? CLASSE_BOTAO_ON
                    : CLASSE_BOTAO_ON_PERDA
                  : CLASSE_BOTAO_OFF
              }`}
            >
              {opcao.rotulo}
            </button>
          ))}
        </div>
        {resultado === 'arrematado' && atrasDoPrimeiro && (
          <span className="text-xs text-forest-deep">Vitória por convocação (arrematado em {posicao}º lugar).</span>
        )}
      </div>

      {(atrasDoPrimeiro || resultado === 'nao_arrematado' || perdaPorHabilitacao) && (
        <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-3.5">
          {atrasDoPrimeiro && (
            <>
              <div className="flex flex-col gap-1.5">
                <span className={CLASSE_ROTULO}>Valor do vencedor ({baseTexto})</span>
                <input
                  type="text"
                  inputMode="decimal"
                  aria-label="Valor do vencedor"
                  value={valores.valorVencedorTexto}
                  onChange={(e) => onChange('valorVencedorTexto', e.target.value)}
                  onBlur={() =>
                    onChange('valorVencedorTexto', numeroParaCampoMoeda(campoParaNumeroDecimal(valores.valorVencedorTexto, 2)))
                  }
                  placeholder="R$ 0,00"
                  className={CLASSE_CAMPO}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <span className={CLASSE_ROTULO}>Empresa vencedora</span>
                <input
                  type="text"
                  aria-label="Empresa vencedora"
                  value={valores.nomeVencedor}
                  onChange={(e) => onChange('nomeVencedor', e.target.value)}
                  placeholder="Nome da empresa"
                  className={CLASSE_CAMPO}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <span className={CLASSE_ROTULO}>CNPJ do vencedor (opcional)</span>
                <input
                  type="text"
                  inputMode="numeric"
                  aria-label="CNPJ do vencedor"
                  value={valores.cnpjVencedor}
                  onChange={(e) => onChange('cnpjVencedor', e.target.value)}
                  placeholder="00.000.000/0000-00"
                  className={CLASSE_CAMPO}
                />
              </div>
              {ehItem && (
                <div className="flex flex-col gap-1.5">
                  <span className={CLASSE_ROTULO}>Marca vencedora</span>
                  <input
                    type="text"
                    aria-label="Marca vencedora"
                    value={valores.marcaVencedor}
                    onChange={(e) => onChange('marcaVencedor', e.target.value)}
                    placeholder="Marca do produto"
                    className={CLASSE_CAMPO}
                  />
                </div>
              )}
            </>
          )}

          {resultado === 'nao_arrematado' && (
            <div className="flex flex-col gap-1.5">
              <span className={CLASSE_ROTULO}>Perda evitável? (opcional)</span>
              <select
                aria-label="Perda evitável"
                value={valores.motivoPerdaEvitavel}
                onChange={(e) => onChange('motivoPerdaEvitavel', e.target.value as MotivoPerdaEvitavel | '')}
                className={CLASSE_CAMPO}
              >
                <option value="">Selecione</option>
                {ORDEM_PERDA_EVITAVEL.map((valor) => (
                  <option key={valor} value={valor}>
                    {valor === 'fora_de_mercado' ? 'Não (fora de mercado)' : MOTIVO_PERDA_EVITAVEL_LABEL[valor]}
                  </option>
                ))}
              </select>
              {vencedorAcimaDoMinimo === true && (
                <span className="text-xs text-ink-soft">o vencedor ficou igual ou acima do nosso mínimo: perda evitável</span>
              )}
              {vencedorAcimaDoMinimo === false && (
                <span className="text-xs text-ink-soft">o vencedor ficou abaixo do nosso mínimo: fora de mercado</span>
              )}
            </div>
          )}

          {perdaPorHabilitacao && (
            <div className="flex flex-col gap-1.5">
              <span className={CLASSE_ROTULO}>Motivo/origem (opcional)</span>
              <select
                aria-label="Motivo ou origem"
                value={valores.motivoHabilitacao}
                onChange={(e) => onChange('motivoHabilitacao', e.target.value as MotivoPerdaHabilitacao | '')}
                className={CLASSE_CAMPO}
              >
                <option value="">Selecione</option>
                {motivosDisponiveis.map((valor) => (
                  <option key={valor} value={valor}>
                    {MOTIVO_PERDA_HABILITACAO_LABEL[valor]}
                  </option>
                ))}
              </select>
              <span className="text-xs text-ink-soft">alimenta o relatório "Perdas na habilitação"</span>
              {valores.motivoHabilitacao === 'outro' && (
                <label className="mt-1 flex flex-col gap-1.5">
                  <span className={CLASSE_ROTULO}>Justificativa (opcional)</span>
                  <input
                    type="text"
                    aria-label="Justificativa do motivo Outro"
                    value={valores.justificativaOutro}
                    onChange={(e) => onChange('justificativaOutro', e.target.value)}
                    placeholder="Explique o motivo"
                    className={CLASSE_CAMPO}
                  />
                </label>
              )}
            </div>
          )}
        </div>
      )}

      {!ehItem && (
        <div className="flex flex-col gap-3">
          <button
            type="button"
            onClick={onAlternarItens}
            aria-expanded={itensAbertos}
            className="flex min-h-11 items-center gap-2 self-start rounded-md border border-forest/40 bg-white px-4 py-2 text-left text-base font-semibold text-forest-deep hover:bg-forest-mist"
          >
            <span aria-hidden="true">{itensAbertos ? '▾' : '▸'}</span>
            {itensAbertos ? 'Ocultar itens' : 'Ver itens'} ({unidade.itens.length})
          </button>
          {itensAbertos && (
            <div className="flex flex-col gap-3">
              {unidade.itens.map(({ item, minimoUnitario }) => {
                const unit = campoParaNumeroDecimal(valores.precosUnitarios[item.id] ?? '', 2);
                return (
                  <div key={item.id} className="flex flex-col gap-3 rounded-lg border border-forest/20 bg-white p-4">
                    <div className="text-[13px]">
                      <strong className="block text-sm font-semibold text-ink">
                        Item {item.numero}
                        <span className="ml-1 font-normal text-ink-soft">· Qtd. {formatarNumero(item.quantidade)}</span>
                      </strong>
                      <DescricaoUmaLinha texto={item.descricao} />
                    </div>
                    <div className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-3">
                      <div className="flex flex-col gap-1 rounded-md border border-ink-soft/15 bg-paper px-3 py-2">
                        <span className={CLASSE_ROTULO}>Ref. unit.</span>
                        <span className="text-sm font-semibold text-ink">
                          {item.precoReferencia > 0 ? formatarMoeda(item.precoReferencia) : '—'}
                        </span>
                      </div>
                      <div className="flex flex-col gap-1 rounded-md border border-ink-soft/15 bg-paper px-3 py-2">
                        <span className={CLASSE_ROTULO}>Mín. unit. (c/ frete)</span>
                        <span className="text-sm font-semibold text-ink">
                          {minimoUnitario > 0 ? formatarMoeda(minimoUnitario) : '—'}
                        </span>
                      </div>
                      {modoItens && (
                      <label className="flex flex-col gap-1">
                        <span className={CLASSE_ROTULO}>Preço final unitário</span>
                        <input
                          type="text"
                          inputMode="decimal"
                          aria-label={`Preço final unitário do item ${item.numero}`}
                          value={valores.precosUnitarios[item.id] ?? ''}
                          onChange={(e) => onChangePrecoUnitario(item.id, e.target.value)}
                          onBlur={() =>
                            onChangePrecoUnitario(
                              item.id,
                              numeroParaCampoMoeda(campoParaNumeroDecimal(valores.precosUnitarios[item.id] ?? '', 2)),
                            )
                          }
                          placeholder="R$ 0,00"
                          className={CLASSE_CAMPO}
                        />
                      </label>
                      )}
                      {modoItens && (
                      <div className="flex flex-col gap-1 rounded-md border border-forest/25 bg-forest-mist/50 px-3 py-2">
                        <span className={CLASSE_ROTULO}>Total do item</span>
                        <span className="text-sm font-bold text-forest-deep">
                          {unit != null ? formatarMoeda(unit * item.quantidade) : '—'}
                        </span>
                      </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Modal
// ---------------------------------------------------------------------------
interface DisputaFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (dados: DisputaFormData) => Promise<void>;
  licitacaoId: string;
  numeroPregaoReferencia: string;
  disputaEmEdicao?: Disputa | null;
}

export function DisputaFormModal({
  isOpen,
  onClose,
  onSave,
  licitacaoId,
  numeroPregaoReferencia,
  disputaEmEdicao,
}: DisputaFormModalProps) {
  const [form, setForm] = useState<DisputaFormData>(criarFormularioVazio(licitacaoId));
  const [salvando, setSalvando] = useState(false);
  // Erro ao salvar (30/09): a mensagem do Supabase (permissão, constraint etc.)
  // aparece na tela em vez de ser engolida.
  const [erroSalvar, setErroSalvar] = useState<string | null>(null);
  const [carregandoLicitacao, setCarregandoLicitacao] = useState(false);
  const [licitacao, setLicitacao] = useState<Licitacao | null>(null);
  const [clienteNome, setClienteNome] = useState('');

  // Bloco 1 — participação
  const [participou, setParticipou] = useState<boolean | null>(null);
  const [motivoNaoParticipacao, setMotivoNaoParticipacao] = useState('');
  const [motivoNaoParticipacaoOutro, setMotivoNaoParticipacaoOutro] = useState('');

  // Bloco 2 — valores por unidade (chave = itemId ou grupoId)
  const [valoresPorUnidade, setValoresPorUnidade] = useState<Record<string, ValoresLote>>({});
  const [itensAbertos, setItensAbertos] = useState<Set<string>>(new Set());

  // Bloco 4 — andamento
  const [situacao, setSituacao] = useState<SituacaoProcesso>('em_analise');
  const [motivoCancelamento, setMotivoCancelamento] = useState<MotivoCancelamento | ''>('');
  const [dataHomologacao, setDataHomologacao] = useState('');
  const [prazoAcaoTexto, setPrazoAcaoTexto] = useState('');

  // Busca a licitação completa (com itens/grupos) assim que o modal abre — a
  // lista de DisputasPage não traz os itens, só buscarPorId traz.
  useEffect(() => {
    if (!isOpen) return;
    let ativo = true;
    setCarregandoLicitacao(true);
    setClienteNome('');
    licitacaoService.buscarPorId(licitacaoId).then((resultado) => {
      if (!ativo) return;
      setLicitacao(resultado);
      setCarregandoLicitacao(false);
      if (resultado?.clienteId) {
        clienteService
          .getById(resultado.clienteId)
          .then((cliente) => {
            if (ativo && cliente) setClienteNome(cliente.empresa.nomeFantasia || cliente.empresa.razaoSocial || '');
          })
          .catch(() => undefined); // o nome do cliente é só informativo
      }
    });
    return () => {
      ativo = false;
    };
  }, [isOpen, licitacaoId]);

  // Preenche o formulário ao abrir (disputa nova ou em edição).
  useEffect(() => {
    if (!isOpen) return;
    const inicial: DisputaFormData = disputaEmEdicao
      ? {
          licitacaoId: disputaEmEdicao.licitacaoId,
          dataSessaoRealizada: disputaEmEdicao.dataSessaoRealizada,
          resultado: disputaEmEdicao.resultado,
          homologadoEm: disputaEmEdicao.homologadoEm,
          situacaoProcesso: disputaEmEdicao.situacaoProcesso,
          acaoPendente: disputaEmEdicao.acaoPendente ?? 'nenhuma',
          prazoAcao: disputaEmEdicao.prazoAcao,
          // "Adjudicada em" saiu da tela, mas o dado já gravado é preservado.
          adjudicadaEm: disputaEmEdicao.adjudicadaEm,
          observacoes: disputaEmEdicao.observacoes,
          linkAtaSigaPregao: disputaEmEdicao.linkAtaSigaPregao,
          itens: [],
        }
      : criarFormularioVazio(licitacaoId);
    setForm(inicial);
    setErroSalvar(null);

    // Disputa do modelo anterior (sem "participou"): se existe, o cliente participou.
    setParticipou(disputaEmEdicao ? (disputaEmEdicao.participou ?? true) : null);
    setMotivoNaoParticipacao(disputaEmEdicao?.motivoNaoParticipacao ?? '');
    setMotivoNaoParticipacaoOutro(disputaEmEdicao?.motivoNaoParticipacaoOutro ?? '');

    const novaSituacao = situacaoParaModeloNovo(disputaEmEdicao?.situacaoProcesso, !!disputaEmEdicao?.homologadoEm);
    setSituacao(disputaEmEdicao ? novaSituacao.situacao : 'em_analise');
    setMotivoCancelamento(disputaEmEdicao?.motivoCancelamento ?? novaSituacao.motivoCancelamento);
    setDataHomologacao(isoParaDataLocal(disputaEmEdicao?.homologadoEm));
    setPrazoAcaoTexto(isoParaDataHoraLocal(disputaEmEdicao?.prazoAcao));
    const valores: Record<string, ValoresLote> = {};
    (disputaEmEdicao?.itens ?? []).forEach((linha) => {
      const chave = linha.itemId ?? linha.grupoId;
      if (!chave) return;
      const ehGrupo = !!linha.grupoId;
      const precos: Record<string, string> = {};
      Object.entries(linha.precosUnitariosItens ?? {}).forEach(([itemId, valor]) => {
        precos[itemId] = numeroParaCampoMoeda(valor);
      });
      valores[chave] = {
        posicaoTexto: linha.posicao != null ? String(linha.posicao) : '',
        // Linha de grupo do modelo anterior guardava o total em valorFechado.
        valorOfertadoTexto: numeroParaCampoMoeda(ehGrupo ? (linha.valorOfertadoTotal ?? linha.valorFechado) : linha.valorFechado),
        resultado: classeDoResultadoLote(linha.resultadoItem, linha.motivoPerdaHabilitacao) ?? '',
        valorVencedorTexto: numeroParaCampoMoeda(linha.valorVencedor),
        nomeVencedor: linha.nomeVencedor ?? '',
        cnpjVencedor: linha.cnpjVencedor ?? '',
        marcaVencedor: linha.marcaVencedora ?? '',
        motivoPerdaEvitavel: linha.motivoPerdaEvitavel ?? '',
        motivoHabilitacao: linha.motivoPerdaHabilitacao ?? '',
        justificativaOutro: linha.motivoPerdaHabilitacao === 'outro' ? (linha.observacao ?? '') : '',
        precosUnitarios: precos,
        // Sem coluna própria: preços por item gravados => o grupo foi lançado "por itens".
        modoPreco: Object.keys(precos).length > 0 ? 'itens' : 'total',
      };
    });
    setValoresPorUnidade(valores);
    // Grupos lançados "por itens" reabrem com a lista de preços visível.
    setItensAbertos(new Set(Object.entries(valores).filter(([, v]) => v.modoPreco === 'itens').map(([chave]) => chave)));
  }, [isOpen, disputaEmEdicao, licitacaoId]);

  // 09/11/2026: "Data/hora da sessão" já vem preenchida com a data da licitação
  // (vale a data efetiva se a sessão foi remarcada). Só preenche se estiver
  // vazio — o que já foi salvo não é trocado.
  useEffect(() => {
    if (!isOpen || !licitacao || licitacao.id !== licitacaoId) return;
    const dataDaLicitacao = licitacao.dataEfetivaLicitacao || licitacao.dataLicitacao;
    if (!dataDaLicitacao) return;
    setForm((atual) => (atual.dataSessaoRealizada ? atual : { ...atual, dataSessaoRealizada: dataDaLicitacao }));
  }, [isOpen, licitacao, licitacaoId, disputaEmEdicao]);

  // Chaves já gravadas: o que foi salvo vale (e continua visível).
  const chavesSalvas = useMemo(() => {
    const itens = new Set<string>();
    const grupos = new Set<string>();
    (disputaEmEdicao?.itens ?? []).forEach((linha) => {
      if (linha.itemId) itens.add(linha.itemId);
      if (linha.grupoId) grupos.add(linha.grupoId);
    });
    return { itens, grupos };
  }, [disputaEmEdicao]);

  const { unidades, foraDaDisputa } = useMemo(
    () =>
      licitacao
        ? construirUnidades(licitacao, chavesSalvas)
        : { unidades: [] as UnidadeResultado[], foraDaDisputa: [] as string[] },
    [licitacao, chavesSalvas],
  );

  function atualizarCampo<K extends keyof DisputaFormData>(campo: K, valor: DisputaFormData[K]) {
    setForm((atual) => ({ ...atual, [campo]: valor }));
  }

  function atualizarValor<K extends keyof ValoresLote>(chave: string, campo: K, valor: ValoresLote[K]) {
    setValoresPorUnidade((atual) => ({ ...atual, [chave]: { ...(atual[chave] ?? VALORES_VAZIOS), [campo]: valor } }));
  }

  function atualizarPrecoUnitario(chave: string, itemId: string, texto: string) {
    setValoresPorUnidade((atual) => {
      const base = atual[chave] ?? VALORES_VAZIOS;
      return { ...atual, [chave]: { ...base, precosUnitarios: { ...base.precosUnitarios, [itemId]: texto } } };
    });
  }

  function alternar(id: string) {
    setItensAbertos((atual) => {
      const novo = new Set(atual);
      if (novo.has(id)) novo.delete(id);
      else novo.add(id);
      return novo;
    });
  }

  // -------------------------------------------------------------------------
  // Estado derivado
  // -------------------------------------------------------------------------
  const temArrematado = unidades.some((u) => valoresPorUnidade[u.chave]?.resultado === 'arrematado');
  const andamentoAberto = participou === true && (temArrematado || situacao === 'cancelada');
  const podeRegistrarCancelamento = participou === true && !temArrematado && situacao !== 'cancelada';
  const situacoesDisponiveis: SituacaoProcesso[] = temArrematado ? SITUACOES_PROCESSO_NOVAS : ['cancelada'];
  const semAcaoPendente = situacaoSemAcaoPendente(situacao);
  const homologada = situacao === 'homologada';
  const cancelada = situacao === 'cancelada';

  // Selo calculado (nunca digitado) — mesma função que o disputaService usa ao salvar.
  const seloCalculado: SeloResultado | null = useMemo(() => {
    if (participou === null) return null;
    const linhas = unidades
      .filter((u) => valoresPorUnidade[u.chave]?.resultado)
      .map(
        (u) =>
          ({
            id: '',
            disputaId: '',
            resultadoItem: valoresPorUnidade[u.chave].resultado as ResultadoItemDisputa,
          }) as DisputaResultadoLinha,
      );
    return calcularSeloResultado({
      participou,
      situacaoProcesso: andamentoAberto ? situacao : undefined,
      itens: linhas,
    });
  }, [participou, unidades, valoresPorUnidade, andamentoAberto, situacao]);

  const resumoDaLinha = useMemo(() => {
    if (participou === null) return '';
    if (participou === false) return 'Não participou';
    const partes = unidades
      .map((u) => {
        const v = valoresPorUnidade[u.chave];
        if (!v?.posicaoTexto) return null;
        return `${u.rotulo}: ${v.posicaoTexto}º lugar${v.resultado === 'arrematado' ? ' (arrematado)' : ''}`;
      })
      .filter((p): p is string => p !== null);
    return ['Participou', ...partes].join(' · ');
  }, [participou, unidades, valoresPorUnidade]);

  // -------------------------------------------------------------------------
  // Monta as linhas a gravar (ou devolve o primeiro erro de preenchimento)
  // -------------------------------------------------------------------------
  function montarLinhas(): { itens: DisputaResultadoLinhaFormData[]; erro: string | null } {
    const itens: DisputaResultadoLinhaFormData[] = [];
    for (const unidade of unidades) {
      const v = valoresPorUnidade[unidade.chave];
      if (!v) continue;
      const porItens = (unidade.tipo === 'grupo' || componentesDaUnidade(unidade).length > 0) && v.modoPreco === 'itens';
      const algoPreenchido =
        !!v.posicaoTexto ||
        !!v.valorOfertadoTexto.trim() ||
        !!v.resultado ||
        (porItens && Object.values(v.precosUnitarios).some((t) => t.trim() !== ''));
      if (!algoPreenchido) continue; // lote que o analista ainda não registrou

      // CESTA/KIT lançada por componentes: todos os componentes precisam de preço.
      if (porItens && unidade.tipo === 'item') {
        const soma = somaPrecosItens(unidade, v);
        if (soma && soma.preenchidos < soma.total) {
          return {
            itens,
            erro: `${unidade.rotulo}: informe o preço de todos os componentes da cesta (faltam ${soma.total - soma.preenchidos} de ${soma.total}) ou escolha "Valor total da cesta".`,
          };
        }
      }
      const ofertado = valorOfertadoEfetivo(unidade, v);
      const posicao = v.posicaoTexto ? Number(v.posicaoTexto) : undefined;
      if (ofertado == null) {
        return {
          itens,
          erro: porItens
            ? unidade.tipo === 'grupo'
              ? `${unidade.rotulo}: informe o preço de pelo menos um item (ou escolha "Valor total do grupo").`
              : `${unidade.rotulo}: informe o preço de pelo menos um componente (ou escolha "Valor total da cesta").`
            : `${unidade.rotulo}: informe o valor ofertado.`,
        };
      }
      if (posicao == null || !(posicao >= 1)) return { itens, erro: `${unidade.rotulo}: informe a posição final.` };
      if (!v.resultado) return { itens, erro: `${unidade.rotulo}: informe o resultado.` };

      const cnpj = v.cnpjVencedor.replace(/\D/g, '');
      if (posicao >= 2 && cnpj && cnpj.length !== 14) {
        return { itens, erro: `${unidade.rotulo}: o CNPJ do vencedor deve ter 14 números.` };
      }

      const ehItem = unidade.tipo === 'item';
      const comVencedor = posicao >= 2;
      const emHabilitacao = v.resultado === 'desclassificado' || v.resultado === 'inabilitado';
      const precosUnitarios: Record<string, number> = {};
      // Só grava preço por item quando o grupo foi lançado "por itens"; no modo "total"
      // o valor por item fica vazio (é o que, ao reabrir, define o modo).
      if (porItens) {
        Object.entries(v.precosUnitarios).forEach(([itemId, texto]) => {
          const numero = campoParaNumeroDecimal(texto, 2);
          if (numero != null) precosUnitarios[itemId] = numero;
        });
      }

      itens.push({
        ...(ehItem ? { itemId: unidade.chave } : { grupoId: unidade.chave }),
        posicao,
        valorFechado: ehItem ? ofertado : undefined,
        valorOfertadoTotal: totalOfertadoDaUnidade(unidade, v) ?? undefined,
        resultadoItem: v.resultado,
        valorVencedor: comVencedor ? campoParaNumeroDecimal(v.valorVencedorTexto, 2) : undefined,
        nomeVencedor: comVencedor && v.nomeVencedor.trim() ? v.nomeVencedor.trim() : undefined,
        cnpjVencedor: comVencedor && cnpj ? cnpj : undefined,
        marcaVencedora: comVencedor && ehItem && v.marcaVencedor.trim() ? v.marcaVencedor.trim() : undefined,
        motivoPerdaEvitavel: v.resultado === 'nao_arrematado' && v.motivoPerdaEvitavel ? v.motivoPerdaEvitavel : undefined,
        motivoPerdaHabilitacao: emHabilitacao && v.motivoHabilitacao ? v.motivoHabilitacao : undefined,
        observacao:
          emHabilitacao && v.motivoHabilitacao === 'outro' && v.justificativaOutro.trim()
            ? v.justificativaOutro.trim()
            : undefined,
        motivoPerda:
          v.resultado === 'desclassificado'
            ? 'desclassificado_proposta'
            : v.resultado === 'inabilitado'
              ? 'inabilitado'
              : undefined,
        precosUnitariosItens: Object.keys(precosUnitarios).length > 0 ? precosUnitarios : undefined,
        vitoriaPorConvocacao: ehVitoriaPorConvocacao({ resultadoItem: v.resultado, posicao }),
      });
    }
    return { itens, erro: null };
  }

  async function handleSalvar() {
    if (participou === null) {
      setErroSalvar('Informe se o cliente participou ("Participamos?").');
      return;
    }
    let itens: DisputaResultadoLinhaFormData[] = [];
    if (participou) {
      const montadas = montarLinhas();
      if (montadas.erro) {
        setErroSalvar(montadas.erro);
        return;
      }
      itens = montadas.itens;

      if (andamentoAberto) {
        if (cancelada && !motivoCancelamento) {
          setErroSalvar('Informe o motivo do cancelamento.');
          return;
        }
        if (homologada && !dataHomologacao) {
          setErroSalvar('Informe a data em "Homologada em" (a situação do processo é Homologada).');
          return;
        }
        if (!semAcaoPendente && form.acaoPendente && form.acaoPendente !== 'nenhuma' && !prazoAcaoTexto) {
          setErroSalvar('Informe o "Prazo da ação" para a ação pendente escolhida.');
          return;
        }
      }
    }

    setSalvando(true);
    setErroSalvar(null);
    try {
      const comAndamento = participou === true && andamentoAberto;
      await onSave({
        ...form,
        // O disputaService recalcula o resultado geral a partir do selo.
        resultado: 'em_andamento',
        participou,
        motivoNaoParticipacao: participou ? undefined : motivoNaoParticipacao,
        motivoNaoParticipacaoOutro:
          !participou && motivoNaoParticipacao === 'outro' ? motivoNaoParticipacaoOutro.trim() : undefined,
        situacaoProcesso: comAndamento ? situacao : undefined,
        motivoCancelamento: comAndamento && cancelada && motivoCancelamento ? motivoCancelamento : undefined,
        acaoPendente: comAndamento && !semAcaoPendente ? (form.acaoPendente ?? 'nenhuma') : 'nenhuma',
        prazoAcao:
          comAndamento && !semAcaoPendente && form.acaoPendente && form.acaoPendente !== 'nenhuma' && prazoAcaoTexto
            ? new Date(prazoAcaoTexto).toISOString()
            : undefined,
        homologadoEm:
          comAndamento && homologada && dataHomologacao ? dataHomologacao : undefined,
        itens,
      });
      onClose();
    } catch (erro) {
      setErroSalvar(erro instanceof Error ? erro.message : 'Erro desconhecido ao salvar o resultado.');
    } finally {
      setSalvando(false);
    }
  }

  // -------------------------------------------------------------------------
  // Bloco 3 — resumo geral (calculado)
  // -------------------------------------------------------------------------
  const resumo = useMemo(() => {
    const totalReferencia = unidades.reduce((soma, u) => soma + u.totalReferencia, 0);
    const totalMinimoGeral = unidades.reduce((soma, u) => soma + (u.totalMinimo ?? 0), 0);
    let totalOfertado = 0;
    let minimoDosPreenchidos = 0;
    let totalArrematado = 0;
    let algumPreenchido = false;
    let algumArrematado = false;
    unidades.forEach((u) => {
      const v = valoresPorUnidade[u.chave];
      const ofertado = totalOfertadoDaUnidade(u, v);
      if (ofertado == null) return;
      algumPreenchido = true;
      totalOfertado += ofertado;
      minimoDosPreenchidos += u.totalMinimo ?? 0;
      if (v?.resultado === 'arrematado') {
        algumArrematado = true;
        totalArrematado += ofertado;
      }
    });
    const percentual = algumPreenchido && minimoDosPreenchidos > 0 ? (totalOfertado / minimoDosPreenchidos - 1) * 100 : null;
    const diferenca = algumPreenchido && minimoDosPreenchidos > 0 ? totalOfertado - minimoDosPreenchidos : null;
    return { totalReferencia, totalMinimoGeral, totalOfertado, minimoDosPreenchidos, totalArrematado, algumPreenchido, algumArrematado, percentual, diferenca };
  }, [unidades, valoresPorUnidade]);

  const diferencaTexto =
    resumo.diferenca == null
      ? '—'
      : `${resumo.diferenca > 0 ? '+' : resumo.diferenca < 0 ? '−' : ''}${formatarMoeda(Math.abs(resumo.diferenca))}`;
  const percentualTexto =
    resumo.percentual == null
      ? '—'
      : `${resumo.percentual > 0 ? '+' : ''}${resumo.percentual.toLocaleString('pt-BR', {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })}%`;

  const formaDisputaTexto = [licitacao?.formaDisputa, licitacao?.modoDisputa].filter(Boolean).join(' · ');

  return (
    <Modal
      open={isOpen}
      onClose={onClose}
      title={`Disputa — ${numeroPregaoReferencia}`}
      size="full"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={salvando}>
            Cancelar
          </Button>
          <Button onClick={handleSalvar} disabled={salvando || carregandoLicitacao}>
            {salvando ? 'Salvando...' : 'Salvar resultado'}
          </Button>
        </>
      }
    >
      <div className="space-y-7">
        {/* Cabeçalho: modalidade e número; abaixo, cliente · portal · forma de
            disputa (vêm do cadastro da licitação, sem seletor aqui). */}
        <div className="rounded-md border border-ink-soft/15 bg-paper px-4 py-3 text-[13px]">
          <div className="font-semibold text-ink">{licitacao?.numeroPregao || numeroPregaoReferencia}</div>
          <div className="mt-0.5 text-ink-soft">
            {[clienteNome, licitacao?.portal, formaDisputaTexto].filter(Boolean).join(' · ') || '—'}
          </div>
        </div>

        {/* Linha de resumo automática + selo calculado. */}
        {participou !== null && (
          <div className="flex flex-wrap items-center gap-3 rounded-md border border-forest/20 bg-forest-mist/50 px-4 py-3">
            {/* "Não participou" já aparece no selo ao lado: não repete o texto. */}
            {participou !== false && <span className="text-[13px] font-semibold text-ink">{resumoDaLinha}</span>}
            {seloCalculado && (
              <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${SELO_ESTILO[seloCalculado]}`}>
                {SELO_RESULTADO_LABEL[seloCalculado].toUpperCase()}
              </span>
            )}
          </div>
        )}

        {/* ------------------------------------------------------------------
            1. Participação
           ------------------------------------------------------------------ */}
        <section className="flex flex-col gap-4 rounded-2xl border border-ink-soft/15 bg-white px-5 py-4 shadow-soft">
          <div className="flex flex-wrap items-baseline gap-3">
            <h2 className="font-display text-lg text-forest-deep">1. Participação</h2>
            <span className="text-[13px] text-ink-soft">o cliente participou da disputa?</span>
          </div>

          <div className="grid grid-cols-[repeat(auto-fit,minmax(260px,1fr))] gap-[18px]">
            <div className="flex flex-col gap-1.5">
              <span className={CLASSE_ROTULO}>Participamos? *</span>
              <div className="flex gap-2">
                {[
                  { valor: true, rotulo: 'Sim' },
                  { valor: false, rotulo: 'Não' },
                ]
                  // Com "Sim" ou "Não" marcado, só a opção escolhida aparece (clicar de novo desfaz
                  // e a outra volta).
                  .filter((opcao) => participou === null || opcao.valor === participou)
                  .map((opcao) => (
                  <button
                    key={opcao.rotulo}
                    type="button"
                    aria-pressed={participou === opcao.valor}
                    title={participou !== null ? 'Clique para desfazer' : undefined}
                    onClick={() => setParticipou(participou === opcao.valor ? null : opcao.valor)}
                    className={`${CLASSE_BOTAO_BASE} min-w-24 ${
                      participou === opcao.valor
                        ? opcao.valor
                          ? CLASSE_BOTAO_ON
                          : CLASSE_BOTAO_ON_PERDA
                        : CLASSE_BOTAO_OFF
                    }`}
                  >
                    {opcao.rotulo}
                  </button>
                ))}
              </div>
            </div>

            {participou !== true && (
            <label className="flex flex-col gap-1.5">
              <span className={CLASSE_ROTULO}>Motivo (só se "Não", opcional)</span>
              <select
                aria-label="Motivo de não participação"
                value={participou === false ? motivoNaoParticipacao : ''}
                onChange={(e) => setMotivoNaoParticipacao(e.target.value)}
                disabled={participou !== false}
                className={CLASSE_CAMPO}
              >
                <option value="">
                  {participou === false ? 'Selecione (opcional)' : MOTIVOS_NAO_PARTICIPACAO_DISPUTA.map((m) => m.rotulo).join(' · ')}
                </option>
                {MOTIVOS_NAO_PARTICIPACAO_DISPUTA.map((motivo) => (
                  <option key={motivo.chave} value={motivo.chave}>
                    {motivo.rotulo}
                  </option>
                ))}
                {/* Motivo antigo já gravado (lista anterior): continua aparecendo ao reabrir. */}
                {participou === false &&
                  motivoNaoParticipacao &&
                  !MOTIVOS_NAO_PARTICIPACAO_DISPUTA.some((m) => m.chave === motivoNaoParticipacao) && (
                    <option value={motivoNaoParticipacao}>{rotuloDoMotivo(motivoNaoParticipacao)}</option>
                  )}
              </select>
            </label>
            )}

            <div className="flex flex-col gap-1.5">
              <span className={CLASSE_ROTULO}>Data/hora da sessão</span>
              <CampoDataHora
                ariaLabel="Data e hora da sessão"
                value={isoParaDataHoraLocal(form.dataSessaoRealizada)}
                onChange={(valor) => atualizarCampo('dataSessaoRealizada', valor ? new Date(valor).toISOString() : undefined)}
                className={CLASSE_CAMPO}
              />
              <span className="text-xs text-ink-soft">vem do cadastro; pode ser editado</span>
            </div>
            {participou === false && motivoNaoParticipacao === 'outro' && (
              <label className="flex flex-col gap-1.5">
                <span className={CLASSE_ROTULO}>Observação (opcional)</span>
                <input
                  type="text"
                  value={motivoNaoParticipacaoOutro}
                  onChange={(e) => setMotivoNaoParticipacaoOutro(e.target.value)}
                  className={CLASSE_CAMPO}
                />
              </label>
            )}
          </div>
        </section>

        {/* ------------------------------------------------------------------
            2. Resultado por lote/item
           ------------------------------------------------------------------ */}
        {participou === true && (
          <section className="flex flex-col gap-4 rounded-2xl border border-ink-soft/15 bg-white px-5 py-4 shadow-soft">
            <div className="flex flex-wrap items-baseline gap-3">
              <h2 className="font-display text-lg text-forest-deep">2. Resultado por lote/item</h2>
              <span className="text-[13px] text-ink-soft">como o cliente ficou em cada lote ou item</span>
            </div>

            {carregandoLicitacao && <p className="font-body text-xs text-ink-soft">Carregando itens da licitação...</p>}
            {!carregandoLicitacao && unidades.length === 0 && (
              <p className="font-body text-xs text-ink-soft">
                {foraDaDisputa.length > 0
                  ? 'Nenhum lote ou item está liberado para a disputa.'
                  : 'Esta licitação ainda não tem itens cadastrados.'}
              </p>
            )}
            {!carregandoLicitacao && foraDaDisputa.length > 0 && (
              <div className="rounded-lg border border-brass/40 bg-brass-pale px-3 py-2 font-body text-xs text-brass">
                <p className="font-semibold">Fora da disputa por estarem acima da referência:</p>
                <ul className="mt-1 list-disc pl-4">
                  {foraDaDisputa.map((texto) => (
                    <li key={texto}>{texto}</li>
                  ))}
                </ul>
              </div>
            )}

            {!carregandoLicitacao && unidades.length > 0 && (
              <div className="space-y-4">
                {unidades.map((unidade) => (
                  <CartaoLote
                    key={unidade.chave}
                    unidade={unidade}
                    valores={valoresPorUnidade[unidade.chave] ?? VALORES_VAZIOS}
                    onChange={(campo, valor) => atualizarValor(unidade.chave, campo, valor)}
                    onChangePrecoUnitario={(itemId, texto) => atualizarPrecoUnitario(unidade.chave, itemId, texto)}
                    itensAbertos={itensAbertos.has(unidade.chave)}
                    onAlternarItens={() => alternar(unidade.chave)}
                  />
                ))}
              </div>
            )}
          </section>
        )}

        {/* ------------------------------------------------------------------
            3. Resumo geral (calculado)
           ------------------------------------------------------------------ */}
        {participou === true && !carregandoLicitacao && unidades.length > 0 && (
          <section className="rounded-2xl border border-forest/30 bg-forest-mist px-5 py-4 font-body">
            <h2 className="mb-3 font-display text-lg text-forest-deep">3. Resumo geral</h2>
            <div className="grid grid-cols-2 gap-4 md:grid-cols-5">
              <div className="flex flex-col gap-1">
                <span className="text-[10px] font-semibold uppercase tracking-wide text-ink-soft">Total de referência</span>
                <span className="text-base font-semibold text-forest-deep">{formatarMoeda(resumo.totalReferencia)}</span>
              </div>
              <div className="flex flex-col gap-1">
                <span className="text-[10px] font-semibold uppercase tracking-wide text-ink-soft">Total ofertado</span>
                <span className="text-base font-semibold text-forest-deep">
                  {resumo.algumPreenchido ? formatarMoeda(resumo.totalOfertado) : '—'}
                </span>
              </div>
              <div className="flex flex-col gap-1">
                <span className="text-[10px] font-semibold uppercase tracking-wide text-ink-soft">
                  Mínimo c/ frete (lotes preenchidos)
                </span>
                <span className="text-base font-semibold text-forest-deep">
                  {resumo.algumPreenchido && resumo.minimoDosPreenchidos > 0 ? formatarMoeda(resumo.minimoDosPreenchidos) : '—'}
                </span>
                {resumo.totalMinimoGeral > 0 && (
                  <span className="text-[11px] text-ink-soft">de {formatarMoeda(resumo.totalMinimoGeral)} no total</span>
                )}
              </div>
              <div className="flex flex-col gap-1">
                <span className="text-[10px] font-semibold uppercase tracking-wide text-ink-soft">Margem s/ mínimo</span>
                <span
                  className={`text-base font-semibold ${
                    resumo.diferenca == null ? 'text-forest-deep' : resumo.diferenca >= 0 ? 'text-forest' : 'text-red-700'
                  }`}
                >
                  {diferencaTexto} <span className="text-sm">({percentualTexto})</span>
                </span>
              </div>
              <div className="flex flex-col gap-1 rounded-lg bg-white/70 px-3 py-2">
                <span className="text-[10px] font-semibold uppercase tracking-wide text-ink-soft">Total arrematado</span>
                <span className="text-lg font-bold text-forest-deep">
                  {resumo.algumArrematado ? formatarMoeda(resumo.totalArrematado) : '—'}
                </span>
              </div>
            </div>
            <p className="mt-3 text-xs text-ink-soft">
              A margem compara o total ofertado com o mínimo (c/ frete) apenas dos lotes/itens já preenchidos. Positivo =
              acima do mínimo; negativo = abaixo do mínimo.
            </p>
          </section>
        )}

        {/* ------------------------------------------------------------------
            4. Andamento (só se algum lote foi arrematado)
           ------------------------------------------------------------------ */}
        {podeRegistrarCancelamento && unidades.length > 0 && (
          <div className="flex flex-wrap items-center gap-3 text-[13px] text-ink-soft">
            Sem lote arrematado. Se o processo foi cancelado pelo órgão, registre aqui:
            <button
              type="button"
              onClick={() => {
                setSituacao('cancelada');
                setMotivoCancelamento('');
              }}
              className={`${CLASSE_BOTAO_BASE} ${CLASSE_BOTAO_OFF}`}
            >
              Registrar cancelamento do processo
            </button>
          </div>
        )}

        {andamentoAberto && (
          <section className="flex flex-col gap-4 rounded-2xl border border-ink-soft/15 bg-white px-5 py-4 shadow-soft">
            <div className="flex flex-wrap items-baseline gap-3">
              <h2 className="font-display text-lg text-forest-deep">4. Andamento</h2>
              <span className="text-[13px] text-ink-soft">aparece só se algum lote estiver arrematado</span>
            </div>

            <div className="grid grid-cols-[repeat(auto-fit,minmax(260px,1fr))] gap-[18px]">
              <div className="flex flex-col gap-1.5 md:col-span-2">
                <span className={CLASSE_ROTULO}>Situação *</span>
                <div className="flex flex-wrap gap-2" role="group" aria-label="Situação do processo">
                  {situacoesDisponiveis.map((valor) => (
                    <button
                      key={valor}
                      type="button"
                      aria-pressed={situacao === valor}
                      onClick={() => {
                        setSituacao(valor);
                        if (situacaoSemAcaoPendente(valor)) {
                          atualizarCampo('acaoPendente', 'nenhuma');
                          setPrazoAcaoTexto('');
                        }
                      }}
                      className={`${CLASSE_BOTAO_BASE} ${
                        situacao === valor
                          ? valor === 'cancelada'
                            ? CLASSE_BOTAO_ON_PERDA
                            : CLASSE_BOTAO_ON
                          : CLASSE_BOTAO_OFF
                      }`}
                    >
                      {SITUACAO_PROCESSO_LABEL[valor]}
                    </button>
                  ))}
                </div>
                {!temArrematado && cancelada && (
                  <button
                    type="button"
                    onClick={() => setSituacao('em_analise')}
                    className="self-start text-xs font-semibold text-forest-deep hover:underline"
                  >
                    Remover o cancelamento
                  </button>
                )}
              </div>

              <label className="flex flex-col gap-1.5">
                <span className={CLASSE_ROTULO}>Motivo do cancelamento {cancelada ? '*' : ''}</span>
                <select
                  aria-label="Motivo do cancelamento"
                  value={cancelada ? motivoCancelamento : ''}
                  onChange={(e) => setMotivoCancelamento(e.target.value as MotivoCancelamento | '')}
                  disabled={!cancelada}
                  className={CLASSE_CAMPO}
                >
                  <option value="">
                    {cancelada
                      ? 'Selecione'
                      : (Object.keys(MOTIVO_CANCELAMENTO_LABEL) as MotivoCancelamento[])
                          .map((v) => MOTIVO_CANCELAMENTO_LABEL[v])
                          .join(' · ')}
                  </option>
                  {(Object.keys(MOTIVO_CANCELAMENTO_LABEL) as MotivoCancelamento[]).map((valor) => (
                    <option key={valor} value={valor}>
                      {MOTIVO_CANCELAMENTO_LABEL[valor]}
                    </option>
                  ))}
                </select>
                <span className="text-xs text-ink-soft">só se a situação for "Cancelada"</span>
              </label>

              <label className="flex flex-col gap-1.5">
                <span className={CLASSE_ROTULO}>Homologada em {homologada ? '*' : ''}</span>
                <input
                  type="date"
                  aria-label="Homologada em"
                  value={homologada ? dataHomologacao : ''}
                  onChange={(e) => setDataHomologacao(e.target.value)}
                  disabled={!homologada}
                  className={CLASSE_CAMPO}
                />
                <span className="text-xs text-ink-soft">
                  só se "Homologada"; ao preencher, o sistema marca GANHOU nos lotes arrematados
                </span>
              </label>
            </div>

            {/* Próxima ação + prazo: transformam a tela em acompanhamento. */}
            {!semAcaoPendente && (
              <div className="grid grid-cols-[repeat(auto-fit,minmax(260px,1fr))] gap-[18px] rounded-lg border border-brass/40 bg-brass-pale/50 p-[18px]">
                <label className="flex flex-col gap-1.5">
                  <span className={`${CLASSE_ROTULO} !text-brass`}>Próxima ação</span>
                  <select
                    value={form.acaoPendente ?? 'nenhuma'}
                    onChange={(e) => {
                      const acao = e.target.value as AcaoPendente;
                      atualizarCampo('acaoPendente', acao);
                      if (acao === 'nenhuma') setPrazoAcaoTexto('');
                    }}
                    className={CLASSE_CAMPO}
                  >
                    {(Object.keys(ACAO_PENDENTE_LABEL) as AcaoPendente[]).map((valor) => (
                      <option key={valor} value={valor}>
                        {ACAO_PENDENTE_LABEL[valor]}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="flex flex-col gap-1.5">
                  <span className={`${CLASSE_ROTULO} !text-brass`}>
                    Prazo da ação {form.acaoPendente && form.acaoPendente !== 'nenhuma' ? '*' : ''}
                  </span>
                  <CampoDataHora
                    ariaLabel="Prazo da ação"
                    value={prazoAcaoTexto}
                    onChange={setPrazoAcaoTexto}
                    horaPadrao="18:00"
                    disabled={!form.acaoPendente || form.acaoPendente === 'nenhuma'}
                    className={CLASSE_CAMPO}
                  />
                </div>
                <div className="flex flex-col justify-end">
                  <span className="text-[13px] leading-snug text-brass">
                    <strong>Alerta:</strong> o prazo fica registrado na disputa e gera aviso no sino e no cartão de
                    prazos do painel quando estiver vencido ou próximo.
                  </span>
                </div>
              </div>
            )}
          </section>
        )}

        {/* ------------------------------------------------------------------
            5. Observação
           ------------------------------------------------------------------ */}
        <section className="flex flex-col gap-2 rounded-2xl border border-ink-soft/15 bg-white px-5 py-4 shadow-soft">
          <h2 className="font-display text-lg text-forest-deep">{participou === true ? '5. Observação' : 'Observação'}</h2>
          <textarea
            aria-label="Observação"
            placeholder="Anotações livres sobre a disputa"
            rows={3}
            value={form.observacoes}
            onChange={(e) => atualizarCampo('observacoes', e.target.value)}
            className="box-border w-full rounded-md border border-ink-soft/25 bg-white px-3 py-2 text-sm text-ink focus:border-forest focus:outline-none"
          />
        </section>

        {erroSalvar && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 font-body text-xs text-red-700">
            Não foi possível salvar: {erroSalvar}
          </div>
        )}
      </div>
    </Modal>
  );
}
