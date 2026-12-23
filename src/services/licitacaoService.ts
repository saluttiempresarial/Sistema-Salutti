// src/services/licitacaoService.ts
//
// Camada de serviço do módulo de Licitações — conectada ao Supabase
// (tabelas `licitacoes`, `grupos_itens_licitacao`, `itens_licitacao`).
// Segue o mesmo padrão de `clienteService.ts`/`funcionarioService.ts`.
//
// DECISÃO DE DESIGN (grupos/itens): a cada criação/edição, os grupos e
// itens antigos da licitação são apagados e a lista nova é inserida por
// completo (em vez de calcular um diff item a item). Mais simples e sem
// risco de dessincronia — o "custo" é que os itens ganham um novo UUID a
// cada edição, o que hoje não tem efeito prático (nada referencia o id de
// um item individual fora da própria licitação).
//
// DECISÃO DE DESIGN (histórico): assim como em funcionarioService.ts, o
// histórico não fica embutido no registro — vem da tabela
// historico_acoes, filtrada por entidade_tipo='licitacao'.

import { supabase } from '@/lib/supabaseClient'
import { limparNumeroPregao } from '@/utils/numeroPregao'
import { limiteRetornoCliente } from '@/utils/licitacaoCalculos'
import type { MotivoNaoParticipacao } from '@/types/motivoNaoParticipacao'
import { fichaTecnicaVazia, normalizarFichaTecnica } from '@/types/licitacao'
import type {
  Licitacao,
  LicitacaoFormData,
  StatusLicitacao,
  GrupoItens,
  ItemLicitacao,
  DecisaoAcimaReferencia,
  PropostaClienteItem,
  ComponenteItem,
} from '@/types/licitacao'

export interface FiltroLicitacoes {
  busca?: string // número do pregão, órgão ou objeto
  status?: string
  page?: number
  pageSize?: number
  // 15/12/2026: mostra só as licitações de um cliente (filtro da tela de Licitações).
  // Soma-se à restrição de permissão abaixo: nunca amplia o que o usuário pode ver.
  clienteId?: string
  // 15/12/2026: só licitações já liberadas ao cliente que ainda aguardam a decisão dele
  // (base do filtro "Sem retorno do cliente"; o corte pelo prazo é feito na tela).
  aguardandoDecisao?: boolean
  // 21/12/2026: oculta as licitações com status 'nao_participou' (lista principal de Licitações);
  // elas só aparecem quando o filtro de status é "Não participou". Ignorado se `status` vier preenchido.
  ocultarNaoParticipou?: boolean
  // Permissões granulares (ver src/hooks/usePermissoes.ts): quando informados,
  // restringe às licitações desses clientes OU explicitamente atribuídas.
  clienteIds?: string[]
  licitacaoIds?: string[]
}

export interface ResultadoPaginado<T> {
  itens: T[]
  total: number
  page: number
  pageSize: number
}

/** Formato de uma linha vinda direto da tabela `licitacoes` do Postgres. */
interface LicitacaoRow {
  id: string
  cliente_id: string
  data_licitacao: string
  data_efetiva_licitacao: string | null
  portal: string
  objeto: string
  numero_pregao: string
  orgao: string
  orgao_cnpj?: string | null
  orgao_uasg?: string | null
  estado: string
  municipio: string
  esfera: Licitacao['esfera'] | null
  data_habilitacao: string | null
  origem_verba: Licitacao['origemVerba'] | null
  origem_verba_detalhe: string | null
  base_legal: Licitacao['baseLegal'] | null
  base_legal_detalhe: string | null
  distancia_matriz: string | null
  modalidade: Licitacao['modalidade']
  estrutura: string
  tipo_contratacao: string
  procedimento: string
  forma_disputa: string
  modo_disputa: string
  participacao: string
  capag: string | null
  link_edital: string | null
  arquivo_edital_path: string | null
  valor_total_licitacao: number | null
  status: StatusLicitacao
  habilitacao: Licitacao['habilitacao']
  declaracoes: Licitacao['declaracoes']
  condicoes_comerciais: Licitacao['condicoesComerciais']
  outras_exigencias: Licitacao['outrasExigencias']
  pontos_atencao: string | null
  ficha_tecnica?: unknown
  decisao_cliente: Licitacao['decisaoCliente']
  motivo_recusa_cliente: string | null
  motivo_nao_participacao: Licitacao['motivoNaoParticipacao'] | null
  motivos_nao_participacao?: MotivoNaoParticipacao[] | null
  decisao_cliente_em: string | null
  liberada_ao_cliente_em: string | null
  liberada_ao_cliente_por: string | null
  cobrar_frete: boolean
  percentual_frete: number | null
  status_proposta: Licitacao['statusProposta']
  prazo_proposta_liberado: boolean
  prazo_proposta_liberado_ate: string | null
  observacoes: string | null
  criado_em: string
  atualizado_em: string
}

interface GrupoRow {
  id: string
  licitacao_id: string
  numero: string | null
  nome: string
}

interface ItemRow {
  id: string
  licitacao_id: string
  grupo_id: string | null
  numero: string
  descricao: string
  unidade_medida: string
  quantidade: number
  preco_referencia: number
  exclusivo_me_epp: boolean
  familia_id: string | null
  proposta_codigo_interno: string | null
  proposta_descricao: string | null
  proposta_marca: string | null
  proposta_modelo: string | null
  proposta_preco_minimo: number | null
  proposta_marcas_composicao?: string[] | null
  proposta_categoria_servico?: string | null
  proposta_observacoes?: string | null
  // Cesta básica/kit (migração 073): [{ descricao, quantidade, unidade?, marca?, modelo? }]
  componentes?: unknown
  decisao_acima_referencia: DecisaoAcimaReferencia | null
  decisao_acima_referencia_por: string | null
  decisao_acima_referencia_em: string | null
}

