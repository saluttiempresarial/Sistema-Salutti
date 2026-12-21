// src/services/disputaService.ts
//
// Camada de serviço do módulo de Disputas — conectada ao Supabase (tabela
// `disputas` + `disputa_itens`, 1-para-muitos desde a migração 021).
// Segue o mesmo padrão de `licitacaoService.ts`.
//
// PONTO IMPORTANTE: quando o resultado da disputa é definido como "ganho"
// ou "perdido", este service atualiza automaticamente o `status` da
// Licitação correspondente (via `licitacaoService.atualizarStatus`), para
// que a Mesa de Trabalho e a listagem de Licitações reflitam o resultado
// sem precisar de uma segunda edição manual. "homologado" não muda o
// status da licitação — é só uma etapa posterior ao "ganho".
//
// disputa_itens (linhas de resultado por item/grupo): igual ao padrão já
// usado em `atualizarLinksRapidos` (configuracaoService) e nos
// grupos/itens de `licitacaoService` — ao salvar, apaga tudo que já
// existia pra essa disputa e insere a lista nova por completo. Mais
// simples e sem risco de linha órfã ficando pra trás.
//
// REESTRUTURAÇÃO DE DEZ/2026 (migração 070): o resultado passa a ser por
// LOTE/GRUPO (linha com grupo_id) ou por item avulso (linha com item_id), e o
// "Resultado" da disputa vira um SELO calculado pelo sistema (calcularSeloResultado,
// em types/disputa.ts). Ao salvar uma disputa no modelo novo (campo `participou`
// preenchido), este service calcula o selo, grava em `selo_resultado` e mantém
// a coluna antiga `resultado` coerente, porque é ela que sincroniza o status da
// licitação e que os relatórios atuais leem. Disputas no modelo anterior
// (sem `participou`) continuam sendo salvas exatamente como antes.

import { supabase } from '@/lib/supabaseClient'
import { clienteIdEscolhido } from '@/utils/empresaEscolhida'
import {
  Disputa,
  DisputaFormData,
  DisputaResultadoLinha,
  DisputaResultadoLinhaFormData,
  ResultadoDisputa,
  ResultadoItemDisputa,
  MotivoPerdaHabilitacao,
  MotivoPerdaEvitavel,
  MotivoPerda,
  MotivoCancelamento,
  SeloResultado,
  SituacaoProcesso,
  AcaoPendente,
  calcularSeloResultado,
  ehVitoriaPorConvocacao,
} from '../types/disputa'
import { licitacaoService } from './licitacaoService'

/** Formato de uma linha vinda direto da tabela `disputas` do Postgres. */
interface DisputaRow {
  id: string
  licitacao_id: string
  data_sessao_realizada: string | null
  resultado: ResultadoDisputa
  homologado_em?: string | null
  // Migração 059 — opcionais porque a função do portal do cliente não as devolve.
  situacao_processo?: SituacaoProcesso | null
  acao_pendente?: AcaoPendente | null
  prazo_acao?: string | null
  adjudicada_em?: string | null
  // Migração 070 — opcionais porque a função do portal do cliente ainda não as devolve.
  participou?: boolean | null
  motivo_nao_participacao?: string | null
  motivo_nao_participacao_outro?: string | null
  motivo_cancelamento?: MotivoCancelamento | null
  selo_resultado?: SeloResultado | null
  observacoes: string | null
  link_ata_siga_pregao: string | null
  criado_em: string
  atualizado_em: string
}

/** Formato de uma linha da tabela `disputa_itens`. */
interface DisputaItemRow {
  id: string
  disputa_id: string
  item_id: string | null
  grupo_id: string | null
  posicao: number | null
  valor_fechado: number | null
  total_fechado: number | null
  resultado_item: ResultadoItemDisputa | null
  valor_vencedor: number | null
  nome_vencedor: string | null
  marca_vencedora?: string | null
  observacao: string | null
  // Migração 054 — opcionais porque a função do portal do cliente ainda não as devolve.
  motivo_perda_habilitacao?: MotivoPerdaHabilitacao | null
  motivo_perda_evitavel?: MotivoPerdaEvitavel | null
  vitoria_por_convocacao?: boolean | null
  cnpj_vencedor?: string | null
  motivo_perda?: MotivoPerda | null
  // Migração 070
  valor_ofertado_total?: number | null
  precos_unitarios_itens?: Record<string, number> | null
  criado_em: string
  atualizado_em: string
}

