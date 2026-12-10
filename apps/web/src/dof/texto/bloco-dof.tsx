import {
  codigoBlocoDofSchema,
  TITULOS_BLOCOS_DOF,
  type BlocoRascunhoDof,
  type CodigoBlocoDof,
} from '@sisdoc/contratos';
import type { JSX } from 'react';
import { ErroApi } from '../../infraestrutura/api';

/** As opções de tipo de bloco, na ordem do contrato. */
export function OpcoesTipoBlocoDof(): JSX.Element {
  return (
    <>
      {Object.entries(TITULOS_BLOCOS_DOF).map(([codigo, titulo]) => (
        <option key={codigo} value={codigo}>
          {titulo}
        </option>
      ))}
    </>
  );
}

export function OrientacoesBlocosDof(): JSX.Element {
  return (
    <details>
      <summary>Orientações e variáveis dos blocos</summary>
      <p>
        Os blocos começam vazios; nenhum texto oficial foi aprovado. As alterações ficam no rascunho ao salvar, com o
        motivo único da gravação. Limites técnicos: 200 blocos, 8.000 caracteres por bloco e 20.000 no total.
      </p>
      <p>
        Variáveis disponíveis: {'{{nome}}'}, {'{{matricula}}'}, {'{{cpf}}'}, {'{{nascimento}}'}, {'{{nome_mae}}'},{' '}
        {'{{regime_juridico}}'}, {'{{cargo}}'}, {'{{nivel}}'}, {'{{referencia}}'}, {'{{orgao}}'}, {'{{processo}}'},{' '}
        {'{{admissao}}'}, {'{{inicio}}'}, {'{{fim}}'}, {'{{dias_periodo}}'}, {'{{tempo_contribuicao}}'} e{' '}
        {'{{efetivo_exercicio}}'}. Variáveis indisponíveis e expressões malformadas são destacadas.
      </p>
    </details>
  );
}

/** Seletor do tipo e "Adicionar bloco"; um valor fora do contrato não troca o tipo e vira erro para o operador. */
export function NovoBlocoDof({
  tipo,
  onTipo,
  onAdicionar,
  onErro,
}: {
  tipo: CodigoBlocoDof;
  onTipo: (tipo: CodigoBlocoDof) => void;
  onAdicionar: () => void;
  onErro: (erro: unknown) => void;
}): JSX.Element {
  return (
    <div className="acoes">
      <label>
        Tipo de bloco
        <select
          value={tipo}
          onChange={(evento) => {
            const codigo = codigoBlocoDofSchema.safeParse(evento.target.value);
            if (codigo.success) onTipo(codigo.data);
            else onErro(new ErroApi(400, 'Tipo de bloco inválido.'));
          }}
        >
          <OpcoesTipoBlocoDof />
        </select>
      </label>
      <button type="button" className="secundario" onClick={onAdicionar}>
        Adicionar bloco
      </button>
    </div>
  );
}

/** Troca um campo de um bloco, sem mexer nos demais. */
function comBlocoAlterado(
  blocos: BlocoRascunhoDof[],
  id: string,
  mudanca: Partial<Pick<BlocoRascunhoDof, 'ativo' | 'texto'>>,
): BlocoRascunhoDof[] {
  return blocos.map((atual) => (atual.id === id ? { ...atual, ...mudanca } : atual));
}

type PropsBloco = {
  bloco: BlocoRascunhoDof;
  indice: number;
  blocos: BlocoRascunhoDof[];
  salvo: boolean;
  onAlterar: (blocos: BlocoRascunhoDof[]) => void;
  onMover: (indice: number, destino: number) => void;
};

/** Um bloco da lista: ativar, editar o texto, reordenar e, se ainda não foi gravado, remover. */
export function EditorBlocoDof(props: PropsBloco): JSX.Element {
  const { bloco, blocos, onAlterar } = props;
  const numero = props.indice + 1;
  return (
    <section className="bloco" aria-label={`Bloco ${numero}: ${TITULOS_BLOCOS_DOF[bloco.codigo]}`}>
      <h5>
        {numero}. {TITULOS_BLOCOS_DOF[bloco.codigo]}
      </h5>
      <label className="marcador">
        <input
          type="checkbox"
          checked={bloco.ativo}
          onChange={(evento) => onAlterar(comBlocoAlterado(blocos, bloco.id, { ativo: evento.target.checked }))}
        />
        Ativar bloco {numero}
      </label>
      <label>
        Texto do bloco {numero}
        <textarea
          maxLength={8000}
          value={bloco.texto}
          onChange={(evento) => onAlterar(comBlocoAlterado(blocos, bloco.id, { texto: evento.target.value }))}
        />
      </label>
      <AcoesBlocoDof {...props} />
    </section>
  );
}

function AcoesBlocoDof({ bloco, indice, blocos, salvo, onAlterar, onMover }: PropsBloco): JSX.Element {
  const numero = indice + 1;
  return (
    <div className="acoes">
      <button type="button" className="secundario" disabled={indice === 0} onClick={() => onMover(indice, indice - 1)}>
        Subir bloco {numero}
      </button>
      <button
        type="button"
        className="secundario"
        disabled={indice === blocos.length - 1}
        onClick={() => onMover(indice, indice + 1)}
      >
        Descer bloco {numero}
      </button>
      {!salvo && (
        <button
          type="button"
          className="perigo"
          onClick={() => onAlterar(blocos.filter((atual) => atual.id !== bloco.id))}
        >
          Remover bloco novo {numero}
        </button>
      )}
    </div>
  );
}