interface HistoricoRow {
  id: string
  data: string
  usuario: string | null
  descricao: string
}

function paraGrupo(row: GrupoRow): GrupoItens {
  return { id: row.id, numero: row.numero ?? '', nome: row.nome }
}

/** Lê o jsonb `componentes` com segurança: ignora o que não tiver o formato esperado. */
function paraComponentes(bruto: unknown): ComponenteItem[] | undefined {
  if (!Array.isArray(bruto) || bruto.length === 0) return undefined
  const lista: ComponenteItem[] = []
  for (const c of bruto) {
    if (!c || typeof c !== 'object') continue
    const o = c as Record<string, unknown>
    const descricao = typeof o.descricao === 'string' ? o.descricao : ''
    const quantidade = Number(o.quantidade)
    if (!descricao || !Number.isFinite(quantidade)) continue
    lista.push({
      descricao,
      quantidade,
      unidade: typeof o.unidade === 'string' && o.unidade ? o.unidade : undefined,
      marca: typeof o.marca === 'string' && o.marca ? o.marca : undefined,
      modelo: typeof o.modelo === 'string' && o.modelo ? o.modelo : undefined,
    })
  }
  return lista.length > 0 ? lista : undefined
}

function paraItem(row: ItemRow): ItemLicitacao {
  const propostaCliente =
    row.proposta_codigo_interno ||
    row.proposta_descricao ||
    row.proposta_marca ||
    row.proposta_modelo ||
    row.proposta_preco_minimo != null ||
    (row.proposta_marcas_composicao?.length ?? 0) > 0 ||
    row.proposta_categoria_servico ||
    row.proposta_observacoes
      ? {
          codigoInterno: row.proposta_codigo_interno ?? undefined,
          descricaoProduto: row.proposta_descricao ?? undefined,
          marca: row.proposta_marca ?? undefined,
          modelo: row.proposta_modelo ?? undefined,
          precoMinimo: row.proposta_preco_minimo ?? undefined,
          marcasComposicao: row.proposta_marcas_composicao ?? undefined,
          categoriaServico: row.proposta_categoria_servico ?? undefined,
          observacoes: row.proposta_observacoes ?? undefined,
        }
      : undefined

  return {
    id: row.id,
    grupoId: row.grupo_id ?? undefined,
    familiaId: row.familia_id ?? undefined,
    numero: row.numero,
    descricao: row.descricao,
    unidadeMedida: row.unidade_medida,
    quantidade: row.quantidade,
    precoReferencia: row.preco_referencia,
    exclusivoMeEpp: row.exclusivo_me_epp,
    propostaCliente,
    componentes: paraComponentes(row.componentes),
    decisaoAcimaReferencia: row.decisao_acima_referencia ?? undefined,
    decisaoAcimaReferenciaPor: row.decisao_acima_referencia_por ?? undefined,
    decisaoAcimaReferenciaEm: row.decisao_acima_referencia_em ?? undefined,
  }
}

function paraLicitacao(
  row: LicitacaoRow,
  grupos: GrupoRow[] = [],
  itens: ItemRow[] = [],
  historico: HistoricoRow[] = []
): Licitacao {
  return {
    id: row.id,
    dataLicitacao: row.data_licitacao,
    dataEfetivaLicitacao: row.data_efetiva_licitacao ?? undefined,
    portal: row.portal,
    objeto: row.objeto,
    numeroPregao: limparNumeroPregao(row.numero_pregao),
    orgao: row.orgao,
    orgaoCnpj: row.orgao_cnpj ?? undefined,
    orgaoUasg: row.orgao_uasg ?? undefined,
    estado: row.estado,
    esfera: row.esfera ?? undefined,
    dataHabilitacao: row.data_habilitacao ?? undefined,
    origemVerba: row.origem_verba ?? undefined,
    origemVerbaDetalhe: row.origem_verba_detalhe ?? undefined,
    baseLegal: row.base_legal ?? undefined,
    baseLegalDetalhe: row.base_legal_detalhe ?? undefined,
    municipio: row.municipio,
    distanciaMatriz: row.distancia_matriz ?? '',
    modalidade: row.modalidade,
    estrutura: row.estrutura,
    tipoContratacao: row.tipo_contratacao,
    procedimento: row.procedimento,
    formaDisputa: row.forma_disputa,
    modoDisputa: row.modo_disputa,
    participacao: row.participacao,
    capag: row.capag ?? '',
    linkEdital: row.link_edital ?? undefined,
    // Coluna arquivo_edital_path continua sendo um único texto no banco
    // (ainda é upload simulado, sem Storage de verdade por trás) — vários
    // nomes de arquivo são guardados juntos, separados por vírgula.
    nomesArquivosEdital: row.arquivo_edital_path ? row.arquivo_edital_path.split(', ').filter(Boolean) : [],
    valorTotalLicitacao: row.valor_total_licitacao ?? undefined,
    clienteId: row.cliente_id,
    status: row.status,
    habilitacao: row.habilitacao,
    declaracoes: row.declaracoes ?? [],
    condicoesComerciais: row.condicoes_comerciais,
    outrasExigencias: row.outras_exigencias ?? [],
    pontosAtencao: row.pontos_atencao ?? '',
    fichaTecnica: normalizarFichaTecnica(row.ficha_tecnica),
    grupos: grupos.map(paraGrupo),
    itens: itens.map(paraItem),
    totalItens: itens.length,
    decisaoCliente: row.decisao_cliente,
    motivoRecusaCliente: row.motivo_recusa_cliente ?? undefined,
    motivoNaoParticipacao: row.motivo_nao_participacao ?? undefined,
    motivosNaoParticipacao: row.motivos_nao_participacao ?? undefined,
    decisaoClienteEm: row.decisao_cliente_em ?? undefined,
    liberadaAoClienteEm: row.liberada_ao_cliente_em ?? undefined,
    liberadaAoClientePor: row.liberada_ao_cliente_por ?? undefined,
    cobrarFrete: row.cobrar_frete,
    percentualFrete: row.percentual_frete ?? undefined,
    statusProposta: row.status_proposta,
    prazoPropostaLiberado: row.prazo_proposta_liberado ?? false,
    prazoPropostaLiberadoAte: row.prazo_proposta_liberado_ate ?? undefined,
    observacoes: row.observacoes ?? '',
    historico: historico.map((h) => ({
      id: h.id,
      data: h.data,
      usuario: h.usuario ?? 'Sistema',
      acao: h.descricao,
    })),
    criadoEm: row.criado_em,
    atualizadoEm: row.atualizado_em,
  }
}

