import {
  perfilPermiteAcao,
  type AbaDocumentos,
  type ContagemPendencia,
  type Papel,
  type Pendencias,
} from '@sisdoc/contratos';
import type { JSX } from 'react';
import type { Grupo } from '../aplicacao/rotas';
import { EstadoConteudo } from '../compartilhado/estado-conteudo';
import { EMISSAO_INDISPONIVEL_MODELO } from '../compartilhado/glossario';

type Cartao = Exclude<keyof Pendencias, 'modeloAprovado'>;
/** Pendências lidas pela aplicação (uma leitura para o Início e para os contadores do menu). */
export type EstadoPendencias = { dados: Pendencias | null; falha: string | null };
/** Abre o destino de uma contagem: o documento quando há um só, a lista do grupo, ou nada a fazer. */
export type AbrirContagem = (aba: AbaDocumentos, contagem: ContagemPendencia, grupo?: Grupo) => void;

/** O perfil tem filas de documento (prepara, recebe encaminhamentos ou emite); o admin não tem. */
export function temFilasDeDocumento(papel: Papel): boolean {
  return (['criar_rascunho', 'receber_encaminhamento', 'emitir'] as const).some((acao) =>
    perfilPermiteAcao(papel, acao),
  );
}

/** Cartões por perfil (FR-023; auditoria R2): título, aba da lista e se mostra o aviso do modelo (FR-018). */
const CARTOES: Record<Cartao, { titulo: string; aba: AbaDocumentos; avisoModelo: boolean }> = {
  aguardandoMinhaConferencia: { titulo: 'Aguardando minha conferência', aba: 'encaminhadas', avisoModelo: true },
  prontasParaEmitir: { titulo: 'Prontas para emitir', aba: 'conferidas', avisoModelo: true },
  meusRascunhos: { titulo: 'Meus rascunhos', aba: 'rascunhos', avisoModelo: false },
  devolvidasAMim: { titulo: 'Devolvidas a mim', aba: 'devolvidas', avisoModelo: false },
  encaminhadasPorMim: { titulo: 'Encaminhadas por mim', aba: 'encaminhadas', avisoModelo: false },
  prontasComDadosAlterados: { titulo: 'Conferidas com dados alterados', aba: 'conferidas', avisoModelo: false },
};
const NOMES_DTC = { DTC_IPAM: 'DTC IPAM', DTC_COMISSIONADO: 'DTC Comissionado', DTC_INSS: 'DTC INSS' } as const;

/** Ordem dos cartões: quem recebe encaminhamentos começa pelo que aguarda a conferência dele (US5 cena 2). */
function ordemDosCartoes(dados: Pendencias): Cartao[] {
  const ordem: Cartao[] = dados.aguardandoMinhaConferencia
    ? ['aguardandoMinhaConferencia', 'prontasParaEmitir', 'meusRascunhos', 'devolvidasAMim', 'encaminhadasPorMim']
    : ['meusRascunhos', 'devolvidasAMim', 'encaminhadasPorMim', 'prontasParaEmitir'];
  const alteradas = dados.prontasComDadosAlterados;
  // Só aparece quando há algo a devolver: são conferidas que não podem ser emitidas (FR-017).
  if (alteradas && alteradas.DOF + alteradas.DTC > 0) ordem.push('prontasComDadosAlterados');
  return ordem.filter((cartao) => dados[cartao] !== null);
}

/**
 * Tipos com documentos no cartão cujo modelo ainda não tem aprovação formal (FR-018). Na DTC, só os tipos que o cartão
 * conta de fato (`tiposDtc`): uma DTC IPAM pronta não ganha o aviso do modelo da DTC INSS.
 */
function modelosSemAprovacao(contagem: ContagemPendencia, modelos: Pendencias['modeloAprovado']): string[] {
  const tipos: string[] = [];
  if (contagem.DOF > 0 && !modelos.DOF) tipos.push('DOF');
  for (const tipo of ['DTC_IPAM', 'DTC_COMISSIONADO', 'DTC_INSS'] as const) {
    if (contagem.tiposDtc.includes(tipo) && !modelos[tipo]) tipos.push(NOMES_DTC[tipo]);
  }
  return tipos;
}

const nomeGrupo = (grupo: Grupo, quantidade: number): string => `${grupo}${quantidade === 1 ? '' : 's'}`;

type BotaoCartao = (texto: string, grupo?: Grupo) => JSX.Element;

