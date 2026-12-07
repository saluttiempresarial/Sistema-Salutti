// src/components/Licitacoes/PropostaComercialCards.tsx
//
// Novo layout em cartões (Grupo → Itens) que substitui a planilha
// (PropostaComercialTable.tsx) tanto na tela do Cliente quanto na do
// Admin — aprovado a partir do protótipo visual feito no Artifact.
//
// ETAPA 2 (acrescenta à Etapa 1):
//   - Formulário de preenchimento por item (Valor unitário / Marca/Fabricante
//     / Modelo/Versão) — os 3 campos definidos com o Márcio, substituindo os
//     5 campos antigos da planilha (Código interno e Descrição ofertada
//     saem do fluxo, mas continuam existindo no banco se já tiverem sido
//     preenchidos antes — só não são mais editados aqui).
//   - Edição dos dados de referência pelo Admin (Unid. / Quant. / Valor
//     unit. ref.), num mini-painel dentro do próprio cartão do item.
//   - Campo de Frete (%) editável no cabeçalho, aplicado à proposta inteira
//     (mesma regra de sempre — não é por item).
//   - Botão "Salvar", chamando onSalvar com o mesmo contrato
//     (SalvarPropostaComercialPayload) que a tabela antiga já usava — troca
//     de componente sem precisar mudar o service nem o backend.
//
// ETAPA 3 (acrescenta à Etapa 2):
//   - Cartão "TOTAL GERAL" ao final da lista de grupos — mesma regra da
//     tabela antiga: soma referência x proposta de TODOS os itens
//     participáveis (exclui os bloqueados por ME/EPP quando o Cliente é
//     "demais"), calcula o % de diferença e classifica com a mesma escala
//     (🚀 Forte / ⚖️ Positiva / ❌ Não participar).
//
// Ainda falta (Etapa 4): revisão final das regras de negócio (prazo de
// edição, aviso de licitação inteira ME/EPP) — essas já são resolvidas pela
// PÁGINA que usa este componente, não pelo componente em si, então a
// checagem da Etapa 4 é mais uma conferência do que código novo. Depois
// disso, Etapa 5: trocar de verdade nas telas.

import { useEffect, useMemo, useState } from 'react'
import {
  Licitacao,
  ItemLicitacao,
  ComponenteItem,
  GrupoItens,
  PropostaClienteItem,
  DecisaoAcimaReferencia,
  CATEGORIAS_SERVICO,
  tipoDoObjeto,
} from '@/types/licitacao'
import { PorteEmpresa } from '@/types/cliente'
import {
  calcularAnaliseItem,
  classificarStatusProposta,
  totalReferenciaItem,
  totalReferenciaGrupo,
} from '@/utils/licitacaoCalculos'
import { formatarMoeda, formatarNumero } from '@/utils/prazoUtils'
import {
  ROTULO_FALTA_IDENTIFICACAO,
  faltaIdentificacaoDoItem,
  pendenciaIdentificacaoDaLicitacao,
} from '@/utils/propostaPendencias'

// Mesmo contrato que PropostaComercialTable.tsx já usa — mantido aqui com o
// mesmo nome e formato para a troca de componente (Etapa 5) não exigir
// mudar nada nas páginas que chamam onSalvar nem no licitacaoService.
export interface SalvarPropostaComercialPayload {
  itensReferencia?: Array<Pick<ItemLicitacao, 'id' | 'descricao' | 'unidadeMedida' | 'quantidade' | 'precoReferencia'>>
  propostaPorItem: Array<{
    id: string
    propostaCliente: PropostaClienteItem
    /** Cesta básica/kit: marca e modelo de cada componente (migração 073). */
    componentes?: ComponenteItem[]
  }>
  incluirFrete: boolean
  percentualFrete?: number
}

interface PropostaComercialCardsProps {
  licitacao: Licitacao
  /** Admin: pode editar os dados de referência (Unid./Quant./Valor ref.). */
  podeEditarItens: boolean
  /** Admin ou Cliente dentro do prazo: pode preencher/editar a proposta
   *  (Valor unitário/Marca/Modelo) e o frete. Funcionário (só leitura) e
   *  Cliente fora do prazo: false — mostra tudo em modo leitura. */
  podeEditarPropostaComercial: boolean
  salvando?: boolean
  onSalvar: (payload: SalvarPropostaComercialPayload) => Promise<void>
  textoBotaoSalvar?: string
  /** Porte do Cliente logado — só passado na tela do Cliente. Quando
   *  'demais', bloqueia visualmente os itens exclusivos ME/EPP. */
  porteCliente?: PorteEmpresa
  /** true na tela do Admin — itens "❌ Não participar" ficam ocultos por
   *  padrão, com um botão para revelar a lista inteira. */
  ocultarNaoParticiparPorPadrao?: boolean
  /** Só passado nas telas do Admin/Analista. Quando presente, ITENS
   *  INDIVIDUAIS (sem grupo) com preço acima da referência mostram os
   *  botões "Liberar para disputa" / "Não participar" (decisão gravada
   *  por esta função, que também recarrega a licitação). Grupos acima da
   *  referência não têm decisão — são bloqueados automaticamente (regra
   *  de 06/10, Márcio). Ausente = nenhuma decisão aparece na tela. */
  onDecidirAcimaReferencia?: (itemIds: string[], decisao: DecisaoAcimaReferencia | null) => Promise<void>
}

interface BlocoGrupo {
  grupo: GrupoItens | null
  itens: ItemLicitacao[]
}

interface FormProposta {
  marca: string
  modelo: string
  precoMinimo: string // string p/ aceitar vírgula decimal enquanto digita
  marcasComposicao: string[] // marcas de cestas/kits (opcional)
  categoriaServico: string // só em Serviços (migração 061)
  observacoes: string // só em Serviços (opcional)
  codigoInterno: string // só em Serviços: Cód. Serviço (opcional)
  descricaoProduto: string // só em Serviços: Descrição do Serviço (opcional)
}

interface FormReferencia {
  unidadeMedida: string
  quantidade: string
  precoReferencia: string
}

// `casas` limita quantas casas decimais o valor guarda (o corte só acontece
// na conversão de volta pra número — nunca no texto que a pessoa está
// digitando). Preço (referência/proposta) usa 6 casas; frete usa 2.
// Insere o ponto de milhar na parte inteira de um texto já no padrão BR
// (vírgula decimal) — "305978,18" -> "305.978,18". A pedido do Márcio
// (01/10): todo valor numérico exibido no sistema tem que vir com ponto
// separando milhar, vírgula separando decimal (ex.: 4.578.122,15) — não só
// em texto de leitura, mas também no que aparece dentro dos campos de
// digitação assim que o valor é carregado/salvo (ver onBlur dos campos
// que usam numeroParaCampo, mais abaixo).
function aplicarSeparadorMilhar(texto: string): string {
  const negativo = texto.startsWith('-')
  const semSinal = negativo ? texto.slice(1) : texto
  const [parteInteira, parteDecimal] = semSinal.split(',')
  const parteInteiraComPontos = parteInteira.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  const resultado = parteDecimal !== undefined ? `${parteInteiraComPontos},${parteDecimal}` : parteInteiraComPontos
  return negativo ? `-${resultado}` : resultado
}

function numeroParaCampo(valor: number | null | undefined, casas = 6): string {
  if (valor == null) return ''
  // O corte de "zeros sobrando" só pode acontecer quando existe separador
  // decimal (casas > 0) — ex.: "100,4000" -> "100,4". Sem essa checagem, um
  // valor inteiro terminado em zero (ex.: 100, 1000) teria o próprio número
  // cortado por engano (100 -> 1) — mesmo bug encontrado e corrigido em
  // numeroParaCampoDecimal de LicitacaoFormModal.tsx (01/10).
  let textoBruto = valor.toFixed(casas)
  if (casas > 0) {
    textoBruto = textoBruto.replace(/0+$/, '').replace(/\.$/, '')
  }
  const texto = textoBruto === '' || textoBruto === '-' ? '0' : textoBruto.replace('.', ',')
  return aplicarSeparadorMilhar(texto)
}

// Aceita tanto vírgula decimal com ponto de milhar ("1.234,5678") quanto
// ponto decimal solto ("1234.5678") — sem isso, um valor como "1.234,56"
// vira "1.23456" ao trocar só a vírgula por ponto (o ponto de milhar não é
// removido antes), corrompendo o número silenciosamente.
function campoParaNumero(valor: string, casas = 6): number | undefined {
  const limpo = valor.trim()
  if (!limpo) return undefined
  // Só pontos no formato de milhar (ex.: "1.000", "12.345.678") = separador de milhar BR.
  // Ponto + 1-2 ou 4+ casas (ex.: "1234.5678") continua sendo decimal.
  const semSeparadorMilhar = limpo.includes(',')
    ? limpo.replace(/\./g, '').replace(',', '.')
    : /^[1-9]\d{0,2}(\.\d{3})+$/.test(limpo)
      ? limpo.replace(/\./g, '')
      : limpo
  const numero = parseFloat(semSeparadorMilhar)
  if (isNaN(numero)) return undefined
  const fator = Math.pow(10, casas)
  return Math.round(numero * fator) / fator
}

