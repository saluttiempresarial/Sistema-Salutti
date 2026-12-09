// src/types/disputa.ts
//
// Registro do resultado da sessão de disputa (Cap. 5 do PRD: "Disputas —
// SIGA Pregão"). Relação 1:1 com Licitação — cada licitação tem, no
// máximo, uma disputa registrada (a sessão em si acontece fora do sistema,
// no app do SIGA Pregão; aqui só guardamos o resultado).
//
// REESTRUTURADO em 28/09, a pedido do Márcio: o resultado deixou de ser um
// valor único pra disputa inteira (posição/oferta/vencedor de uma vez só)
// e passou a ser por ITEM — ou por GRUPO inteiro, quando os itens estão
// agrupados (a disputa/lance no pregão acontece pelo grupo como um todo,
// não item por item). Alinhado 1:1 com a planilha real da Salutti (aba
// "Produtos", bloco "RESULTADO DA LICITAÇÃO"):
//   - Item avulso: Valor Fechado é o preço UNITÁRIO; Total = Valor Fechado
//     × quantidade do item.
//   - Grupo: Valor Fechado é o valor TOTAL já fechado pro grupo inteiro
//     (soma), porque os itens de um grupo costumam ter unidades/preços
//     diferentes entre si — não faz sentido um "unitário" pro grupo.
// Em ambos os casos, % Acima do Mínimo = (Valor Fechado ÷ Preço Mínimo já
// com frete) − 1 — mesma fórmula da planilha (coluna Z/T), só que aplicada
// ao total no caso do grupo.
//
// AJUSTADO em 29/09, a pedido do Márcio: Posição, Valor Fechado e Total são
// os três preenchidos manualmente por admin/analista (Total deixou de ser
// calculado automaticamente como Valor Fechado × quantidade — na prática o
// valor total mostrado no portal pode diferir um pouco da multiplicação
// simples, por arredondamento). Só o % Acima do Mínimo continua automático,
// calculado a partir do Valor Fechado, como já era.
//
// REESTRUTURADO de novo em 30/09, a pedido do Márcio: o resultado deixou
// de ser por GRUPO INTEIRO e passou a ser por ITEM INDIVIDUAL sempre
// (mesmo dentro de um grupo) — ver comentário no topo de
// DisputaFormModal.tsx. `totalFechado` ficou sem uso nesta tela (Total e %
// Acima do Mínimo saíram do card) — o campo continua aqui só para não
// exigir uma migração de banco; código novo não deve mais preenchê-lo.
// `valorFechado` continua com o mesmo nome no código (evita renomear a
// coluna no banco), mas agora é chamado de "Valor ofertado" na tela — é o
// valor que o Analista/Admin registra depois da disputa, sempre unitário
// (já que toda linha agora é um item, nunca mais um grupo agregado).
// `grupoId` também deixou de ser usado nas linhas novas (sempre null a
// partir daqui), mas continua no tipo para ler disputas antigas.

export type ResultadoDisputa = 'em_andamento' | 'ganho' | 'perdido' | 'homologado';

export const RESULTADO_DISPUTA_LABEL: Record<ResultadoDisputa, string> = {
  em_andamento: 'Em andamento',
  ganho: 'Ganho',
  perdido: 'Perdido',
  homologado: 'Homologado',
};

/** Resultado de CADA item na disputa (migração 036) — alimenta os relatórios
 *  (produtos ganhos, perdas evitáveis, distância da derrota etc.). Preenchido
 *  pelo Analista/Admin; o sistema não deduz. */
export type ResultadoItemDisputa =
  // Reestruturação de dez/2026 (migração 070): resultado por LOTE/GRUPO ou item.
  | 'arrematado'
  | 'nao_arrematado'
  | 'desclassificado'
  | 'inabilitado'
  // Valores anteriores — continuam aceitos até a migração 071.
  | 'arrematado_analise'
  | 'perdido_analise'
  | 'convocado'
  | 'ganho'
  | 'perdido'
  | 'perdido_habilitacao'
  | 'fracassado'
  | 'deserto'
  | 'cancelado';

