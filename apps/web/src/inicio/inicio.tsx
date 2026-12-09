import {
  perfilPermiteAcao,
  situacaoRecenteSchema,
  type AbaDocumentos,
  type ContagemPendencia,
  type Papel,
  type Pendencias,
  type RecenteArmazenado,
  type Recentes,
  type SituacaoRecente,
} from '@sisdoc/contratos';
import { useEffect, useState } from 'react';
import type { Grupo, Rota } from '../aplicacao/rotas';
import { EstadoConteudo, falhaDaLista } from '../compartilhado/estado-conteudo';
import { EMISSAO_INDISPONIVEL_MODELO, SITUACOES } from '../compartilhado/glossario';
import { api } from '../infraestrutura/api';
import { PainelAdmin } from './painel-admin';
import { descartarRecentes, lerRecentes, parametroRecente } from './recentes';

type Cartao = Exclude<keyof Pendencias, 'modeloAprovado'>;
/** Pendências lidas pela aplicação (uma leitura para o Início e para os contadores do menu). */
export type EstadoPendencias = { dados: Pendencias | null; falha: string | null };
/** Abre o destino de uma contagem: o documento quando há um só, a lista do grupo, ou nada a fazer. */
export type AbrirContagem = (aba: AbaDocumentos, contagem: ContagemPendencia, grupo?: Grupo) => void;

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
const NOMES_SITUACAO: Record<SituacaoRecente, string> = {
  rascunhos: SITUACOES.rascunho,
  encaminhadas: SITUACOES.encaminhada,
  devolvidas: SITUACOES.devolvida,
  conferidas: SITUACOES.conferida,
};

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

const nomeGrupo = (grupo: Grupo, quantidade: number) => `${grupo}${quantidade === 1 ? '' : 's'}`;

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
}) {
  const { titulo, aba, avisoModelo } = CARTOES[cartao];
  const total = contagem.DOF + contagem.DTC;
  const grupos = (['DOF', 'DTC'] as const).filter((grupo) => contagem[grupo] > 0);
  const semAprovacao = avisoModelo ? modelosSemAprovacao(contagem, modelos) : [];
  // Nome acessível com a contagem (auditoria, "Foco"): "Devolvidas a mim (2): ver as DTCs".
  const botao = (texto: string, grupo?: Grupo) => (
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
        <div className="acoes-cartao">
          {contagem.unicoDocumentoId
            ? botao(`Abrir a ${grupos[0]}`)
            : grupos.length === 1
              ? botao(`Ver as ${nomeGrupo(grupos[0], 2)}`, grupos[0])
              : grupos.map((grupo) => botao(`Ver ${contagem[grupo]} ${nomeGrupo(grupo, contagem[grupo])}`, grupo))}
        </div>
      )}
      {semAprovacao.length > 0 && (
        <p className="aviso-situacao bloqueio-modelo">
          <strong>{`${EMISSAO_INDISPONIVEL_MODELO} (${semAprovacao.join(', ')})`}</strong>
        </p>
      )}
    </li>
  );
}