/** Colunas da licitação em si (sem grupos/itens/histórico, tratados à parte). */
function paraColunasLicitacao(dados: LicitacaoFormData) {
  return {
    cliente_id: dados.clienteId,
    data_licitacao: dados.dataLicitacao,
    data_efetiva_licitacao: dados.dataEfetivaLicitacao || null,
    portal: dados.portal,
    objeto: dados.objeto || null,
    numero_pregao: limparNumeroPregao(dados.numeroPregao),
    orgao: dados.orgao,
    orgao_cnpj: dados.orgaoCnpj ? dados.orgaoCnpj.replace(/\D/g, '') || null : null,
    orgao_uasg: dados.orgaoUasg?.trim() || null,
    estado: dados.estado,
    esfera: dados.esfera ?? null,
    data_habilitacao: dados.dataHabilitacao || null,
    origem_verba: dados.origemVerba ?? null,
    origem_verba_detalhe: dados.origemVerba ? dados.origemVerbaDetalhe?.trim() || null : null,
    base_legal: dados.baseLegal ?? null,
    base_legal_detalhe: dados.baseLegal ? dados.baseLegalDetalhe?.trim() || null : null,
    municipio: dados.municipio,
    distancia_matriz: dados.distanciaMatriz || null,
    modalidade: dados.modalidade,
    estrutura: dados.estrutura,
    tipo_contratacao: dados.tipoContratacao,
    procedimento: dados.procedimento || null,
    forma_disputa: dados.formaDisputa,
    modo_disputa: dados.modoDisputa,
    participacao: dados.participacao || null,
    capag: dados.capag,
    link_edital: dados.linkEdital || null,
    arquivo_edital_path: dados.nomesArquivosEdital && dados.nomesArquivosEdital.length > 0 ? dados.nomesArquivosEdital.join(', ') : null,
    valor_total_licitacao: dados.valorTotalLicitacao ?? null,
    status: dados.status,
    habilitacao: dados.habilitacao,
    declaracoes: dados.declaracoes,
    condicoes_comerciais: dados.condicoesComerciais,
    outras_exigencias: dados.outrasExigencias,
    pontos_atencao: dados.pontosAtencao,
    ficha_tecnica: dados.fichaTecnica ?? fichaTecnicaVazia(),
    decisao_cliente: dados.decisaoCliente,
    motivo_recusa_cliente: dados.motivoRecusaCliente || null,
    motivo_nao_participacao: dados.motivoNaoParticipacao ?? null,
    decisao_cliente_em: dados.decisaoClienteEm || null,
    cobrar_frete: dados.cobrarFrete,
    percentual_frete: dados.cobrarFrete ? dados.percentualFrete ?? null : null,
    status_proposta: dados.statusProposta,
    observacoes: dados.observacoes,
  }
}

/** Apaga grupos/itens antigos e insere a lista nova por completo (decisão
 *  de design B — ver comentário no topo do arquivo).
 *
 *  ATUALIZADO (02/10, a pedido do Márcio): antes, isso era feito em 4
 *  chamadas separadas ao Supabase (apagar itens -> apagar grupos ->
 *  inserir grupos novos -> inserir itens novos). Se qualquer uma falhasse
 *  no meio do caminho (conexão cair, erro de validação, etc.), a
 *  licitação podia ficar com os itens/grupos antigos já apagados e os
 *  novos não inseridos — risco real de perda de dados, sem nenhum aviso
 *  na tela. Agora as 4 operações rodam dentro de uma função só no
 *  Postgres (substituir_grupos_itens_licitacao, migração 030), numa
 *  única transação: se qualquer parte falhar, o banco desfaz tudo
 *  automaticamente e o erro sobe pra cá do mesmo jeito que antes (o
 *  try/catch que já existe na tela continua funcionando sem mudança). */
async function substituirGruposEItens(
  licitacaoId: string,
  grupos: GrupoItens[],
  itens: ItemLicitacao[]
) {
  const { error } = await supabase.rpc('substituir_grupos_itens_licitacao', {
    p_licitacao_id: licitacaoId,
    p_grupos: grupos.map((g) => ({ id: g.id, numero: g.numero, nome: g.nome })),
    p_itens: itens.map((item) => ({
      id: item.id,
      grupoId: item.grupoId ?? null,
      numero: item.numero,
      descricao: item.descricao,
      unidadeMedida: item.unidadeMedida,
      quantidade: item.quantidade,
      precoReferencia: item.precoReferencia,
      exclusivoMeEpp: item.exclusivoMeEpp,
      familiaId: item.familiaId ?? null,
      propostaCliente: item.propostaCliente
        ? {
            codigoInterno: item.propostaCliente.codigoInterno ?? null,
            descricaoProduto: item.propostaCliente.descricaoProduto ?? null,
            marca: item.propostaCliente.marca ?? null,
            modelo: item.propostaCliente.modelo ?? null,
            precoMinimo: item.propostaCliente.precoMinimo ?? null,
            // Sem este campo o banco PRESERVA as marcas já gravadas (migração 056).
            marcasComposicao: item.propostaCliente.marcasComposicao ?? [],
            // Serviços (migração 061): sem estes campos o banco preserva o que já está gravado.
            categoriaServico: item.propostaCliente.categoriaServico ?? null,
            observacoes: item.propostaCliente.observacoes ?? null,
          }
        : null,
    })),
  })
  if (error) throw new Error(error.message)

  await sincronizarComponentes(licitacaoId, itens)
}

