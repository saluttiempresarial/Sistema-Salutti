// src/pages/admin/licitacoes/LicitacaoFormModal.tsx
//
// Formulário de criação/edição de Licitação — originalmente construído a
// partir da Especificação Funcional v2.1, seção 4.2, com 5 abas. Reordenado
// e ampliado para 7 em 25/09, a partir do documento
// "Estrutura_Tela_Exigencias_Edital_SALUTTI_Final.docx":
//   1. Informações Gerais
//   2. Habilitação      (agora um checklist — ver tipos em licitacao.ts)
//   3. Declarações       (nova)
//   4. Condições Comerciais
//   5. Outras Exigências (nova — mapeada da seção "Aceitação do Produto" do documento)
//   6. Itens
//   7. Ponto de Atenção
//
// O campo "Cliente vinculado" e "Status" não fazem parte de nenhuma das 7
// abas descritas na spec, mas são necessários para o fluxo de atribuição de
// licitações a clientes (seção 2.1/6.1) — foram colocados na Aba 1.
//
// Usa os componentes genéricos do projeto (Modal, Tabs, TextField,
// SelectField, TextAreaField, CheckboxField, Button).
//
// PROP "carregando": true enquanto a página busca o registro completo
// (grupos/itens) via licitacaoService.buscarPorId() antes de abrir em modo
// edição — a listagem não traz esses dados, por design. Mostra um estado
// simples de carregamento no lugar do formulário enquanto isso acontece.

import { useEffect, useState, ReactNode } from 'react';
import { Modal } from '../../../components/Modal';
import { Tabs } from '../../../components/Tabs';
import { TextField } from '../../../components/TextField';
import { SelectField } from '../../../components/SelectField';
import { TextAreaField } from '../../../components/TextAreaField';
import { CheckboxField } from '../../../components/CheckboxField';
import { Button } from '../../../components/Button';
import {
  Licitacao,
  LicitacaoFormData,
  StatusLicitacao,
  STATUS_LICITACAO_LABEL,
  FormaPagamento,
  FORMA_PAGAMENTO_LABEL,
  ModalidadeLicitacao,
  MODALIDADE_LICITACAO_LABEL,
  MODALIDADE_LICITACAO_DESCRICAO,
  ESFERA_LICITACAO_LABEL,
  EsferaLicitacao,
  ORIGEM_VERBA_LICITACAO_LABEL,
  OrigemVerbaLicitacao,
  BASE_LEGAL_LICITACAO_LABEL,
  BaseLegalLicitacao,
  ParticipacaoLicitacao,
  PARTICIPACAO_LICITACAO_LABEL,
  PARTICIPACAO_LICITACAO_DESCRICAO,
  EstruturaLicitacao,
  ESTRUTURA_LICITACAO_LABEL,
  TipoContratacaoLicitacao,
  TIPO_CONTRATACAO_LICITACAO_LABEL,
  ProcedimentoLicitacao,
  PROCEDIMENTO_LICITACAO_LABEL,
  Habilitacao,
  CondicoesComerciais,
  ItemLicitacao,
  ComponenteItem,
  MAX_COMPONENTES_ITEM,
  GrupoItens,
  DECISAO_CLIENTE_LABEL,
  ItemChecklistExigencia,
  StatusExigencia,
  criarChecklistVazio,
  criarHabilitacaoVazia,
  DECLARACOES_ITENS,
  OUTRAS_EXIGENCIAS_ITENS,
  OBJETOS_LICITACAO,
  TipoObjeto,
  tipoDoObjeto,
  listasDeExigencias,
  converterChecklists,
  itemEhOpcional,
  rotulosCondicoes,
  SubcontratacaoServico,
  SUBCONTRATACAO_SERVICO_LABEL,
  CRITERIOS_JULGAMENTO,
  SUBCONTRATACAO_SERVICO_DESCRICAO,
  FICHA_TECNICA_CAMPOS,
  fichaTecnicaVazia,
  normalizarFichaTecnica,
} from '../../../types/licitacao';
import { clienteService } from '../../../services/clienteService';
import { PorteEmpresa } from '../../../types/cliente';
import { textoDosMotivos } from '../../../types/motivoNaoParticipacao';
import {
  licitacaoDocumentoService,
  LIMITE_TAMANHO_DOCUMENTO_BYTES,
  type DocumentoEdital,
} from '../../../services/licitacaoDocumentoService';
import { abrirDocumentoEdital, formatarTamanhoArquivo } from '../../../components/DocumentosEdital';
import { calcularPrazoInterno, formatarDataHora, formatarMoeda, classificarUrgenciaPrazo } from '../../../utils/prazoUtils';
import {
  condicoesComerciaisFaltando,
  BANCO_OUTROS,
  BANCOS_RECEBIMENTO,
  bancoEmOutros,
  idsItensComNumeroRepetido,
  normalizarCapag,
  extrairKm,
  numerosDeGrupoRepetidos,
  OPCOES_CAPAG,
  permissoesDaEstrutura,
  valorCampoKm,
} from '../../../utils/licitacaoCampos';
import {
  totalReferenciaItem,
  totalReferenciaGrupo,
  totalReferenciaOportunidade,
  limiteAbsolutoProposta,
} from '../../../utils/licitacaoCalculos';
import { CampoDataHora } from '../../../components/CampoDataHora';
// Funções de formatação/conversão numérica BR (vírgula decimal, ponto de
// milhar) — centralizadas aqui (02/10) para não ficarem duplicadas entre
// este arquivo e PropostaComercialCards.tsx, o que já causou um bug real
// (ver comentário no próprio utilitário).
import { numeroParaCampoDecimal, campoParaNumeroDecimal, aplicarMascaraAoDigitar } from '../../../utils/formatoNumerico';
// Importação de edital por IA (05/10, a pedido do Márcio) — pré-preenche o
// formulário a partir do PDF do edital; nunca grava sozinha, sempre fica
// como rascunho para o Admin/Analista revisar e confirmar antes de salvar.
import { editalIaService } from '../../../services/editalIaService';
// Importação por JSON (12/11): o analista cola o resultado do "Prompt SALUTTI –
// Importação para o Sistema"; o formulário é pré-preenchido como rascunho.
import { lerImportacaoEditalJson } from '../../../utils/importacaoEditalJson';
import { familiaProdutoService, FamiliaProduto } from '../../../services/familiaProdutoService';
import { ESTADOS_BRASIL, ibgeService, normalizarNomeLocal } from '../../../services/ibgeService';
import type { ExtracaoEditalIA, ItemChecklistExtraidoIA } from '../../../types/extracaoEditalIA';

// Balão "ⓘ" com a explicação de cada exigência dos checklists (texto do
// Guia de Exigências do Edital — ver src/data/explicacaoExigencias.ts).
import { InfoTooltip } from '../../../components/InfoTooltip';
import { formatarCnpj, somenteDigitosCnpj } from '../../../utils/cnpj';
import { explicacaoDaExigencia } from '../../../data/explicacaoExigencias';
import { SeletorUnidadeMedida } from '../../../components/SeletorUnidadeMedida';

// Chave geral da importação de edital por IA. Mantida em false enquanto a
// função extrair-edital-ia não estiver publicada (falta chave da API +
// deploy). Para reativar: troque para true — nada mais precisa mudar.
const IMPORTACAO_EDITAL_IA_ATIVA = false;

// Opção própria da lista "Recebimento em qual banco": quando o edital não define
// o banco, o analista escolhe "Não exigido" e o sistema não pede o nome de outro banco.
const BANCO_NAO_EXIGIDO = 'Não exigido';

// Monta a lista de abas com a contagem de itens de checklist ainda sem
// marcação (Exigido/Não exigido) ao lado do nome — para o Analista ver de
// longe onde falta preencher, sem precisar entrar em cada aba. O item
// "Outras" de cada seção não entra nessa contagem (ver itensPendentes).
// A aba "Outras Exigências" some quando a licitação é de Serviços (a planilha de
// serviços não tem essa seção).
function construirTabs(
  pendentesHabilitacao: number,
  pendentesDeclaracoes: number,
  pendentesOutras: number,
  mostrarOutras: boolean,
  faltandoComerciais: number
) {
  const comContagem = (label: string, pendentes: number) => (pendentes > 0 ? `${label} (${pendentes})` : label);
  return [
    { id: 'gerais', label: 'Informações Gerais' },
    { id: 'habilitacao', label: comContagem('Habilitação', pendentesHabilitacao) },
    { id: 'declaracoes', label: comContagem('Declarações', pendentesDeclaracoes) },
    { id: 'comerciais', label: comContagem('Cond. Comerciais', faltandoComerciais) },
    ...(mostrarOutras ? [{ id: 'outras', label: comContagem('Outras Exigências', pendentesOutras) }] : []),
    { id: 'itens', label: 'Itens' },
    { id: 'ficha', label: 'Ficha técnica' },
    { id: 'atencao', label: 'Ponto de Atenção' },
  ];
}

// Um item conta como "pendente" quando ainda não foi marcado Exigido/Não
// exigido — exceto o item "Outras" de cada seção (em Serviços, "Outros
// requisitos"), que é sempre opcional (o Analista só usa se o edital tiver
// alguma exigência fora da lista fixa) e nunca bloqueia o salvamento.
function itensPendentes(itens: ItemChecklistExigencia[]): ItemChecklistExigencia[] {
  return itens.filter((item) => item.status == null && !itemEhOpcional(item));
}

function gerarIdLocal(prefixo: string): string {
  return `${prefixo}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

// Rascunho local (só no navegador) do formulário de NOVA licitação — não
// se aplica à edição de uma licitação já existente (essa já está salva de
// verdade no banco). Guarda automaticamente enquanto a pessoa digita, para
// não perder o preenchimento se ela precisar sair da página no meio.
const CHAVE_RASCUNHO_NOVA_LICITACAO = 'salutti:rascunho-nova-licitacao';

function lerRascunhoSalvo(): LicitacaoFormData | null {
  try {
    const bruto = window.localStorage.getItem(CHAVE_RASCUNHO_NOVA_LICITACAO);
    return bruto ? (JSON.parse(bruto) as LicitacaoFormData) : null;
  } catch {
    return null;
  }
}

function salvarRascunho(dados: LicitacaoFormData) {
  try {
    window.localStorage.setItem(CHAVE_RASCUNHO_NOVA_LICITACAO, JSON.stringify(dados));
  } catch {
    // Armazenamento cheio ou indisponível (modo privado, etc.) — o
    // rascunho é só uma conveniência, não é crítico falhar silenciosamente.
  }
}

function limparRascunho() {
  try {
    window.localStorage.removeItem(CHAVE_RASCUNHO_NOVA_LICITACAO);
  } catch {
    // idem acima
  }
}

/** Converte um ISO string (UTC, como salvo no banco/estado) para o formato
 *  "AAAA-MM-DDTHH:mm" que o input datetime-local espera, respeitando o
 *  fuso horário LOCAL do navegador — ao contrário de um slice() direto no
 *  ISO (que pega a hora em UTC e "engana" o campo, fazendo 09:30 local
 *  aparecer como 12:30 depois de salvo, no fuso do Brasil UTC-3). */
function paraInputDatetimeLocal(isoString?: string): string {
  if (!isoString) return '';
  const data = new Date(isoString);
  if (Number.isNaN(data.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${data.getFullYear()}-${pad(data.getMonth() + 1)}-${pad(data.getDate())}T${pad(data.getHours())}:${pad(data.getMinutes())}`;
}

function criarFormularioVazio(): LicitacaoFormData {
  return {
    dataLicitacao: '',
    portal: '',
    objeto: '',
    numeroPregao: '',
    orgao: '',
    estado: '',
    municipio: '',
    distanciaMatriz: '',
    modalidade: '',
    formaDisputa: '',
    modoDisputa: '',
    participacao: '',
    estrutura: '',
    tipoContratacao: '',
    procedimento: '',
    capag: '',
    linkEdital: '',
    nomesArquivosEdital: [] as string[],
    valorTotalLicitacao: undefined,

    clienteId: '',
    status: 'pendente',

    habilitacao: criarHabilitacaoVazia(),
    declaracoes: criarChecklistVazio(DECLARACOES_ITENS),

    condicoesComerciais: {
      formaPagamento: 'credito_conta',
      recebimentoBanco: '',
      possuiGarantias: false,
      localEntrega: '',
    },

    outrasExigencias: criarChecklistVazio(OUTRAS_EXIGENCIAS_ITENS),

    pontosAtencao: '',

    fichaTecnica: fichaTecnicaVazia(),

    grupos: [],
    itens: [],

    decisaoCliente: 'pendente',
    cobrarFrete: false,
    statusProposta: 'rascunho',

    // Nova licitação sempre começa com o prazo de proposta no fluxo
    // automático (não liberado manualmente) — ver prazoPropostaLiberado em
    // licitacao.ts.
    prazoPropostaLiberado: false,

    observacoes: '',
  };
}

// Garante que uma licitação carregada do banco (edição) ou de um rascunho
// antigo salvo no navegador tenha o formato novo de checklist. Licitações
// cadastradas antes de 25/09 não têm esses campos (ou têm o formato antigo,
// de texto livre) — decisão tomada com o Márcio: elas reabrem com o
// checklist em branco, em vez de quebrar a tela ou tentar migrar o texto
// livre automaticamente.
//
// Um array VAZIO conta como "ainda não preenchido", não como "checklist
// legitimamente sem itens" — os itens de cada seção são fixos (vêm de
// HABILITACAO_JURIDICA_ITENS etc.), então o app nunca produz um checklist
// com 0 itens por conta própria. Um array vazio normalmente significa que a
// coluna do banco ainda não existe (migração 018 não rodada) ou veio
// nula — nos dois casos, a solução é semear com os itens fixos da seção,
// não deixar a tabela em branco.
function estaPreenchido(valor: unknown): valor is ItemChecklistExigencia[] {
  return Array.isArray(valor) && valor.length > 0;
}

// O tipo de objeto define quais itens fixos semeiam uma seção ainda vazia.
function normalizarHabilitacao(valor: unknown, tipo: TipoObjeto): Habilitacao {
  const h = (valor ?? {}) as Partial<Habilitacao>;
  const listas = listasDeExigencias(tipo);
  return {
    juridica: estaPreenchido(h.juridica) ? h.juridica : criarChecklistVazio(listas.juridica),
    fiscalSocialTrabalhista: estaPreenchido(h.fiscalSocialTrabalhista)
      ? h.fiscalSocialTrabalhista
      : criarChecklistVazio(listas.fiscalSocialTrabalhista),
    economicoFinanceira: estaPreenchido(h.economicoFinanceira)
      ? h.economicoFinanceira
      : criarChecklistVazio(listas.economicoFinanceira),
    tecnica: estaPreenchido(h.tecnica) ? h.tecnica : criarChecklistVazio(listas.tecnica),
  };
}

function normalizarChecklistCampo(
  valor: unknown,
  definicao: ReadonlyArray<{ id: string; label: string }>
): ItemChecklistExigencia[] {
  return estaPreenchido(valor) ? valor : criarChecklistVazio(definicao);
}

// Aplica o que a IA extraiu do edital sobre um checklist em branco (lista
// fixa de ids/labels) — só ids que batem com a lista fixa são aplicados;
// qualquer id desconhecido devolvido pela IA é ignorado (a validação na
// Edge Function já devia ter barrado isso, mas o front-end não confia
// cegamente). Itens não mencionados na extração ficam sem status, como se
// o formulário tivesse acabado de ser criado — aguardando revisão manual.
function mesclarChecklistComExtracao(
  checklistVazio: ItemChecklistExigencia[],
  itensExtraidos: ItemChecklistExtraidoIA[] | undefined
): ItemChecklistExigencia[] {
  if (!itensExtraidos || itensExtraidos.length === 0) return checklistVazio;
  const porId = new Map(itensExtraidos.map((item) => [item.id, item]));
  return checklistVazio.map((item) => {
    const extraido = porId.get(item.id);
    if (!extraido) return item;
    return { ...item, status: extraido.status, detalhamento: extraido.detalhamento };
  });
}

const MOTIVOS_ALTERACAO = [
  { value: 'Alteração de data', label: 'Alteração de data' },
  { value: 'Alteração de cliente', label: 'Alteração de cliente' },
  { value: 'Exclusão de item a pedido do cliente', label: 'Exclusão de item a pedido do cliente' },
  { value: 'Outros', label: 'Outros' },
];

/** O que o formulário devolve além dos dados da licitação (22/10):
 *  motivoAlteracao é obrigatório quando a licitação já foi liberada ao cliente. */
export interface OpcoesSalvarLicitacao {
  motivoAlteracao?: string;
  /** Liberação do prazo do Cliente (09/11/2026): ISO da data/hora até a qual
   *  este cliente pode preencher a proposta. Ausente = não mexer. */
  liberarPrazoAte?: string;
  /** Retira a liberação feita antes (volta ao prazo automático). */
  removerLiberacaoPrazo?: boolean;
  /** Cadastro para várias empresas (17/11/2026): ids das empresas extras marcadas
   *  na Vinculação. A página cria uma licitação separada para cada uma delas. */
  clientesAdicionaisIds?: string[];
  /** Documentos do edital (23/11/2026): arquivos novos a enviar para o Storage. */
  arquivosEdital?: File[];
  /** Ids de documentos já gravados que o usuário removeu da lista (só na edição). */
  documentosRemovidosIds?: string[];
}

interface LicitacaoFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (dados: LicitacaoFormData, opcoes: OpcoesSalvarLicitacao) => Promise<void>;
  licitacaoEmEdicao?: Licitacao | null;
  /** true enquanto a página está buscando o registro completo (grupos/itens)
   *  antes de abrir em modo edição — mostra um estado de carregamento no
   *  lugar do formulário. Opcional: se omitida, o formulário renderiza
   *  normalmente assim que `licitacaoEmEdicao` chegar. */
  carregando?: boolean;
}