function paraDisputaResultadoLinha(row: DisputaItemRow): DisputaResultadoLinha {
  return {
    id: row.id,
    disputaId: row.disputa_id,
    itemId: row.item_id ?? undefined,
    grupoId: row.grupo_id ?? undefined,
    posicao: row.posicao ?? undefined,
    valorFechado: row.valor_fechado ?? undefined,
    totalFechado: row.total_fechado ?? undefined,
    resultadoItem: row.resultado_item ?? undefined,
    valorVencedor: row.valor_vencedor ?? undefined,
    nomeVencedor: row.nome_vencedor ?? undefined,
    marcaVencedora: row.marca_vencedora ?? undefined,
    observacao: row.observacao ?? undefined,
    motivoPerdaHabilitacao: row.motivo_perda_habilitacao ?? undefined,
    motivoPerdaEvitavel: row.motivo_perda_evitavel ?? undefined,
    vitoriaPorConvocacao: row.vitoria_por_convocacao ?? false,
    cnpjVencedor: row.cnpj_vencedor ?? undefined,
    motivoPerda: row.motivo_perda ?? undefined,
    valorOfertadoTotal: row.valor_ofertado_total ?? undefined,
    precosUnitariosItens: row.precos_unitarios_itens ?? undefined,
  }
}

function paraDisputa(row: DisputaRow, itensRows: DisputaItemRow[]): Disputa {
  return {
    id: row.id,
    licitacaoId: row.licitacao_id,
    dataSessaoRealizada: row.data_sessao_realizada ?? undefined,
    resultado: row.resultado,
    homologadoEm: row.homologado_em ?? undefined,
    situacaoProcesso: row.situacao_processo ?? undefined,
    acaoPendente: row.acao_pendente ?? undefined,
    prazoAcao: row.prazo_acao ?? undefined,
    adjudicadaEm: row.adjudicada_em ?? undefined,
    participou: row.participou ?? undefined,
    motivoNaoParticipacao: row.motivo_nao_participacao ?? undefined,
    motivoNaoParticipacaoOutro: row.motivo_nao_participacao_outro ?? undefined,
    motivoCancelamento: row.motivo_cancelamento ?? undefined,
    seloResultado: row.selo_resultado ?? undefined,
    observacoes: row.observacoes ?? '',
    linkAtaSigaPregao: row.link_ata_siga_pregao ?? undefined,
    itens: itensRows.map(paraDisputaResultadoLinha),
    criadoEm: row.criado_em,
    atualizadoEm: row.atualizado_em,
  }
}

/** Converte o formulário para as colunas que o Supabase espera num
 *  insert/update da tabela `disputas` (sem id/criado_em/atualizado_em/
 *  itens, que são tratados à parte). */