// Ordem e textos conforme o layout aprovado em 26/10 (migração 059). "Em
// análise" e "Convocado" são resultados PROVISÓRIOS; "Ganho/Perdido
// (homologado)" só valem com a data de homologação.
export const RESULTADO_ITEM_DISPUTA_LABEL: Record<ResultadoItemDisputa, string> = {
  arrematado: 'Arrematado',
  nao_arrematado: 'Não arrematado',
  desclassificado: 'Desclassificado',
  inabilitado: 'Inabilitado',
  arrematado_analise: 'Arrematado – em análise',
  perdido_analise: 'Perdido – em análise',
  convocado: 'Convocado',
  ganho: 'Ganho (homologado)',
  perdido: 'Perdido (homologado)',
  // Ganho no lance, mas perdido depois: desclassificação na aceitação da
  // proposta, inabilitação ou recurso (migração 054, 22/10).
  perdido_habilitacao: 'Ganho no lance, perdido na aceitação/habilitação',
  fracassado: 'Item fracassado',
  deserto: 'Item deserto',
  cancelado: 'Item cancelado',
};

/** Resultados que ainda dependem da homologação (provisórios). */
export const RESULTADOS_EM_ANALISE: ResultadoItemDisputa[] = ['arrematado_analise', 'perdido_analise', 'convocado'];

/** Resultados de perda (para exibir o "Motivo da perda"). */
export const RESULTADOS_DE_PERDA: ResultadoItemDisputa[] = [
  'perdido_analise',
  'perdido',
  'perdido_habilitacao',
  'nao_arrematado',
  'desclassificado',
  'inabilitado',
];

/** Os quatro resultados do modelo novo (formulário reestruturado). */
export const RESULTADOS_LOTE: ResultadoItemDisputa[] = ['arrematado', 'nao_arrematado', 'desclassificado', 'inabilitado'];

/** Motivo da perda (migração 059). */
export type MotivoPerda =
  | 'preco'
  | 'desclassificado_proposta'
  | 'inabilitado'
  | 'item_cancelado'
  | 'desistencia_cliente';

export const MOTIVO_PERDA_LABEL: Record<MotivoPerda, string> = {
  preco: 'Preço',
  desclassificado_proposta: 'Desclassificado na proposta',
  inabilitado: 'Inabilitado',
  item_cancelado: 'Item cancelado',
  desistencia_cliente: 'Desistência do cliente',
};

/** Situação do PROCESSO no órgão (migração 059). */
export type SituacaoProcesso =
  // Modelo novo (migração 070).
  | 'em_analise'
  | 'em_recurso'
  | 'cancelada'
  // Valores anteriores — continuam aceitos até a migração 071.
  | 'em_julgamento'
  | 'em_habilitacao'
  | 'em_fase_recursal'
  | 'adjudicada'
  | 'homologada'
  | 'suspensa'
  | 'deserta'
  | 'fracassada'
  | 'revogada'
  | 'anulada';

export const SITUACAO_PROCESSO_LABEL: Record<SituacaoProcesso, string> = {
  em_analise: 'Em análise',
  em_recurso: 'Em recurso',
  cancelada: 'Cancelada',
  em_julgamento: 'Em julgamento (aceitação da proposta)',
  em_habilitacao: 'Em habilitação',
  em_fase_recursal: 'Em fase recursal',
  adjudicada: 'Adjudicada',
  homologada: 'Homologada',
  suspensa: 'Suspensa',
  deserta: 'Deserta',
  fracassada: 'Fracassada',
  revogada: 'Revogada',
  anulada: 'Anulada',
};

/** Situações que o usuário pode escolher (04/11/2026: "Deserta" saiu da lista;
 *  o valor continua no tipo só para não quebrar disputas antigas). */
export const SITUACOES_SELECIONAVEIS: SituacaoProcesso[] = [
  'em_julgamento',
  'em_habilitacao',
  'em_fase_recursal',
  'adjudicada',
  'homologada',
  'suspensa',
  'fracassada',
  'revogada',
  'anulada',
];

