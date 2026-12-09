import { type BlocoRascunhoDof, type CodigoBlocoDof, type ReferenciaServidor } from '@sisdoc/contratos';
import { useId, useState, type JSX } from 'react';
import { ErroApi } from '../../infraestrutura/api';
import { EditorBlocoDof, NovoBlocoDof, OrientacoesBlocosDof } from './bloco-dof';
import { SugestoesHistoricoDof, textoSugestaoBloco } from './sugestoes-historico-dof';

type Props = {
  pessoaId: string;
  vinculoId: string;
  blocos: BlocoRascunhoDof[];
  /** Ids dos blocos já gravados: esses não são apagados, só desativados. */
  salvos: ReadonlySet<string>;
  somenteLeitura: boolean;
  onAlterar: (blocos: BlocoRascunhoDof[]) => void;
  onErro: (erro: unknown) => void;
  onLimpar: () => void;
};

/** Id seguro para o bloco novo, dentro do limite técnico de 200 blocos; sem ele, o erro vai ao operador. */
function novoIdBloco(quantidade: number, onErro: (erro: unknown) => void): string | null {
  if (quantidade >= 200) {
    onErro(new ErroApi(400, 'O limite técnico é de 200 blocos por rascunho.'));
    return null;
  }
  if (!globalThis.crypto?.randomUUID) {
    onErro(new ErroApi(0, 'Não foi possível gerar um identificador seguro para o bloco.'));
    return null;
  }
  return globalThis.crypto.randomUUID();
}

type EdicaoBlocosDof = {
  tipo: CodigoBlocoDof;
  setTipo: (tipo: CodigoBlocoDof) => void;
  /** Confirmação da sugestão copiada; some na próxima alteração. */
  mensagem: string;
  alterar: (novos: BlocoRascunhoDof[]) => void;
  adicionar: () => void;
  adicionarSugestao: (evento: ReferenciaServidor['registros'][number], codigo: CodigoBlocoDof) => void;
  mover: (indice: number, destino: number) => void;
};

/** Edição local da lista de blocos; cada alteração limpa a mensagem antes de chegar ao assistente. */
function useEdicaoBlocosDof(
  blocos: BlocoRascunhoDof[],
  onAlterar: (blocos: BlocoRascunhoDof[]) => void,
  onErro: (erro: unknown) => void,
): EdicaoBlocosDof {
  const [tipo, setTipo] = useState<CodigoBlocoDof>('contratacao');
  const [mensagem, setMensagem] = useState('');

  function alterar(novos: BlocoRascunhoDof[]): void {
    setMensagem('');
    onAlterar(novos);
  }

  function adicionar(): void {
    const id = novoIdBloco(blocos.length, onErro);
    if (id) alterar([...blocos, { id, codigo: tipo, ativo: true, texto: '' }]);
  }

  function adicionarSugestao(evento: ReferenciaServidor['registros'][number], codigo: CodigoBlocoDof): void {
    const texto = textoSugestaoBloco(evento);
    if (texto.length === 0 || texto.length > 8000) {
      onErro(new ErroApi(400, 'O evento não tem campos utilizáveis ou excede o limite de texto do bloco.'));
      return;
    }
    const id = novoIdBloco(blocos.length, onErro);
    if (!id) return;
    alterar([...blocos, { id, codigo, ativo: false, texto }]);
    setMensagem('Sugestão copiada para um bloco inativo. Revise e edite o texto antes de ativá-lo.');
  }

  function mover(indice: number, destino: number): void {
    if (destino < 0 || destino >= blocos.length) return;
    const novos = [...blocos];
    [novos[indice], novos[destino]] = [novos[destino], novos[indice]];
    alterar(novos);
  }
  return { tipo, setTipo, mensagem, alterar, adicionar, adicionarSugestao, mover };
}

/**
 * Blocos de texto da DOF na etapa "Texto e processo" (fatia 10): edição local, sem botão nem motivo próprios. As
 * alterações entram na gravação única do assistente. As sugestões do histórico continuam manuais: o operador escolhe o
 * evento e o tipo, e o texto entra num bloco inativo para revisão (princípio II).
 */
export function BlocosDof({
  pessoaId,
  vinculoId,
  blocos,
  salvos,
  somenteLeitura,
  onAlterar,
  onErro,
  onLimpar,
}: Props): JSX.Element {
  const { tipo, setTipo, mensagem, alterar, adicionar, adicionarSugestao, mover } = useEdicaoBlocosDof(
    blocos,
    onAlterar,
    onErro,
  );
  const idMotivoSugestao = useId();
  return (
    <section aria-labelledby="blocos-dof-titulo" className="separado">
      <h4 id="blocos-dof-titulo">Texto da declaração</h4>
      <OrientacoesBlocosDof />
      {somenteLeitura && <p className="aviso">Edição indisponível nesta consulta.</p>}
      <fieldset disabled={somenteLeitura}>
        <NovoBlocoDof tipo={tipo} onTipo={setTipo} onAdicionar={adicionar} onErro={onErro} />
        {blocos.length === 0 && <p>Nenhum bloco adicionado.</p>}
        {blocos.map((bloco, indice) => (
          <EditorBlocoDof
            key={bloco.id}
            bloco={bloco}
            indice={indice}
            blocos={blocos}
            salvo={salvos.has(bloco.id)}
            onAlterar={alterar}
            onMover={mover}
          />
        ))}
      </fieldset>
      {mensagem && (
        <p className="aviso sucesso" role="status">
          {mensagem}
        </p>
      )}
      <SugestoesHistoricoDof
        pessoaId={pessoaId}
        vinculoId={vinculoId}
        somenteLeitura={somenteLeitura}
        idMotivoSugestao={idMotivoSugestao}
        onAdicionar={adicionarSugestao}
        onErro={onErro}
        onLimpar={onLimpar}
      />
    </section>
  );
}