// Agrupa um bloco de campos da aba "Informações Gerais" num card com título —
// só reorganização visual (02/10, a pedido do Márcio), nenhum campo foi
// adicionado, removido ou teve sua lógica alterada.
function SecaoFormulario({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <div className="rounded-xl border border-ink-soft/15 p-4">
      <p className="mb-3.5 font-body text-sm font-semibold text-ink">{titulo}</p>
      <div className="grid grid-cols-2 gap-4">{children}</div>
    </div>
  );
}

export function LicitacaoFormModal({ isOpen, onClose, onSave, licitacaoEmEdicao, carregando: carregandoDados }: LicitacaoFormModalProps) {
  const [abaAtiva, setAbaAtiva] = useState('gerais');
  const [form, setForm] = useState<LicitacaoFormData>(criarFormularioVazio());
  const [salvando, setSalvando] = useState(false);
  // Para licitação já liberada ao cliente: motivo da alteração — ver OpcoesSalvarLicitacao.
  const [motivoAlteracao, setMotivoAlteracao] = useState('');
  const [motivoOpcao, setMotivoOpcao] = useState('');
  const [erroMotivo, setErroMotivo] = useState(false);
  // Liberação do prazo do Cliente: 'AAAA-MM-DDTHH:mm' (hora local) ou ''.
  const [liberarPrazoTexto, setLiberarPrazoTexto] = useState('');
  const [mostrarLiberarPrazo, setMostrarLiberarPrazo] = useState(false);
  // 15/12/2026: o aviso "nunca altere a data da licitação" só aparece quando a pessoa clica
  // no campo da data (e a licitação já está cadastrada).
  const [avisoDataAberto, setAvisoDataAberto] = useState(false);
  const [removerLiberacaoPrazo, setRemoverLiberacaoPrazo] = useState(false);
  const [clientes, setClientes] = useState<Array<{ value: string; label: string; porte: PorteEmpresa }>>([]);
  const [rascunhoRestaurado, setRascunhoRestaurado] = useState(false);
  // Texto exibido no campo "Valor total da licitação" — separado do número
  // em `form.valorTotalLicitacao` porque um <input type="number"> nativo
  // não aceita o padrão brasileiro (ponto de milhar + vírgula decimal): a
  // pessoa digitava "4.575.501,40" e o navegador silenciosamente descartava
  // os separadores extras, salvando um valor completamente errado (ex.:
  // 4,58) sem nenhum aviso. Ver numeroParaCampoDecimal/campoParaNumeroDecimal.
  const [valorTotalTexto, setValorTotalTexto] = useState('');
  // Texto dos campos "Valor (R$)" / "Percentual (%)" do Intervalo de
  // lances — mesmo motivo do valorTotalTexto acima (BR-mask em vez de
  // <input type="number"> nativo). Só um dos dois é mostrado por vez,
  // conforme tipoIntervaloLances.
  const [valorIntervaloLancesTexto, setValorIntervaloLancesTexto] = useState('');
  const [percentualIntervaloLancesTexto, setPercentualIntervaloLancesTexto] = useState('');
  // Campos "clicar para escrever": só viram caixa de digitação quando o
  // analista/admin clica no valor; ao sair do campo, voltam a ser texto.
  const [editandoValorIntervaloLances, setEditandoValorIntervaloLances] = useState(false);
  const [editandoPercentualIntervaloLances, setEditandoPercentualIntervaloLances] = useState(false);
  // Mensagem exibida quando o Analista tenta salvar sem marcar algum item
  // do checklist (Habilitação/Declarações/Outras Exigências) — ver
  // handleSalvar.
  const [erroChecklist, setErroChecklist] = useState<string | null>(null);
  // Importação de edital por IA — ver editalIaService.ts. "importando" cobre
  // tanto o upload do PDF quanto a chamada à Edge Function (uma única
  // operação do ponto de vista do Analista). "camposComBaixaConfianca" vem
  // da própria extração e vira o aviso "confira com atenção" depois de
  // aplicada; fica vazio antes da primeira importação ou após descartada.
  const [importandoEdital, setImportandoEdital] = useState(false);
  const [erroImportacaoEdital, setErroImportacaoEdital] = useState<string | null>(null);
  const [camposComBaixaConfianca, setCamposComBaixaConfianca] = useState<string[]>([]);
  // Importação por JSON colado (12/11): painel aberto, texto colado, erro de
  // leitura e avisos do que foi ignorado ou corrigido na importação.
  const [painelImportacaoAberto, setPainelImportacaoAberto] = useState(false);
  const [textoImportacao, setTextoImportacao] = useState('');
  const [erroImportacaoJson, setErroImportacaoJson] = useState<string | null>(null);
  const [avisosImportacao, setAvisosImportacao] = useState<string[]>([]);
  // 16/12/2026: campos obrigatórios vazios só ficam em vermelho depois de uma importação
  // (JSON ou leitura do edital), para mostrar o que a importação não conseguiu preencher.
  const [destacarFaltantes, setDestacarFaltantes] = useState(false);
  // Cadastro para várias empresas (17/11/2026): só em licitação nova. Cada empresa
  // extra marcada recebe uma licitação própria (cópia), com proposta, disputa e
  // resultado independentes.
  const [clientesAdicionaisIds, setClientesAdicionaisIds] = useState<string[]>([]);
  const [buscaClienteAdicional, setBuscaClienteAdicional] = useState('');
  // "Cadastrar também para outras empresas?" Sim/Não. Padrão Não: a lista de empresas só abre com Sim.
  const [cadastrarOutrasEmpresas, setCadastrarOutrasEmpresas] = useState(false);

  // Documentos do edital (23/11/2026): obrigatório ter ao menos 1 arquivo. Os
  // arquivos novos só sobem para o Storage depois que a licitação é salva
  // (a página faz isso); os já gravados vêm do banco e podem ser removidos.
  const [arquivosNovos, setArquivosNovos] = useState<File[]>([]);
  const [documentosExistentes, setDocumentosExistentes] = useState<DocumentoEdital[]>([]);
  const [documentosRemovidosIds, setDocumentosRemovidosIds] = useState<string[]>([]);
  const [carregandoDocumentos, setCarregandoDocumentos] = useState(false);
  const [erroCarregarDocumentos, setErroCarregarDocumentos] = useState<string | null>(null);
  const [avisoArquivos, setAvisoArquivos] = useState<string | null>(null);
  const idLicitacaoEmEdicao = licitacaoEmEdicao?.id;
  const documentosMantidos = documentosExistentes.filter((d) => !documentosRemovidosIds.includes(d.id));
  const totalDocumentos = documentosMantidos.length + arquivosNovos.length;

  useEffect(() => {
    setArquivosNovos([]);
    setDocumentosRemovidosIds([]);
    setAvisoArquivos(null);
    setErroCarregarDocumentos(null);
    if (!isOpen || !idLicitacaoEmEdicao) {
      setDocumentosExistentes([]);
      return;
    }
    let ativo = true;
    setCarregandoDocumentos(true);
    licitacaoDocumentoService
      .listar(idLicitacaoEmEdicao)
      .then((lista) => {
        if (ativo) setDocumentosExistentes(lista);
      })
      .catch((e) => {
        if (ativo) setErroCarregarDocumentos(e instanceof Error ? e.message : 'Não foi possível carregar os documentos do edital.');
      })
      .finally(() => {
        if (ativo) setCarregandoDocumentos(false);
      });
    return () => {
      ativo = false;
    };
  }, [isOpen, idLicitacaoEmEdicao]);

  function adicionarArquivosEdital(lista: FileList | null) {
    if (!lista) return;
    const escolhidos = Array.from(lista);
    const grandes = escolhidos.filter((a) => a.size > LIMITE_TAMANHO_DOCUMENTO_BYTES);
    const vazios = escolhidos.filter((a) => a.size === 0);
    const avisos: string[] = [];
    if (grandes.length > 0) avisos.push(`Passam do limite de 50 MB e não foram adicionados: ${grandes.map((a) => a.name).join(', ')}.`);
    if (vazios.length > 0) avisos.push(`Estão vazios e não foram adicionados: ${vazios.map((a) => a.name).join(', ')}.`);
    setAvisoArquivos(avisos.length > 0 ? avisos.join(' ') : null);
    const validos = escolhidos.filter((a) => a.size > 0 && a.size <= LIMITE_TAMANHO_DOCUMENTO_BYTES);
    setArquivosNovos((atuais) => {
      const chaves = new Set(atuais.map((a) => `${a.name}|${a.size}`));
      return [...atuais, ...validos.filter((a) => !chaves.has(`${a.name}|${a.size}`))];
    });
  }

  async function abrirDocumentoExistente(documento: DocumentoEdital) {
    try {
      await abrirDocumentoEdital(documento);
    } catch (e) {
      setAvisoArquivos(e instanceof Error ? e.message : 'Não foi possível abrir o arquivo.');
    }
  }
  const clienteEhDemais = clientes.find((c) => c.value === form.clienteId)?.porte === 'demais';

  // Municípios do estado selecionado (API do IBGE, ver ibgeService.ts). Se a
  // API estiver fora do ar, o campo Município volta a ser texto livre para
  // não travar o cadastro.
  const [municipios, setMunicipios] = useState<string[]>([]);
  const [carregandoMunicipios, setCarregandoMunicipios] = useState(false);
  const [erroMunicipios, setErroMunicipios] = useState(false);

  useEffect(() => {
    if (!isOpen || !form.estado) {
      setMunicipios([]);
      setErroMunicipios(false);
      return;
    }
    let cancelado = false;
    setCarregandoMunicipios(true);
    setErroMunicipios(false);
    ibgeService
      .listarMunicipios(form.estado)
      .then((lista) => {
        if (cancelado) return;
        setMunicipios(lista);
        // Valor vindo do banco ou da IA pode estar com caixa/acento diferente
        // ("sp", "SAO PAULO"): padroniza para o nome oficial quando achar.
        setForm((atual) => {
          if (!atual.municipio) return atual;
          const oficial = lista.find((m) => normalizarNomeLocal(m) === normalizarNomeLocal(atual.municipio));
          return oficial && oficial !== atual.municipio ? { ...atual, municipio: oficial } : atual;
        });
      })
      .catch(() => {
        if (cancelado) return;
        setMunicipios([]);
        setErroMunicipios(true);
      })
      .finally(() => {
        if (!cancelado) setCarregandoMunicipios(false);
      });
    return () => {
      cancelado = true;
    };
  }, [isOpen, form.estado]);

  // Famílias de produto do cliente selecionado (usadas nos relatórios). A
  // lista é sempre a do cliente da licitação: se o cliente muda, recarrega.
  const [familias, setFamilias] = useState<FamiliaProduto[]>([]);
  const [erroFamilias, setErroFamilias] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen || !form.clienteId) {
      setFamilias([]);
      setErroFamilias(null);
      return;
    }
    let cancelado = false;
    familiaProdutoService
      .listarAtivasPorCliente(form.clienteId)
      .then((lista) => {
        if (cancelado) return;
        setFamilias(lista);
        setErroFamilias(null);
      })
      .catch((e) => {
        if (cancelado) return;
        setFamilias([]);
        setErroFamilias(e instanceof Error ? e.message : 'Não foi possível carregar as famílias.');
      });
    return () => {
      cancelado = true;
    };
  }, [isOpen, form.clienteId]);

  async function criarFamilia(nome: string): Promise<FamiliaProduto> {
    const nova = await familiaProdutoService.criar(form.clienteId, nome);
    setFamilias((atual) =>
      atual.some((f) => f.id === nova.id)
        ? atual
        : [...atual, nova].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
    );
    return nova;
  }

  useEffect(() => {
    if (!isOpen) return;
    setAbaAtiva('gerais');
    setErroChecklist(null);
    setMotivoAlteracao('');
    setMotivoOpcao('');
    setErroMotivo(false);
    setRemoverLiberacaoPrazo(false);
    {
      const liberadaAte =
        licitacaoEmEdicao?.prazoPropostaLiberado && licitacaoEmEdicao.prazoPropostaLiberadoAte
          ? licitacaoEmEdicao.prazoPropostaLiberadoAte
          : undefined;
      setLiberarPrazoTexto(paraInputDatetimeLocal(liberadaAte));
      setMostrarLiberarPrazo(!!liberadaAte);
      setAvisoDataAberto(false);
      setDestacarFaltantes(false);
    }

    if (licitacaoEmEdicao) {
      // Editando uma licitação existente — rascunho local não se aplica.
      setForm({
        ...licitacaoEmEdicao,
        habilitacao: normalizarHabilitacao(licitacaoEmEdicao.habilitacao, tipoDoObjeto(licitacaoEmEdicao.objeto)),
        declaracoes: normalizarChecklistCampo(
          licitacaoEmEdicao.declaracoes,
          listasDeExigencias(tipoDoObjeto(licitacaoEmEdicao.objeto)).declaracoes
        ),
        outrasExigencias: normalizarChecklistCampo(
          licitacaoEmEdicao.outrasExigencias,
          listasDeExigencias(tipoDoObjeto(licitacaoEmEdicao.objeto)).outras
        ),
      });
      setValorTotalTexto(numeroParaCampoDecimal(licitacaoEmEdicao.valorTotalLicitacao, 10, 2));
      setValorIntervaloLancesTexto(
        numeroParaCampoDecimal(licitacaoEmEdicao.condicoesComerciais.valorIntervaloLances, 4, 2)
      );
      setPercentualIntervaloLancesTexto(
        numeroParaCampoDecimal(licitacaoEmEdicao.condicoesComerciais.percentualIntervaloLances, 4)
      );
      setRascunhoRestaurado(false);
      return;
    }

    // Nova licitação: se existir um rascunho salvo no navegador, restaura.
    const rascunho = lerRascunhoSalvo();
    if (rascunho) {
      setForm({
        ...rascunho,
        // Rascunhos salvos antes da Ficha técnica (18/12/2026) não têm o campo.
        fichaTecnica: normalizarFichaTecnica(rascunho.fichaTecnica),
        habilitacao: normalizarHabilitacao(rascunho.habilitacao, tipoDoObjeto(rascunho.objeto)),
        declaracoes: normalizarChecklistCampo(rascunho.declaracoes, listasDeExigencias(tipoDoObjeto(rascunho.objeto)).declaracoes),
        outrasExigencias: normalizarChecklistCampo(rascunho.outrasExigencias, listasDeExigencias(tipoDoObjeto(rascunho.objeto)).outras),
      });
      setValorTotalTexto(numeroParaCampoDecimal(rascunho.valorTotalLicitacao, 10, 2));
      setValorIntervaloLancesTexto(numeroParaCampoDecimal(rascunho.condicoesComerciais.valorIntervaloLances, 4, 2));
      setPercentualIntervaloLancesTexto(
        numeroParaCampoDecimal(rascunho.condicoesComerciais.percentualIntervaloLances, 4)
      );
      setRascunhoRestaurado(true);
    } else {
      setForm(criarFormularioVazio());
      setValorTotalTexto('');
      setValorIntervaloLancesTexto('');
      setPercentualIntervaloLancesTexto('');
      setRascunhoRestaurado(false);
    }
  }, [isOpen, licitacaoEmEdicao]);

  // Salva o formulário no navegador a cada mudança (só em modo "nova
  // licitação" — editar uma já existente não usa rascunho local). Um
  // pequeno atraso evita gravar a cada tecla digitada.
  useEffect(() => {
    if (!isOpen || licitacaoEmEdicao) return;
    const temConteudo =
      form.portal || form.numeroPregao || form.orgao || form.objeto || form.dataLicitacao || form.itens.length > 0;
    if (!temConteudo) return;
    const timer = window.setTimeout(() => salvarRascunho(form), 500);
    return () => window.clearTimeout(timer);
  }, [form, isOpen, licitacaoEmEdicao]);

  function descartarRascunho() {
    limparRascunho();
    setForm(criarFormularioVazio());
    setValorTotalTexto('');
    setRascunhoRestaurado(false);
  }

  useEffect(() => {
    if (!isOpen) return;
    let ativo = true;
    // 200 cobre a carteira inteira sem precisar de paginação aqui — a
    // lista de clientes deste seletor não costuma passar disso.
    clienteService.list({ page: 1, pageSize: 200 }).then((resultado) => {
      if (!ativo) return;
      setClientes(resultado.data.map((c) => ({ value: c.id, label: c.empresa.nomeFantasia, porte: c.empresa.porte })));
    });
    return () => {
      ativo = false;
    };
  }, [isOpen]);

  // Ao fechar o formulário, as empresas extras marcadas são esquecidas.
  useEffect(() => {
    if (!isOpen) {
      setClientesAdicionaisIds([]);
      setBuscaClienteAdicional('');
      setCadastrarOutrasEmpresas(false);
    }
  }, [isOpen]);

  function alternarClienteAdicional(id: string) {
    setClientesAdicionaisIds((atuais) => (atuais.includes(id) ? atuais.filter((x) => x !== id) : [...atuais, id]));
  }

  function atualizarCampo<K extends keyof LicitacaoFormData>(campo: K, valor: LicitacaoFormData[K]) {
    setForm((atual) => ({ ...atual, [campo]: valor }));
  }

  // Atualiza um item de uma das 4 subseções de Habilitação (juridica,
  // fiscalSocialTrabalhista, economicoFinanceira, tecnica) pelo seu id.
  function atualizarItemHabilitacao(
    subsecao: keyof Habilitacao,
    id: string,
    patch: Partial<Pick<ItemChecklistExigencia, 'status' | 'detalhamento'>>
  ) {
    setForm((atual) => ({
      ...atual,
      habilitacao: {
        ...atual.habilitacao,
        [subsecao]: atual.habilitacao[subsecao].map((item) =>
          item.id === id ? { ...item, ...patch } : item
        ),
      },
    }));
  }

  // Mesma lógica acima, para os checklists de Declarações e Outras
  // Exigências — que ficam direto na raiz do formulário, não dentro de
  // Habilitação.
  function atualizarItemChecklist(
    campo: 'declaracoes' | 'outrasExigencias',
    id: string,
    patch: Partial<Pick<ItemChecklistExigencia, 'status' | 'detalhamento'>>
  ) {
    setForm((atual) => ({
      ...atual,
      [campo]: atual[campo].map((item) => (item.id === id ? { ...item, ...patch } : item)),
    }));
  }

  function atualizarCondicoes<K extends keyof CondicoesComerciais>(campo: K, valor: CondicoesComerciais[K]) {
    setForm((atual) => ({ ...atual, condicoesComerciais: { ...atual.condicoesComerciais, [campo]: valor } }));
  }

  // --- Aba 5 — Itens: grupos e itens ------------------------------------

  // Depois de adicionar item ou grupo, rola até ele e põe o cursor no campo
  // do número — assim dá para digitar direto, sem procurar o item novo.
  function focarNovo(seletor: string) {
    window.setTimeout(() => {
      const alvo = document.querySelector<HTMLElement>(seletor);
      if (!alvo) return;
      alvo.scrollIntoView({ behavior: 'smooth', block: 'center' });
      const campo = alvo.matches('input') ? alvo : alvo.querySelector<HTMLElement>('input');
      campo?.focus({ preventScroll: true });
    }, 60);
  }

  function adicionarGrupo() {
    const numero = String(form.grupos.length + 1);
    const novoGrupo: GrupoItens = { id: gerarIdLocal('grp'), numero, nome: `Grupo ${numero}` };
    setForm((atual) => ({ ...atual, grupos: [...atual.grupos, novoGrupo] }));
    focarNovo(`[data-foco-grupo="${novoGrupo.id}"]`);
  }

  function renumerarGrupo(id: string, numero: string) {
    setForm((atual) => ({
      ...atual,
      grupos: atual.grupos.map((g) => (g.id === id ? { ...g, numero } : g)),
    }));
  }

  function renomearGrupo(id: string, nome: string) {
    setForm((atual) => ({
      ...atual,
      grupos: atual.grupos.map((g) => (g.id === id ? { ...g, nome } : g)),
    }));
  }

  // Exclusividade ME/EPP (Microempresa e Empresa de Pequeno Porte) por grupo
  // (regra confirmada em 26/11/2026): o grupo é TODO exclusivo ou TODO ampla
  // concorrência. A marca continua gravada item a item (exclusivoMeEpp); aqui só
  // se confere e se aplica a regra ao grupo inteiro. "misto" é erro e bloqueia o
  // salvamento.
  function situacaoGrupoMeEpp(grupoId: string): 'vazio' | 'exclusivo' | 'demais' | 'misto' {
    const itensDoGrupo = form.itens.filter((i) => i.grupoId === grupoId);
    if (itensDoGrupo.length === 0) return 'vazio';
    const marcados = itensDoGrupo.filter((i) => i.exclusivoMeEpp).length;
    if (marcados === 0) return 'demais';
    return marcados === itensDoGrupo.length ? 'exclusivo' : 'misto';
  }

  function definirExclusividadeGrupo(grupoId: string, exclusivo: boolean) {
    setForm((atual) => ({
      ...atual,
      itens: atual.itens.map((i) => (i.grupoId === grupoId ? { ...i, exclusivoMeEpp: exclusivo } : i)),
    }));
  }

  function removerGrupo(id: string) {
    const grupo = form.grupos.find((g) => g.id === id);
    const qtdItens = form.itens.filter((i) => i.grupoId === id).length;
    const nome = grupo ? `Grupo ${grupo.numero || grupo.nome || ''}`.trim() : 'este grupo';
    const confirmou = window.confirm(
      `Tem certeza que deseja excluir o ${nome}` +
        (qtdItens > 0 ? ` e ${qtdItens === 1 ? 'o 1 item' : `os ${qtdItens} itens`} que ${qtdItens === 1 ? 'pertence' : 'pertencem'} a ele` : '') +
        '? A exclusão só é gravada quando você clicar em "Salvar licitação".'
    );
    if (!confirmou) return;
    // Remove o grupo e os itens que pertenciam a ele — para manter um item
    // órfão, seria preciso "desvincular" antes de excluir o grupo.
    setForm((atual) => ({
      ...atual,
      grupos: atual.grupos.filter((g) => g.id !== id),
      itens: atual.itens.filter((i) => i.grupoId !== id),
    }));
  }

  function adicionarItem(grupoId?: string) {
    const novoItem: ItemLicitacao = {
      id: gerarIdLocal('item'),
      grupoId,
      numero: '',
      descricao: '',
      unidadeMedida: '',
      quantidade: 1,
      precoReferencia: 0,
      // Item novo dentro de grupo exclusivo ME/EPP já nasce exclusivo (o grupo não pode ficar misto).
      exclusivoMeEpp: grupoId ? situacaoGrupoMeEpp(grupoId) === 'exclusivo' : false,
    };
    setForm((atual) => ({ ...atual, itens: [...atual.itens, novoItem] }));
    focarNovo(`[data-foco-item="${novoItem.id}"]`);
  }

  function atualizarItem<K extends keyof ItemLicitacao>(id: string, campo: K, valor: ItemLicitacao[K]) {
    setForm((atual) => ({
      ...atual,
      itens: atual.itens.map((item) => (item.id === id ? { ...item, [campo]: valor } : item)),
    }));
  }

  function removerItem(id: string) {
    const item = form.itens.find((i) => i.id === id);
    // Linha recém-criada e ainda em branco sai sem perguntar.
    const emBranco = !!item && !item.numero.trim() && !item.descricao.trim() && !item.precoReferencia;
    if (!emBranco) {
      const confirmou = window.confirm(
        `Tem certeza que deseja excluir o item ${item?.numero || ''}${item?.descricao ? ` (${item.descricao.slice(0, 40)})` : ''}? ` +
          'A exclusão só é gravada quando você clicar em "Salvar licitação".'
      );
      if (!confirmou) return;
    }
    setForm((atual) => ({ ...atual, itens: atual.itens.filter((i) => i.id !== id) }));
  }

  // Troca o objeto da licitação. Se o tipo de lista muda (ex.: Produto →
  // Serviços), as exigências são refeitas com a lista do tipo novo: itens de mesmo
  // id aproveitam a marcação, e o que seria perdido exige confirmação.
  function trocarObjeto(novoObjeto: string) {
    const tipoAtual = tipoDoObjeto(form.objeto);
    const tipoNovo = tipoDoObjeto(novoObjeto);
    if (tipoAtual === tipoNovo) {
      atualizarCampo('objeto', novoObjeto);
      return;
    }
    const conversao = converterChecklists(form, tipoNovo);
    if (conversao.descartados.length > 0) {
      const confirmou = window.confirm(
        `Ao trocar o objeto para "${novoObjeto || 'em branco'}", a lista de exigências muda. ` +
          `${conversao.descartados.length} ${conversao.descartados.length === 1 ? 'item marcado ou anotado não existe' : 'itens marcados ou anotados não existem'} ` +
          `na lista nova e ${conversao.descartados.length === 1 ? 'será perdido' : 'serão perdidos'}. Deseja continuar?`
      );
      if (!confirmou) return;
    }
    setForm((atual) => ({
      ...atual,
      objeto: novoObjeto,
      habilitacao: conversao.habilitacao,
      declaracoes: conversao.declaracoes,
      outrasExigencias: conversao.outrasExigencias,
    }));
  }

  // Pré-preenche o formulário com o que a IA extraiu do PDF do edital.
  // Nunca salva sozinha — só popula o estado, exatamente como se o
  // Analista tivesse digitado tudo à mão. "estrutura"/"participacao" vêm
  // da IA já nos valores de enum corretos (EstruturaLicitacao/
  // ParticipacaoLicitacao), conforme o prompt da Edge Function.
  function aplicarExtracaoIA(extracao: ExtracaoEditalIA) {
    setDestacarFaltantes(true);
    const novosGrupos: GrupoItens[] = extracao.grupos.map((g) => ({
      id: gerarIdLocal('grp'),
      numero: g.numero,
      nome: g.nome,
    }));
    const grupoIdPorNumero = new Map(novosGrupos.map((g) => [g.numero, g.id]));

    const novosItens: ItemLicitacao[] = extracao.itens.map((item) => ({
      id: gerarIdLocal('item'),
      grupoId: item.grupoNumero ? grupoIdPorNumero.get(item.grupoNumero) : undefined,
      numero: item.numero,
      descricao: item.descricao,
      unidadeMedida: item.unidadeMedida,
      quantidade: item.quantidade,
      precoReferencia: item.precoReferencia,
      exclusivoMeEpp: item.exclusivoMeEpp,
      componentes: item.componentes?.map((c) => ({ ...c })),
    }));

    // O objeto extraído define a lista de exigências. Se o tipo mudou em relação ao
    // que está no formulário, parte-se de uma lista nova (em branco) desse tipo.
    const tipoExtraido = tipoDoObjeto(extracao.objeto);
    const mudouTipo = tipoExtraido !== tipoDoObjeto(form.objeto);

    setForm((atualForm) => {
      const base = mudouTipo
        ? {
            habilitacao: criarHabilitacaoVazia(tipoExtraido),
            declaracoes: criarChecklistVazio(listasDeExigencias(tipoExtraido).declaracoes),
            outrasExigencias: criarChecklistVazio(listasDeExigencias(tipoExtraido).outras),
          }
        : {
            habilitacao: atualForm.habilitacao,
            declaracoes: atualForm.declaracoes,
            outrasExigencias: atualForm.outrasExigencias,
          };
      const atual = { ...atualForm, ...base };
      return {
      ...atual,
      dataLicitacao: extracao.dataLicitacao ?? atual.dataLicitacao,
      portal: extracao.portal,
      objeto: extracao.objeto,
      numeroPregao: extracao.numeroPregao,
      orgao: extracao.orgao,
      orgaoCnpj: extracao.orgaoCnpj ?? atual.orgaoCnpj,
      orgaoUasg: extracao.orgaoUasg ?? atual.orgaoUasg,
      estado: extracao.estado,
      municipio: extracao.municipio,
      esfera: extracao.esfera ?? atual.esfera,
      dataHabilitacao: extracao.dataHabilitacao ?? atual.dataHabilitacao,
      origemVerba: extracao.origemVerba ?? atual.origemVerba,
      origemVerbaDetalhe: extracao.origemVerba ? extracao.origemVerbaDetalhe ?? undefined : atual.origemVerbaDetalhe,
      baseLegal: extracao.baseLegal ?? atual.baseLegal,
      baseLegalDetalhe: extracao.baseLegal ? extracao.baseLegalDetalhe ?? undefined : atual.baseLegalDetalhe,
      modalidade: extracao.modalidade,
      estrutura: extracao.estrutura,
      tipoContratacao:
        extracao.tipoContratacao && extracao.tipoContratacao in TIPO_CONTRATACAO_LICITACAO_LABEL
          ? extracao.tipoContratacao
          : atual.tipoContratacao,
      procedimento: extracao.procedimento,
      formaDisputa: extracao.formaDisputa,
      modoDisputa: extracao.modoDisputa,
      participacao: extracao.participacao,
      capag: normalizarCapag(extracao.capag) || atual.capag,
      distanciaMatriz: extrairKm(extracao.distanciaMatriz) || atual.distanciaMatriz,
      valorTotalLicitacao: extracao.valorTotalLicitacao ?? atual.valorTotalLicitacao,

      habilitacao: {
        juridica: mesclarChecklistComExtracao(atual.habilitacao.juridica, extracao.habilitacao.juridica),
        fiscalSocialTrabalhista: mesclarChecklistComExtracao(
          atual.habilitacao.fiscalSocialTrabalhista,
          extracao.habilitacao.fiscalSocialTrabalhista
        ),
        economicoFinanceira: mesclarChecklistComExtracao(
          atual.habilitacao.economicoFinanceira,
          extracao.habilitacao.economicoFinanceira
        ),
        tecnica: mesclarChecklistComExtracao(atual.habilitacao.tecnica, extracao.habilitacao.tecnica),
      },

      declaracoes: mesclarChecklistComExtracao(atual.declaracoes, extracao.declaracoes),
      outrasExigencias: mesclarChecklistComExtracao(atual.outrasExigencias, extracao.outrasExigencias),

      condicoesComerciais: {
        ...atual.condicoesComerciais,
        ...extracao.condicoesComerciais,
      },

      grupos: novosGrupos,
      itens: novosItens,

      pontosAtencao: [atual.pontosAtencao, extracao.pontosAtencao].filter(Boolean).join('\n\n'),
      };
    });

    // Campos de texto mascarado (BR) não vêm do spread acima — precisam
    // ser reformatados manualmente, mesmo padrão usado ao carregar uma
    // licitação existente (ver useEffect de abertura do modal).
    setValorTotalTexto(numeroParaCampoDecimal(extracao.valorTotalLicitacao, 10, 2));
    setValorIntervaloLancesTexto(
      numeroParaCampoDecimal(extracao.condicoesComerciais.valorIntervaloLances, 4, 2)
    );
    setPercentualIntervaloLancesTexto(
      numeroParaCampoDecimal(extracao.condicoesComerciais.percentualIntervaloLances, 4)
    );

    setCamposComBaixaConfianca(extracao.camposComBaixaConfianca ?? []);
  }

  // Aplica o JSON colado pelo analista. Só lê, valida e preenche o formulário
  // (rascunho); nada é salvo até o analista clicar em "Salvar licitação".
  function handleAplicarImportacaoJson() {
    setErroImportacaoJson(null);
    setAvisosImportacao([]);
    try {
      const { extracao, avisos } = lerImportacaoEditalJson(textoImportacao);
      const formTemDados = !!(form.portal || form.numeroPregao || form.orgao || form.itens.length > 0);
      if (
        formTemDados &&
        !window.confirm('O formulário já tem dados preenchidos. Importar substitui os campos e os itens atuais. Continuar?')
      ) {
        return;
      }
      aplicarExtracaoIA(extracao);
      setAvisosImportacao(avisos);
      setTextoImportacao('');
      setPainelImportacaoAberto(false);
      setAbaAtiva('gerais');
    } catch (erro) {
      setErroImportacaoJson(erro instanceof Error ? erro.message : 'Não foi possível ler o texto colado.');
    }
  }

  async function handleImportarEdital(arquivo: File) {
    setImportandoEdital(true);
    setErroImportacaoEdital(null);
    try {
      const { extracao } = await editalIaService.extrairDoPdf(arquivo);
      aplicarExtracaoIA(extracao);
      setAbaAtiva('gerais');
    } catch (erro) {
      setErroImportacaoEdital(erro instanceof Error ? erro.message : 'Erro desconhecido ao importar o edital.');
    } finally {
      setImportandoEdital(false);
    }
  }

  // Licitação já liberada ao cliente: qualquer alteração exige um motivo, que
  // vai para o histórico (a regra é: depois de liberada, só se mexe a pedido do
  // cliente ou quando a equipe constata a necessidade).
  const jaLiberada = !!licitacaoEmEdicao?.liberadaAoClienteEm;

  // Regras da aba Itens para poder salvar: pelo menos um item, número preenchido
  // e sem repetição, grupos com itens e tudo de acordo com a Estrutura escolhida.
  function validarItens(): string | null {
    if (form.itens.length === 0) {
      return 'Cadastre pelo menos um item na aba "Itens" antes de salvar.';
    }
    const sem = form.itens.filter((i) => !i.numero.trim());
    if (sem.length > 0) {
      return `Informe o número de todos os itens (faltam ${sem.length}).`;
    }
    const semUnidade = form.itens.filter((i) => !i.unidadeMedida.trim());
    if (semUnidade.length > 0) {
      return `Escolha a unidade de medida de todos os itens (faltam ${semUnidade.length}).`;
    }
    const repetidos = idsItensComNumeroRepetido(form.itens);
    if (repetidos.size > 0) {
      const numeros = [...new Set(form.itens.filter((i) => repetidos.has(i.id)).map((i) => i.numero.trim()))];
      return `Há números de item repetidos: ${numeros.join(', ')}. Cada item precisa ter um número diferente.`;
    }
    const gruposRepetidos = numerosDeGrupoRepetidos(form.grupos);
    if (gruposRepetidos.length > 0) {
      return `Há números de grupo repetidos: ${gruposRepetidos.join(', ')}. Cada grupo precisa ter um número diferente.`;
    }
    const permitido = permissoesDaEstrutura(form.estrutura);
    if (!permitido.grupos && form.grupos.length > 0) {
      return 'A Estrutura escolhida é "Item", mas há grupos cadastrados. Exclua os grupos ou mude a Estrutura.';
    }
    if (!permitido.individuais && form.itens.some((i) => !i.grupoId)) {
      return 'A Estrutura escolhida é "Lote/Grupo": todos os itens precisam estar dentro de um grupo.';
    }
    const grupoVazio = form.grupos.find((g) => !form.itens.some((i) => i.grupoId === g.id));
    if (grupoVazio) {
      return `O grupo ${grupoVazio.numero || grupoVazio.nome} está sem itens. Cadastre itens nele ou exclua o grupo.`;
    }
    return null;
  }

  async function handleSalvar() {
    if (jaLiberada && (!motivoOpcao || (motivoOpcao === 'Outros' && !motivoAlteracao.trim()))) {
      setErroMotivo(true);
      setAbaAtiva('gerais');
      window.setTimeout(() => document.getElementById(motivoOpcao ? 'motivo-alteracao' : 'motivo-alteracao-opcao')?.focus(), 0);
      return;
    }
    setErroMotivo(false);
    // Bloqueia o salvamento se faltar algum campo obrigatório da aba
    // "Informações Gerais" — sem essa checagem, o formulário deixava
    // enviar "clienteId" vazio pro banco, que rejeitava com um erro
    // críptico de UUID inválido ("invalid input syntax for type uuid: ''"),
    // sem nenhuma mensagem clara pro Analista. A pedido do Márcio (05/10).
    const camposObrigatoriosFaltando: string[] = [];
    if (!form.portal) camposObrigatoriosFaltando.push('Portal');
    if (!form.numeroPregao) camposObrigatoriosFaltando.push('Número do pregão');
    if (!form.orgao) camposObrigatoriosFaltando.push('Órgão');
    if (!form.estado) camposObrigatoriosFaltando.push('Estado (UF)');
    if (!form.municipio) camposObrigatoriosFaltando.push('Município');
    if (!form.dataLicitacao) camposObrigatoriosFaltando.push('Data e horário da licitação');
    if (!form.modalidade) camposObrigatoriosFaltando.push('Modalidade');
    if (!form.objeto) camposObrigatoriosFaltando.push('Objeto da licitação');
    if (!form.esfera) camposObrigatoriosFaltando.push('Esfera');
    if (!valorCampoKm(form.distanciaMatriz).trim()) camposObrigatoriosFaltando.push('Distância da matriz');
    if (!normalizarCapag(form.capag)) camposObrigatoriosFaltando.push('CAPAG');
    if (!form.participacao) camposObrigatoriosFaltando.push('Participação');
    if (!form.formaDisputa) camposObrigatoriosFaltando.push('Critério de julgamento');
    if (!form.modoDisputa) camposObrigatoriosFaltando.push('Modo de disputa');
    if (!form.estrutura) camposObrigatoriosFaltando.push('Estrutura');
    if (!form.tipoContratacao) camposObrigatoriosFaltando.push('Tipo de contratação');
    if (!form.procedimento) camposObrigatoriosFaltando.push('Registro de Preços');
    if (erroCarregarDocumentos) {
      setAbaAtiva('gerais');
      setErroChecklist(`${erroCarregarDocumentos} Feche e abra a licitação de novo antes de salvar.`);
      return;
    }
    if (carregandoDocumentos) {
      setAbaAtiva('gerais');
      setErroChecklist('Aguarde o carregamento dos documentos do edital para salvar.');
      return;
    }
    if (totalDocumentos === 0) camposObrigatoriosFaltando.push('Documentos do edital (anexe ao menos 1 arquivo)');
    if (!form.clienteId) camposObrigatoriosFaltando.push('Cliente vinculado');
    if (!form.status) camposObrigatoriosFaltando.push('Status');

    if (form.orgaoCnpj && form.orgaoCnpj.length !== 14) {
      setAbaAtiva('gerais');
      setErroChecklist('O CNPJ do órgão precisa ter 14 números (ou ficar em branco).');
      return;
    }

    if (camposObrigatoriosFaltando.length > 0) {
      setAbaAtiva('gerais');
      setErroChecklist(
        `Preencha os campos obrigatórios antes de salvar (aba "Informações Gerais"): ${camposObrigatoriosFaltando.join(', ')}.`
      );
      return;
    }

    // Grupo misto (itens ME/EPP e ampla concorrência juntos) não existe: ou o grupo
    // todo é exclusivo ME/EPP, ou todo é ampla concorrência (26/11/2026).
    const gruposMistosSalvar = form.grupos.filter((g) => situacaoGrupoMeEpp(g.id) === 'misto');
    if (gruposMistosSalvar.length > 0) {
      setAbaAtiva('itens');
      setErroChecklist(
        `Grupo misto não é permitido: o grupo é todo exclusivo ME/EPP ou todo ampla concorrência. Corrija na aba "Itens": ${gruposMistosSalvar
          .map((g) => `Grupo ${g.numero || g.nome || ''}`.trim())
          .join(', ')}.`
      );
      return;
    }

    // Cliente "Demais" não pode receber item ou grupo exclusivo ME/EPP: o sistema não
    // deixa salvar enquanto existirem (27/11/2026, a pedido da Melissa/Márcio). O analista
    // remove com "Excluir grupo" ou com o "✕" do item.
    const itensMeEppSalvar = form.itens.filter((i) => i.exclusivoMeEpp);
    if (clienteEhDemais && itensMeEppSalvar.length > 0) {
      setAbaAtiva('itens');
      setErroChecklist(
        'Não é possível salvar: existem itens ou grupos exclusivos ME/EPP (Microempresa e Empresa de Pequeno Porte) e o cliente não é deste porte de empresa (é "Demais"). Remova esses itens ou grupos na aba "Itens" (use "Excluir grupo" ou o "✕" do item) ou escolha outro cliente.'
      );
      return;
    }

    // Empresas extras marcadas (só em licitação nova); a principal nunca se repete.
    const extrasValidos = licitacaoEmEdicao || !cadastrarOutrasEmpresas ? [] : clientesAdicionaisIds.filter((id) => id !== form.clienteId);
    if (itensMeEppSalvar.length > 0) {
      const extrasDemaisMeEpp = extrasValidos
        .map((id) => clientes.find((c) => c.value === id))
        .filter((c) => c?.porte === 'demais')
        .map((c) => c?.label);
      if (extrasDemaisMeEpp.length > 0) {
        setAbaAtiva('gerais');
        setErroChecklist(
          `Não é possível salvar: existem itens ou grupos exclusivos ME/EPP e estas empresas não são deste porte de empresa (são "Demais"): ${extrasDemaisMeEpp.join(', ')}. Desmarque-as na Vinculação ou remova os itens ou grupos ME/EPP.`
        );
        return;
      }
    }
    if (form.participacao === 'exclusiva_me_epp') {
      const extrasDemais = extrasValidos
        .map((id) => clientes.find((c) => c.value === id))
        .filter((c) => c?.porte === 'demais')
        .map((c) => c?.label);
      if (extrasDemais.length > 0) {
        setAbaAtiva('gerais');
        setErroChecklist(
          `Esta licitação está marcada como "Exclusiva ME/EPP", mas estas empresas são classificadas como "Demais" e não podem participar: ${extrasDemais.join(', ')}. Desmarque-as na Vinculação ou ajuste o campo "Participação".`
        );
        return;
      }
    }

    // Bloqueia o salvamento se a licitação for "Exclusiva ME/EPP" e o
    // cliente vinculado NÃO for ME/EPP (porte "Demais") — por definição
    // legal (Lei 14.133/2021), uma empresa "Demais" não pode participar de
    // licitação exclusiva, então não faz sentido registrar essa licitação
    // pra esse cliente. A pedido do Márcio (02/10).
    if (form.participacao === 'exclusiva_me_epp' && clienteEhDemais) {
      setAbaAtiva('gerais');
      setErroChecklist(
        'Esta licitação está marcada como "Exclusiva ME/EPP" (campo "Participação"), mas o cliente vinculado é classificado como "Demais" — ele não pode participar de uma licitação exclusiva. Ajuste o campo ou verifique o cliente vinculado antes de salvar.'
      );
      return;
    }

    // Bloqueia o salvamento se sobrar algum item do checklist sem marcação
    // (Exigido/Não exigido) — exceto o item "Outras" de cada seção, que é
    // opcional. Leva o Analista direto pra primeira aba com pendência.
    const pendencias = [
      { aba: 'habilitacao', label: 'Habilitação', quantidade: pendentesHabilitacao },
      { aba: 'declaracoes', label: 'Declarações', quantidade: pendentesDeclaracoes },
      { aba: 'outras', label: 'Outras Exigências', quantidade: pendentesOutras },
    ].filter((p) => p.quantidade > 0);

    if (pendencias.length > 0) {
      setAbaAtiva(pendencias[0].aba);
      setErroChecklist(
        `Marque "Exigido" ou "Não exigido" em todos os itens antes de salvar (o item "Outras" de cada seção é opcional). Faltam: ${pendencias
          .map((p) => `${p.label} (${p.quantidade})`)
          .join(', ')}.`
      );
      return;
    }

    // Condições comerciais e itens: não salva incompleto (04/11, a pedido do Márcio).
    const faltaComerciais = condicoesComerciaisFaltando(form.condicoesComerciais, tipoObjeto === 'servicos');
    if (faltaComerciais.length > 0) {
      setAbaAtiva('comerciais');
      setErroChecklist(`Preencha as condições comerciais antes de salvar. Faltam: ${faltaComerciais.join(', ')}.`);
      return;
    }

    const erroItens = validarItens();
    if (erroItens) {
      setAbaAtiva('itens');
      setErroChecklist(erroItens);
      return;
    }
    setErroChecklist(null);

    // Liberação de prazo para o Cliente: mesmas regras do banco (no futuro e
    // até 1 dia útil antes da sessão, 18h30).
    let liberarPrazoAte: string | undefined;
    if (mostrarLiberarPrazo && liberarPrazoTexto && !removerLiberacaoPrazo) {
      const escolhida = new Date(liberarPrazoTexto);
      const dataSessao = form.dataEfetivaLicitacao || form.dataLicitacao;
      const mudouLiberacao =
        paraInputDatetimeLocal(licitacaoEmEdicao?.prazoPropostaLiberadoAte) !== liberarPrazoTexto ||
        !licitacaoEmEdicao?.prazoPropostaLiberado;
      if (mudouLiberacao) {
        if (Number.isNaN(escolhida.getTime()) || escolhida <= new Date()) {
          setAbaAtiva('gerais');
          setErroChecklist('A data e hora da liberação do prazo do Cliente precisam ser no futuro.');
          return;
        }
        if (dataSessao) {
          const limite = limiteAbsolutoProposta(dataSessao);
          if (escolhida > limite) {
            setAbaAtiva('gerais');
            setErroChecklist(
              `A liberação do prazo não pode passar de ${formatarDataHora(limite.toISOString())} (1 dia útil antes da licitação, 18h30).`
            );
            return;
          }
        }
        liberarPrazoAte = escolhida.toISOString();
      }
    }

    setSalvando(true);
    try {
      await onSave(licitacaoEmEdicao ? form : { ...form, status: 'pendente' }, {
        liberarPrazoAte,
        removerLiberacaoPrazo: removerLiberacaoPrazo && !!licitacaoEmEdicao?.prazoPropostaLiberado,
        clientesAdicionaisIds: extrasValidos.length > 0 ? extrasValidos : undefined,
        arquivosEdital: arquivosNovos.length > 0 ? arquivosNovos : undefined,
        documentosRemovidosIds: documentosRemovidosIds.length > 0 ? documentosRemovidosIds : undefined,
        motivoAlteracao: jaLiberada
          ? motivoAlteracao.trim()
            ? `${motivoOpcao}: ${motivoAlteracao.trim()}`
            : motivoOpcao
          : undefined,
      });
      if (!licitacaoEmEdicao) limparRascunho();
      onClose();
    } catch (erro) {
      setErroChecklist(erro instanceof Error ? erro.message : 'Não foi possível salvar a licitação.');
    } finally {
      setSalvando(false);
    }
  }

  const pendentesHabilitacao =
    itensPendentes(form.habilitacao.juridica).length +
    itensPendentes(form.habilitacao.fiscalSocialTrabalhista).length +
    itensPendentes(form.habilitacao.economicoFinanceira).length +
    itensPendentes(form.habilitacao.tecnica).length;
  const pendentesDeclaracoes = itensPendentes(form.declaracoes).length;
  const pendentesOutras = itensPendentes(form.outrasExigencias).length;
  const tipoObjeto = tipoDoObjeto(form.objeto);
  const rotulos = rotulosCondicoes(tipoObjeto);
  // Em Serviços a aba "Outras Exigências" some, a menos que a licitação já traga
  // itens salvos nela (cadastrada antes da lista de serviços): aí continua visível,
  // para nada ficar escondido nem bloquear o salvamento sem o analista ver.
  const mostrarOutras = tipoObjeto !== 'servicos' || form.outrasExigencias.length > 0;
  const faltandoComerciais = condicoesComerciaisFaltando(form.condicoesComerciais, tipoObjeto === 'servicos');
  const tabs = construirTabs(pendentesHabilitacao, pendentesDeclaracoes, pendentesOutras, mostrarOutras, faltandoComerciais.length);
  const permissoes = permissoesDaEstrutura(form.estrutura);
  const itensRepetidos = idsItensComNumeroRepetido(form.itens);

  const dataParaPrazo = form.dataEfetivaLicitacao || form.dataLicitacao;
  const prazoInterno = dataParaPrazo ? calcularPrazoInterno(dataParaPrazo) : null;
  const urgencia = dataParaPrazo ? classificarUrgenciaPrazo(dataParaPrazo) : null;

  const itensIndividuais = form.itens.filter((i) => !i.grupoId);
  const gruposExclusivosMeEpp = form.grupos.filter((g) => situacaoGrupoMeEpp(g.id) === 'exclusivo').length;
  const itensAvulsosExclusivosMeEpp = itensIndividuais.filter((i) => i.exclusivoMeEpp).length;
  const totalOportunidade = totalReferenciaOportunidade(form.itens);

  return (
    <Modal
      open={isOpen}
      onClose={onClose}
      title={licitacaoEmEdicao ? `Editar licitação — ${licitacaoEmEdicao.numeroPregao}` : 'Nova licitação'}
      size="full"
      footer={
        carregandoDados ? undefined : (
          <>
            <Button variant="ghost" onClick={onClose} disabled={salvando}>
              Cancelar
            </Button>
            <Button onClick={handleSalvar} disabled={salvando}>
              {salvando ? 'Salvando...' : 'Salvar licitação'}
            </Button>
          </>
        )
      }
    >
      {carregandoDados ? (
        <div className="flex min-h-[320px] items-center justify-center">
          <p className="font-body text-sm text-ink-soft">Carregando dados da licitação...</p>
        </div>
      ) : (
        <>
          <Tabs tabs={tabs} activeTab={abaAtiva} onChange={setAbaAtiva} />

          {/* Importação de edital por IA — só faz sentido numa licitação
              nova; numa edição já existe dado real, importar por cima
              poderia sobrescrever algo que o Analista já confirmou. */}
          {/* Importação por JSON colado — só em licitação nova (em edição já
              existe dado confirmado, e importar por cima poderia sobrescrevê-lo). */}
          {!licitacaoEmEdicao && (
            <div className="mb-4 rounded-lg border border-forest/20 bg-forest/5 px-3 py-2">
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => setPainelImportacaoAberto((aberto) => !aberto)}
                  className="rounded-md border border-forest/30 bg-white px-3 py-1.5 font-body text-xs font-semibold text-forest"
                >
                  {painelImportacaoAberto ? 'Fechar importação' : '📋 Importar dados da análise (JSON)'}
                </button>
                <p className="font-body text-xs text-ink-soft">
                  Cole o resultado do Prompt de Importação. O formulário é preenchido como rascunho: revise tudo antes de salvar.
                </p>
              </div>
              {painelImportacaoAberto && (
                <div className="mt-3 space-y-2">
                  <textarea
                    value={textoImportacao}
                    onChange={(e) => setTextoImportacao(e.target.value)}
                    rows={8}
                    placeholder="Cole aqui o bloco JSON devolvido pelo prompt..."
                    className="w-full rounded-lg border border-ink-soft/20 bg-white px-3 py-2 font-mono text-xs text-ink focus:border-forest focus:outline-none"
                  />
                  {erroImportacaoJson && (
                    <p role="alert" className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 font-body text-xs text-red-700">
                      {erroImportacaoJson}
                    </p>
                  )}
                  <div className="flex gap-2">
                    <Button type="button" onClick={handleAplicarImportacaoJson} disabled={!textoImportacao.trim()}>
                      Preencher formulário
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => {
                        setPainelImportacaoAberto(false);
                        setTextoImportacao('');
                        setErroImportacaoJson(null);
                      }}
                    >
                      Cancelar
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}

          {IMPORTACAO_EDITAL_IA_ATIVA && !licitacaoEmEdicao && (
            <div className="mb-4 flex flex-wrap items-center gap-3 rounded-lg border border-forest/20 bg-forest/5 px-3 py-2">
              <label className="flex cursor-pointer items-center gap-2 font-body text-xs font-semibold text-forest">
                <input
                  type="file"
                  accept="application/pdf"
                  className="hidden"
                  disabled={importandoEdital}
                  onChange={(e) => {
                    const arquivo = e.target.files?.[0];
                    e.target.value = ''; // permite re-selecionar o mesmo arquivo depois
                    if (arquivo) void handleImportarEdital(arquivo);
                  }}
                />
                <span className="rounded-md border border-forest/30 bg-white px-3 py-1.5">
                  {importandoEdital ? 'Lendo edital...' : '📄 Importar edital (PDF)'}
                </span>
              </label>
              <p className="font-body text-xs text-ink-soft">
                A IA lê o PDF e pré-preenche o formulário — revise tudo antes de salvar.
              </p>
            </div>
          )}

          {erroImportacaoEdital && (
            <div className="mb-4 rounded-lg border border-red-300 bg-red-50 px-3 py-2 font-body text-xs text-red-700">
              Falha ao importar o edital: {erroImportacaoEdital}
            </div>
          )}

          {avisosImportacao.length > 0 && (
            <div className="mb-4 rounded-lg border border-brass/40 bg-brass-pale px-3 py-2">
              <div className="flex items-start justify-between gap-3">
                <div className="font-body text-xs text-brass">
                  <p className="font-semibold">Importação concluída. Confira estes pontos:</p>
                  <ul className="mt-1 list-disc space-y-0.5 pl-4">
                    {avisosImportacao.map((aviso) => (
                      <li key={aviso}>{aviso}</li>
                    ))}
                  </ul>
                </div>
                <button
                  type="button"
                  onClick={() => setAvisosImportacao([])}
                  className="whitespace-nowrap font-body text-xs font-semibold text-brass underline hover:no-underline"
                >
                  Entendi
                </button>
              </div>
            </div>
          )}

          {camposComBaixaConfianca.length > 0 && (
            <div className="mb-4 rounded-lg border border-red-400 bg-red-50 px-4 py-3">
              <div className="flex items-start justify-between gap-3">
                <p className="font-body text-sm font-medium text-red-700">
                  <span className="font-bold">Confira com atenção</span> — a IA teve baixa certeza
                  nestes campos ao ler o edital: {camposComBaixaConfianca.join(', ')}.
                </p>
                <button
                  type="button"
                  onClick={() => setCamposComBaixaConfianca([])}
                  className="whitespace-nowrap font-body text-sm font-bold text-red-700 underline hover:no-underline"
                >
                  Já conferi
                </button>
              </div>
            </div>
          )}

          {jaLiberada && (
            <div className="mb-4 rounded-lg border border-brass/30 bg-brass-pale px-3 py-3">
              <p className="font-body text-xs text-brass">
                Esta licitação já foi liberada ao cliente
                {licitacaoEmEdicao?.liberadaAoClienteEm &&
                  ` em ${formatarDataHora(licitacaoEmEdicao.liberadaAoClienteEm)}`}
                . Depois da liberação, ela só deve ser alterada a pedido do cliente ou quando a equipe constatar a
                necessidade. Informe o motivo da alteração: ele fica registrado no histórico.
              </p>
              <label htmlFor="motivo-alteracao-opcao" className="mt-2 block font-body text-xs font-semibold text-ink">
                Motivo da alteração (obrigatório)
              </label>
              <select
                id="motivo-alteracao-opcao"
                name="motivo-alteracao-opcao"
                value={motivoOpcao}
                onChange={(e) => {
                  setMotivoOpcao(e.target.value);
                  if (erroMotivo) setErroMotivo(false);
                }}
                className={`mt-1 w-full rounded-lg border bg-white px-3 py-2 font-body text-sm text-ink focus:outline-none focus:ring-2 ${
                  erroMotivo && !motivoOpcao
                    ? 'border-red-400 focus:border-red-500 focus:ring-red-200'
                    : 'border-ink-soft/20 focus:border-forest focus:ring-forest/20'
                }`}
              >
                <option value="">Selecione o motivo</option>
                {MOTIVOS_ALTERACAO.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
              {motivoOpcao && (
                <>
                  <label htmlFor="motivo-alteracao" className="mt-2 block font-body text-xs font-semibold text-ink">
                    {motivoOpcao === 'Outros' ? 'Explique o motivo (obrigatório)' : 'Detalhes (opcional)'}
                  </label>
                  <textarea
                    id="motivo-alteracao"
                    name="motivo-alteracao"
                    value={motivoAlteracao}
                    onChange={(e) => {
                      setMotivoAlteracao(e.target.value);
                      if (erroMotivo) setErroMotivo(false);
                    }}
                    rows={2}
                    placeholder={
                      motivoOpcao === 'Outros'
                        ? 'Descreva o motivo da alteração'
                        : 'Ex.: o cliente pediu a correção da quantidade do item 3'
                    }
                    className={`mt-1 w-full rounded-lg border bg-white px-3 py-2 font-body text-sm text-ink focus:outline-none focus:ring-2 ${
                      erroMotivo && motivoOpcao === 'Outros' && !motivoAlteracao.trim()
                        ? 'border-red-400 focus:border-red-500 focus:ring-red-200'
                        : 'border-ink-soft/20 focus:border-forest focus:ring-forest/20'
                    }`}
                  />
                </>
              )}
              {erroMotivo && (
                <p className="mt-1 font-body text-xs text-red-700">{motivoOpcao === 'Outros' ? 'Explique o motivo antes de salvar a alteração.' : 'Selecione o motivo antes de salvar a alteração.'}</p>
              )}
            </div>
          )}

          {erroChecklist && (
            <div className="mb-4 rounded-lg border border-red-300 bg-red-50 px-3 py-2 font-body text-xs text-red-700">
              {erroChecklist}
            </div>
          )}

          {rascunhoRestaurado && (
            <div className="mb-4 flex items-center justify-between gap-3 rounded-lg border border-red-400 bg-red-50 px-4 py-3">
              <p className="font-body text-sm font-medium text-red-700">
                Rascunho restaurado do preenchimento anterior, salvo automaticamente neste navegador.
              </p>
              <button
                type="button"
                onClick={descartarRascunho}
                className="whitespace-nowrap font-body text-sm font-bold text-red-700 underline hover:no-underline"
              >
                Descartar e começar do zero
              </button>
            </div>
          )}

          <div className="mt-5 min-h-[320px]">
        {/* Aba 1 — Informações Gerais */}
        {abaAtiva === 'gerais' && (
          <div className={`space-y-4 ${destacarFaltantes ? 'destacar-faltantes' : ''}`}>
            <SecaoFormulario titulo="Datas e prazos">
              <TextField
                label="Data e horário da licitação *"
                required
                type="datetime-local"
                onFocus={() => setAvisoDataAberto(true)}
                onClick={() => setAvisoDataAberto(true)}
                value={paraInputDatetimeLocal(form.dataLicitacao)}
                onChange={(e) =>
                  atualizarCampo(
                    'dataLicitacao',
                    e.target.value ? new Date(e.target.value).toISOString() : ''
                  )
                }
              />
              <TextField
                label="Data e horário da habilitação"
                type="datetime-local"
                value={paraInputDatetimeLocal(form.dataHabilitacao)}
                onChange={(e) =>
                  atualizarCampo('dataHabilitacao', e.target.value ? new Date(e.target.value).toISOString() : undefined)
                }
              />
              {/* 15/12/2026, a pedido do Márcio: aviso só ao clicar no campo — a data da licitação alimenta a Disputa. */}
              {avisoDataAberto && licitacaoEmEdicao && (
                <div
                  role="note"
                  className="col-span-2 rounded-lg border border-red-300 bg-red-50 px-4 py-3 font-body text-sm text-red-700"
                >
                  <strong>NUNCA altere a "Data e horário da licitação" depois de cadastrada.</strong> Essa data é
                  usada na parte de Disputa. Passou o limite de retorno do cliente? Use sempre a opção{' '}
                  <strong>"Liberar prazo para este cliente"</strong>, logo abaixo.
                </div>
              )}
              {prazoInterno && (
                <div
                  className={`col-span-2 rounded-lg border px-4 py-3 font-body text-sm ${
                    urgencia === 'vencido'
                      ? 'border-red-200 bg-red-50 text-red-700'
                      : urgencia === 'atencao'
                      ? 'border-brass/40 bg-brass-pale text-brass'
                      : 'border-forest/30 bg-forest-mist text-forest-deep'
                  }`}
                >
                  <strong>Limite de retorno do cliente (automático):</strong> {formatarDataHora(prazoInterno.toISOString())}
                  {urgencia === 'vencido' && ' — já vencido!'}
                  {urgencia === 'atencao' && ' — atenção, prazo próximo!'}
                  {licitacaoEmEdicao && (
                    <span className="ml-1 text-xs opacity-80">
                      (cadastrada em {formatarDataHora(licitacaoEmEdicao.criadoEm)})
                    </span>
                  )}
                </div>
              )}
              {dataParaPrazo && (
                <div className="col-span-2 rounded-lg border border-ink-soft/15 bg-paper-2/50 px-4 py-3 font-body text-sm">
                  {!mostrarLiberarPrazo ? (
                    <div className="flex flex-col items-start gap-2">
                      <button
                        type="button"
                        onClick={() => setMostrarLiberarPrazo(true)}
                        className="rounded-lg border border-forest-deep px-3 py-1.5 font-semibold text-forest-deep hover:bg-forest-mist"
                      >
                        Liberar prazo para este cliente
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <p className="font-semibold text-ink">Liberar prazo para este cliente</p>
                      <p className="rounded-md border border-red-300 bg-red-50 px-2.5 py-1.5 text-sm font-medium text-red-700">
                        Depois que o limite passar, use SEMPRE esta opção e nunca altere a data da licitação (ela é
                        usada na Disputa).
                      </p>
                      {licitacaoEmEdicao?.decisaoCliente === 'recusar' && (
                        <p className="rounded-md bg-brass-pale/50 px-2.5 py-1.5 text-xs text-brass">
                          Este cliente <strong>recusou</strong> a licitação. Ao salvar com a liberação, a decisão é
                          reaberta: a licitação volta para "Aguardando decisão" e ele vê o botão "Quero Participar".
                        </p>
                      )}
                      {licitacaoEmEdicao?.prazoPropostaLiberado && licitacaoEmEdicao.prazoPropostaLiberadoAte && (
                        <p className="text-xs text-ink-soft">
                          Liberação atual: até {formatarDataHora(licitacaoEmEdicao.prazoPropostaLiberadoAte)}.
                        </p>
                      )}
                      <div className="flex flex-wrap items-end gap-3">
                        <div className="flex flex-col gap-1">
                          <span className="font-mono text-[11px] uppercase tracking-wide text-ink-soft">
                            Pode preencher até
                          </span>
                          <CampoDataHora
                            ariaLabel="Liberar prazo até"
                            value={liberarPrazoTexto}
                            onChange={(v) => {
                              setLiberarPrazoTexto(v);
                              setRemoverLiberacaoPrazo(false);
                            }}
                            horaPadrao="18:30"
                            className="box-border h-10 w-full rounded-md border border-ink-soft/25 bg-white px-2 text-sm text-ink focus:border-forest focus:outline-none"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setLiberarPrazoTexto('');
                            setMostrarLiberarPrazo(false);
                            setRemoverLiberacaoPrazo(!!licitacaoEmEdicao?.prazoPropostaLiberado);
                          }}
                          className="pb-2 text-xs font-semibold text-ink-soft hover:underline"
                        >
                          {licitacaoEmEdicao?.prazoPropostaLiberado ? 'Remover liberação' : 'Cancelar'}
                        </button>
                      </div>
                      <p className="text-xs text-ink-soft">
                        Vale só para este cliente nesta licitação e é gravada ao salvar. O limite máximo é{' '}
                        <strong>{formatarDataHora(limiteAbsolutoProposta(dataParaPrazo).toISOString())}</strong> (1 dia
                        útil antes da licitação, 18h30); depois disso ninguém mais edita a proposta.
                      </p>
                    </div>
                  )}
                </div>
              )}
            </SecaoFormulario>

            <SecaoFormulario titulo="Identificação">
              <TextField
                label="Portal *"
                required
                value={form.portal}
                onChange={(e) => atualizarCampo('portal', e.target.value)}
              />
              <TextField
                label="Número do pregão *"
                required
                value={form.numeroPregao}
                onChange={(e) => atualizarCampo('numeroPregao', e.target.value)}
              />
              <div className="col-span-2">
                <SelectField
                  label="Objeto da licitação *"
                  required
                  value={form.objeto}
                  onChange={(e) => trocarObjeto(e.target.value)}
                  placeholder="Selecione"
                  options={OBJETOS_LICITACAO.map((objeto) => ({ value: objeto, label: objeto }))}
                />
              </div>
            </SecaoFormulario>

            <SecaoFormulario titulo="Órgão e localização">
              <div className="col-span-2">
                <TextField
                  label="Órgão *"
                  required
                  value={form.orgao}
                  onChange={(e) => atualizarCampo('orgao', e.target.value)}
                />
              </div>
              <TextField
                label="CNPJ do órgão (opcional)"
                inputMode="numeric"
                placeholder="00.000.000/0000-00"
                value={formatarCnpj(form.orgaoCnpj ?? '')}
                onChange={(e) => atualizarCampo('orgaoCnpj', somenteDigitosCnpj(e.target.value))}
              />
              <TextField
                label="UASG (opcional)"
                inputMode="numeric"
                placeholder="Ex.: 160001"
                value={form.orgaoUasg ?? ''}
                onChange={(e) => atualizarCampo('orgaoUasg', e.target.value.replace(/\D/g, '').slice(0, 10))}
              />
              <SelectField
                label="Estado (UF) *"
                required
                value={form.estado}
                onChange={(e) => {
                  // O município pertence ao estado: ao trocar a UF, limpa.
                  const novaUf = e.target.value;
                  setForm((atual) => (novaUf === atual.estado ? atual : { ...atual, estado: novaUf, municipio: '' }));
                }}
                placeholder="Selecione o estado"
                options={ESTADOS_BRASIL}
              />
              {erroMunicipios ? (
                <TextField
                  label="Município *"
                  required
                  value={form.municipio}
                  onChange={(e) => atualizarCampo('municipio', e.target.value)}
                  placeholder="Lista indisponível — digite o município"
                />
              ) : (
                <SelectField
                  label="Município *"
                  required
                  value={form.municipio}
                  onChange={(e) => atualizarCampo('municipio', e.target.value)}
                  disabled={!form.estado || carregandoMunicipios}
                  placeholder={
                    !form.estado
                      ? 'Selecione o estado primeiro'
                      : carregandoMunicipios
                        ? 'Carregando municípios...'
                        : 'Selecione o município'
                  }
                  options={
                    form.municipio && !municipios.includes(form.municipio)
                      ? [{ value: form.municipio, label: form.municipio }, ...municipios.map((m) => ({ value: m, label: m }))]
                      : municipios.map((m) => ({ value: m, label: m }))
                  }
                />
              )}
              <SelectField
                label="Esfera *"
                required
                value={form.esfera ?? ''}
                onChange={(e) => atualizarCampo('esfera', e.target.value ? (e.target.value as EsferaLicitacao) : undefined)}
                placeholder="Não informada"
                options={Object.entries(ESFERA_LICITACAO_LABEL).map(([value, label]) => ({ value, label }))}
              />
              <TextField
                label="Distância da matriz (km) *"
                required
                value={valorCampoKm(form.distanciaMatriz)}
                onChange={(e) => atualizarCampo('distanciaMatriz', e.target.value.replace(/[^\d.,]/g, ''))}
                inputMode="decimal"
                placeholder="Ex.: 120"
              />
              <SelectField
                label="CAPAG *"
                required
                value={normalizarCapag(form.capag)}
                onChange={(e) => atualizarCampo('capag', e.target.value)}
                placeholder="Não informada"
                options={OPCOES_CAPAG.map((nota) => ({ value: nota, label: nota }))}
                className={['C', 'N/D'].includes(normalizarCapag(form.capag)) ? '!border-red-500 !bg-red-50 font-semibold !text-red-600' : ''}
              />
            </SecaoFormulario>

            <SecaoFormulario titulo="Modalidade e regras de disputa">
              <div>
                <SelectField
                  label="Modalidade *"
                  required
                  value={form.modalidade}
                  onChange={(e) => atualizarCampo('modalidade', e.target.value as ModalidadeLicitacao)}
                  placeholder="Selecione"
                  options={Object.entries(MODALIDADE_LICITACAO_LABEL).map(([value, label]) => ({ value, label }))}
                />
                {form.modalidade && (
                  <p className="mt-1 font-body text-xs text-ink-soft">
                    {MODALIDADE_LICITACAO_DESCRICAO[form.modalidade as ModalidadeLicitacao]}
                  </p>
                )}
              </div>
              <div>
                <SelectField
                  label="Participação *"
                  required
                  value={form.participacao}
                  onChange={(e) => atualizarCampo('participacao', e.target.value as ParticipacaoLicitacao)}
                  placeholder="Selecione"
                  options={Object.entries(PARTICIPACAO_LICITACAO_LABEL).map(([value, label]) => ({ value, label }))}
                />
                {form.participacao && (
                  <p className="mt-1 font-body text-xs text-ink-soft">
                    {PARTICIPACAO_LICITACAO_DESCRICAO[form.participacao as ParticipacaoLicitacao]}
                  </p>
                )}
              </div>
              <SelectField
                label="Critério de julgamento *"
                required
                value={form.formaDisputa}
                onChange={(e) => atualizarCampo('formaDisputa', e.target.value)}
                placeholder="Selecione"
                options={CRITERIOS_JULGAMENTO.map((criterio) => ({ value: criterio, label: criterio }))}
              />
              <SelectField
                label="Modo de disputa *"
                required
                value={form.modoDisputa}
                onChange={(e) => atualizarCampo('modoDisputa', e.target.value)}
                placeholder="Selecione"
                options={[
                  { value: 'Aberto', label: 'Aberto' },
                  { value: 'Fechado', label: 'Fechado' },
                  { value: 'Aberto/Fechado', label: 'Aberto/Fechado' },
                  { value: 'Fechado/Aberto', label: 'Fechado/Aberto' },
                ]}
              />
              <SelectField
                label="Estrutura *"
                required
                value={form.estrutura}
                onChange={(e) => atualizarCampo('estrutura', e.target.value as EstruturaLicitacao)}
                placeholder="Selecione"
                options={Object.entries(ESTRUTURA_LICITACAO_LABEL).map(([value, label]) => ({ value, label }))}
              />
              <SelectField
                label="Tipo de contratação *"
                required
                value={form.tipoContratacao}
                onChange={(e) => atualizarCampo('tipoContratacao', e.target.value as TipoContratacaoLicitacao)}
                placeholder="Selecione"
                options={Object.entries(TIPO_CONTRATACAO_LICITACAO_LABEL).map(([value, label]) => ({ value, label }))}
              />
              <SelectField
                label="Registro de Preços *"
                required
                value={form.procedimento}
                onChange={(e) => atualizarCampo('procedimento', e.target.value as ProcedimentoLicitacao)}
                placeholder="Selecione"
                options={Object.entries(PROCEDIMENTO_LICITACAO_LABEL).map(([value, label]) => ({ value, label }))}
              />
            </SecaoFormulario>

            <SecaoFormulario titulo="Origem da verba e base legal">
              <SelectField
                label="Origem da verba"
                value={form.origemVerba ?? ''}
                onChange={(e) => {
                  const nova = e.target.value ? (e.target.value as OrigemVerbaLicitacao) : undefined;
                  setForm((atual) => ({ ...atual, origemVerba: nova, origemVerbaDetalhe: nova ? atual.origemVerbaDetalhe : undefined }));
                }}
                placeholder="Não informada"
                options={Object.entries(ORIGEM_VERBA_LICITACAO_LABEL).map(([value, label]) => ({ value, label }))}
              />
              <TextField
                label="Detalhe da origem da verba"
                value={form.origemVerbaDetalhe ?? ''}
                onChange={(e) => atualizarCampo('origemVerbaDetalhe', e.target.value)}
                disabled={!form.origemVerba}
                placeholder="Ex.: Convênio nº 123/2026 ou dotação orçamentária"
              />
              <SelectField
                label="Com base em qual lei"
                value={form.baseLegal ?? ''}
                onChange={(e) => {
                  const nova = e.target.value ? (e.target.value as BaseLegalLicitacao) : undefined;
                  setForm((atual) => ({ ...atual, baseLegal: nova, baseLegalDetalhe: nova ? atual.baseLegalDetalhe : undefined }));
                }}
                placeholder="Não informada"
                options={Object.entries(BASE_LEGAL_LICITACAO_LABEL).map(([value, label]) => ({ value, label }))}
              />
              <TextField
                label="Artigo ou hipótese legal"
                value={form.baseLegalDetalhe ?? ''}
                onChange={(e) => atualizarCampo('baseLegalDetalhe', e.target.value)}
                disabled={!form.baseLegal}
                placeholder="Ex.: art. 75, II (dispensa por valor)"
              />
            </SecaoFormulario>

            <SecaoFormulario titulo="Valor e edital">
              <TextField
                label="Valor total da licitação (R$)"
                type="text"
                value={valorTotalTexto}
                onChange={(e) => {
                  const textoFormatado = aplicarMascaraAoDigitar(e.target.value, 10);
                  setValorTotalTexto(textoFormatado);
                  atualizarCampo('valorTotalLicitacao', campoParaNumeroDecimal(textoFormatado, 10));
                }}
                onBlur={() => setValorTotalTexto(numeroParaCampoDecimal(campoParaNumeroDecimal(valorTotalTexto, 10), 10, 2))}
              />
              <TextField
                label="Link do edital"
                value={form.linkEdital ?? ''}
                onChange={(e) => atualizarCampo('linkEdital', e.target.value)}
                placeholder="https://..."
              />
              <div className="col-span-2">
                <label className="mb-1.5 block font-mono text-xs uppercase tracking-wide text-ink-soft">
                  Documentos do edital *
                </label>
                <input
                  type="file"
                  multiple
                  onChange={(e) => {
                    adicionarArquivosEdital(e.target.files);
                    e.target.value = ''; // permite escolher mais arquivos em seguida
                  }}
                  className="block w-full font-body text-sm text-ink-soft file:mr-3 file:rounded-lg file:border-0 file:bg-forest-mist file:px-3.5 file:py-2 file:font-body file:text-sm file:font-medium file:text-forest-deep"
                />
                <p className="mt-1 font-body text-xs text-ink-soft">
                  Obrigatório anexar ao menos 1 arquivo (edital, termo de referência, anexos etc.), de até 50 MB cada. O cliente
                  poderá abrir esses arquivos.
                </p>
                {carregandoDocumentos && <p className="mt-1.5 font-body text-xs text-ink-soft">Carregando documentos já enviados...</p>}
                {(erroCarregarDocumentos || avisoArquivos) && (
                  <p className="mt-1.5 font-body text-xs text-red-600">{erroCarregarDocumentos ?? avisoArquivos}</p>
                )}

                {totalDocumentos > 0 && (
                  <div className="mt-1.5 font-body text-xs text-ink-soft">
                    <p>
                      {totalDocumentos} {totalDocumentos === 1 ? 'arquivo' : 'arquivos'}:
                    </p>
                    <ul className="ml-4 list-disc">
                      {documentosMantidos.map((documento) => (
                        <li key={documento.id} className="flex items-center gap-2">
                          <span>
                            {documento.nomeArquivo}
                            {documento.tamanhoBytes != null && ` (${formatarTamanhoArquivo(documento.tamanhoBytes)})`} — já enviado
                          </span>
                          <button
                            type="button"
                            onClick={() => void abrirDocumentoExistente(documento)}
                            className="font-body text-xs font-semibold text-forest hover:underline"
                          >
                            Abrir
                          </button>
                          <button
                            type="button"
                            onClick={() => setDocumentosRemovidosIds((atuais) => [...atuais, documento.id])}
                            className="font-body text-xs font-semibold text-red-600 hover:underline"
                          >
                            Remover
                          </button>
                        </li>
                      ))}
                      {arquivosNovos.map((arquivo, indice) => (
                        <li key={`${arquivo.name}-${arquivo.size}-${indice}`} className="flex items-center gap-2">
                          <span>
                            {arquivo.name} ({formatarTamanhoArquivo(arquivo.size)}) — será enviado ao salvar
                          </span>
                          <button
                            type="button"
                            onClick={() => setArquivosNovos((atuais) => atuais.filter((_, i) => i !== indice))}
                            className="font-body text-xs font-semibold text-red-600 hover:underline"
                          >
                            Remover
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </SecaoFormulario>

            <SecaoFormulario titulo="Vinculação">
              <SelectField
                label="Cliente vinculado *"
                required
                value={form.clienteId}
                onChange={(e) => {
                  // A família pertence a um cliente: ao trocar o cliente, as
                  // famílias já escolhidas nos itens deixam de valer.
                  const novoCliente = e.target.value;
                  setForm((atual) => ({
                    ...atual,
                    clienteId: novoCliente,
                    itens:
                      novoCliente === atual.clienteId
                        ? atual.itens
                        : atual.itens.map((i) => (i.familiaId ? { ...i, familiaId: undefined } : i)),
                  }));
                }}
                placeholder="Selecione um cliente"
                options={clientes}
              />
              {licitacaoEmEdicao ? (
                <SelectField
                  label="Status *"
                  required
                  value={form.status}
                  onChange={(e) => atualizarCampo('status', e.target.value as StatusLicitacao)}
                  options={Object.entries(STATUS_LICITACAO_LABEL).map(([value, label]) => ({ value, label }))}
                />
              ) : (
                // Licitação nova sempre nasce Pendente (a pedido do Márcio, 04/11).
                <TextField label="Status" value={STATUS_LICITACAO_LABEL.pendente} readOnly disabled />
              )}
              {!licitacaoEmEdicao && (
                <div className="col-span-2 rounded-lg border border-ink-soft/15 bg-forest-mist/20 p-3.5">
                  <p className="font-body text-sm font-medium text-ink">Cadastrar também para outras empresas?</p>
                  <div className="mt-2 flex gap-2" role="radiogroup" aria-label="Cadastrar também para outras empresas">
                    {[
                      { valor: false, rotulo: 'Não' },
                      { valor: true, rotulo: 'Sim' },
                    ].map((opcao) => (
                      <button
                        key={opcao.rotulo}
                        type="button"
                        role="radio"
                        aria-checked={cadastrarOutrasEmpresas === opcao.valor}
                        onClick={() => {
                          setCadastrarOutrasEmpresas(opcao.valor);
                          if (!opcao.valor) {
                            // Ao escolher Não, as empresas marcadas e a busca são esquecidas.
                            setClientesAdicionaisIds([]);
                            setBuscaClienteAdicional('');
                          }
                        }}
                        className={`min-w-[5rem] rounded-lg border px-4 py-1.5 font-body text-sm font-medium transition-colors ${
                          cadastrarOutrasEmpresas === opcao.valor
                            ? 'border-forest bg-forest text-white'
                            : 'border-ink-soft/30 bg-white text-ink hover:bg-forest-mist/40'
                        }`}
                      >
                        {opcao.rotulo}
                      </button>
                    ))}
                  </div>
                  {cadastrarOutrasEmpresas && (
                  <>
                  <p className="mt-2.5 font-body text-xs text-ink-soft">
                    Ao salvar, o sistema cria uma licitação separada para cada empresa marcada, com os mesmos dados e itens.
                    Cada empresa terá a sua própria proposta, disputa e resultado. A família do item não é copiada: escolha-a
                    depois, em cada licitação.
                  </p>
                  <input
                    type="search"
                    value={buscaClienteAdicional}
                    onChange={(e) => setBuscaClienteAdicional(e.target.value)}
                    placeholder="Buscar empresa"
                    className="mt-2.5 w-full rounded-lg border border-ink-soft/25 bg-white px-3 py-2 font-body text-sm text-ink focus:border-forest focus:outline-none"
                  />
                  <div className="mt-2 max-h-48 space-y-1 overflow-y-auto">
                    {clientes
                      .filter((c) => c.value !== form.clienteId)
                      .filter((c) => c.label.toLowerCase().includes(buscaClienteAdicional.trim().toLowerCase()))
                      .map((c) => (
                        <label key={c.value} className="flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 font-body text-sm text-ink hover:bg-white/70">
                          <input
                            type="checkbox"
                            checked={clientesAdicionaisIds.includes(c.value)}
                            onChange={() => alternarClienteAdicional(c.value)}
                            className="h-4 w-4 rounded border-ink-soft/40 text-forest focus:ring-forest-mist"
                          />
                          {c.label}
                        </label>
                      ))}
                  </div>
                  {clientesAdicionaisIds.filter((id) => id !== form.clienteId).length > 0 && (
                    <p className="mt-2 font-body text-xs font-medium text-forest">
                      {clientesAdicionaisIds.filter((id) => id !== form.clienteId).length} empresa(s) extra(s) marcada(s):
                      serão criadas {clientesAdicionaisIds.filter((id) => id !== form.clienteId).length + 1} licitações no total.
                    </p>
                  )}
                  </>
                  )}
                </div>
              )}
            </SecaoFormulario>

            {licitacaoEmEdicao && (
              <div className="rounded-lg border border-ink-soft/15 bg-forest-mist/30 px-4 py-3 font-body text-sm">
                <p className="mb-0.5 font-medium text-ink">Decisão do cliente (Portal do Cliente)</p>
                <p className="text-ink-soft">
                  {DECISAO_CLIENTE_LABEL[licitacaoEmEdicao.decisaoCliente]}
                  {licitacaoEmEdicao.decisaoClienteEm && ` em ${formatarDataHora(licitacaoEmEdicao.decisaoClienteEm)}`}
                  {licitacaoEmEdicao.decisaoCliente === 'recusar' && licitacaoEmEdicao.motivoNaoParticipacao && (
                    <span className="font-medium text-red-700">
                      {' — '}
                      {textoDosMotivos(licitacaoEmEdicao.motivoNaoParticipacao, licitacaoEmEdicao.motivosNaoParticipacao)}
                    </span>
                  )}
                  {licitacaoEmEdicao.motivoRecusaCliente && ` — "${licitacaoEmEdicao.motivoRecusaCliente}"`}
                </p>
                <p className="mt-1 text-xs text-ink-soft">
                  Essa decisão é registrada pelo próprio cliente no Portal do Cliente, não é editável por aqui.
                </p>
              </div>
            )}
          </div>
        )}

        {/* Aba 2 — Habilitação (checklist, 4 subseções) */}
        {abaAtiva === 'habilitacao' && (
          <div className="space-y-6">
            <ChecklistSection
              titulo="Habilitação jurídica"
              itens={form.habilitacao.juridica}
              onChangeStatus={(id, status) => atualizarItemHabilitacao('juridica', id, { status })}
              onChangeDetalhamento={(id, detalhamento) => atualizarItemHabilitacao('juridica', id, { detalhamento })}
            />

            <ChecklistSection
              titulo="Regularidade fiscal, social e trabalhista"
              itens={form.habilitacao.fiscalSocialTrabalhista}
              onChangeStatus={(id, status) => atualizarItemHabilitacao('fiscalSocialTrabalhista', id, { status })}
              onChangeDetalhamento={(id, detalhamento) =>
                atualizarItemHabilitacao('fiscalSocialTrabalhista', id, { detalhamento })
              }
            />

            <ChecklistSection
              titulo="Qualificação econômico-financeira"
              itens={form.habilitacao.economicoFinanceira}
              onChangeStatus={(id, status) => atualizarItemHabilitacao('economicoFinanceira', id, { status })}
              onChangeDetalhamento={(id, detalhamento) =>
                atualizarItemHabilitacao('economicoFinanceira', id, { detalhamento })
              }
            />

            <ChecklistSection
              titulo="Qualificação técnica"
              itens={form.habilitacao.tecnica}
              onChangeStatus={(id, status) => atualizarItemHabilitacao('tecnica', id, { status })}
              onChangeDetalhamento={(id, detalhamento) => atualizarItemHabilitacao('tecnica', id, { detalhamento })}
            />
          </div>
        )}

        {/* Aba 3 — Declarações (checklist) */}
        {abaAtiva === 'declaracoes' && (
          <div className="space-y-6">
            <ChecklistSection
              itens={form.declaracoes}
              onChangeStatus={(id, status) => atualizarItemChecklist('declaracoes', id, { status })}
              onChangeDetalhamento={(id, detalhamento) => atualizarItemChecklist('declaracoes', id, { detalhamento })}
            />
          </div>
        )}

        {/* Aba 4 — Condições Comerciais */}
        {abaAtiva === 'comerciais' && (
          <div className={`space-y-5 ${destacarFaltantes ? 'destacar-faltantes' : ''}`}>
            <div className="rounded-xl border border-ink-soft/15 p-4">
              <p className="mb-3 font-mono text-xs uppercase tracking-wide text-ink-soft">Intervalo de lances</p>
              <div className="flex flex-wrap items-end gap-3">
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => atualizarCondicoes('tipoIntervaloLances', 'valor')}
                    className={`rounded-md border px-3 py-2 font-body text-xs font-semibold transition-colors ${
                      form.condicoesComerciais.tipoIntervaloLances === 'valor'
                        ? 'border-forest bg-forest text-white'
                        : 'border-ink-soft/25 text-ink-soft hover:border-forest/50'
                    }`}
                  >
                    Valor (R$)
                  </button>
                  <button
                    type="button"
                    onClick={() => atualizarCondicoes('tipoIntervaloLances', 'percentual')}
                    className={`rounded-md border px-3 py-2 font-body text-xs font-semibold transition-colors ${
                      form.condicoesComerciais.tipoIntervaloLances === 'percentual'
                        ? 'border-forest bg-forest text-white'
                        : 'border-ink-soft/25 text-ink-soft hover:border-forest/50'
                    }`}
                  >
                    Percentual (%)
                  </button>
                </div>

                {form.condicoesComerciais.tipoIntervaloLances === 'valor' && (
                  <div className="w-40">
                    {editandoValorIntervaloLances ? (
                      <TextField
                        label="Valor (R$)"
                        type="text"
                        autoFocus
                        value={valorIntervaloLancesTexto}
                        onChange={(e) => {
                          const textoFormatado = aplicarMascaraAoDigitar(e.target.value, 4);
                          setValorIntervaloLancesTexto(textoFormatado);
                          atualizarCondicoes('valorIntervaloLances', campoParaNumeroDecimal(textoFormatado, 4));
                        }}
                        onBlur={() => {
                          setValorIntervaloLancesTexto((atual) =>
                            numeroParaCampoDecimal(campoParaNumeroDecimal(atual, 4), 4, 2)
                          );
                          setEditandoValorIntervaloLances(false);
                        }}
                      />
                    ) : (
                      <button
                        type="button"
                        onClick={() => setEditandoValorIntervaloLances(true)}
                        className="w-full rounded-md border border-transparent px-1 py-2 text-left font-body text-sm text-ink hover:border-ink-soft/25"
                      >
                        <span className="block font-body text-xs font-semibold text-ink-soft">Valor (R$)</span>
                        {valorIntervaloLancesTexto || <span className="text-ink-soft">clique para preencher</span>}
                      </button>
                    )}
                  </div>
                )}

                {form.condicoesComerciais.tipoIntervaloLances === 'percentual' && (
                  <div className="w-40">
                    {editandoPercentualIntervaloLances ? (
                      <TextField
                        label="Percentual (%)"
                        type="text"
                        autoFocus
                        value={percentualIntervaloLancesTexto}
                        onChange={(e) => {
                          const textoFormatado = aplicarMascaraAoDigitar(e.target.value, 4);
                          setPercentualIntervaloLancesTexto(textoFormatado);
                          atualizarCondicoes('percentualIntervaloLances', campoParaNumeroDecimal(textoFormatado, 4));
                        }}
                        onBlur={() => {
                          setPercentualIntervaloLancesTexto((atual) =>
                            numeroParaCampoDecimal(campoParaNumeroDecimal(atual, 4), 4)
                          );
                          setEditandoPercentualIntervaloLances(false);
                        }}
                      />
                    ) : (
                      <button
                        type="button"
                        onClick={() => setEditandoPercentualIntervaloLances(true)}
                        className="w-full rounded-md border border-transparent px-1 py-2 text-left font-body text-sm text-ink hover:border-ink-soft/25"
                      >
                        <span className="block font-body text-xs font-semibold text-ink-soft">Percentual (%)</span>
                        {percentualIntervaloLancesTexto || <span className="text-ink-soft">clique para preencher</span>}
                      </button>
                    )}
                  </div>
                )}
              </div>

              <div className="mt-3">
                <label className="mb-1 block font-body text-xs font-semibold text-ink-soft">
                  Detalhamento (opcional)
                </label>
                <textarea
                  value={form.condicoesComerciais.intervaloLancesDetalhe ?? ''}
                  onChange={(e) => atualizarCondicoes('intervaloLancesDetalhe', e.target.value)}
                  rows={1}
                  className="w-full resize-y rounded-md border border-ink-soft/25 px-3 py-1.5 font-body text-sm text-ink focus:border-forest focus:outline-none"
                  style={{ minHeight: '2.25rem', height: '2.25rem' }}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <SelectField
                label="Forma de pagamento"
                value={form.condicoesComerciais.formaPagamento}
                onChange={(e) => atualizarCondicoes('formaPagamento', e.target.value as FormaPagamento)}
                options={Object.entries(FORMA_PAGAMENTO_LABEL).map(([value, label]) => ({ value, label }))}
              />
              <SelectField
                label="Recebimento em qual banco"
                required
                value={
                  form.condicoesComerciais.recebimentoBanco === BANCO_NAO_EXIGIDO
                    ? BANCO_NAO_EXIGIDO
                    : bancoEmOutros(form.condicoesComerciais.recebimentoBanco)
                      ? BANCO_OUTROS
                      : form.condicoesComerciais.recebimentoBanco
                }
                onChange={(e) => atualizarCondicoes('recebimentoBanco', e.target.value)}
                placeholder="Selecione"
                options={[
                  ...BANCOS_RECEBIMENTO.map((banco) => ({ value: banco, label: banco })),
                  { value: BANCO_NAO_EXIGIDO, label: 'Não exigido' },
                  { value: BANCO_OUTROS, label: 'Outros' },
                ]}
              />
              {form.condicoesComerciais.recebimentoBanco !== BANCO_NAO_EXIGIDO &&
                bancoEmOutros(form.condicoesComerciais.recebimentoBanco) && (
                <TextField
                  label="Nome do banco (opcional)"
                  value={form.condicoesComerciais.recebimentoBanco === BANCO_OUTROS ? '' : form.condicoesComerciais.recebimentoBanco}
                  onChange={(e) => atualizarCondicoes('recebimentoBanco', e.target.value.trim() === '' ? BANCO_OUTROS : e.target.value)}
                  placeholder="Digite o nome do banco"
                />
              )}
              <TextField
                label="Prazo de pagamento (dias)"
                required
                type="number"
                min={0}
                value={form.condicoesComerciais.prazoPagamentoDias ?? ''}
                onChange={(e) => {
                  if (e.target.value === '') {
                    atualizarCondicoes('prazoPagamentoDias', undefined);
                    return;
                  }
                  const numero = Number(e.target.value);
                  atualizarCondicoes('prazoPagamentoDias', Number.isNaN(numero) ? undefined : Math.max(0, numero));
                }}
              />
              <TextField
                label={rotulos.prazo}
                required
                type="number"
                min={0}
                maxLength={2}
                value={form.condicoesComerciais.prazoEntregaDias ?? ''}
                onChange={(e) => {
                  if (e.target.value === '') {
                    atualizarCondicoes('prazoEntregaDias', undefined);
                    return;
                  }
                  const numero = Number(e.target.value);
                  atualizarCondicoes(
                    'prazoEntregaDias',
                    Number.isNaN(numero) ? undefined : Math.min(99, Math.max(0, numero))
                  );
                }}
              />
              <TextField
                label="Validade da proposta (dias)"
                required
                type="number"
                min={0}
                maxLength={3}
                value={form.condicoesComerciais.validadePropostaDias ?? ''}
                onChange={(e) => {
                  if (e.target.value === '') {
                    atualizarCondicoes('validadePropostaDias', undefined);
                    return;
                  }
                  const numero = Number(e.target.value);
                  atualizarCondicoes(
                    'validadePropostaDias',
                    Number.isNaN(numero) ? undefined : Math.min(999, Math.max(0, numero))
                  );
                }}
              />
            </div>

            <TextAreaField
              label={rotulos.local}
              required
              value={form.condicoesComerciais.localEntrega}
              onChange={(e) => atualizarCondicoes('localEntrega', e.target.value)}
              rows={2}
            />

            <CheckboxField
              label="Possui garantias?"
              checked={form.condicoesComerciais.possuiGarantias}
              onChange={(e) => atualizarCondicoes('possuiGarantias', e.target.checked)}
            />
            {form.condicoesComerciais.possuiGarantias && (
              <TextAreaField
                label="Detalhamento das garantias"
                value={form.condicoesComerciais.garantiasDetalhe ?? ''}
                onChange={(e) => atualizarCondicoes('garantiasDetalhe', e.target.value)}
                rows={2}
              />
            )}

            {tipoObjeto !== 'servicos' && (
              <div className="space-y-4 rounded-xl border border-ink-soft/15 p-4">
                <p className="font-mono text-xs uppercase tracking-wide text-ink-soft">Vigência, reajuste e entrega</p>
                <div className="grid grid-cols-2 gap-4">
                  <TextField
                    label="Vigência da ata / contrato"
                    value={form.condicoesComerciais.prazoVigencia ?? ''}
                    onChange={(e) => atualizarCondicoes('prazoVigencia', e.target.value)}
                    placeholder="Ex.: 12 meses, prorrogável por igual período"
                  />
                  <TextField
                    label="Reajuste (índice e data-base)"
                    value={form.condicoesComerciais.reajusteRepactuacao ?? ''}
                    onChange={(e) => atualizarCondicoes('reajusteRepactuacao', e.target.value)}
                    placeholder="Ex.: IPCA, após 12 meses"
                  />
                  <SelectField
                    label="Entrega parcelada?"
                    value={form.condicoesComerciais.entregaParcelada ?? ''}
                    onChange={(e) =>
                      atualizarCondicoes('entregaParcelada', (e.target.value || undefined) as 'sim' | 'nao' | undefined)
                    }
                    placeholder="Selecione"
                    options={[
                      { value: 'sim', label: 'Sim' },
                      { value: 'nao', label: 'Não' },
                    ]}
                  />
                  {form.condicoesComerciais.entregaParcelada === 'sim' && (
                    <TextField
                      label="Condições da entrega parcelada"
                      value={form.condicoesComerciais.entregaParceladaDetalhe ?? ''}
                      onChange={(e) => atualizarCondicoes('entregaParceladaDetalhe', e.target.value)}
                      placeholder="Ex.: conforme pedidos, em até 5 dias"
                    />
                  )}
                </div>
              </div>
            )}

            {tipoObjeto === 'servicos' && (
              <div className="space-y-4 rounded-xl border border-ink-soft/15 p-4">
                <p className="font-mono text-xs uppercase tracking-wide text-ink-soft">Execução do serviço</p>
                <div className="grid grid-cols-2 gap-4">
                  <TextField
                    label="Prazo de execução / vigência do contrato"
                    required
                    value={form.condicoesComerciais.prazoVigencia ?? ''}
                    onChange={(e) => atualizarCondicoes('prazoVigencia', e.target.value)}
                    placeholder="Ex.: 12 meses"
                  />
                  <TextField
                    label="Reajuste / repactuação (índice e data-base)"
                    required
                    value={form.condicoesComerciais.reajusteRepactuacao ?? ''}
                    onChange={(e) => atualizarCondicoes('reajusteRepactuacao', e.target.value)}
                    placeholder="Ex.: IPCA, após 12 meses"
                  />
                  <div>
                    <SelectField
                      label="Subcontratação permitida? (art. 122)"
                      required
                      value={form.condicoesComerciais.subcontratacao ?? ''}
                      onChange={(e) =>
                        atualizarCondicoes('subcontratacao', (e.target.value || undefined) as SubcontratacaoServico | undefined)
                      }
                      placeholder="Selecione"
                      options={Object.entries(SUBCONTRATACAO_SERVICO_LABEL).map(([value, label]) => ({ value, label }))}
                    />
                    {form.condicoesComerciais.subcontratacao && (
                      <p className="mt-1 font-body text-xs text-ink-soft">
                        {SUBCONTRATACAO_SERVICO_DESCRICAO[form.condicoesComerciais.subcontratacao]}
                      </p>
                    )}
                  </div>
                  <SelectField
                    label="Exige planilha de custos e formação de preços?"
                    required
                    value={form.condicoesComerciais.exigePlanilhaCustos ?? ''}
                    onChange={(e) =>
                      atualizarCondicoes('exigePlanilhaCustos', (e.target.value || undefined) as 'sim' | 'nao' | undefined)
                    }
                    placeholder="Selecione"
                    options={[
                      { value: 'sim', label: 'Sim' },
                      { value: 'nao', label: 'Não' },
                    ]}
                  />
                </div>
              </div>
            )}

          </div>
        )}

        {/* Aba 5 — Outras Exigências (checklist — mapeada da seção "Aceitação do Produto" do documento) */}
        {abaAtiva === 'outras' && (
          <div className="space-y-6">
            <ChecklistSection
              itens={form.outrasExigencias}
              onChangeStatus={(id, status) => atualizarItemChecklist('outrasExigencias', id, { status })}
              onChangeDetalhamento={(id, detalhamento) =>
                atualizarItemChecklist('outrasExigencias', id, { detalhamento })
              }
            />
          </div>
        )}

        {/* Aba 6 — Itens */}
        {abaAtiva === 'itens' && (
          <div className="space-y-6">
            <div className="flex items-center justify-between">
              <p className="font-body text-sm text-ink-soft">
                {!form.estrutura
                  ? 'Escolha a Estrutura da licitação na aba "Informações Gerais" para liberar o cadastro dos itens.'
                  : form.estrutura === 'item'
                    ? 'A Estrutura é "Item": cadastre os itens um a um.'
                    : form.estrutura === 'lote_grupo'
                      ? 'A Estrutura é "Lote/Grupo": crie os grupos e cadastre os itens dentro de cada um.'
                      : 'A Estrutura é "Item + Lote/Grupo": cadastre itens avulsos e/ou grupos com itens dentro.'}{' '}
                O total da oportunidade é calculado automaticamente a partir do preço de referência × quantidade de
                cada item. O número do item não pode se repetir.
              </p>
              <div className="flex shrink-0 gap-2">
                {permissoes.grupos && (
                  <Button variant="ghost" onClick={adicionarGrupo} className="whitespace-nowrap">
                    + Novo grupo
                  </Button>
                )}
                {permissoes.individuais && (
                  <Button variant="ghost" onClick={() => adicionarItem()} className="whitespace-nowrap">
                    + Item individual
                  </Button>
                )}
              </div>
            </div>

            {clienteEhDemais && (gruposExclusivosMeEpp > 0 || itensAvulsosExclusivosMeEpp > 0) && (
              <div className="rounded-xl border border-red-400 bg-red-50 px-4 py-3 font-body text-sm text-ink">
                <p className="font-semibold text-red-700">
                  Não será possível salvar: existem itens ou grupos exclusivos ME/EPP (Microempresa e Empresa de Pequeno
                  Porte) e o cliente não é deste porte de empresa (é "Demais").
                </p>
                <p className="mt-1">
                  Ainda constam {gruposExclusivosMeEpp} {gruposExclusivosMeEpp === 1 ? 'grupo' : 'grupos'} e{' '}
                  {itensAvulsosExclusivosMeEpp} {itensAvulsosExclusivosMeEpp === 1 ? 'item avulso' : 'itens avulsos'}{' '}
                  exclusivos. Remova-os com "Excluir grupo" ou com o "✕" do item para poder salvar, ou escolha outro
                  cliente.
                </p>
              </div>
            )}

            {form.estrutura && form.grupos.map((grupo) => {
              const itensDoGrupo = form.itens.filter((i) => i.grupoId === grupo.id);
              const situacaoGrupo = situacaoGrupoMeEpp(grupo.id);
              return (
                <div
                  key={grupo.id}
                  className={`overflow-hidden rounded-xl border-2 ${situacaoGrupo === 'misto' ? 'border-red-500' : 'border-forest'}`}
                >
                  {/* Cabeçalho do grupo em faixa verde-clara e moldura verde (25/11/2026),
                      no mesmo padrão da tela do cliente — separa o grupo dos itens individuais. */}
                  <div className="flex items-center justify-between gap-3 border-b border-forest/30 bg-forest-mist px-4 py-3">
                    <input
                      data-foco-grupo={grupo.id}
                      value={grupo.numero}
                      onChange={(e) => renumerarGrupo(grupo.id, e.target.value)}
                      placeholder="Nº"
                      className="w-14 rounded-md border border-transparent bg-transparent font-body text-sm font-semibold text-ink hover:border-ink-soft/20 focus:border-forest focus:outline-none"
                    />
                    <input
                      value={grupo.nome}
                      onChange={(e) => renomearGrupo(grupo.id, e.target.value)}
                      className="flex-1 rounded-md border border-transparent bg-transparent font-body text-sm font-semibold text-ink hover:border-ink-soft/20 focus:border-forest focus:outline-none"
                    />
                    <div className="flex shrink-0 items-center gap-2">
                      {itensDoGrupo.length > 0 && (
                        <CheckboxField
                          label="Grupo exclusivo ME/EPP"
                          checked={situacaoGrupo === 'exclusivo'}
                          onChange={(e) => definirExclusividadeGrupo(grupo.id, e.target.checked)}
                        />
                      )}
                      <Button variant="ghost" onClick={() => adicionarItem(grupo.id)} className="text-xs">
                        + Item no grupo
                      </Button>
                      <button
                        type="button"
                        onClick={() => removerGrupo(grupo.id)}
                        className="font-body text-xs text-red-600 hover:underline"
                      >
                        Excluir grupo
                      </button>
                    </div>
                  </div>

                  <div className="border-l-8 border-forest-mist p-4 pl-3">
                  {situacaoGrupo === 'misto' && (
                    <p className="mb-3 font-body text-xs font-semibold text-red-700">
                      Grupo misto não é permitido: este grupo mistura itens ME/EPP e ampla concorrência. Marque ou
                      desmarque "Grupo exclusivo ME/EPP" para valer para o grupo inteiro.
                    </p>
                  )}
                  <div className="space-y-3">
                    {itensDoGrupo.map((item) => (
                      <ItemLicitacaoRow key={item.id} item={item} onChange={atualizarItem} onRemover={removerItem} clienteEhDemais={clienteEhDemais} familias={familias} erroFamilias={erroFamilias} temCliente={Boolean(form.clienteId)} onCriarFamilia={criarFamilia} numeroRepetido={itensRepetidos.has(item.id)} />
                    ))}
                    {itensDoGrupo.length === 0 && (
                      <p className="font-body text-xs italic text-ink-soft">Nenhum item neste grupo ainda.</p>
                    )}
                  </div>

                  <div className="mt-3">
                    <Button variant="ghost" onClick={() => adicionarItem(grupo.id)} className="text-xs">
                      + Item no grupo
                    </Button>
                  </div>
                  </div>

                  <p className="bg-forest-mist px-4 py-2 text-right font-body text-sm font-semibold text-forest-deep">
                    Total do grupo: {formatarMoeda(totalReferenciaGrupo(form.itens, grupo.id))}
                  </p>
                </div>
              );
            })}

            {form.estrutura && (permissoes.individuais || itensIndividuais.length > 0) && (
              <div className="rounded-xl border border-ink-soft/15 p-4">
                <p className="mb-3 font-body text-sm font-semibold text-ink">Itens individuais</p>
                <div className="space-y-3">
                  {itensIndividuais.map((item) => (
                    <ItemLicitacaoRow key={item.id} item={item} onChange={atualizarItem} onRemover={removerItem} clienteEhDemais={clienteEhDemais} familias={familias} erroFamilias={erroFamilias} temCliente={Boolean(form.clienteId)} onCriarFamilia={criarFamilia} numeroRepetido={itensRepetidos.has(item.id)} />
                  ))}
                  {itensIndividuais.length === 0 && (
                    <p className="font-body text-xs italic text-ink-soft">Nenhum item individual ainda.</p>
                  )}
                </div>
              </div>
            )}

            {form.estrutura && (permissoes.grupos || permissoes.individuais) && (
              <div className="flex flex-wrap justify-end gap-2">
                {permissoes.grupos && (
                  <Button variant="ghost" onClick={adicionarGrupo} className="whitespace-nowrap">
                    + Novo grupo
                  </Button>
                )}
                {permissoes.individuais && (
                  <Button variant="ghost" onClick={() => adicionarItem()} className="whitespace-nowrap">
                    + Item individual
                  </Button>
                )}
              </div>
            )}

            <div className="rounded-xl border border-forest/30 bg-forest-mist px-4 py-3 text-right">
              <span className="font-body text-sm font-semibold text-forest-deep">
                Total da oportunidade: {formatarMoeda(totalOportunidade)}
              </span>
            </div>
          </div>
        )}

        {/* Ficha técnica (Parecer da Licitação) — 18/12/2026. O Cliente também lê esta aba no portal. */}
        {abaAtiva === 'ficha' && (
          <div className="space-y-4">
            <p className="font-body text-sm text-ink-soft">
              Parecer da licitação. O <strong>Cliente também vê esta aba</strong> no portal, depois que a licitação
              for liberada para ele — escreva com isso em mente. Pontos de atenção e riscos ficam na aba{' '}
              <strong>Ponto de Atenção</strong>; exigências e documentos já estão nas abas Habilitação, Declarações e
              Cond. Comerciais.
            </p>
            {FICHA_TECNICA_CAMPOS.map(({ chave, rotulo }) => (
              <TextAreaField
                key={chave}
                label={rotulo}
                value={form.fichaTecnica?.[chave] ?? ''}
                onChange={(e) =>
                  atualizarCampo('fichaTecnica', {
                    ...normalizarFichaTecnica(form.fichaTecnica),
                    [chave]: e.target.value,
                  })
                }
                rows={chave === 'lembrete' ? 4 : 6}
              />
            ))}
          </div>
        )}

        {/* Aba 7 — Ponto de Atenção */}
        {abaAtiva === 'atencao' && (
          <div className="space-y-2">
            <p className="font-body text-sm text-ink-soft">
              Riscos, restrições, observações e estratégia. Futuramente será preenchido automaticamente pela IA a
              partir da leitura do edital.
            </p>
            <TextAreaField
              label="Pontos de atenção"
              value={form.pontosAtencao}
              onChange={(e) => atualizarCampo('pontosAtencao', e.target.value)}
              rows={8}
            />
          </div>
        )}
          </div>
        </>
      )}
    </Modal>
  );
}

// Tabela de checklist de exigências — usada nas abas Habilitação (uma por
// subseção), Declarações e Outras Exigências. Cada linha tem 3 colunas: o
// nome fixo da exigência (não editável), um seletor Exigido/Não exigido
// (o "status" — o Analista marca o que o edital pede) e um campo de texto
// livre curto para anotar a variação específica ("Opções / Detalhamento").
// Não replica as sub-opções do documento original (ex.: "☐ Estadual ☐
// Municipal") como checkboxes separados — um único campo de texto cobre
// isso, a pedido do Márcio.
function ChecklistSection({
  titulo,
  itens,
  onChangeStatus,
  onChangeDetalhamento,
}: {
  titulo?: string;
  itens: ItemChecklistExigencia[];
  onChangeStatus: (id: string, status: StatusExigencia) => void;
  onChangeDetalhamento: (id: string, detalhamento: string) => void;
}) {
  return (
    <div className="space-y-2">
      {titulo && <p className="font-body text-sm font-semibold text-ink">{titulo}</p>}
      <div className="overflow-hidden rounded-xl border border-ink-soft/15">
        <div className="grid grid-cols-12 gap-2 border-b border-ink-soft/10 bg-paper-2/60 px-3 py-2 font-mono text-[11px] uppercase tracking-wide text-ink-soft">
          <div className="col-span-4">Exigência</div>
          <div className="col-span-3">Status</div>
          <div className="col-span-5">Opções / Detalhamento</div>
        </div>
        {itens.map((item) => (
          <div
            key={item.id}
            className="grid grid-cols-12 items-center gap-2 border-b border-ink-soft/10 px-3 py-2.5 last:border-b-0"
          >
            <div className="col-span-4 flex items-center gap-1.5 pr-2 font-body text-sm text-ink">
              <span>{item.label}</span>
              {explicacaoDaExigencia(item.id) && (
                <InfoTooltip titulo={item.label} texto={explicacaoDaExigencia(item.id) as string} />
              )}
            </div>
            <div className="col-span-3 flex gap-1.5">
              <button
                type="button"
                onClick={() => onChangeStatus(item.id, 'exigido')}
                className={`flex-1 rounded-md border px-2 py-1.5 font-body text-xs font-semibold transition-colors ${
                  item.status === 'exigido'
                    ? 'border-forest bg-forest text-white'
                    : 'border-ink-soft/25 text-ink-soft hover:border-forest/50'
                }`}
              >
                Exigido
              </button>
              <button
                type="button"
                onClick={() => onChangeStatus(item.id, 'nao_exigido')}
                className={`flex-1 rounded-md border px-2 py-1.5 font-body text-xs font-semibold transition-colors ${
                  item.status === 'nao_exigido'
                    ? 'border-ink-soft bg-ink-soft text-white'
                    : 'border-ink-soft/25 text-ink-soft hover:border-ink-soft/50'
                }`}
              >
                Não exigido
              </button>
            </div>
            <div className="col-span-5">
              <input
                value={item.detalhamento}
                onChange={(e) => onChangeDetalhamento(item.id, e.target.value)}
                className="w-full rounded-md border border-ink-soft/20 bg-white px-2.5 py-1.5 font-body text-sm text-ink focus:border-forest focus:outline-none"
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// Cesta básica/kit — edição dos componentes de um item (descrição, quantidade por
// kit e unidade). Opcional: item sem componentes é um item comum.
function ComponentesItemEditor({
  componentes,
  onChange,
}: {
  componentes: ComponenteItem[];
  onChange: (lista: ComponenteItem[]) => void;
}) {
  const [aberto, setAberto] = useState(componentes.length > 0);
  const [qtdTextos, setQtdTextos] = useState<string[]>(() =>
    componentes.map((c) => numeroParaCampoDecimal(c.quantidade, 3)),
  );

  // Se a lista chegar de fora (importação do JSON, rascunho restaurado), abre a seção e
  // refaz os textos das quantidades, que são guardados à parte por causa da máscara.
  useEffect(() => {
    if (componentes.length > 0) setAberto(true);
    setQtdTextos((t) =>
      t.length === componentes.length ? t : componentes.map((c) => numeroParaCampoDecimal(c.quantidade, 3)),
    );
  }, [componentes]);

  function alterar(indice: number, parcial: Partial<ComponenteItem>) {
    onChange(componentes.map((c, i) => (i === indice ? { ...c, ...parcial } : c)));
  }

  function adicionar() {
    setQtdTextos((t) => [...t, '1']);
    onChange([...componentes, { descricao: '', quantidade: 1 }]);
  }

  function remover(indice: number) {
    setQtdTextos((t) => t.filter((_, i) => i !== indice));
    onChange(componentes.filter((_, i) => i !== indice));
  }

  return (
    <div className="mt-2">
      <button
        type="button"
        onClick={() => setAberto((v) => !v)}
        aria-expanded={aberto}
        className="font-body text-xs font-semibold text-forest-deep hover:underline"
      >
        {aberto ? '▾' : '▸'} Componentes da cesta/kit (opcional)
        {componentes.length > 0 ? ` — ${componentes.length}` : ''}
      </button>
      {aberto && (
        <div className="mt-2 flex flex-col gap-2 rounded-md border border-ink-soft/15 bg-white p-3">
          <p className="font-body text-xs text-ink-soft">
            Use para cesta básica ou kit: liste cada componente com a quantidade por cesta. Não tem valor: o
            preço é o do item. A marca e o modelo de cada componente o cliente informa na Proposta Comercial.
          </p>
          {componentes.map((c, i) => (
            <div key={i} className="flex flex-wrap items-end gap-2">
              <div className="min-w-[14rem] flex-1">
                <TextField
                  label={i === 0 ? 'Componente' : ''}
                  aria-label={`Componente ${i + 1}`}
                  value={c.descricao}
                  maxLength={200}
                  onChange={(e) => alterar(i, { descricao: e.target.value })}
                />
              </div>
              <div className="w-24 shrink-0">
                <TextField
                  label={i === 0 ? 'Qtde por cesta' : ''}
                  aria-label={`Quantidade do componente ${i + 1}`}
                  type="text"
                  value={qtdTextos[i] ?? ''}
                  onChange={(e) => {
                    const texto = aplicarMascaraAoDigitar(e.target.value, 3);
                    setQtdTextos((t) => t.map((x, j) => (j === i ? texto : x)));
                    alterar(i, { quantidade: campoParaNumeroDecimal(texto, 3) ?? 0 });
                  }}
                />
              </div>
              <div className="w-24 shrink-0">
                <TextField
                  label={i === 0 ? 'Unidade' : ''}
                  aria-label={`Unidade do componente ${i + 1}`}
                  value={c.unidade ?? ''}
                  maxLength={20}
                  placeholder="kg, un, L"
                  onChange={(e) => alterar(i, { unidade: e.target.value || undefined })}
                />
              </div>
              <button
                type="button"
                onClick={() => remover(i)}
                aria-label={`Remover componente ${i + 1}`}
                className="mb-1 rounded-md px-2 py-1.5 font-body text-xs text-ink-soft hover:bg-red-50 hover:text-red-600"
              >
                Remover
              </button>
            </div>
          ))}
          <button
            type="button"
            onClick={adicionar}
            disabled={componentes.length >= MAX_COMPONENTES_ITEM}
            className="self-start rounded-md border border-forest/40 px-3 py-1.5 font-body text-xs font-semibold text-forest-deep hover:bg-forest-mist disabled:opacity-50"
          >
            + Adicionar componente
          </button>
        </div>
      )}
    </div>
  );
}

// Linha de edição de um item — reutilizada tanto dentro de grupos quanto na
// lista de itens individuais.
function ItemLicitacaoRow({
  item,
  onChange,
  onRemover,
  clienteEhDemais,
  familias,
  erroFamilias,
  temCliente,
  onCriarFamilia,
  numeroRepetido = false,
}: {
  item: ItemLicitacao;
  onChange: <K extends keyof ItemLicitacao>(id: string, campo: K, valor: ItemLicitacao[K]) => void;
  onRemover: (id: string) => void;
  /** true quando o cliente atribuído a esta licitação é classificado como
   *  "Demais" — usado só pra mostrar um aviso quando o item também é
   *  marcado "Exclusivo para ME/EPP" (esse cliente não vai poder enviar
   *  proposta nele). Não impede o cadastro — o dado pode estar certo
   *  mesmo assim, é uma informação real do edital. */
  clienteEhDemais?: boolean;
  /** Famílias ativas do cliente da licitação (relatórios). */
  familias: FamiliaProduto[];
  erroFamilias: string | null;
  /** false enquanto nenhum cliente foi escolhido na aba Vinculação. */
  temCliente: boolean;
  onCriarFamilia: (nome: string) => Promise<FamiliaProduto>;
  /** true quando outro item da mesma licitação tem este mesmo número. */
  numeroRepetido?: boolean;
}) {
  const [criandoFamilia, setCriandoFamilia] = useState(false);
  const [nomeNovaFamilia, setNomeNovaFamilia] = useState('');
  const [salvandoFamilia, setSalvandoFamilia] = useState(false);
  const [erroNovaFamilia, setErroNovaFamilia] = useState<string | null>(null);

  async function salvarNovaFamilia() {
    if (!nomeNovaFamilia.trim()) return;
    setSalvandoFamilia(true);
    setErroNovaFamilia(null);
    try {
      const nova = await onCriarFamilia(nomeNovaFamilia);
      onChange(item.id, 'familiaId', nova.id);
      setNomeNovaFamilia('');
      setCriandoFamilia(false);
    } catch (e) {
      setErroNovaFamilia(e instanceof Error ? e.message : 'Não foi possível criar a família.');
    } finally {
      setSalvandoFamilia(false);
    }
  }

  // Mesmo problema do "Valor total da licitação" (ver numeroParaCampoDecimal
  // no topo do arquivo): um <input type="number"> nativo não entende
  // separador de milhar nem vírgula decimal. Preço unitário de referência
  // pode vir do edital com muitas casas decimais (ex.: 4,57550140) — usamos
  // o mesmo limite de 10 casas do "Valor total da licitação" em vez de 6,
  // que estava truncando/arredondando valores digitados com mais precisão.
  const [precoTexto, setPrecoTexto] = useState(() => numeroParaCampoDecimal(item.precoReferencia, 10, 2));
  // Mesmo padrão BR (ponto de milhar) aplicado à quantidade — um pregão pode
  // ter itens com quantidades grandes (ex.: 10.000 unidades), e o
  // <input type="number"> nativo não exibe separador de milhar.
  const [qtdeTexto, setQtdeTexto] = useState(() => numeroParaCampoDecimal(item.quantidade, 0));

  return (
    <div
      className={`relative rounded-lg p-3 ${
        item.exclusivoMeEpp ? 'border-l-4 border-brass bg-brass-pale/40' : 'bg-paper-2/60'
      }`}
    >
      {/* Item exclusivo para ME/EPP: faixa e selo dourados (25/11/2026), iguais aos da
          tela do cliente. Dentro de grupo o selo não se repete: quem sinaliza é a caixa
          "Grupo exclusivo ME/EPP" do cabeçalho do grupo (27/11/2026). */}
      {item.exclusivoMeEpp && !item.grupoId && (
        <div className="mb-2 pr-8">
          <span className="inline-block whitespace-nowrap rounded-full border border-brass bg-brass-pale px-2.5 py-0.5 font-body text-[11px] font-bold uppercase tracking-wide text-brass">
            Exclusivo ME/EPP
          </span>
        </div>
      )}
      <button
        type="button"
        onClick={() => onRemover(item.id)}
        aria-label="Remover item"
        className="absolute right-2 top-2 rounded-md p-1 text-ink-soft/50 hover:bg-red-50 hover:text-red-600"
      >
        ✕
      </button>

      <div className="flex flex-wrap items-end gap-2 pr-8">
        <div className="w-16 shrink-0" data-foco-item={item.id}>
          <TextField
            label="Nº"
            value={item.numero}
            onChange={(e) => onChange(item.id, 'numero', e.target.value)}
            className={numeroRepetido ? '!border-red-500 !bg-red-50' : ''}
          />
          {numeroRepetido && <p className="mt-1 font-body text-[11px] font-semibold text-red-600">Repetido</p>}
        </div>
        <div className="w-44 shrink-0">
          <SeletorUnidadeMedida valor={item.unidadeMedida} onChange={(v) => onChange(item.id, 'unidadeMedida', v)} />
        </div>
        <div className="w-28 shrink-0">
          <TextField
            label="Qtde"
            type="text"
            value={qtdeTexto}
            onChange={(e) => {
              const textoFormatado = aplicarMascaraAoDigitar(e.target.value, 0);
              setQtdeTexto(textoFormatado);
              onChange(item.id, 'quantidade', campoParaNumeroDecimal(textoFormatado, 0) ?? 0);
            }}
            onBlur={() => setQtdeTexto(numeroParaCampoDecimal(campoParaNumeroDecimal(qtdeTexto, 0), 0))}
          />
        </div>
        <div className="w-44 shrink-0">
          <TextField
            label="Valor Unit. Referência"
            type="text"
            value={precoTexto}
            onChange={(e) => {
              const textoFormatado = aplicarMascaraAoDigitar(e.target.value, 10);
              setPrecoTexto(textoFormatado);
              onChange(item.id, 'precoReferencia', campoParaNumeroDecimal(textoFormatado, 10) ?? 0);
            }}
            onBlur={() => setPrecoTexto(numeroParaCampoDecimal(campoParaNumeroDecimal(precoTexto, 10), 10, 2))}
          />
        </div>
        <div className="w-48 shrink-0">
          <p className="mb-1.5 whitespace-nowrap font-mono text-xs uppercase tracking-wide text-ink-soft">
            Total Referência
          </p>
          <div className="whitespace-nowrap rounded-md border border-ink-soft/20 bg-white px-3 py-2.5 font-body text-sm font-medium text-ink">
            {formatarMoeda(totalReferenciaItem(item))}
          </div>
        </div>
      </div>

      <div className="mt-2">
        <TextAreaField
          label="Descrição"
          value={item.descricao}
          onChange={(e) => onChange(item.id, 'descricao', e.target.value)}
          rows={3}
        />
      </div>

      {/* Cesta básica/kit (migração 073): componentes do item, com a quantidade por kit.
          Sem valor — o preço é só o do item. A marca e o modelo, o cliente informa na Proposta. */}
      <ComponentesItemEditor
        componentes={item.componentes ?? []}
        onChange={(lista) => onChange(item.id, 'componentes', lista.length > 0 ? lista : undefined)}
      />

      {/* Família de produto — alimenta os relatórios por família. Lista
          limitada às famílias ativas do cliente da licitação; nova família
          só pode ser criada aqui, nunca digitada solta no item. */}
      <div className="mt-2">
        {!temCliente ? (
          <p className="font-body text-xs italic text-ink-soft">
            Selecione o cliente na aba Vinculação para escolher a família do item.
          </p>
        ) : (
          <div className="flex flex-wrap items-end gap-2">
            <div className="w-64 max-w-full">
              <SelectField
                label="Família do produto"
                value={item.familiaId ?? ''}
                onChange={(e) => onChange(item.id, 'familiaId', e.target.value || undefined)}
                options={[{ value: '', label: 'Sem família' }, ...familias.map((f) => ({ value: f.id, label: f.nome }))]}
              />
            </div>
            {!criandoFamilia && (
              <Button variant="ghost" onClick={() => setCriandoFamilia(true)} className="text-xs">
                + Nova família
              </Button>
            )}
            {criandoFamilia && (
              <>
                <div className="w-56 max-w-full">
                  <TextField
                    label="Nome da nova família"
                    value={nomeNovaFamilia}
                    onChange={(e) => setNomeNovaFamilia(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void salvarNovaFamilia();
                      }
                    }}
                  />
                </div>
                <Button variant="ghost" onClick={() => void salvarNovaFamilia()} disabled={salvandoFamilia} className="text-xs">
                  {salvandoFamilia ? 'Salvando...' : 'Salvar'}
                </Button>
                <Button
                  variant="ghost"
                  onClick={() => {
                    setCriandoFamilia(false);
                    setNomeNovaFamilia('');
                    setErroNovaFamilia(null);
                  }}
                  className="text-xs"
                >
                  Cancelar
                </Button>
              </>
            )}
          </div>
        )}
        {(erroNovaFamilia || erroFamilias) && (
          <p className="mt-1 text-xs text-red-600">{erroNovaFamilia ?? erroFamilias}</p>
        )}
      </div>

      {/* "Exclusivo para ME/EPP" só se aplica a item individual — a pedido
          do Márcio (02/10): quando o item pertence a um grupo, a
          exclusividade é decidida no nível do grupo/lote (regra de
          licitação), não item a item, então o checkbox não aparece aqui
          para itens dentro de grupo. */}
      {!item.grupoId && (
        <div className="mt-2">
          <CheckboxField
            label="Exclusivo para ME/EPP"
            checked={item.exclusivoMeEpp}
            onChange={(e) => onChange(item.id, 'exclusivoMeEpp', e.target.checked)}
          />
          {item.exclusivoMeEpp && clienteEhDemais && (
            <p className="mt-1.5 rounded-md bg-brass-pale/60 px-2.5 py-1.5 font-body text-xs text-brass">
              ⚠️ O cliente desta licitação é classificado como "Demais" — ele não vai poder enviar proposta
              neste item (o sistema bloqueia isso automaticamente na Proposta Comercial dele).
            </p>
          )}
        </div>
      )}
    </div>
  );
}