/** Situações do modelo novo que o usuário escolhe (Em análise = aceitação da
 *  proposta + habilitação). As antigas saem da tela junto com o formulário novo. */
export const SITUACOES_PROCESSO_NOVAS: SituacaoProcesso[] = ['em_analise', 'em_recurso', 'suspensa', 'homologada', 'cancelada'];

/** Motivo do cancelamento (só quando a situação é "Cancelada"). */
export type MotivoCancelamento = 'fracassada' | 'deserta' | 'revogada' | 'anulada';

export const MOTIVO_CANCELAMENTO_LABEL: Record<MotivoCancelamento, string> = {
  fracassada: 'Fracassada',
  deserta: 'Deserta',
  revogada: 'Revogada',
  anulada: 'Anulada',
};

/** Situações em que o processo já se encerrou sem vencedor ou foi adjudicado:
 *  não existe ação pendente. */
export const SITUACOES_SEM_ACAO_PENDENTE: SituacaoProcesso[] = [
  'cancelada',
  'adjudicada',
  'fracassada',
  'revogada',
  'anulada',
  'deserta',
];

export function situacaoSemAcaoPendente(situacao?: SituacaoProcesso | null): boolean {
  return !!situacao && SITUACOES_SEM_ACAO_PENDENTE.includes(situacao);
}

/** Ação pendente do processo (migração 059). */
export type AcaoPendente =
  | 'nenhuma'
  | 'enviar_proposta_ajustada'
  | 'enviar_amostra'
  | 'responder_diligencia'
  | 'enviar_documentos_complementares'
  | 'apresentar_recurso'
  | 'apresentar_contrarrazoes'
  | 'assinar_ata_contrato';

export const ACAO_PENDENTE_LABEL: Record<AcaoPendente, string> = {
  nenhuma: 'Nenhuma',
  enviar_proposta_ajustada: 'Enviar proposta ajustada',
  enviar_amostra: 'Enviar amostra',
  responder_diligencia: 'Responder diligência',
  enviar_documentos_complementares: 'Enviar documentos complementares',
  apresentar_recurso: 'Apresentar recurso',
  apresentar_contrarrazoes: 'Apresentar contrarrazões',
  assinar_ata_contrato: 'Assinar ata/contrato',
};

/** Motivo da perda na aceitação/habilitação (migração 054). A ETAPA e a
 *  ORIGEM não são digitadas: saem do motivo (ver tabelas abaixo). */
export type MotivoPerdaHabilitacao =
  | 'desclass_documentacao_produto'
  | 'desclass_amostra'
  | 'desclass_especificacao'
  | 'desclass_erro_proposta'
  | 'inabil_documento_habilitacao'
  | 'inabil_qualificacao_tecnica'
  | 'inabil_qualificacao_economica'
  | 'perdido_recurso'
  | 'outro'
  // Agrupados (054) — continuam aceitos até a migração 071.
  | 'desclass_amostra_especificacao'
  | 'inabil_qualificacao';

export const MOTIVO_PERDA_HABILITACAO_LABEL: Record<MotivoPerdaHabilitacao, string> = {
  desclass_documentacao_produto: 'Desclassificação — documentação do produto (ficha técnica, catálogo, registro, certificação)',
  desclass_amostra_especificacao: 'Desclassificação — amostra reprovada ou especificação não atendida',
  desclass_erro_proposta: 'Desclassificação — erro na proposta (preço, marca, modelo)',
  inabil_documento_habilitacao: 'Inabilitação — documento de habilitação vencido ou faltante',
  inabil_qualificacao: 'Inabilitação — qualificação técnica ou econômico-financeira',
  perdido_recurso: 'Perdido em recurso',
  desclass_amostra: 'Desclassificação — amostra reprovada',
  desclass_especificacao: 'Desclassificação — especificação não atendida',
  inabil_qualificacao_tecnica: 'Inabilitação — qualificação técnica',
  inabil_qualificacao_economica: 'Inabilitação — qualificação econômico-financeira',
  outro: 'Outro',
};

