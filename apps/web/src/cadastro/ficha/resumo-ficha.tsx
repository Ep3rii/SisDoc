import type { FichaServidor } from '@sisdoc/contratos';
import type { JSX } from 'react';
import { EstadoConteudo } from '../../compartilhado/estado-conteudo';
import type { Props } from '../contexto';
import { CadastroCompleto } from '../historicos/cadastro-completo';
import { TabelaVinculos } from './tabela-vinculos';
import { SEM_VINCULO, type VinculoComMatricula } from './tipos-ficha';

export type PropsCadastroRecolhido = {
  pessoaId: string;
  onErro: Props['onErro'];
  cadastroAberto: boolean;
  setCadastroAberto: (aberto: boolean) => void;
  /** Vínculo fixado no render de `Detalhe` na primeira abertura do bloco (o cadastro é da pessoa). */
  vinculoCadastro: string | null;
};

type PropsResumo = PropsCadastroRecolhido & {
  detalhe: FichaServidor;
  vinculos: VinculoComMatricula[];
  vinculo: string;
};

export function ResumoFicha(props: PropsResumo): JSX.Element {
  const { detalhe, vinculos } = props;
  return (
    <section aria-label="Resumo do servidor">
      {detalhe.matriculas.length === 0 && <p>Nenhuma matrícula cadastrada.</p>}
      {vinculos.length === 0 && <p className="aviso">{SEM_VINCULO}</p>}
      {vinculos.length > 0 && (
        <>
          <h3 className="titulo-secao">Vínculos</h3>
          <p className="nota-tabela">
            {detalhe.totalHistoricoFuncional} registro(s) funcional(is) nos vínculos desta pessoa.
            {detalhe.matriculas.some((m) => m.vinculos.length === 0)
              ? ' Há matrícula sem vínculo no cadastro: avise o responsável pela importação.'
              : ''}
          </p>
          <TabelaVinculos detalhe={detalhe} vinculo={props.vinculo} />
          <CadastroCompletoRecolhido {...props} />
        </>
      )}
    </section>
  );
}

function CadastroCompletoRecolhido({
  pessoaId,
  onErro,
  cadastroAberto,
  setCadastroAberto,
  vinculoCadastro,
}: PropsCadastroRecolhido): JSX.Element {
  return (
    <details className="grupo-formulario" onToggle={(evento) => setCadastroAberto(evento.currentTarget.open)}>
      <summary>Cadastro completo</summary>
      {cadastroAberto &&
        (vinculoCadastro ? (
          <CadastroCompleto pessoaId={pessoaId} vinculoId={vinculoCadastro} onErro={onErro} />
        ) : (
          <EstadoConteudo tipo="vazio" texto="Escolha o vínculo na faixa acima para ver o cadastro completo." />
        ))}
    </details>
  );
}