/** Cesta básica/kit (migração 073): depois de salvar os itens, grava a lista de
 *  componentes de cada um. O banco gera o id de item novo, então o casamento é pelo
 *  número do item (único na licitação). Só chama o banco quando a lista (descrição,
 *  quantidade, unidade) difere da gravada — assim a marca e o modelo já informados
 *  pelo cliente não são mexidos à toa. */
async function sincronizarComponentes(licitacaoId: string, itens: ItemLicitacao[]) {
  const { itens: gravados } = await buscarGruposEItens(licitacaoId)
  const chave = (lista?: ComponenteItem[]) =>
    JSON.stringify((lista ?? []).map((c) => [c.descricao.trim(), c.quantidade, c.unidade?.trim() || null]))

  for (const item of itens) {
    const real = gravados.find((g) => g.numero === item.numero)
    if (!real) continue
    if (chave(paraComponentes(real.componentes)) === chave(item.componentes)) continue
    await licitacaoService.definirComponentesItem(real.id, item.componentes ?? [])
  }
}

async function buscarGruposEItens(licitacaoId: string): Promise<{ grupos: GrupoRow[]; itens: ItemRow[] }> {
  const [{ data: grupos, error: erroGrupos }, { data: itens, error: erroItens }] = await Promise.all([
    supabase.from('grupos_itens_licitacao').select('*').eq('licitacao_id', licitacaoId),
    supabase.from('itens_licitacao').select('*').eq('licitacao_id', licitacaoId).order('numero'),
  ])
  if (erroGrupos) throw new Error(erroGrupos.message)
  if (erroItens) throw new Error(erroItens.message)
  return { grupos: (grupos as GrupoRow[]) ?? [], itens: (itens as ItemRow[]) ?? [] }
}

async function buscarHistorico(licitacaoId: string): Promise<HistoricoRow[]> {
  const { data, error } = await supabase
    .from('historico_acoes')
    .select('id, data, usuario, descricao')
    .eq('entidade_tipo', 'licitacao')
    .eq('entidade_id', licitacaoId)
    .order('data', { ascending: false })
  if (error) throw new Error(error.message)
  return (data as HistoricoRow[]) ?? []
}

/** 22/12/2026: para o CLIENTE, a licitação que ele não respondeu até o "Retorno até" já vale como
 *  "Não participou", mesmo antes de a equipe abrir o sistema e o status ser gravado no banco.
 *  Só muda o objeto devolvido (nada é gravado) e só quando a decisão continua pendente. */
function comStatusSemRetorno(l: Licitacao): Licitacao {
  if (
    l.decisaoCliente === 'pendente' &&
    !!l.liberadaAoClienteEm &&
    l.status !== 'ganho' &&
    l.status !== 'perdido' &&
    l.status !== 'nao_participou' &&
    limiteRetornoCliente(l).getTime() < Date.now()
  ) {
    return { ...l, status: 'nao_participou' }
  }
  return l
}

async function registrarHistorico(licitacaoId: string, descricao: string, usuario: string) {
  const { error } = await supabase.from('historico_acoes').insert({
    entidade_tipo: 'licitacao',
    entidade_id: licitacaoId,
    descricao,
    usuario,
  })
  if (error) throw new Error(error.message)
}

/** Aplica a restrição de permissões (carteira do funcionário) via filtro
 *  OR no próprio Supabase, em vez de trazer tudo e filtrar no cliente.
 *  Genérico em vez de tipado contra o builder do supabase-js diretamente
 *  (que exige o Database completo gerado) — só exige que o objeto tenha
 *  um método .or() que devolve o mesmo tipo, que é o suficiente aqui. */
function aplicarRestricaoPermissao<T extends { or: (filters: string) => T }>(
  query: T,
  clienteIds?: string[],
  licitacaoIds?: string[]
): T {
  if (!clienteIds && !licitacaoIds) return query
  const condicoes: string[] = []
  if (clienteIds && clienteIds.length > 0) {
    condicoes.push(`cliente_id.in.(${clienteIds.join(',')})`)
  }
  if (licitacaoIds && licitacaoIds.length > 0) {
    condicoes.push(`id.in.(${licitacaoIds.join(',')})`)
  }
  if (condicoes.length === 0) return query
  return query.or(condicoes.join(','))
}