function montarFormPropostaInicial(itens: ItemLicitacao[]): Record<string, FormProposta> {
  const mapa: Record<string, FormProposta> = {}
  itens.forEach((item) => {
    mapa[item.id] = {
      marca: item.propostaCliente?.marca ?? '',
      modelo: item.propostaCliente?.modelo ?? '',
      precoMinimo: numeroParaCampo(item.propostaCliente?.precoMinimo),
      marcasComposicao: item.propostaCliente?.marcasComposicao ?? [],
      categoriaServico: item.propostaCliente?.categoriaServico ?? '',
      observacoes: item.propostaCliente?.observacoes ?? '',
      codigoInterno: item.propostaCliente?.codigoInterno ?? '',
      descricaoProduto: item.propostaCliente?.descricaoProduto ?? '',
    }
  })
  return mapa
}

type MarcaModeloForm = { marca: string; modelo: string }

/** Cesta básica/kit (migração 073): marca e modelo digitados por componente, por item. */
function montarComponentesInicial(itens: ItemLicitacao[]): Record<string, MarcaModeloForm[]> {
  const mapa: Record<string, MarcaModeloForm[]> = {}
  itens.forEach((item) => {
    if (item.componentes && item.componentes.length > 0) {
      mapa[item.id] = item.componentes.map((c) => ({ marca: c.marca ?? '', modelo: c.modelo ?? '' }))
    }
  })
  return mapa
}

function montarFormReferenciaInicial(itens: ItemLicitacao[]): Record<string, FormReferencia> {
  const mapa: Record<string, FormReferencia> = {}
  itens.forEach((item) => {
    mapa[item.id] = {
      unidadeMedida: item.unidadeMedida,
      // numeroParaCampo (não String() puro) — já carrega com ponto de
      // milhar quando a quantidade for grande (ex.: 10.000), no padrão BR.
      quantidade: numeroParaCampo(item.quantidade, 0),
      // 10 casas — mesmo limite usado no cadastro da licitação
      // (LicitacaoFormModal): valor de referência pode vir do edital com
      // mais de 6 casas decimais (ex.: 4,57550140), e o padrão de 6 casas
      // do numeroParaCampo estava truncando esse valor ao abrir o campo
      // aqui para edição pelo Admin.
      precoReferencia: numeroParaCampo(item.precoReferencia, 10),
    }
  })
  return mapa
}

// O campo "Número do pregão" costuma já vir digitado com o prefixo "Nº"
// (ex.: "Nº 95/2026 - 13/2026", copiado direto do edital) — remove esse
// prefixo antes de exibir no cabeçalho, que já adiciona o seu próprio "Nº ",
// para não duplicar ("Nº Nº 95/2026..."). Cobre variações comuns de como a
// pessoa pode ter digitado (Nº, N°, N.º, No, com ou sem espaço).
function removerPrefixoNumero(numeroPregao: string): string {
  return numeroPregao.replace(/^\s*n[ºo°.]*\s*/i, '').trim()
}

// Agrupa os itens por grupo/lote. Licitações com estrutura "Item" (sem
// grupo) caem todas num único bloco "Itens", pra não forçar navegação em 2
// níveis quando não existe divisão em grupos.
function agruparItens(licitacao: Licitacao): BlocoGrupo[] {
  if (licitacao.grupos.length === 0) {
    return [{ grupo: null, itens: licitacao.itens }]
  }
  const blocosDosGrupos: BlocoGrupo[] = licitacao.grupos.map((grupo) => ({
    grupo,
    itens: licitacao.itens.filter((item) => item.grupoId === grupo.id),
  }))
  // Itens soltos (sem grupo) numa licitação que também tem grupos ficam num
  // bloco próprio "Itens individuais". Sem isso eles sumiam da tela, embora
  // continuassem contando nos totais.
  const idsDosGrupos = new Set(licitacao.grupos.map((grupo) => grupo.id))
  const itensSoltos = licitacao.itens.filter((item) => !item.grupoId || !idsDosGrupos.has(item.grupoId))
  return itensSoltos.length > 0 ? [...blocosDosGrupos, { grupo: null, itens: itensSoltos }] : blocosDosGrupos
}