function paraColunasDisputa(dados: Partial<Omit<DisputaFormData, 'itens'>>) {
  const colunas: Record<string, unknown> = {}
  if (dados.licitacaoId !== undefined) colunas.licitacao_id = dados.licitacaoId
  if (dados.dataSessaoRealizada !== undefined) colunas.data_sessao_realizada = dados.dataSessaoRealizada || null
  if (dados.resultado !== undefined) colunas.resultado = dados.resultado
  // 'in' (e não !== undefined) para permitir LIMPAR a data: voltar uma
  // disputa de definitiva para provisória grava null.
  if ('homologadoEm' in dados) colunas.homologado_em = dados.homologadoEm || null
  if ('situacaoProcesso' in dados) colunas.situacao_processo = dados.situacaoProcesso || null
  if ('acaoPendente' in dados) colunas.acao_pendente = dados.acaoPendente || null
  if ('prazoAcao' in dados) colunas.prazo_acao = dados.prazoAcao || null
  if ('adjudicadaEm' in dados) colunas.adjudicada_em = dados.adjudicadaEm || null
  // Migração 070. Quando "participou" é Sim, os campos de não participação são limpos.
  if ('participou' in dados) colunas.participou = dados.participou ?? null
  if ('motivoNaoParticipacao' in dados) colunas.motivo_nao_participacao = dados.motivoNaoParticipacao || null
  if ('motivoNaoParticipacaoOutro' in dados) {
    colunas.motivo_nao_participacao_outro = dados.motivoNaoParticipacaoOutro?.trim() || null
  }
  if ('motivoCancelamento' in dados) colunas.motivo_cancelamento = dados.motivoCancelamento || null
  if ('seloResultado' in dados) colunas.selo_resultado = dados.seloResultado || null
  if (dados.observacoes !== undefined) colunas.observacoes = dados.observacoes
  if (dados.linkAtaSigaPregao !== undefined) colunas.link_ata_siga_pregao = dados.linkAtaSigaPregao || null
  return colunas
}

function paraColunasItem(linha: DisputaResultadoLinhaFormData, disputaId: string) {
  return {
    disputa_id: disputaId,
    item_id: linha.itemId ?? null,
    grupo_id: linha.grupoId ?? null,
    posicao: linha.posicao ?? null,
    valor_fechado: linha.valorFechado ?? null,
    total_fechado: linha.totalFechado ?? null,
    resultado_item: linha.resultadoItem ?? null,
    valor_vencedor: linha.valorVencedor ?? null,
    nome_vencedor: linha.nomeVencedor ?? null,
    marca_vencedora: linha.marcaVencedora ?? null,
    observacao: linha.observacao ?? null,
    motivo_perda_habilitacao: linha.motivoPerdaHabilitacao ?? null,
    motivo_perda_evitavel: linha.motivoPerdaEvitavel ?? null,
    vitoria_por_convocacao: linha.vitoriaPorConvocacao ?? false,
    cnpj_vencedor: linha.cnpjVencedor ?? null,
    motivo_perda: linha.motivoPerda ?? null,
    valor_ofertado_total: linha.valorOfertadoTotal ?? null,
    precos_unitarios_itens: linha.precosUnitariosItens ?? null,
  }
}

/** Vitória por convocação no modelo novo: não é digitada, sai do resultado
 *  (arrematado) e da posição final (>= 2º). Linhas do modelo anterior mantêm o
 *  que o analista marcou. */
function aplicarRegrasDoLote(linha: DisputaResultadoLinhaFormData): DisputaResultadoLinhaFormData {
  if (linha.resultadoItem === 'arrematado') {
    return { ...linha, vitoriaPorConvocacao: ehVitoriaPorConvocacao(linha) }
  }
  return linha
}

/** Se a disputa está no modelo novo, calcula o selo e a coluna `resultado`
 *  coerente com ele. Devolve as colunas a gravar (vazio no modelo anterior).
 *  - ganhou/parcial  → 'ganho'   (sincroniza a licitação como ganha)
 *  - perdeu          → 'perdido' (sincroniza a licitação como perdida)
 *  - demais          → 'em_andamento' (não mexe no status da licitação)
 *  Limite: o status da licitação só é atualizado para ganho/perdido; se o selo
 *  voltar para "Aguardando" depois, o status da licitação não é revertido
 *  (mesmo comportamento de antes). */
function colunasDoSelo(
  dados: Pick<Disputa, 'participou' | 'situacaoProcesso'> & { itens: DisputaResultadoLinhaFormData[] },
): Record<string, unknown> {
  if (dados.participou === undefined) return {}
  const selo = calcularSeloResultado({
    participou: dados.participou,
    situacaoProcesso: dados.situacaoProcesso,
    itens: dados.itens as DisputaResultadoLinha[],
  })
  const resultado: ResultadoDisputa =
    selo === 'ganhou' || selo === 'parcial' ? 'ganho' : selo === 'perdeu' ? 'perdido' : 'em_andamento'
  return { selo_resultado: selo, resultado }
}

