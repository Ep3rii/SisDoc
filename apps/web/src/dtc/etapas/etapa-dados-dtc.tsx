import type { ConteudoDtc, FonteEmissaoDtc } from '@sisdoc/contratos';
import type { JSX } from 'react';
import { AjustesDeclaracao } from '../../compartilhado/ajustes-declaracao';
import { dataTabela } from '../../compartilhado/datas-tabela';
import { textoOuNulo } from '../contexto';
import type { BaseEtapaDtc } from './base-etapa-dtc';

type PropsEtapaDados = BaseEtapaDtc & {
  /** Sem edição (admin, encaminhada, conferida): a lista de leitura no lugar dos campos. A gravação em andamento não conta. */
  somenteLeitura: boolean;
  /** Cadastro de referência, sem os ajustes (só para quem edita). */
  fonteOriginal: FonteEmissaoDtc | null;
  /** Dados com os ajustes gravados (os da tela, quando o cadastro já foi lido; senão, os da prévia), para a leitura. */
  fonteLeitura: FonteEmissaoDtc | null;
  numeroVinculo: number | null;
  mascaras: readonly string[];
};

/**
 * Etapa 1 · Dados (fatia 12; US4 cena 2): o servidor, o vínculo e o tipo já definidos pela ficha, os ajustes só desta
 * declaração e o número do processo. Quem só consulta vê os dados da prévia, sem campos (nenhuma leitura a mais).
 */
export function EtapaDados({
  id,
  numero,
  titulo,
  conteudo,
  bloqueado,
  alterar,
  somenteLeitura,
  fonteOriginal,
  fonteLeitura,
  numeroVinculo,
  mascaras,
}: PropsEtapaDados): JSX.Element {
  // Durante a gravação os campos ficam (bloqueados): trocá-los pela lista tiraria o foco e faria a tela piscar.
  const leitura = fonteLeitura && (somenteLeitura || !fonteOriginal) ? fonteLeitura : null;
  return (
    <>
      <h3 id={`${id}-titulo-dados`} ref={titulo} tabIndex={-1}>
        {numero}. Dados
      </h3>
      <p>
        O tipo e o vínculo vêm da ficha{numeroVinculo !== null ? ` (vínculo ${numeroVinculo})` : ''}. Os ajustes abaixo
        valem só para esta declaração: o cadastro e a fonte externa não mudam.
      </p>
      <ConteudoDadosDtc
        leitura={leitura}
        fonteOriginal={fonteOriginal}
        conteudo={conteudo}
        bloqueado={bloqueado}
        alterar={alterar}
      />
      <label>
        Número do processo{mascaras.length ? ` (${mascaras.join(' ou ')})` : ''}
        <input
          id={`${id}-processo`}
          maxLength={60}
          value={conteudo.processo ?? ''}
          disabled={bloqueado}
          onChange={(evento) => alterar({ ...conteudo, processo: textoOuNulo(evento.target.value) })}
        />
      </label>
    </>
  );
}

/** A lista de leitura, os ajustes desta declaração (quem edita) ou o aviso de carregamento do cadastro. */
function ConteudoDadosDtc({
  leitura,
  fonteOriginal,
  conteudo,
  bloqueado,
  alterar,
}: {
  leitura: FonteEmissaoDtc | null;
  fonteOriginal: FonteEmissaoDtc | null;
  conteudo: ConteudoDtc;
  bloqueado: boolean;
  alterar: (novo: ConteudoDtc) => void;
}): JSX.Element {
  if (leitura) return <DadosLeituraDtc leitura={leitura} />;
  if (!fonteOriginal) return <p role="status">Carregando dados do servidor...</p>;
  return (
    <AjustesDeclaracao
      fonte={fonteOriginal}
      ajustes={conteudo.ajustesCadastro ?? {}}
      bloqueado={bloqueado}
      onAlterar={(ajustesCadastro) => alterar({ ...conteudo, ajustesCadastro })}
    />
  );
}

function DadosLeituraDtc({ leitura }: { leitura: FonteEmissaoDtc }): JSX.Element {
  return (
    <dl className="dados-servidor">
      <div>
        <dt>Nome</dt>
        <dd>{leitura.nome}</dd>
      </div>
      <div>
        <dt>Matrícula</dt>
        <dd className="nowrap">{leitura.matricula}</dd>
      </div>
      <div>
        <dt>Admissão</dt>
        <dd className="nowrap">{leitura.admissao ? dataTabela(leitura.admissao) : 'Não informada'}</dd>
      </div>
      <div>
        <dt>Cargo</dt>
        <dd>{leitura.cargo ?? '—'}</dd>
      </div>
      <div>
        <dt>Órgão</dt>
        <dd>{leitura.orgao ?? '—'}</dd>
      </div>
    </dl>
  );
}