export function PropostaComercialCards({
  licitacao,
  podeEditarItens,
  podeEditarPropostaComercial,
  salvando,
  onSalvar,
  textoBotaoSalvar,
  porteCliente,
  ocultarNaoParticiparPorPadrao,
  onDecidirAcimaReferencia,
}: PropostaComercialCardsProps) {
  const blocos = useMemo(() => agruparItens(licitacao), [licitacao])
  // Licitação de Serviços (29/10): o item não tem marca nem modelo; a proposta
  // pede a categoria do serviço (obrigatória), código, descrição e observações.
  const ehServico = tipoDoObjeto(licitacao.objeto) === 'servicos'
  const [grupoAberto, setGrupoAberto] = useState<string | null>(
    blocos[0] ? (blocos[0].grupo?.id ?? '__sem_grupo__') : null
  )
  const [itemAberto, setItemAberto] = useState<string | null>(null)
  const [ocultarNaoParticipar, setOcultarNaoParticipar] = useState(!!ocultarNaoParticiparPorPadrao)

  const [formPorItem, setFormPorItem] = useState<Record<string, FormProposta>>(() =>
    montarFormPropostaInicial(licitacao.itens)
  )
  const [marcasComponentes, setMarcasComponentes] = useState<Record<string, MarcaModeloForm[]>>(() =>
    montarComponentesInicial(licitacao.itens)
  )
  const [formReferenciaPorItem, setFormReferenciaPorItem] = useState<Record<string, FormReferencia>>(() =>
    montarFormReferenciaInicial(licitacao.itens)
  )
  const [taxaFrete, setTaxaFrete] = useState<string>(numeroParaCampo(licitacao.percentualFrete, 2))
  const [erro, setErro] = useState<string | null>(null)
  // Decisão de liberar/barrar item acima da referência (só Admin/Analista).
  const visaoEquipe = !!onDecidirAcimaReferencia
  const [decidindoItemId, setDecidindoItemId] = useState<string | null>(null)
  const [erroDecisao, setErroDecisao] = useState<string | null>(null)

  // Depois de salvar, a página recarrega a licitação (atualizadoEm muda) —
  // resincroniza os formulários locais com o que voltou do banco, pra não
  // ficar com rascunho "fantasma" divergindo do que foi realmente salvo.
  useEffect(() => {
    setFormPorItem(montarFormPropostaInicial(licitacao.itens))
    setMarcasComponentes(montarComponentesInicial(licitacao.itens))
    setFormReferenciaPorItem(montarFormReferenciaInicial(licitacao.itens))
    setTaxaFrete(numeroParaCampo(licitacao.percentualFrete, 2))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [licitacao.atualizadoEm])

  // Frete não pode ser negativo (regra do Márcio, 28/09) — o campo já
  // bloqueia digitar "-" no onChange abaixo, e este Math.max(0, ...) é
  // uma segunda trava, caso o valor negativo chegue aqui por outro
  // caminho (ex.: colar texto).
  const taxaFreteNumero = Math.max(0, campoParaNumero(taxaFrete, 2) ?? 0)
  const taxaFretePreenchida = campoParaNumero(taxaFrete, 2) != null

  // Aplica o rascunho local (proposta +, se o Admin puder editar, a
  // referência) por cima do item persistido — é o que alimenta os cálculos
  // de análise em tempo real, antes de salvar.
  function itemAoVivo(item: ItemLicitacao): ItemLicitacao {
    const formProposta = formPorItem[item.id]
    const formReferencia = podeEditarItens ? formReferenciaPorItem[item.id] : undefined
    return {
      ...item,
      unidadeMedida: formReferencia?.unidadeMedida ?? item.unidadeMedida,
      // campoParaNumero (não Number() puro) — o texto pode vir com ponto de
      // milhar (ex.: "1.000"), que Number() interpretaria errado como 1.
      quantidade: formReferencia ? campoParaNumero(formReferencia.quantidade, 0) ?? item.quantidade : item.quantidade,
      precoReferencia: formReferencia ? campoParaNumero(formReferencia.precoReferencia, 10) ?? item.precoReferencia : item.precoReferencia,
      // Cesta básica/kit: o que está digitado por cima do gravado (marca e modelo por componente).
      componentes: item.componentes?.map((c, i) => ({
        ...c,
        marca: marcasComponentes[item.id]?.[i]?.marca ?? c.marca,
        modelo: marcasComponentes[item.id]?.[i]?.modelo ?? c.modelo,
      })),
      propostaCliente: {
        ...item.propostaCliente,
        marca: formProposta?.marca ?? item.propostaCliente?.marca ?? '',
        modelo: formProposta?.modelo ?? item.propostaCliente?.modelo ?? '',
        precoMinimo: formProposta ? campoParaNumero(formProposta.precoMinimo) : item.propostaCliente?.precoMinimo,
        marcasComposicao: formProposta?.marcasComposicao ?? item.propostaCliente?.marcasComposicao,
        categoriaServico: formProposta ? formProposta.categoriaServico : item.propostaCliente?.categoriaServico,
        observacoes: formProposta ? formProposta.observacoes : item.propostaCliente?.observacoes,
        // Em Serviços, código e descrição são digitados aqui; em Produto continuam só preservados.
        codigoInterno: ehServico && formProposta ? formProposta.codigoInterno : item.propostaCliente?.codigoInterno,
        descricaoProduto: ehServico && formProposta ? formProposta.descricaoProduto : item.propostaCliente?.descricaoProduto,
      },
    }
  }

  const itensAoVivo = useMemo(() => licitacao.itens.map(itemAoVivo), [licitacao.itens, formPorItem, marcasComponentes, formReferenciaPorItem, podeEditarItens, ehServico])

  const totalItens = itensAoVivo.length
  const preenchidos = itensAoVivo.filter((item) => item.propostaCliente?.precoMinimo != null).length

  // Item individual (sem grupo) com preço acima da referência: só entra na
  // disputa se o Admin/Analista liberar. Esta lista conta os que ainda
  // estão sem decisão, para o aviso no topo.
  function itemIndividualAcimaDaReferencia(item: ItemLicitacao): boolean {
    if (item.grupoId || item.propostaCliente?.precoMinimo == null) return false
    if (item.exclusivoMeEpp && porteCliente === 'demais') return false
    const analise = calcularAnaliseItem(item, taxaFreteNumero, taxaFretePreenchida)
    return classificarStatusProposta(analise.percentualDiferenca).chave === 'nao_participar'
  }
  // Item individual que o Admin/Analista marcou "Não participar": sai de
  // todas as somas (referência e proposta). Continua visível na lista.
  function itemForaDaConta(item: ItemLicitacao): boolean {
    return !item.grupoId && item.decisaoAcimaReferencia === 'barrado'
  }

  // "✕ Remover item": apaga o que foi lançado no item (preço, marca, modelo e
  // marcas da composição) e desfaz a decisão. Vale depois de "Salvar proposta".
  async function removerItemDaProposta(item: ItemLicitacao) {
    const confirmou = window.confirm(
      `Remover o item ${item.numero} da proposta? O preço, a marca e o modelo lançados serão apagados. Depois clique em "Salvar proposta" para confirmar.`
    )
    if (!confirmou) return
    setFormPorItem((atual) => ({
      ...atual,
      [item.id]: {
        ...(atual[item.id] ?? {
          categoriaServico: '',
          observacoes: '',
          codigoInterno: '',
          descricaoProduto: '',
        }),
        precoMinimo: '',
        marca: '',
        modelo: '',
        marcasComposicao: [],
      },
    }))
    setMarcasComponentes((atual) =>
      atual[item.id] ? { ...atual, [item.id]: atual[item.id].map(() => ({ marca: '', modelo: '' })) } : atual
    )
    if (item.decisaoAcimaReferencia) await decidirItem(item.id, null)
  }

  const quantidadePendentesDecisao = visaoEquipe
    ? itensAoVivo.filter((item) => itemIndividualAcimaDaReferencia(item) && !item.decisaoAcimaReferencia).length
    : 0

  // Marca/Fabricante e Modelo/Versão são obrigatórios (15/10, Márcio). Itens com
  // valor preenchido e sem marca e/ou modelo geram o alerta "Falta marca/modelo"
  // (utils/propostaPendencias.ts). Considera o que está digitado na tela, mesmo
  // antes de salvar, e ignora itens exclusivos ME/EPP bloqueados para o Cliente.
  const pendenciaIdentificacao = pendenciaIdentificacaoDaLicitacao({
    ...licitacao,
    itens: itensAoVivo.filter((item) => !(item.exclusivoMeEpp && porteCliente === 'demais')),
  })

  async function decidirItem(itemId: string, decisao: DecisaoAcimaReferencia | null) {
    if (!onDecidirAcimaReferencia) return
    setDecidindoItemId(itemId)
    setErroDecisao(null)
    try {
      await onDecidirAcimaReferencia([itemId], decisao)
    } catch (e) {
      setErroDecisao(e instanceof Error ? e.message : 'Não foi possível registrar a decisão.')
    } finally {
      setDecidindoItemId(null)
    }
  }

  // ANÁLISE DA PARTICIPAÇÃO (antigo "Total geral da licitação") — a pedido
  // do Márcio (25/09): Valor de referência E Valor da proposta começam os
  // dois ZERADOS, e só passam a contar o grupo quando ele está 100%
  // preenchido só para poder ENVIAR a proposta (isso continua em
  // gruposComPreenchimentoParcial, sem mudança nenhuma). O VALOR mostrado
  // aqui é outra coisa: soma item a item, em tempo real, assim que o
  // cliente preenche cada item de um grupo em que decidiu participar —
  // não espera o grupo fechar 100% (regra do Márcio, 28/09). O valor só
  // some (volta a R$ 0) se o cliente apagar TODOS os itens do grupo, ou
  // seja, desistir de participar dele — apagar 1 item de 18 não zera
  // o total, só tira aquele item da conta.
  const resumoGeral = useMemo(() => {
    const idGrupoDoItem = (item: ItemLicitacao) => item.grupoId ?? '__sem_grupo__'

    const participaveisTodos = itensAoVivo.filter((item) => !(item.exclusivoMeEpp && porteCliente === 'demais'))
    const bloqueadosMeEpp = itensAoVivo.length - participaveisTodos.length

    const itensPorGrupo = new Map<string, ItemLicitacao[]>()
    participaveisTodos.forEach((item) => {
      const id = idGrupoDoItem(item)
      itensPorGrupo.set(id, [...(itensPorGrupo.get(id) ?? []), item])
    })
    // "Grupo iniciado" = tem pelo menos 1 item preenchido (o cliente
    // decidiu participar dele). Não precisa estar 100% completo para
    // entrar na conta do valor — só precisa ter começado.
    const gruposIniciados = new Set(
      Array.from(itensPorGrupo.entries())
        .filter(([, itensDoGrupo]) => itensDoGrupo.some((item) => item.propostaCliente?.precoMinimo != null))
        .map(([id]) => id)
    )
    const gruposAindaNaoEscolhidos = itensPorGrupo.size - gruposIniciados.size

    // Referência: soma o valor CHEIO do grupo inteiro (todos os itens,
    // preenchidos ou não) assim que o grupo é iniciado — mesma regra já
    // usada no card de cada grupo (valorRefGrupo, abaixo). Proposta: soma
    // só os itens que já têm preço, porque os demais ainda não têm valor
    // ofertado (28/09, a pedido do Márcio — antes a referência só contava
    // os itens já preenchidos, e isso ficava divergente do valor mostrado
    // no card do próprio grupo).
    // Exceção (04/11, a pedido do Márcio): item INDIVIDUAL (sem grupo) é disputado
    // sozinho, então só entra na conta quando já tem preço — igual ao bloco
    // "Itens individuais". Só o grupo continua com a referência cheia.
    const itensDosGruposIniciados = participaveisTodos.filter((item) => {
      if (!gruposIniciados.has(idGrupoDoItem(item))) return false
      if (itemForaDaConta(item)) return false
      return item.grupoId ? true : item.propostaCliente?.precoMinimo != null
    })
    const itensPreenchidosNosGruposIniciados = itensDosGruposIniciados.filter(
      (item) => item.propostaCliente?.precoMinimo != null
    )

    let valorTotalReferencia = 0
    let valorTotalProposta = 0
    itensDosGruposIniciados.forEach((item) => {
      valorTotalReferencia += totalReferenciaItem(item)
      const analise = calcularAnaliseItem(item, taxaFreteNumero, taxaFretePreenchida)
      if (analise.valorTotal != null) valorTotalProposta += analise.valorTotal
    })
    const percentualTotal = valorTotalReferencia > 0 ? (valorTotalProposta - valorTotalReferencia) / valorTotalReferencia : null
    const statusGeral = classificarStatusProposta(percentualTotal)
    return {
      valorTotalReferencia,
      valorTotalProposta,
      percentualTotal,
      statusGeral,
      itensPreenchidos: itensPreenchidosNosGruposIniciados.length,
      totalParticipaveis: itensDosGruposIniciados.length,
      bloqueadosMeEpp,
      gruposAindaNaoEscolhidos,
    }
  }, [itensAoVivo, porteCliente, taxaFreteNumero, taxaFretePreenchida])

  function atualizarMarcasComposicao(itemId: string, marcas: string[]) {
    setFormPorItem((atual) => ({
      ...atual,
      [itemId]: { ...atual[itemId], marcasComposicao: marcas },
    }))
  }

  function atualizarCampoProposta(itemId: string, campo: Exclude<keyof FormProposta, 'marcasComposicao'>, valor: string) {
    setFormPorItem((atual) => ({
      ...atual,
      [itemId]: { ...atual[itemId], [campo]: valor },
    }))
  }

  // Regra do Márcio (25/09): o cliente não pode enviar proposta de só
  // parte de um grupo — ou preenche TODOS os itens participáveis do grupo
  // (excluindo os bloqueados por ME/EPP, que ele nem consegue preencher),
  // ou deixa o grupo inteiro sem preço (não participa dele). Um grupo pela
  // metade não tem como ser corretamente comparado contra a referência —
  // por isso o cálculo de competitividade do grupo (acima) também só roda
  // quando ele está 100% preenchido.
  function gruposComPreenchimentoParcial(): string[] {
    const nomes: string[] = []
    blocos.forEach(({ grupo, itens }) => {
      // Itens individuais (sem grupo) são disputados cada um por si: o cliente pode
      // preencher só alguns deles. A regra do "tudo ou nada" vale apenas para
      // grupos e lotes (correção de 04/11).
      if (!grupo) return
      const itensVivos = itens.map(itemAoVivo)
      const participaveis = itensVivos.filter((item) => !(item.exclusivoMeEpp && porteCliente === 'demais'))
      if (participaveis.length === 0) return
      const preenchidos = participaveis.filter((item) => item.propostaCliente?.precoMinimo != null).length
      if (preenchidos > 0 && preenchidos < participaveis.length) {
        nomes.push(grupo.nome?.trim() ? grupo.nome : `Grupo ${grupo.numero}`)
      }
    })
    return nomes
  }

  async function handleSalvar() {
    setErro(null)

    const incompletos = gruposComPreenchimentoParcial()
    if (incompletos.length > 0) {
      setErro(
        `${incompletos.length === 1 ? 'Este grupo está' : 'Estes grupos estão'} com preenchimento parcial: ${incompletos.join(
          ', '
        )}. Preencha todos os itens do grupo para participar dele, ou apague os preços já lançados para não participar.`
      )
      return
    }

    // Cliente: marca/fabricante e modelo/versão (em Serviços, a categoria do
    // serviço) são obrigatórios nos itens que
    // ele vai cotar (os que têm valor). Equipe (Admin/Analista) pode salvar
    // rascunho: o alerta "Falta marca/modelo" cobre o acompanhamento.
    if (!visaoEquipe) {
      const semIdentificacao = itensAoVivo.filter(
        (item) => !(item.exclusivoMeEpp && porteCliente === 'demais') && faltaIdentificacaoDoItem(item, ehServico) !== null
      )
      if (semIdentificacao.length > 0) {
        const lista = semIdentificacao
          .slice(0, 5)
          .map((item) => `${item.numero} (${ROTULO_FALTA_IDENTIFICACAO[faltaIdentificacaoDoItem(item, ehServico) as keyof typeof ROTULO_FALTA_IDENTIFICACAO].toLowerCase()})`)
          .join(', ')
        const resto = semIdentificacao.length > 5 ? ` e mais ${semIdentificacao.length - 5}` : ''
        setErro(
          ehServico
            ? `Informe a categoria do serviço de todos os itens com valor preenchido. Itens pendentes: ${lista}${resto}.`
            : `Informe a marca/fabricante e o modelo/versão de todos os itens com valor preenchido. Itens pendentes: ${lista}${resto}.`
        )
        return
      }
    }

    try {
      const propostaPorItem = itensAoVivo.map((item) => ({
        id: item.id,
        propostaCliente: {
          // Preserva codigoInterno/descricaoProduto se já existirem de um
          // preenchimento anterior (planilha antiga) — não são mais
          // editados aqui, mas não é pra apagar dado histórico.
          codigoInterno: item.propostaCliente?.codigoInterno,
          descricaoProduto: item.propostaCliente?.descricaoProduto,
          marca: item.propostaCliente?.marca,
          modelo: item.propostaCliente?.modelo,
          precoMinimo: item.propostaCliente?.precoMinimo,
          marcasComposicao: item.propostaCliente?.marcasComposicao ?? [],
          // Só Serviços usa estes dois (migração 061); em Produto vão vazios.
          categoriaServico: ehServico ? item.propostaCliente?.categoriaServico : undefined,
          observacoes: ehServico ? item.propostaCliente?.observacoes : undefined,
        } satisfies PropostaClienteItem,
        // Cesta básica/kit: marca e modelo de cada componente (migração 073).
        componentes: !ehServico && item.componentes && item.componentes.length > 0 ? item.componentes : undefined,
      }))

      // Unidade, quantidade e valor de referência são FIXOS (05/11, Márcio):
      // vêm do cadastro da licitação e não são mais gravados por esta tela.
      const itensReferencia = undefined

      await onSalvar({
        propostaPorItem,
        itensReferencia,
        incluirFrete: taxaFreteNumero > 0,
        percentualFrete: taxaFreteNumero > 0 ? taxaFreteNumero : undefined,
      })
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível salvar. Tente novamente.')
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Cabeçalho — número, órgão, critério de julgamento, modo de disputa
          (já preenchidos pelo Analista no cadastro) + frete da proposta. */}
      <div className="flex flex-col gap-4 rounded-2xl border border-ink-soft/10 bg-white p-6 shadow-soft">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full bg-forest-mist px-2.5 py-1 font-body text-[10px] font-bold uppercase tracking-wide text-forest-deep">
            {licitacao.modalidade === 'concorrencia' ? 'Concorrência' : 'Pregão Eletrônico'}
          </span>
          {licitacao.procedimento === 'srp' && (
            <span className="rounded-full bg-brass-pale px-2.5 py-1 font-body text-[10px] font-bold uppercase tracking-wide text-brass">
              SRP
            </span>
          )}
        </div>

        <div>
          <h1 className="font-display text-xl text-ink">
            Nº {removerPrefixoNumero(licitacao.numeroPregao)} — {licitacao.orgao}
          </h1>
          {/* Município/UF removidos daqui (24/09) — o órgão já costuma
              trazer a cidade/UF no próprio nome (ex.: "Prefeitura Municipal
              de Nova Campina/SP"), então repetir abaixo era redundante.
              O objeto continua aparecendo quando estiver preenchido. */}
          {licitacao.objeto && <p className="mt-1 font-body text-sm text-ink-soft">{licitacao.objeto}</p>}
        </div>

        <div className="border-t border-ink-soft/10 pt-3">
          <label className="mb-1 block font-body text-[10px] font-semibold uppercase tracking-wide text-ink-soft">
            Frete (%)
          </label>
          {podeEditarPropostaComercial ? (
            <div className="flex items-center gap-2">
              <input
                type="text"
                inputMode="decimal"
                placeholder="0,00"
                value={taxaFrete}
                onChange={(e) => setTaxaFrete(e.target.value.replace(/-/g, ''))}
                className="w-24 rounded-lg border border-forest/30 bg-forest-mist/20 px-3 py-2 font-body text-sm focus:border-forest focus:outline-none focus:ring-2 focus:ring-forest/20"
              />
              <span className="font-body text-[11px] text-ink-soft">aplicado a todos os itens da proposta</span>
            </div>
          ) : (
            <p className="font-body text-sm font-semibold text-ink">
              {taxaFretePreenchida ? `${taxaFrete}%` : '— não informado'}
            </p>
          )}
        </div>

        {/* ANÁLISE DA PARTICIPAÇÃO — antes ficava num cartão separado,
            embaixo da lista de grupos; movido para o cabeçalho para ficar
            visível sem precisar rolar a tela. Ao contrário do card antigo,
            agora sempre aparece (mesmo zerado) — Valor de referência e
            Valor da proposta começam os dois em R$ 0,00 e só passam a
            contar um grupo quando ele está 100% preenchido (25/09). */}
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border-2 border-forest bg-forest-mist/20 p-4">
          <div>
            <div className="font-display text-sm font-bold text-forest-deep">ANÁLISE DA PARTICIPAÇÃO</div>
          </div>
          <div className="flex flex-wrap items-center gap-6">
            <CampoResumo label="Valor de referência" valor={formatarMoeda(resumoGeral.valorTotalReferencia)} />
            <CampoResumo label="Valor da proposta" valor={formatarMoeda(resumoGeral.valorTotalProposta)} />
            <CampoResumo
              label="Diferença"
              valor={resumoGeral.percentualTotal != null ? `${(resumoGeral.percentualTotal * 100).toFixed(1)}%` : '—'}
            />
            {resumoGeral.itensPreenchidos > 0 && (
              <span className={`whitespace-nowrap rounded-full px-3 py-1.5 font-body text-xs font-semibold ${resumoGeral.statusGeral.classe}`}>
                {resumoGeral.statusGeral.label}
              </span>
            )}
          </div>
        </div>
      </div>

      {quantidadePendentesDecisao > 0 && (
        <div className="rounded-lg border border-brass/40 bg-brass-pale px-3 py-2 font-body text-xs text-brass">
          ⏳ {quantidadePendentesDecisao} {quantidadePendentesDecisao === 1 ? 'item individual está' : 'itens individuais estão'}{' '}
          acima da referência, aguardando decisão. Abra o item e escolha <strong>Liberar para disputa</strong> ou{' '}
          <strong>Não participar</strong>. Sem liberação, o item não aparece na Disputa.
        </div>
      )}
      {pendenciaIdentificacao && (
        <div
          role="alert"
          className={`rounded-lg border px-3 py-2 font-body text-xs ${
            pendenciaIdentificacao.urgencia === 'normal'
              ? 'border-brass/40 bg-brass-pale text-brass'
              : 'border-red-200 bg-red-50 text-red-700'
          }`}
        >
          ⚠ <strong>{pendenciaIdentificacao.mensagem}.</strong>{' '}
          {!visaoEquipe
            ? podeEditarPropostaComercial
              ? ehServico
                ? 'Informe a categoria do serviço de todos os itens que você vai cotar. Sem isso, a proposta não pode ser salva.'
                : 'Informe a marca/fabricante e o modelo/versão de todos os itens que você vai cotar. Sem isso, a proposta não pode ser salva.'
              : ehServico
                ? 'Fale com a Salutti para completar a categoria dos serviços cotados.'
                : 'Fale com a Salutti para completar a marca e o modelo dos itens cotados.'
            : pendenciaIdentificacao.urgencia === 'normal'
              ? ehServico
                ? 'A categoria do serviço é obrigatória. Acompanhe com o cliente antes do prazo dele.'
                : 'Marca/fabricante e modelo/versão são obrigatórios. Acompanhe com o cliente antes do prazo dele.'
              : pendenciaIdentificacao.urgencia === 'urgente'
                ? 'O prazo do cliente está encerrando (4 dias úteis antes da sessão). Confira com o cliente ou complete direto na proposta.'
                : 'O prazo definitivo já encerrou: só o Administrador consegue completar.'}
        </div>
      )}
      {erroDecisao && (
        <p className="rounded-lg bg-red-50 px-3 py-2 font-body text-sm text-red-700">{erroDecisao}</p>
      )}

      {ocultarNaoParticiparPorPadrao && visaoEquipe && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => setOcultarNaoParticipar((atual) => !atual)}
            className="whitespace-nowrap font-body text-xs font-semibold text-forest hover:underline"
          >
            {ocultarNaoParticipar ? 'Mostrar tudo' : 'Ocultar não preenchidos'}
          </button>
        </div>
      )}

      {/* Grupos — a pedido do Márcio (30/09): na tela do Admin/Analista
          (ocultarNaoParticiparPorPadrao=true), um grupo que o Cliente ainda
          não começou a preencher (nenhum item com preço informado) fica
          oculto por padrão, junto com os itens "Não participar" acima.
          Mesmo botão "Mostrar tudo" revela os dois de uma vez. Na tela do
          Cliente (ocultarNaoParticiparPorPadrao ausente) isso nunca se
          aplica — ele precisa ver todos os grupos pra poder começar a
          preencher qualquer um deles. */}
      {blocos
        .filter(({ itens }) => {
          if (!ocultarNaoParticipar) return true
          return itens.some((item) => item.propostaCliente?.precoMinimo != null)
        })
        .map(({ grupo, itens }) => {
        const idBloco = grupo?.id ?? '__sem_grupo__'
        const aberto = grupoAberto === idBloco
        const itensAoVivoDoGrupo = itens.map(itemAoVivo)
        const preenchidosGrupo = itensAoVivoDoGrupo.filter((item) => item.propostaCliente?.precoMinimo != null).length
        // Itens que o cliente PODE preencher neste grupo (exclui os
        // bloqueados por ME/EPP quando ele é "demais") — é contra esse
        // número que checamos se o grupo está 100% preenchido.
        const itensParticipaveisGrupo = itensAoVivoDoGrupo.filter(
          (item) => !(item.exclusivoMeEpp && porteCliente === 'demais')
        ).length
        const grupoCompleto = itensParticipaveisGrupo > 0 && preenchidosGrupo === itensParticipaveisGrupo

        // Valor de referência = valor FIXO do edital (soma de todos os itens
        // do grupo), independente do cliente já ter preenchido ou não — a
        // pedido do Márcio (25/09). "Valor da proposta" (antigo "Valor do
        // grupo") é que muda conforme ele preenche.
        // Exceção (04/11, a pedido do Márcio): em "Itens individuais" cada item é
        // disputado sozinho, então a referência soma só os itens que o cliente já
        // está preenchendo — para casar com o "Valor da proposta" ao lado.
        const valorRefGrupo = grupo
          ? totalReferenciaGrupo(itensAoVivo, grupo.id)
          : itensAoVivoDoGrupo
              .filter((item) => item.propostaCliente?.precoMinimo != null && !itemForaDaConta(item))
              .reduce((soma, item) => soma + totalReferenciaItem(item), 0)
        const valorPropostaGrupo = itensAoVivoDoGrupo.reduce((soma, item) => {
          if (itemForaDaConta(item)) return soma
          const analise = calcularAnaliseItem(item, taxaFreteNumero, taxaFretePreenchida)
          return soma + (analise.valorTotal ?? 0)
        }, 0)
        // A competitividade (%/selo) só é calculada quando o grupo está
        // 100% preenchido — comparar a referência fixa do grupo inteiro
        // contra uma proposta ainda parcial (ex.: 1 de 5 itens) dava
        // resultado sem sentido (ex.: "Super competitivo" só porque os
        // outros 4 itens ainda somam R$ 0). Isso também casa com a regra
        // de só poder salvar um grupo inteiro, nunca parcial.
        const percentualGrupo = grupoCompleto && valorRefGrupo > 0 ? (valorPropostaGrupo - valorRefGrupo) / valorRefGrupo : null
        const statusGrupo = classificarStatusProposta(percentualGrupo)
        const nomeGrupo = grupo ? (grupo.nome?.trim() ? grupo.nome : `Grupo ${grupo.numero}`) : 'Itens individuais'

        // Itens acima da referência NÃO ficam mais ocultos (06/10): eles
        // precisam estar visíveis para o Admin/Analista decidir.
        // Na tela do Admin/Analista, no modo "oculto" (padrão), itens que o
        // Cliente ainda não preencheu ficam escondidos (05/11, Márcio). O item
        // que está aberto na tela continua visível, para não sumir enquanto se edita.
        const itensVisiveis = ocultarNaoParticipar
          ? itensAoVivoDoGrupo.filter((item) => item.propostaCliente?.precoMinimo != null || item.id === itemAberto)
          : itensAoVivoDoGrupo
        const grupoAcimaDaReferencia = !!grupo && statusGrupo.chave === 'nao_participar'
        // Grupo de verdade (não o bloco "Itens individuais"): cabeçalho verde (25/11/2026),
        // no mesmo padrão da aba Itens do cliente. Quantos itens do grupo são exclusivos ME/EPP:
        const ehGrupo = !!grupo
        const exclusivosDoGrupo = itens.filter((item) => item.exclusivoMeEpp).length

        return (
          <div
            key={idBloco}
            className={`overflow-hidden rounded-2xl bg-white shadow-soft ${
              ehGrupo ? 'border-2 border-forest' : 'border border-ink-soft/10'
            }`}
          >
            <button
              type="button"
              onClick={() => setGrupoAberto(aberto ? null : idBloco)}
              className={`flex w-full items-center justify-between gap-4 px-5 py-4 text-left ${
                ehGrupo ? 'bg-forest text-white hover:bg-forest-deep' : 'hover:bg-paper-2/40'
              }`}
            >
              <div className="flex items-center gap-3">
                <IconeGrupo claro={ehGrupo} />
                <div className={`font-display text-base font-bold ${ehGrupo ? 'text-white' : 'text-ink'}`}>
                  {nomeGrupo}
                  <span className={`ml-1.5 font-body text-xs font-normal ${ehGrupo ? 'text-white/85' : 'text-ink-soft'}`}>
                    | {itens.length} {itens.length === 1 ? 'item' : 'itens'}
                  </span>
                </div>
                {ehGrupo && exclusivosDoGrupo > 0 && (
                  <span className="whitespace-nowrap rounded-full bg-white px-2.5 py-0.5 font-body text-[11px] font-bold text-forest-deep">
                    {exclusivosDoGrupo} {exclusivosDoGrupo === 1 ? 'exclusivo' : 'exclusivos'} ME/EPP
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-5">
                <span
                  className={`whitespace-nowrap rounded-full px-3 py-1 font-body text-xs font-semibold ${
                    preenchidosGrupo === itens.length
                      ? 'bg-forest-mist text-forest-deep'
                      : 'bg-brass-pale text-brass'
                  }`}
                >
                  {preenchidosGrupo} de {itens.length} preenchidos
                </span>
                <div className="text-right">
                  <div className={`font-body text-[10px] uppercase tracking-wide ${ehGrupo ? 'text-white/85' : 'text-ink-soft'}`}>Valor de referência</div>
                  <div className={`font-body text-sm font-bold ${ehGrupo ? 'text-white' : 'text-ink'}`}>{formatarMoeda(valorRefGrupo)}</div>
                </div>
                <div className="text-right">
                  <div className={`font-body text-[10px] uppercase tracking-wide ${ehGrupo ? 'text-white/85' : 'text-ink-soft'}`}>Valor da proposta</div>
                  <div className={`font-body text-sm font-bold ${ehGrupo ? 'text-white' : 'text-ink'}`}>{formatarMoeda(valorPropostaGrupo)}</div>
                </div>
                <span className={`whitespace-nowrap rounded-full px-3 py-1 font-body text-xs font-semibold ${statusGrupo.classe}`}>
                  {statusGrupo.label}
                </span>
                {visaoEquipe && grupoAcimaDaReferencia && (
                  <span className="whitespace-nowrap rounded-full bg-ink px-3 py-1 font-body text-xs font-semibold text-white">
                    ⛔ Sem opção de concorrer
                  </span>
                )}
                <IconeChevron aberto={aberto} claro={ehGrupo} />
              </div>
            </button>

            {aberto && (
              <div className="flex flex-col gap-2 border-t border-ink-soft/10 p-3">
                {itensVisiveis.map((itemVivo) => {
                  const analise = calcularAnaliseItem(itemVivo, taxaFreteNumero, taxaFretePreenchida)
                  const status = classificarStatusProposta(analise.percentualDiferenca)
                  const bloqueadoMeEpp = !!(itemVivo.exclusivoMeEpp && porteCliente === 'demais')
                  const itemAbertoAgora = itemAberto === itemVivo.id
                  const formProposta: FormProposta = formPorItem[itemVivo.id] ?? {
                    marca: '',
                    modelo: '',
                    precoMinimo: '',
                    marcasComposicao: [],
                    categoriaServico: '',
                    observacoes: '',
                    codigoInterno: '',
                    descricaoProduto: '',
                  }
                  const formReferencia = formReferenciaPorItem[itemVivo.id]
                  const faltaIdentificacao = bloqueadoMeEpp ? null : faltaIdentificacaoDoItem(itemVivo, ehServico)

                  return (
                    <div key={itemVivo.id} className="rounded-xl border border-ink-soft/10 bg-paper-2/30">
                      <button
                        type="button"
                        onClick={() => setItemAberto(itemAbertoAgora ? null : itemVivo.id)}
                        className="flex w-full flex-wrap items-start justify-between gap-3 p-4 text-left"
                      >
                        <div className="min-w-0">
                          {/* Descrição longa: só 3 linhas com o item fechado; completa ao abrir (25/11/2026). */}
                          <div
                            className="font-body text-sm font-semibold text-ink"
                            style={
                              itemAbertoAgora
                                ? undefined
                                : { display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }
                            }
                          >
                            {itemVivo.numero}. {itemVivo.descricao}
                          </div>
                          {!itemAbertoAgora && itemVivo.descricao.length > 220 && (
                            <span className="font-body text-xs font-semibold text-forest">Ver descrição completa</span>
                          )}
                          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
                            <span className="font-body text-base text-ink">
                              {itemVivo.unidadeMedida} · Qtd. <strong>{formatarNumero(itemVivo.quantidade)}</strong> · Ref. unit.{' '}
                              <strong>{formatarMoeda(itemVivo.precoReferencia)}</strong>
                            </span>
                            {itemVivo.exclusivoMeEpp && (
                              // Destaque da exclusividade ME/EPP (24/11/2026): o cliente precisa
                              // enxergar na hora se pode ou não ofertar neste item.
                              <span
                                className={`inline-flex items-center gap-1.5 rounded-md border-2 px-3 py-1 font-body text-sm font-bold uppercase tracking-wide ${
                                  bloqueadoMeEpp
                                    ? 'border-red-300 bg-red-50 text-red-700'
                                    : porteCliente === 'me_epp'
                                      ? 'border-forest bg-forest-mist text-forest-deep'
                                      : 'border-brass bg-brass-pale text-brass'
                                }`}
                              >
                                {bloqueadoMeEpp
                                  ? '🔒 Exclusivo ME/EPP — sua empresa não pode ofertar'
                                  : porteCliente === 'me_epp'
                                    ? '✔ Exclusivo ME/EPP — sua empresa pode ofertar'
                                    : '⚠ Exclusivo para ME/EPP'}
                              </span>
                            )}
                          </div>
                          {ehServico && itemVivo.propostaCliente?.categoriaServico && (
                            <div className="mt-1 font-body text-xs text-ink-soft">
                              <span className="font-semibold">Categoria:</span> {itemVivo.propostaCliente.categoriaServico}
                            </div>
                          )}
                          {!ehServico && !!itemVivo.grupoId && (itemVivo.propostaCliente?.marcasComposicao?.length ?? 0) > 0 && (
                            <div className="mt-1 font-body text-xs text-ink-soft">
                              <span className="font-semibold">Marcas da composição:</span>{' '}
                              {(itemVivo.propostaCliente?.marcasComposicao ?? []).join(', ')}
                            </div>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          {faltaIdentificacao && (
                            <span className="whitespace-nowrap rounded-full bg-red-50 px-2.5 py-1 font-body text-[11px] font-semibold text-red-700">
                              ⚠ {ROTULO_FALTA_IDENTIFICACAO[faltaIdentificacao]}
                            </span>
                          )}
                          <span className={`whitespace-nowrap rounded-full px-3 py-1 font-body text-xs font-semibold ${status.classe}`}>
                            {status.label}
                          </span>
                          {visaoEquipe && itemIndividualAcimaDaReferencia(itemVivo) && (
                            <span
                              className={`whitespace-nowrap rounded-full px-2.5 py-1 font-body text-[11px] font-semibold ${
                                itemVivo.decisaoAcimaReferencia === 'liberado'
                                  ? 'bg-forest-mist text-forest-deep'
                                  : itemVivo.decisaoAcimaReferencia === 'barrado'
                                    ? 'bg-ink text-white'
                                    : 'bg-brass-pale text-brass'
                              }`}
                            >
                              {itemVivo.decisaoAcimaReferencia === 'liberado'
                                ? '✅ Liberado para disputa'
                                : itemVivo.decisaoAcimaReferencia === 'barrado'
                                  ? '⛔ Não participar'
                                  : '⏳ Aguardando decisão'}
                            </span>
                          )}
                          <IconeChevron aberto={itemAbertoAgora} />
                        </div>
                      </button>

                      {itemAbertoAgora && (
                        <div className="border-t border-ink-soft/10 p-4">
                          {bloqueadoMeEpp ? (
                            <p className="rounded-lg bg-paper-2 px-3 py-2 font-body text-xs text-ink-soft">
                              Item exclusivo para ME/EPP — sua empresa está classificada como &quot;Demais&quot; e não pode ofertar
                              aqui.
                            </p>
                          ) : (
                            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                              <div>
                                <label className="mb-1 block font-body text-[10px] font-semibold uppercase tracking-wide text-ink-soft">
                                  Quantidade ofertada
                                </label>
                                <div className="rounded-lg bg-paper-2 px-3 py-2 font-body text-sm text-ink-soft">
                                  {formatarNumero(itemVivo.quantidade)}
                                </div>
                              </div>

                              {podeEditarPropostaComercial ? (
                                <>
                                  <CampoEditavel
                                    label="Valor unitário (R$)"
                                    valor={formProposta.precoMinimo}
                                    placeholder="0,00"
                                    onChange={(v) => atualizarCampoProposta(itemVivo.id, 'precoMinimo', v)}
                                    onBlur={() =>
                                      atualizarCampoProposta(
                                        itemVivo.id,
                                        'precoMinimo',
                                        numeroParaCampo(campoParaNumero(formProposta.precoMinimo), 6)
                                      )
                                    }
                                  />
                                  {ehServico ? (
                                    <>
                                      <CampoCategoriaServico
                                        valor={formProposta.categoriaServico}
                                        onChange={(v) => atualizarCampoProposta(itemVivo.id, 'categoriaServico', v)}
                                      />
                                      <CampoEditavel
                                        label="Cód. Serviço (opcional)"
                                        valor={formProposta.codigoInterno}
                                        placeholder="código interno do serviço"
                                        onChange={(v) => atualizarCampoProposta(itemVivo.id, 'codigoInterno', v)}
                                      />
                                      <CampoEditavel
                                        label="Descrição do Serviço (opcional)"
                                        valor={formProposta.descricaoProduto}
                                        placeholder="descreva o serviço ofertado"
                                        onChange={(v) => atualizarCampoProposta(itemVivo.id, 'descricaoProduto', v)}
                                      />
                                      <div className="col-span-2 sm:col-span-4">
                                        <CampoEditavel
                                          label="Observações (opcional)"
                                          valor={formProposta.observacoes}
                                          placeholder="observações sobre o serviço (se a categoria for Outro, descreva aqui)"
                                          onChange={(v) => atualizarCampoProposta(itemVivo.id, 'observacoes', v)}
                                        />
                                      </div>
                                    </>
                                  ) : (
                                    itemVivo.componentes && itemVivo.componentes.length > 0 ? (
                                      <div className="col-span-2 sm:col-span-4">
                                        <ListaComponentesProposta
                                          componentes={itemVivo.componentes}
                                          editavel
                                          onChange={(indice, campo, valor) =>
                                            setMarcasComponentes((atual) => {
                                              const lista = atual[itemVivo.id] ?? itemVivo.componentes!.map(() => ({ marca: '', modelo: '' }))
                                              return {
                                                ...atual,
                                                [itemVivo.id]: lista.map((x, i) => (i === indice ? { ...x, [campo]: valor } : x)),
                                              }
                                            })
                                          }
                                        />
                                      </div>
                                    ) : (
                                    <>
                                      <CampoEditavel
                                        label="Marca/Fabricante"
                                        valor={formProposta.marca}
                                        placeholder="digite a marca e o fabricante"
                                        onChange={(v) => atualizarCampoProposta(itemVivo.id, 'marca', v)}
                                      />
                                      <CampoEditavel
                                        label="Modelo/Versão"
                                        valor={formProposta.modelo}
                                        placeholder="digite o modelo/versão"
                                        onChange={(v) => atualizarCampoProposta(itemVivo.id, 'modelo', v)}
                                      />
                                      {/* Marcas da composição: só para item de grupo/lote (04/11, a pedido do Márcio) */}
                                      {itemVivo.grupoId && (
                                        <div className="col-span-2 sm:col-span-4">
                                          <CampoMarcasComposicao
                                            marcas={formProposta.marcasComposicao}
                                            onChange={(marcas) => atualizarMarcasComposicao(itemVivo.id, marcas)}
                                          />
                                        </div>
                                      )}
                                    </>
                                    )
                                  )}
                                </>
                              ) : (
                                <>
                                  <MiniCampo
                                    label="Valor unitário"
                                    valor={itemVivo.propostaCliente?.precoMinimo != null ? formatarMoeda(itemVivo.propostaCliente.precoMinimo) : '— pendente'}
                                  />
                                  {ehServico ? (
                                    <>
                                      <MiniCampo label="Categoria do serviço" valor={itemVivo.propostaCliente?.categoriaServico || '—'} />
                                      <MiniCampo label="Cód. Serviço" valor={itemVivo.propostaCliente?.codigoInterno || '—'} />
                                      <MiniCampo label="Descrição do Serviço" valor={itemVivo.propostaCliente?.descricaoProduto || '—'} />
                                      {itemVivo.propostaCliente?.observacoes && (
                                        <div className="col-span-2 sm:col-span-4">
                                          <MiniCampo label="Observações" valor={itemVivo.propostaCliente.observacoes} />
                                        </div>
                                      )}
                                    </>
                                  ) : (
                                    itemVivo.componentes && itemVivo.componentes.length > 0 ? (
                                      <div className="col-span-2 sm:col-span-4">
                                        <ListaComponentesProposta componentes={itemVivo.componentes} editavel={false} />
                                      </div>
                                    ) : (
                                    <>
                                      <MiniCampo label="Marca/Fabricante" valor={itemVivo.propostaCliente?.marca || '—'} />
                                      <MiniCampo label="Modelo/Versão" valor={itemVivo.propostaCliente?.modelo || '—'} />
                                    </>
                                    )
                                  )}
                                  {!ehServico && !!itemVivo.grupoId && (itemVivo.propostaCliente?.marcasComposicao?.length ?? 0) > 0 && (
                                    <div className="col-span-2 sm:col-span-4">
                                      <MiniCampo
                                        label="Marcas da composição"
                                        valor={(itemVivo.propostaCliente?.marcasComposicao ?? []).join(', ')}
                                      />
                                    </div>
                                  )}
                                </>
                              )}

                              <div className="col-span-2 flex items-center justify-end gap-3 border-t border-dashed border-ink-soft/20 pt-2 sm:col-span-4">
                                {taxaFretePreenchida && analise.precoComFrete != null && (
                                  <span className="font-body text-xs text-ink-soft">
                                    c/ frete: {formatarMoeda(analise.precoComFrete)}/un
                                  </span>
                                )}
                                <span className="font-body text-xs text-ink-soft">Valor total do item</span>
                                <span className="font-body text-base font-bold text-forest-deep">
                                  {analise.valorTotal != null ? formatarMoeda(analise.valorTotal) : '—'}
                                </span>
                              </div>
                            </div>
                          )}

                          {visaoEquipe && itemIndividualAcimaDaReferencia(itemVivo) && (
                            <div className="mt-4 rounded-lg border border-brass/40 bg-brass-pale/50 p-3">
                              <p className="font-body text-xs text-ink">
                                Este item está acima da referência. Ele só participa da disputa se você liberar.
                                {itemVivo.decisaoAcimaReferencia && itemVivo.decisaoAcimaReferenciaPor
                                  ? ` Decisão registrada por ${itemVivo.decisaoAcimaReferenciaPor}.`
                                  : ''}
                              </p>
                              <div className="mt-2 flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  disabled={decidindoItemId === itemVivo.id || itemVivo.decisaoAcimaReferencia === 'liberado'}
                                  onClick={() => decidirItem(itemVivo.id, 'liberado')}
                                  className="rounded-lg bg-forest px-3 py-1.5 font-body text-xs font-semibold text-white disabled:opacity-50"
                                >
                                  Liberar para disputa
                                </button>
                                <button
                                  type="button"
                                  disabled={decidindoItemId === itemVivo.id || itemVivo.decisaoAcimaReferencia === 'barrado'}
                                  onClick={() => decidirItem(itemVivo.id, 'barrado')}
                                  className="rounded-lg bg-ink px-3 py-1.5 font-body text-xs font-semibold text-white disabled:opacity-50"
                                >
                                  Não participar
                                </button>
                                <button
                                  type="button"
                                  disabled={decidindoItemId === itemVivo.id}
                                  onClick={() => removerItemDaProposta(itemVivo)}
                                  className="rounded-lg border border-red-300 bg-white px-3 py-1.5 font-body text-xs font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50"
                                >
                                  ✕ Remover item da proposta
                                </button>
                                {itemVivo.decisaoAcimaReferencia && (
                                  <button
                                    type="button"
                                    disabled={decidindoItemId === itemVivo.id}
                                    onClick={() => decidirItem(itemVivo.id, null)}
                                    className="font-body text-xs font-semibold text-forest hover:underline disabled:opacity-50"
                                  >
                                    Desfazer decisão
                                  </button>
                                )}
                              </div>
                            </div>
                          )}

                          {podeEditarItens && formReferencia && (
                            <div className="mt-4 rounded-lg border border-dashed border-ink-soft/20 p-3">
                              <p className="mb-2 font-body text-[10px] font-semibold uppercase tracking-wide text-ink-soft">
                                Dados de referência (fixos — vêm do cadastro da licitação)
                              </p>
                              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                                <CampoFixo label="Unidade" valor={itemVivo.unidadeMedida || '—'} />
                                <CampoFixo label="Quantidade" valor={formatarNumero(itemVivo.quantidade)} />
                                <CampoFixo label="Valor unit. referência (R$)" valor={formatarMoeda(itemVivo.precoReferencia)} />
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )
      })}

      {ocultarNaoParticipar && blocos.every(({ itens }) => !itens.some((item) => item.propostaCliente?.precoMinimo != null)) && (
        <p className="rounded-xl border border-ink-soft/15 bg-paper-2/60 px-4 py-6 text-center font-body text-sm text-ink-soft">
          {visaoEquipe
            ? 'O Cliente ainda não começou a preencher nenhum grupo desta proposta.'
            : 'Nenhum item com proposta preenchida.'}
        </p>
      )}

      {/* Rodapé — salvar */}
      {podeEditarPropostaComercial && (
        <div className="flex flex-col items-end gap-2 pt-2">
          {erro && (
            <p className="w-full rounded-lg bg-red-50 px-3 py-2 font-body text-sm text-red-700">{erro}</p>
          )}
          <div className="flex items-center gap-4">
            <span className="font-body text-sm text-ink-soft">{preenchidos} de {totalItens} itens preenchidos</span>
            <button
              type="button"
              onClick={handleSalvar}
              disabled={!!salvando}
              className="inline-flex items-center justify-center rounded-lg bg-forest px-6 py-2.5 font-body text-sm font-semibold text-white transition-colors hover:bg-forest-deep disabled:cursor-not-allowed disabled:bg-forest/50"
            >
              {salvando ? 'Salvando...' : textoBotaoSalvar || 'Salvar'}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

function CampoResumo({ label, valor }: { label: string; valor: string }) {
  return (
    <div>
      <div className="font-body text-[10px] font-semibold uppercase tracking-wide text-ink-soft">{label}</div>
      <div className="font-body text-sm font-semibold text-ink">{valor}</div>
    </div>
  )
}

/** Cesta básica/kit (migração 073): lista dos componentes do item, com a quantidade por
 *  cesta (sem valor) e os campos de marca e modelo de cada um. */
function ListaComponentesProposta({
  componentes,
  editavel,
  onChange,
}: {
  componentes: ComponenteItem[]
  editavel: boolean
  onChange?: (indice: number, campo: 'marca' | 'modelo', valor: string) => void
}) {
  const preenchidos = componentes.filter((c) => (c.marca ?? '').trim() && (c.modelo ?? '').trim()).length
  const completo = preenchidos === componentes.length
  const colunas = 'sm:grid-cols-[2rem_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)]'
  const campo =
    'w-full rounded-md border border-forest/30 bg-white px-3 py-2 font-body text-sm placeholder:text-ink-soft/50 focus:border-forest focus:outline-none focus:ring-2 focus:ring-forest/20'
  return (
    <div className="overflow-hidden rounded-xl border border-ink-soft/15 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink-soft/10 bg-forest-mist/40 px-4 py-3">
        <div>
          <div className="font-heading text-sm font-semibold text-forest-deep">
            Componentes da cesta ({componentes.length})
          </div>
          {editavel && (
            <div className="font-body text-xs text-ink-soft">
              Informe a marca e o modelo de cada componente. A quantidade é por cesta.
            </div>
          )}
        </div>
        <span
          className={`rounded-full px-2.5 py-1 font-body text-xs font-semibold ${
            completo ? 'bg-forest text-white' : 'bg-amber-100 text-amber-900'
          }`}
        >
          {preenchidos} de {componentes.length} completos
        </span>
      </div>
      <div
        className={`hidden gap-3 border-b border-ink-soft/10 px-4 py-2 font-body text-[10px] font-semibold uppercase tracking-wide text-ink-soft sm:grid ${colunas}`}
      >
        <span>Nº</span>
        <span>Componente</span>
        <span>Marca</span>
        <span>Modelo</span>
      </div>
      <ul className="divide-y divide-ink-soft/10">
        {componentes.map((c, i) => {
          const faltando = !(c.marca ?? '').trim() || !(c.modelo ?? '').trim()
          return (
            <li
              key={i}
              className={`grid grid-cols-1 gap-2 px-4 py-3 sm:items-center sm:gap-3 ${colunas} ${
                i % 2 === 1 ? 'bg-forest-mist/15' : ''
              }`}
            >
              <span className="hidden font-body text-xs font-semibold text-ink-soft sm:block">{i + 1}</span>
              <div className="min-w-0">
                <div className="font-body text-sm font-medium text-ink">
                  <span className="mr-1 text-ink-soft sm:hidden">{i + 1}.</span>
                  {c.descricao}
                </div>
                <span className="mt-1 inline-block rounded bg-ink-soft/10 px-1.5 py-0.5 font-body text-[11px] font-semibold text-ink-soft">
                  Qtd. por cesta: {formatarNumero(c.quantidade)}
                  {c.unidade ? ` ${c.unidade}` : ''}
                </span>
              </div>
              {editavel ? (
                <>
                  <input
                    type="text"
                    aria-label={`Marca do componente ${c.descricao}`}
                    value={c.marca ?? ''}
                    maxLength={80}
                    placeholder="Marca"
                    onChange={(e) => onChange?.(i, 'marca', e.target.value)}
                    className={`${campo} ${faltando && !(c.marca ?? '').trim() ? 'border-amber-400' : ''}`}
                  />
                  <input
                    type="text"
                    aria-label={`Modelo do componente ${c.descricao}`}
                    value={c.modelo ?? ''}
                    maxLength={80}
                    placeholder="Modelo"
                    onChange={(e) => onChange?.(i, 'modelo', e.target.value)}
                    className={`${campo} ${faltando && !(c.modelo ?? '').trim() ? 'border-amber-400' : ''}`}
                  />
                </>
              ) : (
                <>
                  <span className="font-body text-sm text-ink">
                    <span className="mr-1 text-[10px] font-semibold uppercase text-ink-soft sm:hidden">Marca:</span>
                    {c.marca || '—'}
                  </span>
                  <span className="font-body text-sm text-ink">
                    <span className="mr-1 text-[10px] font-semibold uppercase text-ink-soft sm:hidden">Modelo:</span>
                    {c.modelo || '—'}
                  </span>
                </>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function MiniCampo({ label, valor }: { label: string; valor: string }) {
  return (
    <div>
      <div className="font-body text-[10px] font-semibold uppercase tracking-wide text-ink-soft">{label}</div>
      <div className="font-body text-sm text-ink">{valor}</div>
    </div>
  )
}

const LIMITE_MARCAS_COMPOSICAO = 30

/** Marcas que compõem o item (cestas básicas/natalinas e kits): digita-se uma
 *  marca e tecla Enter ou vírgula; cada marca vira uma etiqueta que pode ser
 *  removida. Repetidas (sem diferenciar maiúsculas de minúsculas) são
 *  ignoradas; limite de 30 marcas, igual ao do banco. Campo opcional. */
function CampoMarcasComposicao({ marcas, onChange }: { marcas: string[]; onChange: (marcas: string[]) => void }) {
  const [texto, setTexto] = useState('')

  function adicionar(bruto: string) {
    const novas = bruto
      .split(',')
      .map((m) => m.trim())
      .filter(Boolean)
    if (novas.length === 0) return
    const resultado = [...marcas]
    novas.forEach((m) => {
      if (resultado.length >= LIMITE_MARCAS_COMPOSICAO) return
      if (resultado.some((existente) => existente.toLowerCase() === m.toLowerCase())) return
      resultado.push(m.slice(0, 80))
    })
    onChange(resultado)
    setTexto('')
  }

  return (
    <div>
      <label className="mb-1 block font-body text-[10px] font-semibold uppercase tracking-wide text-ink-soft">
        Marcas da composição <span className="normal-case font-normal">(opcional — para cestas e kits)</span>
      </label>
      {marcas.length > 0 && (
        <div className="mb-1.5 flex flex-wrap gap-1.5">
          {marcas.map((marca) => (
            <span
              key={marca}
              className="inline-flex items-center gap-1 rounded-full bg-forest-mist/60 px-2.5 py-0.5 font-body text-xs text-ink"
            >
              {marca}
              <button
                type="button"
                onClick={() => onChange(marcas.filter((m) => m !== marca))}
                aria-label={`Remover a marca ${marca}`}
                className="text-ink-soft hover:text-red-700"
              >
                ×
              </button>
            </span>
          ))}
        </div>
      )}
      <input
        type="text"
        value={texto}
        disabled={marcas.length >= LIMITE_MARCAS_COMPOSICAO}
        placeholder={
          marcas.length >= LIMITE_MARCAS_COMPOSICAO
            ? `Limite de ${LIMITE_MARCAS_COMPOSICAO} marcas atingido`
            : 'digite a marca e tecle Enter (ou vírgula) para adicionar'
        }
        aria-label="Adicionar marca da composição"
        onChange={(e) => {
          const valor = e.target.value
          if (valor.includes(',')) adicionar(valor)
          else setTexto(valor)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            adicionar(texto)
          }
        }}
        onBlur={() => adicionar(texto)}
        className="w-full rounded-lg border border-forest/30 bg-forest-mist/20 px-3 py-2 font-body text-sm focus:border-forest focus:outline-none focus:ring-2 focus:ring-forest/20 disabled:opacity-60"
      />
    </div>
  )
}

/** Categoria do serviço (lista da planilha de serviços). Se a categoria já
 *  gravada não estiver na lista (ex.: texto antigo), ela aparece como opção
 *  extra para não ser perdida ao salvar. */
function CampoCategoriaServico({ valor, onChange }: { valor: string; onChange: (valor: string) => void }) {
  const foraDaLista = valor !== '' && !(CATEGORIAS_SERVICO as readonly string[]).includes(valor)
  return (
    <div className="col-span-2">
      <label className="mb-1 block font-body text-[10px] font-semibold uppercase tracking-wide text-ink-soft">
        Categoria do serviço (obrigatória)
      </label>
      <select
        value={valor}
        onChange={(e) => onChange(e.target.value)}
        className="w-full rounded-lg border border-forest/30 bg-forest-mist/20 px-3 py-2 font-body text-sm focus:border-forest focus:outline-none focus:ring-2 focus:ring-forest/20"
      >
        <option value="">Selecione a categoria</option>
        {foraDaLista && <option value={valor}>{valor}</option>}
        {CATEGORIAS_SERVICO.map((categoria) => (
          <option key={categoria} value={categoria}>
            {categoria}
          </option>
        ))}
      </select>
    </div>
  )
}

function CampoFixo({ label, valor }: { label: string; valor: string }) {
  return (
    <div>
      <div className="mb-1 block font-body text-[10px] font-semibold uppercase tracking-wide text-ink-soft">{label}</div>
      <div className="w-full rounded-lg border border-ink-soft/10 bg-paper-2 px-3 py-2 font-body text-sm text-ink">{valor}</div>
    </div>
  )
}

function CampoEditavel({
  label,
  valor,
  placeholder,
  onChange,
  onBlur,
}: {
  label: string
  valor: string
  placeholder?: string
  onChange: (valor: string) => void
  /** Reformata o texto no padrão BR (ponto de milhar) ao sair do campo —
   *  só passado pelos campos numéricos (Quantidade, Valor unitário, Valor
   *  unit. referência); campos de texto livre (Marca, Modelo, Unidade)
   *  não usam. */
  onBlur?: () => void
}) {
  return (
    <div>
      <label className="mb-1 block font-body text-[10px] font-semibold uppercase tracking-wide text-ink-soft">{label}</label>
      <input
        type="text"
        value={valor}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onBlur}
        className="w-full rounded-lg border border-forest/30 bg-forest-mist/20 px-3 py-2 font-body text-sm focus:border-forest focus:outline-none focus:ring-2 focus:ring-forest/20"
      />
    </div>
  )
}

function IconeGrupo({ claro }: { claro?: boolean }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={claro ? 'text-white' : 'text-forest'}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M3 9h18" />
    </svg>
  )
}

function IconeChevron({ aberto, claro }: { aberto: boolean; claro?: boolean }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      className={`${claro ? 'text-white' : 'text-ink-soft'} transition-transform ${aberto ? 'rotate-180' : ''}`}
    >
      <path d="M6 9l6 6 6-6" />
    </svg>
  )
}