async function buscarItensDaDisputa(disputaId: string): Promise<DisputaItemRow[]> {
  const { data, error } = await supabase.from('disputa_itens').select('*').eq('disputa_id', disputaId)
  if (error) throw new Error(error.message)
  return (data as DisputaItemRow[]) ?? []
}

/** Apaga as linhas de resultado já salvas pra essa disputa e insere a
 *  lista nova por completo — mesma decisão de design já usada em outros
 *  1-para-muitos do sistema (ver nota no topo do arquivo). */
async function salvarItensDaDisputa(disputaId: string, itens: DisputaResultadoLinhaFormData[]): Promise<void> {
  const { error: erroDelete } = await supabase.from('disputa_itens').delete().eq('disputa_id', disputaId)
  if (erroDelete) throw new Error(erroDelete.message)

  if (itens.length > 0) {
    const { error: erroInsert } = await supabase
      .from('disputa_itens')
      .insert(itens.map((linha) => paraColunasItem(aplicarRegrasDoLote(linha), disputaId)))
    if (erroInsert) throw new Error(erroInsert.message)
  }
}

async function sincronizarStatusLicitacao(licitacaoId: string, resultado: ResultadoDisputa, usuario: string) {
  // "homologado" não muda o status da licitação — é uma etapa posterior ao
  // "ganho", que é quando o status já deve ter virado 'ganho'.
  if (resultado === 'ganho' || resultado === 'perdido') {
    await licitacaoService.atualizarStatus(licitacaoId, resultado, usuario)
  }
}

// 21/12/2026: disputa registrada com "Participamos? Não" → a licitação passa a "Não participou"
// (antes ficava "Pendente" para sempre). Não mexe em licitação já ganha/perdida. Se a disputa
// for corrigida para "Participamos? Sim" e a licitação estava "Não participou", volta a "Enviado".
async function sincronizarStatusNaoParticipacao(licitacaoId: string, participou: boolean | null | undefined, usuario: string) {
  if (participou === null || participou === undefined) return
  const { data, error } = await supabase.from('licitacoes').select('status').eq('id', licitacaoId).maybeSingle()
  if (error || !data) return
  const atual = (data as { status: string }).status
  if (participou === false && atual !== 'ganho' && atual !== 'perdido' && atual !== 'nao_participou') {
    await licitacaoService.atualizarStatus(licitacaoId, 'nao_participou', usuario)
  } else if (participou === true && atual === 'nao_participou') {
    await licitacaoService.atualizarStatus(licitacaoId, 'enviado', usuario)
  }
}