export type EtapaPerdaHabilitacao = 'Desclassificação' | 'Inabilitação' | 'Recurso' | 'Não informada';
export type OrigemPerdaHabilitacao = 'Indústria' | 'Produto' | 'Salutti' | 'Cliente' | 'Recurso' | 'Não informada';

export const ETAPA_ORIGEM_PERDA_HABILITACAO: Record<
  MotivoPerdaHabilitacao,
  { etapa: EtapaPerdaHabilitacao; origem: OrigemPerdaHabilitacao }
> = {
  desclass_documentacao_produto: { etapa: 'Desclassificação', origem: 'Indústria' },
  desclass_amostra_especificacao: { etapa: 'Desclassificação', origem: 'Produto' },
  desclass_erro_proposta: { etapa: 'Desclassificação', origem: 'Salutti' },
  inabil_documento_habilitacao: { etapa: 'Inabilitação', origem: 'Cliente' },
  inabil_qualificacao: { etapa: 'Inabilitação', origem: 'Cliente' },
  perdido_recurso: { etapa: 'Recurso', origem: 'Recurso' },
  // Motivos separados na migração 070. "Outro" não diz a etapa nem a origem
  // (a etapa vem do resultado do lote: Desclassificado ou Inabilitado).
  desclass_amostra: { etapa: 'Desclassificação', origem: 'Produto' },
  desclass_especificacao: { etapa: 'Desclassificação', origem: 'Produto' },
  inabil_qualificacao_tecnica: { etapa: 'Inabilitação', origem: 'Cliente' },
  inabil_qualificacao_economica: { etapa: 'Inabilitação', origem: 'Cliente' },
  outro: { etapa: 'Não informada', origem: 'Não informada' },
};

/** Motivo da perda evitável (item 12 do documento de relatórios). */
export type MotivoPerdaEvitavel =
  | 'fora_de_mercado'
  | 'lance_nao_chegou_minimo'
  | 'nao_classificado_etapa_fechada'
  | 'erro_cadastro_proposta'
  | 'outro';

export const MOTIVO_PERDA_EVITAVEL_LABEL: Record<MotivoPerdaEvitavel, string> = {
  fora_de_mercado: 'Não (fora de mercado)',
  lance_nao_chegou_minimo: 'Lance não chegou ao mínimo',
  nao_classificado_etapa_fechada: 'Não classificado para a etapa fechada',
  erro_cadastro_proposta: 'Erro no cadastro da proposta',
  outro: 'Outro',
};

/** Situação da disputa: com "Homologado em" preenchido o resultado é
 *  DEFINITIVO; sem data, é PROVISÓRIO. */
export type SituacaoDisputa = 'provisoria' | 'definitiva';

export function situacaoDaDisputa(disputa: Pick<Disputa, 'homologadoEm'>): SituacaoDisputa {
  return disputa.homologadoEm ? 'definitiva' : 'provisoria';
}

export const SITUACAO_DISPUTA_LABEL: Record<SituacaoDisputa, string> = {
  provisoria: 'Provisória',
  definitiva: 'Definitiva',
};

/** Um item avulso é preenchido com `itemId`; um grupo inteiro é preenchido
 *  com `grupoId`. Nunca os dois ao mesmo tempo — ver constraint no banco
 *  (disputa_itens_item_xor_grupo, migração 021). */
