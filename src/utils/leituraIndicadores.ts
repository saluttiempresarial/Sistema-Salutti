// src/utils/leituraIndicadores.ts
//
// "Leitura" de cada aba dos relatórios: uma frase calculada pelo sistema que
// resume o que os números da aba dizem, em linguagem simples. Só descreve fatos
// (não traz recomendação interna), por isso também serve ao cliente.
import type { IndicadoresAdmin } from '../types/indicadores';
import { formatarNumero } from './prazoUtils';

export type AbaLeitura = 'geral' | 'funil' | 'clientes' | 'preco' | 'perdas';

const pct = (v: number) => `${formatarNumero(v, 1)}%`;
const plural = (n: number, um: string, varios: string) => `${formatarNumero(n)} ${n === 1 ? um : varios}`;

function leituraFunil(i: IndicadoresAdmin, comDetalheDeNaoParticipacao: boolean): string {
  const r = i.relatorioPrincipal;
  if (r.enviadas === 0) return 'Nenhuma licitação foi enviada ao cliente nos filtros escolhidos.';
  const partes = [
    `${r.enviadas === 1 ? 'Foi enviada 1 licitação' : `Foram enviadas ${formatarNumero(r.enviadas)} licitações`} ao cliente: ele participou de ${formatarNumero(r.participou)}`,
  ];
  if (r.naoParticipacao > 0) partes.push(`não participou de ${formatarNumero(r.naoParticipacao)}`);
  if (r.semRetorno > 0) partes.push(`${plural(r.semRetorno, 'está', 'estão')} sem resposta`);
  const emAnalise = r.arrematadasEmAnalise + r.perdidasEmAnalise;
  let texto = `${partes.join(', ')}. Resultados definitivos (homologados): ${plural(r.ganhas, 'ganha', 'ganhas')} e ${plural(r.perdidas, 'perdida', 'perdidas')}`;
  if (emAnalise > 0) texto += `; ${`${formatarNumero(emAnalise)} em análise (ainda sem homologação)`}`;
  texto += '.';
  if (comDetalheDeNaoParticipacao && r.naoParticipacao > 0) {
    texto += ` Não participação: ${plural(r.naoParticipacaoRecusa, 'recusa do cliente', 'recusas do cliente')} e ${plural(r.naoParticipacaoBloqueio, 'bloqueio do sistema', 'bloqueios do sistema')}.`;
  }
  return texto;
}

function leituraPreco(i: IndicadoresAdmin): string | null {
  const partes: string[] = [];
  const t = i.taxaVitoria.atual;
  if (t.percentualQuantidade !== null) {
    partes.push(`Taxa de vitória por item: ${pct(t.percentualQuantidade)} (${plural(t.ganhos, 'ganho', 'ganhos')} em ${plural(t.ganhos + t.perdidos, 'item disputado', 'itens disputados')})`);
  }
  const g = i.ganhoSobreMinimo.geral;
  if (g !== null) {
    partes.push(
      g < 0
        ? `nos itens ganhos, vendemos em média ${pct(Math.abs(g))} abaixo do mínimo do cliente`
        : `nos itens ganhos, vendemos em média ${pct(g)} acima do mínimo do cliente`,
    );
  }
  if (partes.length === 0) return null;
  const [primeira, ...resto] = partes;
  return `${[primeira, ...resto].join('; ')}.`;
}

function leituraPerdas(i: IndicadoresAdmin): string {
  const partes: string[] = [];
  const nao = i.motivosNaoParticipacao.total;
  if (nao > 0) partes.push(`${plural(nao, 'licitação sem participação do cliente', 'licitações sem participação do cliente')}`);
  const fora = i.foraDeMercado.quantidade;
  if (fora > 0) partes.push(`${plural(fora, 'item perdido', 'itens perdidos')} para vencedor abaixo do mínimo do cliente`);
  const evitaveis = i.perdasEvitaveis.linhas.length;
  if (evitaveis > 0) partes.push(plural(evitaveis, 'perda evitável', 'perdas evitáveis'));
  const habilitacao = i.perdasHabilitacao.quantidade;
  if (habilitacao > 0) partes.push(plural(habilitacao, 'perda na habilitação', 'perdas na habilitação'));
  if (partes.length === 0) return 'Nenhuma não participação ou perda registrada nos filtros escolhidos.';
  return `No período: ${partes.join('; ')}.`;
}

/** Frase de leitura da aba, ou null quando não há o que resumir. */
export function leituraDaAba(aba: AbaLeitura, indicadores: IndicadoresAdmin): string | null {
  switch (aba) {
    case 'geral':
      return leituraFunil(indicadores, false);
    case 'funil':
      return leituraFunil(indicadores, true);
    case 'preco':
      return leituraPreco(indicadores);
    case 'perdas':
      return leituraPerdas(indicadores);
    default:
      return null;
  }
}