export const disputaService = {
  async buscarPorLicitacao(licitacaoId: string): Promise<Disputa | null> {
    const { data, error } = await supabase
      .from('disputas')
      .select('*')
      .eq('licitacao_id', licitacaoId)
      .maybeSingle()
    if (error) throw new Error(error.message)
    if (!data) return null

    const row = data as DisputaRow
    const itensRows = await buscarItensDaDisputa(row.id)
    return paraDisputa(row, itensRows)
  },

  /** Disputas da empresa do cliente logado, pela função
   *  `relatorio_disputas_cliente` (migração 038). Devolve só os campos que o
   *  painel de Indicadores usa — sem observações nem link da ata — e os
   *  dados do vencedor apenas se a liberação permitir. `null` = sem acesso
   *  (por exemplo, usuário com perfil Operador). */
  async listarDoCliente(): Promise<Disputa[] | null> {
    // Login único para várias empresas: passa a empresa escolhida (null = login de uma só).
    const { data, error } = await supabase.rpc('relatorio_disputas_cliente', {
      p_cliente_id: clienteIdEscolhido(),
    })
    if (error) throw new Error(error.message)
    if (data === null) return null

    type LinhaItemCliente = Omit<DisputaItemRow, 'observacao'>
    type LinhaCliente = Omit<DisputaRow, 'observacoes' | 'link_ata_siga_pregao'> & { itens: LinhaItemCliente[] }

    return ((data as LinhaCliente[]) ?? []).map(({ itens, ...linha }) =>
      paraDisputa(
        { ...linha, observacoes: null, link_ata_siga_pregao: null },
        itens.map((i) => ({ ...i, observacao: null })),
      ),
    )
  },

  async listarTodas(): Promise<Disputa[]> {
    const { data, error } = await supabase
      .from('disputas')
      .select('*')
      .order('atualizado_em', { ascending: false })
    if (error) throw new Error(error.message)

    const rows = (data as DisputaRow[]) ?? []
    if (rows.length === 0) return []

    const { data: todosItens, error: erroItens } = await supabase
      .from('disputa_itens')
      .select('*')
      .in('disputa_id', rows.map((r) => r.id))
    if (erroItens) throw new Error(erroItens.message)

    const itensPorDisputa = new Map<string, DisputaItemRow[]>()
    ;((todosItens as DisputaItemRow[]) ?? []).forEach((item) => {
      itensPorDisputa.set(item.disputa_id, [...(itensPorDisputa.get(item.disputa_id) ?? []), item])
    })

    return rows.map((row) => paraDisputa(row, itensPorDisputa.get(row.id) ?? []))
  },

  async criar(dados: DisputaFormData, usuario: string): Promise<Disputa> {
    const { itens, ...dadosDisputa } = dados
    const { data, error } = await supabase
      .from('disputas')
      .insert({ ...paraColunasDisputa(dadosDisputa), ...colunasDoSelo({ ...dadosDisputa, itens }) })
      .select()
      .single()
    if (error) throw new Error(error.message)

    const row = data as DisputaRow
    await salvarItensDaDisputa(row.id, itens)
    await sincronizarStatusLicitacao(row.licitacao_id, row.resultado, usuario)
    await sincronizarStatusNaoParticipacao(row.licitacao_id, row.participou, usuario)

    const itensRows = await buscarItensDaDisputa(row.id)
    return paraDisputa(row, itensRows)
  },

  async atualizar(id: string, dados: Partial<DisputaFormData>, usuario: string): Promise<Disputa> {
    const { itens, ...dadosDisputa } = dados

    // Modelo novo: o selo depende do conjunto (participou + situação + lotes),
    // então mescla o que está sendo salvo com o que já existe no banco.
    let colunasSelo: Record<string, unknown> = {}
    if (itens !== undefined || 'participou' in dadosDisputa || 'situacaoProcesso' in dadosDisputa) {
      const { data: atualDisputa, error: erroAtual } = await supabase
        .from('disputas')
        .select('*')
        .eq('id', id)
        .single()
      if (erroAtual) throw new Error(erroAtual.message)
      const atualRow = atualDisputa as DisputaRow
      const itensAtuais = itens ?? (await buscarItensDaDisputa(id)).map(paraDisputaResultadoLinha)
      colunasSelo = colunasDoSelo({
        participou: 'participou' in dadosDisputa ? dadosDisputa.participou : atualRow.participou ?? undefined,
        situacaoProcesso:
          'situacaoProcesso' in dadosDisputa ? dadosDisputa.situacaoProcesso : atualRow.situacao_processo ?? undefined,
        itens: itensAtuais,
      })
    }

    const { data, error } = await supabase
      .from('disputas')
      .update({ ...paraColunasDisputa(dadosDisputa), ...colunasSelo })
      .eq('id', id)
      .select()
      .single()
    if (error) throw new Error(error.message)

    const row = data as DisputaRow
    if (itens !== undefined) {
      await salvarItensDaDisputa(id, itens)
    }
    if (dados.resultado || colunasSelo.resultado) {
      await sincronizarStatusLicitacao(row.licitacao_id, row.resultado, usuario)
    }
    await sincronizarStatusNaoParticipacao(row.licitacao_id, row.participou, usuario)

    const itensRows = await buscarItensDaDisputa(id)
    return paraDisputa(row, itensRows)
  },

  async excluir(id: string): Promise<void> {
    // disputa_itens some junto via "on delete cascade" (migração 021).
    const { error } = await supabase.from('disputas').delete().eq('id', id)
    if (error) throw new Error(error.message)
  },
}