/** Um documento só abre o documento; um grupo só, a lista dele; os dois grupos, um botão para cada. */
function botoesDoCartao(contagem: ContagemPendencia, botao: BotaoCartao): JSX.Element | JSX.Element[] {
  const grupos = (['DOF', 'DTC'] as const).filter((grupo) => contagem[grupo] > 0);
  if (contagem.unicoDocumentoId) return botao(`Abrir a ${grupos[0]}`);
  if (grupos.length === 1) return botao(`Ver as ${nomeGrupo(grupos[0], 2)}`, grupos[0]);
  return grupos.map((grupo) => botao(`Ver ${contagem[grupo]} ${nomeGrupo(grupo, contagem[grupo])}`, grupo));
}

function CartaoPendencia({
  cartao,
  contagem,
  modelos,
  onAbrir,
}: {
  cartao: Cartao;
  contagem: ContagemPendencia;
  modelos: Pendencias['modeloAprovado'];
  onAbrir: AbrirContagem;
}): JSX.Element {
  const { titulo, aba, avisoModelo } = CARTOES[cartao];
  const total = contagem.DOF + contagem.DTC;
  const semAprovacao = avisoModelo ? modelosSemAprovacao(contagem, modelos) : [];
  // Nome acessível com a contagem (auditoria, "Foco"): "Devolvidas a mim (2): ver as DTCs".
  const botao: BotaoCartao = (texto, grupo) => (
    <button
      key={grupo ?? 'unico'}
      type="button"
      className="secundario"
      aria-label={`${titulo} (${total}): ${texto.charAt(0).toLowerCase()}${texto.slice(1)}`}
      onClick={() => onAbrir(aba, contagem, grupo)}
    >
      {texto}
    </button>
  );
  return (
    <li className="cartao-pendencia">
      <h4 id={`cartao-${cartao}`}>{titulo}</h4>
      <p className="numero-cartao">{total}</p>
      {total > 0 && <p className="detalhe-cartao">{`DOF ${contagem.DOF} · DTC ${contagem.DTC}`}</p>}
      {total === 0 ? (
        <p className="vazio-cartao">Nada pendente.</p>
      ) : (
        <div className="acoes-cartao">{botoesDoCartao(contagem, botao)}</div>
      )}
      {semAprovacao.length > 0 && (
        <p className="aviso-situacao bloqueio-modelo">
          <strong>{`${EMISSAO_INDISPONIVEL_MODELO} (${semAprovacao.join(', ')})`}</strong>
        </p>
      )}
    </li>
  );
}

type PropsPendencias = {
  estado: EstadoPendencias | null;
  onAbrir: AbrirContagem;
  onTentarDeNovo: () => void;
};

/** Falha sem dados, carregando ou os cartões (com o aviso de desatualização quando a releitura falhou). */
function ConteudoPendencias({ estado, onAbrir, onTentarDeNovo }: PropsPendencias): JSX.Element {
  const dados = estado?.dados ?? null;
  if (!dados && estado?.falha)
    return (
      <EstadoConteudo
        tipo="erro"
        titulo="Não foi possível carregar as pendências."
        detalhe={estado.falha}
        onTentarDeNovo={onTentarDeNovo}
      />
    );
  if (!dados) return <EstadoConteudo tipo="carregando" texto="Carregando as pendências..." />;
  return (
    <>
      {/* Releitura (foco ou alteração) que falhou: os números mostrados podem estar desatualizados. */}
      {estado?.falha && (
        <div className="aviso-situacao aviso-pendencias" role="status">
          <p>Não foi possível atualizar as pendências: os números abaixo e os do menu podem estar desatualizados.</p>
          <button type="button" className="secundario" onClick={onTentarDeNovo}>
            Tentar de novo
          </button>
        </div>
      )}
      <ul className="cartoes-pendencias">
        {ordemDosCartoes(dados).map((cartao) => (
          <CartaoPendencia
            key={cartao}
            cartao={cartao}
            contagem={dados[cartao]!}
            modelos={dados.modeloAprovado}
            onAbrir={onAbrir}
          />
        ))}
      </ul>
    </>
  );
}

/** "Minhas pendências" (FR-023): cartões com contador e destino direto; a leitura é da aplicação. */
export function CartoesPendencias(props: PropsPendencias): JSX.Element {
  return (
    <section className="pendencias-inicio" aria-labelledby="pendencias-titulo">
      <h3 id="pendencias-titulo">Minhas pendências</h3>
      <ConteudoPendencias {...props} />
    </section>
  );
}