/** "Minhas pendências" (FR-023): cartões com contador e destino direto; a leitura é da aplicação. */
function CartoesPendencias({
  estado,
  onAbrir,
  onTentarDeNovo,
}: {
  estado: EstadoPendencias | null;
  onAbrir: AbrirContagem;
  onTentarDeNovo: () => void;
}) {
  const dados = estado?.dados ?? null;
  return (
    <section className="pendencias-inicio" aria-labelledby="pendencias-titulo">
      <h3 id="pendencias-titulo">Minhas pendências</h3>
      {!dados && estado?.falha ? (
        <EstadoConteudo
          tipo="erro"
          titulo="Não foi possível carregar as pendências."
          detalhe={estado.falha}
          onTentarDeNovo={onTentarDeNovo}
        />
      ) : !dados ? (
        <EstadoConteudo tipo="carregando" texto="Carregando as pendências..." />
      ) : (
        <>
          {/* Releitura (foco ou alteração) que falhou: os números mostrados podem estar desatualizados. */}
          {estado?.falha && (
            <div className="aviso-situacao aviso-pendencias" role="status">
              <p>
                Não foi possível atualizar as pendências: os números abaixo e os do menu podem estar desatualizados.
              </p>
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
      )}
    </section>
  );
}

/**
 * "Continuar de onde parei" (FR-024; US5 cena 4): lê do navegador só os identificadores e pede os rótulos a
 * `GET /recentes` uma vez, ao abrir o Início (a consulta é auditada por pessoa). Sem itens guardados, nada é pedido.
 * Os itens que a API descarta (sem acesso ou inexistentes) saem do armazenamento.
 */
function ContinuarDeOndeParei({
  usuarioId,
  onAbrir,
  onErro,
}: {
  usuarioId: string;
  onAbrir: (item: RecenteArmazenado, situacao: SituacaoRecente | null) => void;
  onErro: (erro: unknown) => void;
}) {
  const [guardados] = useState(() => lerRecentes(usuarioId));
  const [resposta, setResposta] = useState<Recentes | null>(null);
  const [falha, setFalha] = useState<string | null>(null);
  const [versao, setVersao] = useState(0);
  useEffect(() => {
    if (!guardados.length) return;
    let ativo = true;
    api
      .recentes(guardados.map(parametroRecente))
      .then((resultado) => {
        if (!ativo) return;
        descartarRecentes(usuarioId, resultado.descartados);
        setResposta(resultado);
      })
      .catch((erro: unknown) => {
        if (ativo) setFalha(falhaDaLista(erro, onErro));
      });
    return () => {
      ativo = false;
    };
  }, [guardados, usuarioId, versao, onErro]);

  const itens =
    resposta?.itens.flatMap((item) => {
      const guardado = guardados.find((atual) => parametroRecente(atual) === item.item);
      if (!guardado) return [];
      const situacao = situacaoRecenteSchema.safeParse(item.situacao);
      return [{ ...item, guardado, situacao: situacao.success ? situacao.data : null }];
    }) ?? [];
  return (
    <section className="recentes-inicio" aria-labelledby="recentes-titulo">
      <h3 id="recentes-titulo">Continuar de onde parei</h3>
      {!guardados.length ? (
        <p className="vazio-cartao">Os últimos servidores e documentos abertos neste navegador aparecem aqui.</p>
      ) : falha !== null ? (
        <EstadoConteudo
          tipo="erro"
          titulo="Não foi possível carregar os itens recentes."
          detalhe={falha}
          onTentarDeNovo={() => {
            setFalha(null);
            setVersao((atual) => atual + 1);
          }}
        />
      ) : !resposta ? (
        <EstadoConteudo tipo="carregando" texto="Carregando os itens recentes..." />
      ) : !itens.length ? (
        <p className="vazio-cartao">Os itens abertos antes não estão mais disponíveis.</p>
      ) : (
        <ul className="lista-recentes">
          {itens.map((item) => (
            <li key={item.item}>
              <button type="button" className="secundario" onClick={() => onAbrir(item.guardado, item.situacao)}>
                {item.rotulo}
                {item.situacao ? ` — ${NOMES_SITUACAO[item.situacao]}` : ''}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * Início como área de trabalho (fatia 8; US5; FR-023, FR-024): quem prepara ou confere vê "Minhas pendências"; o admin
 * vê o painel de dados, sem filas de documento; todos veem "Continuar de onde parei".
 */
export function Inicio({
  papel,
  usuarioId,
  pendencias,
  onAbrirContagem,
  onAbrirRecente,
  onIr,
  onTentarDeNovo,
  onErro,
}: {
  papel: Papel;
  usuarioId: string;
  pendencias: EstadoPendencias | null;
  onAbrirContagem: AbrirContagem;
  onAbrirRecente: (item: RecenteArmazenado, situacao: SituacaoRecente | null) => void;
  onIr: (rota: Rota) => void;
  onTentarDeNovo: () => void;
  onErro: (erro: unknown) => void;
}) {
  const temFilas = (['criar_rascunho', 'receber_encaminhamento', 'emitir'] as const).some((acao) =>
    perfilPermiteAcao(papel, acao),
  );
  return (
    <div className="inicio-trabalho">
      {temFilas ? (
        <CartoesPendencias estado={pendencias} onAbrir={onAbrirContagem} onTentarDeNovo={onTentarDeNovo} />
      ) : (
        perfilPermiteAcao(papel, 'administrar_importacao') && <PainelAdmin onIr={onIr} onErro={onErro} />
      )}
      <ContinuarDeOndeParei usuarioId={usuarioId} onAbrir={onAbrirRecente} onErro={onErro} />
    </div>
  );
}
