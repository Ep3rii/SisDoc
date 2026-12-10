import type { DadosInss } from '@sisdoc/contratos';
import type { JSX } from 'react';
import { inssPadrao, textoOuNulo } from '../contexto';
import type { BaseEtapaDtc } from './base-etapa-dtc';

/** Documentação-base do INSS, na ordem dos marcadores da tela. */
const DOCUMENTOS_BASE_INSS = [
  ['nomeacao', 'Atos de nomeação e exoneração'],
  ['ctps', 'Contrato de trabalho, CTPS ou ficha funcional'],
  ['folha', 'Folhas de pagamento ou ficha financeira'],
  ['frequencia', 'Registros de frequência'],
] as const;

type AlterarInss = (mudanca: Partial<DadosInss>) => void;

/** Etapa 3 do INSS · Documentação: licenças, documentação-base e observações (textos do INSS ainda provisórios). */
export function EtapaDocumentacao({ id, numero, titulo, conteudo, bloqueado, alterar }: BaseEtapaDtc): JSX.Element {
  const inss = conteudo.inss ?? inssPadrao();
  const alterarInss: AlterarInss = (mudanca) => alterar({ ...conteudo, inss: { ...inss, ...mudanca } });
  return (
    <>
      <h3 id={`${id}-titulo-documentacao`} ref={titulo} tabIndex={-1}>
        {numero}. Documentação
      </h3>
      <LicencasInssDtc id={id} inss={inss} bloqueado={bloqueado} alterarInss={alterarInss} />
      <DocumentacaoBaseInssDtc inss={inss} bloqueado={bloqueado} alterarInss={alterarInss} />
    </>
  );
}

function LicencasInssDtc({
  id,
  inss,
  bloqueado,
  alterarInss,
}: {
  id: string;
  inss: DadosInss;
  bloqueado: boolean;
  alterarInss: AlterarInss;
}): JSX.Element {
  return (
    <fieldset className="grupo-formulario" disabled={bloqueado}>
      <legend>
        <strong>Licenças e afastamentos</strong>
      </legend>
      <label className="marcador">
        <input
          type="checkbox"
          checked={inss.licencas.possui}
          onChange={(evento) =>
            alterarInss({
              licencas: {
                possui: evento.target.checked,
                descricao: evento.target.checked ? inss.licencas.descricao : null,
              },
            })
          }
        />
        Houve licença não remunerada ou afastamento com suspensão do contrato
      </label>
      {inss.licencas.possui && (
        <label>
          Datas, tipo e período/vínculo de cada ocorrência
          <textarea
            id={`${id}-licencas`}
            maxLength={2000}
            required
            value={inss.licencas.descricao ?? ''}
            onChange={(evento) =>
              alterarInss({ licencas: { possui: true, descricao: textoOuNulo(evento.target.value) } })
            }
          />
        </label>
      )}
    </fieldset>
  );
}

function DocumentacaoBaseInssDtc({
  inss,
  bloqueado,
  alterarInss,
}: {
  inss: DadosInss;
  bloqueado: boolean;
  alterarInss: AlterarInss;
}): JSX.Element {
  return (
    <fieldset className="grupo-formulario" disabled={bloqueado}>
      <legend>
        <strong>Documentação-base e observações</strong>
      </legend>
      {DOCUMENTOS_BASE_INSS.map(([campo, rotulo]) => (
        <label className="marcador" key={campo}>
          <input
            type="checkbox"
            checked={inss.documentacao[campo]}
            onChange={(evento) =>
              alterarInss({ documentacao: { ...inss.documentacao, [campo]: evento.target.checked } })
            }
          />
          {rotulo}
        </label>
      ))}
      <label>
        Outros documentos
        <input
          maxLength={200}
          value={inss.documentacao.outros ?? ''}
          onChange={(evento) =>
            alterarInss({ documentacao: { ...inss.documentacao, outros: textoOuNulo(evento.target.value) } })
          }
        />
      </label>
      <label>
        Observações
        <textarea
          maxLength={2000}
          value={inss.observacao ?? ''}
          onChange={(evento) => alterarInss({ observacao: textoOuNulo(evento.target.value) })}
        />
      </label>
    </fieldset>
  );
}