export interface DisputaResultadoLinha {
  id: string;
  disputaId: string;
  itemId?: string;
  grupoId?: string;
  posicao?: number; // classificação obtida na disputa (ex.: 1, 2, 22...)
  valorFechado?: number; // unitário (item avulso) ou total (grupo)
  totalFechado?: number; // preenchido manualmente — não é mais Valor Fechado × quantidade
  resultadoItem?: ResultadoItemDisputa; // resultado deste item (migração 036)
  valorVencedor?: number; // unitário do vencedor — só quando resultadoItem = 'perdido'
  nomeVencedor?: string; // empresa vencedora — só quando resultadoItem = 'perdido'
  marcaVencedora?: string; // marca do produto vencedor (migração 065) — só em resultado de perda
  observacao?: string;
  // Campos de gestão (migração 054, 22/10):
  motivoPerdaHabilitacao?: MotivoPerdaHabilitacao; // só quando resultadoItem = 'perdido_habilitacao'
  motivoPerdaEvitavel?: MotivoPerdaEvitavel; // só quando resultadoItem = 'perdido'
  vitoriaPorConvocacao?: boolean; // só quando resultadoItem = 'ganho'
  cnpjVencedor?: string; // 14 dígitos, sem pontuação — só quando resultadoItem = 'perdido'
  /** Motivo da perda (migração 059): resultados de perda. */
  motivoPerda?: MotivoPerda;
  /** Último lance TOTAL do lote/item (migração 070). */
  valorOfertadoTotal?: number;
  /** Preço final unitário opcional por item, nas disputas por lote/grupo
   *  (migração 070): { [id do item]: valor unitário }. */
  precosUnitariosItens?: Record<string, number>;
}

export type DisputaResultadoLinhaFormData = Omit<DisputaResultadoLinha, 'id' | 'disputaId'>;

export interface Disputa {
  id: string;
  licitacaoId: string;

  dataSessaoRealizada?: string; // ISO datetime — quando a sessão de fato ocorreu
  resultado: ResultadoDisputa;
  /** Data da homologação. Vazio = resultado provisório; preenchido = definitivo (migração 054). */
  homologadoEm?: string;
  /** Situação do processo no órgão (migração 059). */
  situacaoProcesso?: SituacaoProcesso;
  acaoPendente?: AcaoPendente;
  /** ISO datetime — prazo da ação pendente. */
  prazoAcao?: string;
  /** Data da adjudicação (yyyy-mm-dd). Sai da tela no modelo novo; a coluna continua. */
  adjudicadaEm?: string;
  /** "Participamos?" — campo próprio da disputa, independente da decisão do
   *  cliente (migração 070). Vazio = disputa no modelo anterior. */
  participou?: boolean;
  /** Motivo de não participar (mesma lista do sistema — migração 064). */
  motivoNaoParticipacao?: string;
  motivoNaoParticipacaoOutro?: string;
  /** Só quando a situação é "Cancelada". */
  motivoCancelamento?: MotivoCancelamento;
  /** Selo do resultado, calculado pelo sistema a cada salvamento. */
  seloResultado?: SeloResultado;
  observacoes: string;
  linkAtaSigaPregao?: string; // link/registro da ata no app do SIGA Pregão

  itens: DisputaResultadoLinha[]; // 1 linha por item avulso ou por grupo

  criadoEm: string;
  atualizadoEm: string;
}

export type DisputaFormData = Omit<Disputa, 'id' | 'criadoEm' | 'atualizadoEm' | 'itens'> & {
  itens: DisputaResultadoLinhaFormData[];
};

// ---------------------------------------------------------------------------
// Selo do resultado (reestruturação de dez/2026) — CALCULADO, nunca digitado
// ---------------------------------------------------------------------------

export type SeloResultado = 'nao_participou' | 'cancelada' | 'aguardando' | 'ganhou' | 'parcial' | 'perdeu';

export const SELO_RESULTADO_LABEL: Record<SeloResultado, string> = {
  nao_participou: 'Não participou',
  cancelada: 'Cancelada',
  aguardando: 'Aguardando',
  ganhou: 'Ganhou',
  parcial: 'Parcial',
  perdeu: 'Perdeu',
};

/** Classe do resultado de um lote/item para o cálculo do selo. */
export type ClasseResultadoLote = 'arrematado' | 'nao_arrematado' | 'desclassificado' | 'inabilitado';

/** Traduz o resultado de um lote/item (inclusive os valores do modelo anterior)
 *  para uma das quatro classes. Devolve null quando o lote NÃO conta como
 *  disputado: resultado ainda não informado ou item fracassado/deserto/cancelado.
 *  Premissa: "perdido_habilitacao" (modelo anterior) vira Inabilitado se o
 *  motivo for de inabilitação e Desclassificado nos demais casos (inclusive
 *  "perdido em recurso" e sem motivo). */