export const licitacaoService = {
  async listar(filtro: FiltroLicitacoes = {}): Promise<ResultadoPaginado<Licitacao>> {
    const { busca = '', status = '', page = 1, pageSize = 10, clienteIds, licitacaoIds, clienteId, aguardandoDecisao, ocultarNaoParticipou } = filtro
    const inicio = (page - 1) * pageSize
    const fim = inicio + pageSize - 1

    let query = supabase
      .from('licitacoes')
      .select('*', { count: 'exact' })
      .order('data_licitacao', { ascending: true })

    query = aplicarRestricaoPermissao(query, clienteIds, licitacaoIds)

    if (clienteId) query = query.eq('cliente_id', clienteId)
    if (status) query = query.eq('status', status)
    else if (ocultarNaoParticipou) query = query.neq('status', 'nao_participou')
    if (aguardandoDecisao) {
      query = query.eq('decisao_cliente', 'pendente').not('liberada_ao_cliente_em', 'is', null)
    }

    const termo = busca.trim()
    if (termo) {
      query = query.or(
        `numero_pregao.ilike.%${termo}%,orgao.ilike.%${termo}%,objeto.ilike.%${termo}%`
      )
    }

    const { data, error, count } = await query.range(inicio, fim)
    if (error) throw new Error(error.message)

    const linhas = data as LicitacaoRow[]

    // Contagem de itens por licitação — só a coluna licitacao_id (leve),
    // não os itens completos, para a listagem poder mostrar "Nº de itens"
    // sem pesar a consulta com os dados de referência/proposta de cada um.
    const idsLinhas = linhas.map((row) => row.id)
    const totalItensPorLicitacao: Record<string, number> = {}
    if (idsLinhas.length > 0) {
      const { data: itensContagem, error: erroContagem } = await supabase
        .from('itens_licitacao')
        .select('licitacao_id')
        .in('licitacao_id', idsLinhas)
      if (erroContagem) throw new Error(erroContagem.message)
      ;(itensContagem as Array<{ licitacao_id: string }> | null)?.forEach((row) => {
        totalItensPorLicitacao[row.licitacao_id] = (totalItensPorLicitacao[row.licitacao_id] ?? 0) + 1
      })
    }

    const itens = linhas.map((row) => ({
      ...paraLicitacao(row),
      totalItens: totalItensPorLicitacao[row.id] ?? 0,
    }))

    return { itens, total: count ?? 0, page, pageSize }
  },

  // Usado pelos Indicadores: todas as licitações COM grupos e itens, sem
  // paginação e sem histórico. Faz 3 consultas em lote (licitações, grupos e
  // itens) em vez de uma por licitação. O Supabase limita cada resposta a
  // 1000 linhas, então cada consulta é lida em páginas. As regras de acesso
  // (RLS) continuam valendo: cada perfil só recebe o que pode ver.
  async listarCompletas(restricao: { clienteIds?: string[]; licitacaoIds?: string[] } = {}): Promise<Licitacao[]> {
    const TAMANHO_PAGINA = 1000

    async function lerTudo<T>(
      montar: (de: number, ate: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>
    ): Promise<T[]> {
      const todas: T[] = []
      for (let de = 0; ; de += TAMANHO_PAGINA) {
        const { data, error } = await montar(de, de + TAMANHO_PAGINA - 1)
        if (error) throw new Error(error.message)
        const pagina = (data as T[] | null) ?? []
        todas.push(...pagina)
        if (pagina.length < TAMANHO_PAGINA) break
      }
      return todas
    }

    const [licitacoesRows, gruposRows, itensRows] = await Promise.all([
      lerTudo<LicitacaoRow>((de, ate) => {
        let query = supabase.from('licitacoes').select('*')
        query = aplicarRestricaoPermissao(query, restricao.clienteIds, restricao.licitacaoIds)
        return query.order('id').range(de, ate)
      }),
      lerTudo<GrupoRow>((de, ate) => supabase.from('grupos_itens_licitacao').select('*').order('id').range(de, ate)),
      lerTudo<ItemRow>((de, ate) => supabase.from('itens_licitacao').select('*').order('id').range(de, ate)),
    ])

    const gruposPorLicitacao = new Map<string, GrupoRow[]>()
    gruposRows.forEach((g) => {
      const id = (g as GrupoRow & { licitacao_id: string }).licitacao_id
      gruposPorLicitacao.set(id, [...(gruposPorLicitacao.get(id) ?? []), g])
    })
    const itensPorLicitacao = new Map<string, ItemRow[]>()
    itensRows.forEach((i) => {
      itensPorLicitacao.set(i.licitacao_id, [...(itensPorLicitacao.get(i.licitacao_id) ?? []), i])
    })

    return licitacoesRows.map((row) =>
      paraLicitacao(row, gruposPorLicitacao.get(row.id) ?? [], itensPorLicitacao.get(row.id) ?? [])
    )
  },

  // Usado pelo Portal do Cliente: todas as licitações de um cliente
  // específico, sem paginação, mais recentes primeiro.
  async listarPorCliente(clienteId: string): Promise<Licitacao[]> {
    const { data, error } = await supabase
      .from('licitacoes')
      .select('*')
      .eq('cliente_id', clienteId)
      .order('criado_em', { ascending: false })
    if (error) throw new Error(error.message)
    const linhas = (data as LicitacaoRow[]) ?? []
    return linhas.map((row) => comStatusSemRetorno(paraLicitacao(row)))
  },

  // Igual a listarPorCliente, mas já com os itens (e a proposta do cliente em
  // cada um) — usado na tabela "Minhas licitações" para mostrar o valor da
  // participação. Os itens vêm numa consulta só, para todas as licitações.
  async listarPorClienteComItens(clienteId: string): Promise<Licitacao[]> {
    const { data, error } = await supabase
      .from('licitacoes')
      .select('*')
      .eq('cliente_id', clienteId)
      .order('criado_em', { ascending: false })
    if (error) throw new Error(error.message)
    const rows = (data as LicitacaoRow[]) ?? []
    if (rows.length === 0) return []

    const ids = rows.map((row) => row.id)
    const tamanhoPagina = 1000
    const itensRows: ItemRow[] = []
    for (let de = 0; ; de += tamanhoPagina) {
      const { data: pagina, error: erroItens } = await supabase
        .from('itens_licitacao')
        .select('*')
        .in('licitacao_id', ids)
        .order('id')
        .range(de, de + tamanhoPagina - 1)
      if (erroItens) throw new Error(erroItens.message)
      const lote = (pagina as ItemRow[] | null) ?? []
      itensRows.push(...lote)
      if (lote.length < tamanhoPagina) break
    }
    const itensPorLicitacao = new Map<string, ItemRow[]>()
    itensRows.forEach((item) => {
      itensPorLicitacao.set(item.licitacao_id, [...(itensPorLicitacao.get(item.licitacao_id) ?? []), item])
    })
    return rows.map((row) => comStatusSemRetorno(paraLicitacao(row, [], itensPorLicitacao.get(row.id) ?? [])))
  },

  // Todas as licitações ainda em andamento (exclui 'ganho'/'perdido'/'nao_participou'), sem
  // paginação, ordenadas pela sessão mais próxima primeiro.
  async listarAtivas(restricao: { clienteIds?: string[]; licitacaoIds?: string[] } = {}): Promise<Licitacao[]> {
    let query = supabase.from('licitacoes').select('*').not('status', 'in', '(ganho,perdido,nao_participou)')
    query = aplicarRestricaoPermissao(query, restricao.clienteIds, restricao.licitacaoIds)
    const { data, error } = await query.order('data_licitacao', { ascending: true })
    if (error) throw new Error(error.message)
    return ((data as LicitacaoRow[]) ?? []).map((row) => paraLicitacao(row))
  },

  async buscarPorId(id: string): Promise<Licitacao | null> {
    const { data, error } = await supabase.from('licitacoes').select('*').eq('id', id).maybeSingle()
    if (error) throw new Error(error.message)
    if (!data) return null

    const row = data as LicitacaoRow
    const [{ grupos, itens }, historico] = await Promise.all([
      buscarGruposEItens(id),
      buscarHistorico(id),
    ])
    return paraLicitacao(row, grupos, itens, historico)
  },

  async criar(dados: LicitacaoFormData, usuario: string): Promise<Licitacao> {
    const { data, error } = await supabase
      .from('licitacoes')
      .insert(paraColunasLicitacao(dados))
      .select()
      .single()
    if (error) throw new Error(error.message)

    const row = data as LicitacaoRow
    await substituirGruposEItens(row.id, dados.grupos, dados.itens)
    await registrarHistorico(row.id, 'Licitação cadastrada no sistema', usuario)

    const [{ grupos, itens }, historico] = await Promise.all([
      buscarGruposEItens(row.id),
      buscarHistorico(row.id),
    ])
    return paraLicitacao(row, grupos, itens, historico)
  },

  // `motivoAlteracao`: obrigatório na tela quando a licitação já foi liberada ao
  // cliente (22/10, a pedido do Márcio); vai para o histórico junto da alteração.
  async atualizar(
    id: string,
    dados: Partial<LicitacaoFormData>,
    usuario: string,
    motivoAlteracao?: string
  ): Promise<Licitacao> {
    // Precisa do registro completo antes, já que dados pode ser parcial
    // (atualizarStatus/registrarDecisaoCliente chamam com poucos campos).
    const atual = await this.buscarPorId(id)
    if (!atual) throw new Error('Licitação não encontrada')

    const mesclado: LicitacaoFormData = { ...atual, ...dados }

    const { data, error } = await supabase
      .from('licitacoes')
      .update(paraColunasLicitacao(mesclado))
      .eq('id', id)
      .select()
      .single()
    if (error) throw new Error(error.message)

    // Só reescreve grupos/itens se eles vieram explicitamente no payload —
    // chamadas parciais (ex: atualizarStatus) não devem apagar os itens.
    if (dados.grupos !== undefined || dados.itens !== undefined) {
      await substituirGruposEItens(id, mesclado.grupos, mesclado.itens)
    }

    const motivo = motivoAlteracao?.trim()
    await registrarHistorico(
      id,
      motivo
        ? `Dados da licitação atualizados após a liberação ao cliente — motivo: ${motivo}`
        : 'Dados da licitação atualizados',
      usuario
    )

    const row = data as LicitacaoRow
    const [{ grupos, itens }, historico] = await Promise.all([
      buscarGruposEItens(id),
      buscarHistorico(id),
    ])
    return paraLicitacao(row, grupos, itens, historico)
  },

  async atualizarStatus(id: string, status: StatusLicitacao, usuario: string): Promise<Licitacao> {
    return this.atualizar(id, { status }, usuario)
  },

  // Chamado pelo Portal do Cliente (spec 2.3 / 6.2 — botões "Quero Participar" / "Não vou participar").
  // Passa por uma função no banco (registrar_decisao_cliente) em vez do
  // atualizar() genérico — assim só os campos de decisão/frete podem ser
  // alterados por essa via, e o histórico é gravado dentro da mesma
  // função (o Cliente não precisa de permissão direta em historico_acoes).
  async registrarDecisaoCliente(
    id: string,
    decisao: 'participar' | 'recusar',
    nomeCliente: string,
    opcoes: {
      motivoRecusa?: string
      motivoNaoParticipacao?: MotivoNaoParticipacao
      /** Todos os motivos marcados (o principal vai em motivoNaoParticipacao). */
      motivosNaoParticipacao?: MotivoNaoParticipacao[]
      cobrarFrete?: boolean
      percentualFrete?: number
    } = {}
  ): Promise<Licitacao> {
    const { error } = await supabase.rpc('registrar_decisao_cliente', {
      p_licitacao_id: id,
      p_decisao: decisao,
      p_usuario: nomeCliente,
      p_motivo_recusa: decisao === 'recusar' ? opcoes.motivoRecusa ?? null : null,
      p_motivo_nao_participacao: decisao === 'recusar' ? opcoes.motivoNaoParticipacao ?? null : null,
      p_cobrar_frete: opcoes.cobrarFrete ?? false,
      p_percentual_frete: opcoes.cobrarFrete ? opcoes.percentualFrete ?? null : null,
    })
    if (error) throw new Error(error.message)

    // Vários motivos (migração 064): grava a lista completa; com um só motivo
    // não precisa (o motivo principal já foi gravado acima).
    if (decisao === 'recusar' && (opcoes.motivosNaoParticipacao?.length ?? 0) > 1) {
      const { error: erroLista } = await supabase.rpc('registrar_motivos_nao_participacao', {
        p_licitacao_id: id,
        p_motivos: opcoes.motivosNaoParticipacao,
        p_usuario: nomeCliente,
      })
      if (erroLista) throw new Error(erroLista.message)
    }

    const atualizada = await this.buscarPorId(id)
    if (!atualizada) throw new Error('Licitação não encontrada após registrar decisão')
    return atualizada
  },

  // Libera a licitação para o cliente ver (22/10, migração 055). A data e hora
  // são gravadas pelo banco; só Administrador ou Analista da carteira conseguem.
  async liberarAoCliente(id: string, usuario: string): Promise<void> {
    const { error } = await supabase.rpc('liberar_licitacao_ao_cliente', {
      p_licitacao_id: id,
      p_usuario: usuario,
    })
    if (error) throw new Error(error.message)
  },

  // 22/12/2026, a pedido do Márcio: o cliente que não retorna até o "Retorno até" é entendido
  // como "não vai participar". Só o STATUS muda para "Não participou"; a decisão continua "sem
  // retorno" (os indicadores seguem separando "sem resposta" de "recusou"). A atualização é
  // condicionada à decisão ainda pendente e ao status ainda em andamento, para não atropelar
  // um cliente que acabou de responder. Devolve os ids encerrados. Erros (ex.: sem permissão)
  // são ignorados: a rotina tenta de novo na próxima abertura do sistema.
  async encerrarSemRetorno(candidatas: Licitacao[]): Promise<string[]> {
    const agora = Date.now()
    const vencidas = candidatas.filter(
      (l) =>
        !!l.liberadaAoClienteEm &&
        l.decisaoCliente === 'pendente' &&
        l.status !== 'ganho' &&
        l.status !== 'perdido' &&
        l.status !== 'nao_participou' &&
        limiteRetornoCliente(l).getTime() < agora
    )
    const encerradas: string[] = []
    for (const l of vencidas) {
      try {
        const { data, error } = await supabase
          .from('licitacoes')
          .update({ status: 'nao_participou' })
          .eq('id', l.id)
          .eq('decisao_cliente', 'pendente')
          .not('status', 'in', '(ganho,perdido,nao_participou)')
          .select('id')
        if (error || !data || data.length === 0) continue
        await registrarHistorico(
          l.id,
          'Encerrada automaticamente: o cliente não retornou até o prazo (status "Não participou")',
          'Sistema'
        )
        encerradas.push(l.id)
      } catch {
        // tenta de novo na próxima abertura
      }
    }
    return encerradas
  },

  // Reabrir a decisão do cliente (20/10, a pedido do Márcio): anula uma recusa
  // e devolve a licitação para "Aguardando decisão". Só o Administrador (a
  // função do banco confere — migração 053).
  async reabrirDecisaoCliente(id: string, usuario: string): Promise<void> {
    const { error } = await supabase.rpc('reabrir_decisao_cliente', {
      p_licitacao_id: id,
      p_usuario: usuario,
    })
    if (error) throw new Error(error.message)
  },

  // Liberar/travar manualmente o prazo do Cliente (29/09, a pedido do
  // Márcio) — depois que o prazo automático de 4 dias úteis vence, só o
  // Admin pode reabrir a edição pro Cliente. Atualizado no mesmo dia: em vez
  // de um limite fixo, o próprio Admin escolhe até que data/hora a
  // liberação vale (`liberadoAte`, obrigatório quando `liberar` é true —
  // a RPC também valida isso no banco, ver migração 023). Passa por RPC
  // restrita a is_admin_ativo() — Funcionário não consegue chamar isso
  // mesmo tentando direto pela API.
  async liberarPrazoPropostaCliente(
    id: string,
    liberar: boolean,
    usuario: string,
    liberadoAte?: string
  ): Promise<Licitacao> {
    const { error } = await supabase.rpc('liberar_prazo_proposta_cliente', {
      p_licitacao_id: id,
      p_liberar: liberar,
      p_usuario: usuario,
      p_liberado_ate: liberar ? liberadoAte : null,
    })
    if (error) throw new Error(error.message)

    const atualizada = await this.buscarPorId(id)
    if (!atualizada) throw new Error('Licitação não encontrada após liberar/travar prazo')
    return atualizada
  },

  // Chamado pelo Portal do Cliente ao clicar "Quero Participar" — salva a
  // proposta preenchida por item (quantidade ofertada, valor inicial,
  // valor mínimo, marca, modelo). Passa por uma função no banco
  // (atualizar_proposta_item_cliente) em vez de UPDATE direto — assim só
  // os campos proposta_* podem ser alterados por essa via, nunca os
  // campos de referência (RLS sozinho não restringe colunas, só linhas).
  async registrarPropostaCliente(
    _licitacaoId: string,
    itens: Array<{
      id: string
      propostaCliente: PropostaClienteItem
      /** Cesta básica/kit: marca e modelo de cada componente (migração 073). */
      componentes?: ComponenteItem[]
    }>
  ): Promise<void> {
    await Promise.all(
      itens.map(({ id, propostaCliente }) =>
        supabase.rpc('atualizar_proposta_item_cliente', {
          p_item_id: id,
          p_codigo_interno: propostaCliente.codigoInterno || null,
          p_descricao_produto: propostaCliente.descricaoProduto || null,
          p_marca: propostaCliente.marca || null,
          p_modelo: propostaCliente.modelo || null,
          p_preco_minimo: propostaCliente.precoMinimo ?? null,
          // Sempre enviado: a função do banco limpa as marcas se o parâmetro não vier (056).
          p_marcas_composicao: propostaCliente.marcasComposicao ?? [],
          // Serviços (migração 061): a função do banco limpa os dois se não vierem.
          p_categoria_servico: propostaCliente.categoriaServico || null,
          p_observacoes: propostaCliente.observacoes || null,
        })
      )
    ).then((resultados) => {
      const erro = resultados.find((r) => r.error)?.error
      if (erro) throw new Error(erro.message)
    })

    // Cesta básica/kit (migração 073): só depois da proposta do item gravada.
    await Promise.all(
      itens
        .filter((i) => i.componentes && i.componentes.length > 0)
        .map((i) =>
          this.registrarComposicaoProposta(
            i.id,
            (i.componentes ?? []).map((c) => ({ marca: c.marca, modelo: c.modelo }))
          )
        )
    )
  },

  // Cesta básica/kit (migração 073) — Admin/Analista: define a lista de componentes
  // do item (descrição, quantidade por kit e unidade). Lista vazia remove os
  // componentes. A marca e o modelo já informados são preservados pelo banco
  // quando o componente da mesma posição mantém a descrição.
  async definirComponentesItem(itemId: string, componentes: ComponenteItem[]): Promise<void> {
    const { error } = await supabase.rpc('definir_componentes_item', {
      p_item_id: itemId,
      p_componentes: componentes.map((c) => ({
        descricao: c.descricao,
        quantidade: c.quantidade,
        unidade: c.unidade ?? null,
      })),
    })
    if (error) throw new Error(error.message)
  },

  // Cesta básica/kit (migração 073) — Cliente (e Admin/Analista): grava a marca e o
  // modelo de cada componente, na mesma ordem e quantidade de componentes do item.
  async registrarComposicaoProposta(
    itemId: string,
    marcasModelos: Array<{ marca?: string; modelo?: string }>
  ): Promise<void> {
    const { error } = await supabase.rpc('atualizar_composicao_proposta_item_cliente', {
      p_item_id: itemId,
      p_marcas_modelos: marcasModelos.map((m) => ({ marca: m.marca ?? '', modelo: m.modelo ?? '' })),
    })
    if (error) throw new Error(error.message)
  },

  // Chamado pelo Admin/Analista na Proposta Comercial: libera ("liberado"),
  // barra ("barrado") ou desfaz (null → volta a "pendente") a participação
  // em ITEM INDIVIDUAL cujo preço ficou acima da referência (migração 032).
  // Passa por uma função no banco (decidir_participacao_acima_referencia),
  // que só aceita Admin ativo ou Analista com carteira sobre a licitação.
  // Grupos acima da referência não passam por aqui — são bloqueados
  // automaticamente na tela, sem decisão.
  async decidirParticipacaoAcimaReferencia(
    itemIds: string[],
    decisao: DecisaoAcimaReferencia | null,
    usuario: string
  ): Promise<void> {
    const { error } = await supabase.rpc('decidir_participacao_acima_referencia', {
      p_item_ids: itemIds,
      p_decisao: decisao,
      p_usuario: usuario,
    })
    if (error) throw new Error(error.message)
  },

  // Chamado pelo Portal do Cliente — botão "Desistir da licitação" na tela
  // de Proposta Comercial. Apaga tudo que o Cliente preencheu (proposta por
  // item) e volta a decisão para "pendente", como se ele nunca tivesse
  // clicado em "Quero Participar". Ação irreversível — a confirmação
  // ("Tem certeza?") acontece na tela, antes de chamar isto aqui.
  async desistirLicitacao(id: string, nomeCliente: string): Promise<void> {
    const { error } = await supabase.rpc('desistir_licitacao_cliente', {
      p_licitacao_id: id,
      p_usuario: nomeCliente,
    })
    if (error) throw new Error(error.message)
  },

  // Chamado pela página de Proposta Comercial (Admin) quando o Admin edita
  // os campos de referência (Descrição, Unidade, Quantidade, Valor Unit.
  // Referência) diretamente ali, sem passar pela aba "Itens" do formulário
  // completo. Assim como registrarPropostaCliente(), atualiza só os campos
  // de referência de cada linha já existente — não mexe em proposta_* nem
  // em grupos/itens (não apaga e reinsere), preservando o id do item.
  async atualizarItensReferencia(
    licitacaoId: string,
    itens: Array<Pick<ItemLicitacao, 'id' | 'descricao' | 'unidadeMedida' | 'quantidade' | 'precoReferencia'>>
  ): Promise<void> {
    await Promise.all(
      itens.map(({ id, descricao, unidadeMedida, quantidade, precoReferencia }) =>
        supabase
          .from('itens_licitacao')
          .update({
            descricao,
            unidade_medida: unidadeMedida,
            quantidade,
            preco_referencia: precoReferencia,
          })
          .eq('id', id)
          .eq('licitacao_id', licitacaoId)
      )
    ).then((resultados) => {
      const erro = resultados.find((r) => r.error)?.error
      if (erro) throw new Error(erro.message)
    })
  },

  async excluir(id: string): Promise<void> {
    const { error } = await supabase.from('licitacoes').delete().eq('id', id)
    if (error) throw new Error(error.message)
  },
}