export function classeDoResultadoLote(
  resultado?: ResultadoItemDisputa | null,
  motivoHabilitacao?: MotivoPerdaHabilitacao | null,
): ClasseResultadoLote | null {
  switch (resultado) {
    case 'arrematado':
    case 'arrematado_analise':
    case 'convocado':
    case 'ganho':
      return 'arrematado';
    case 'nao_arrematado':
    case 'perdido':
    case 'perdido_analise':
      return 'nao_arrematado';
    case 'desclassificado':
      return 'desclassificado';
    case 'inabilitado':
      return 'inabilitado';
    case 'perdido_habilitacao':
      return motivoHabilitacao && motivoHabilitacao.startsWith('inabil_') ? 'inabilitado' : 'desclassificado';
    default:
      return null;
  }
}

/** Situações que encerram o processo sem vencedor (as do modelo anterior
 *  contam como "Cancelada" no selo). */
const SITUACOES_CANCELADA: SituacaoProcesso[] = ['cancelada', 'fracassada', 'revogada', 'anulada', 'deserta'];

/** Calcula o selo do resultado. Ordem de precedência:
 *  1. participou = não            → NÃO PARTICIPOU
 *  2. situação = cancelada        → CANCELADA
 *  3. algum lote arrematado       → AGUARDANDO (situação ≠ homologada),
 *                                   GANHOU (homologada e todos arrematados) ou
 *                                   PARCIAL (homologada e só parte arrematada)
 *  4. nenhum lote arrematado      → PERDEU (inclui quem arrematou e depois foi
 *                                   desclassificado/inabilitado)
 *  Devolve null quando ainda não há lote com resultado informado.
 *  "Lotes disputados" = linhas com resultado informado, exceto item
 *  fracassado, deserto ou cancelado. */
export function calcularSeloResultado(
  disputa: Pick<Disputa, 'participou' | 'situacaoProcesso' | 'itens'>,
): SeloResultado | null {
  if (disputa.participou === false) return 'nao_participou';
  if (disputa.situacaoProcesso && SITUACOES_CANCELADA.includes(disputa.situacaoProcesso)) return 'cancelada';

  const classes = disputa.itens
    .map((i) => classeDoResultadoLote(i.resultadoItem, i.motivoPerdaHabilitacao))
    .filter((c): c is ClasseResultadoLote => c !== null);
  if (classes.length === 0) return null;

  const arrematados = classes.filter((c) => c === 'arrematado').length;
  if (arrematados === 0) return 'perdeu';
  if (disputa.situacaoProcesso !== 'homologada') return 'aguardando';
  return arrematados === classes.length ? 'ganhou' : 'parcial';
}

/** Vitória por convocação (regra nova): lote arrematado com posição final
 *  igual ou maior que 2º. Não é mais um campo digitado. */
export function ehVitoriaPorConvocacao(linha: Pick<DisputaResultadoLinha, 'resultadoItem' | 'posicao'>): boolean {
  return classeDoResultadoLote(linha.resultadoItem) === 'arrematado' && (linha.posicao ?? 0) >= 2;
}

/** Motivos de "Participamos? Não" na Disputa (lista própria da Disputa; não é a lista que o
 *  cliente vê ao recusar). "outro" abre o campo de observação. Migração 075. */
export const MOTIVOS_NAO_PARTICIPACAO_DISPUTA = [
  { chave: 'sem_cadastro_portal', rotulo: 'Sem cadastro no portal' },
  { chave: 'licitacao_nao_cadastrada', rotulo: 'Licitação não cadastrada' },
  { chave: 'suspensa', rotulo: 'Suspensa' },
  { chave: 'outro', rotulo: 'Outros' },
] as const;

/** Rótulo do motivo da Disputa; devolve vazio se a chave não é uma das novas. */
export function rotuloMotivoDisputa(chave: string | undefined | null): string {
  return MOTIVOS_NAO_PARTICIPACAO_DISPUTA.find((m) => m.chave === chave)?.rotulo ?? '';
}
