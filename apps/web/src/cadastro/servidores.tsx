import type { JSX } from 'react';
import { EstadoConteudo } from '../compartilhado/estado-conteudo';
import { BuscaGlobal } from './busca-global';
import { FichaDaRota } from './busca/ficha-da-rota';
import { ResultadosBusca } from './busca/resultados-busca';
import type { PropsServidores } from './busca/tipos-busca';
import { useBuscaServidores } from './busca/use-busca-servidores';
import { useFocoRetornoResultados } from './busca/use-foco-retorno-resultados';
import { memoriaBusca } from './busca/memoria-busca';
import { trocaProtegida } from './contexto';

export type { RotaCadastro } from './busca/tipos-busca';

/**
 * Início, resultados da busca (`#/servidores`) e ficha (`#/servidor/{pessoaId}`), derivados da rota (fatia 6). O termo
 * e a página lida ficam só na memória da aba (`memoriaBusca`): Voltar e Avançar mostram os mesmos resultados sem
 * nova busca; depois do F5 não há termo, e a tela pede a busca de novo (P1, exceção de FR-001).
 */
export function Servidores(props: PropsServidores): JSX.Element {
  const { rota, versaoBusca, inicio, onRota, onBuscar, onErro, onLimpar } = props;
  const pessoaId = rota.tela === 'servidor' ? rota.pessoaId : null;
  const mostrarResultados = rota.tela === 'servidores';
  const busca = useBuscaServidores({ versaoBusca, mostrarResultados, onErro, onRota });
  useFocoRetornoResultados(mostrarResultados, busca.pagina, busca.tituloResultados);

  if (pessoaId && rota.tela === 'servidor') return <FichaDaRota {...props} rota={rota} />;

  const { consulta } = busca;
  /** Protege a edição antes de trocar a página dos resultados. */
  const trocarContexto = trocaProtegida(props);
  const temBusca = mostrarResultados && consulta !== null;
  /** O termo vem da memória da aba, que já tem a busca nova quando `versaoBusca` muda. */
  const termoAtual = mostrarResultados ? memoriaBusca.ler()?.consulta : undefined;
  return (
    <section aria-labelledby="busca-titulo">
      <h2 id="busca-titulo">{mostrarResultados ? 'Resultados da busca' : 'Início'}</h2>
      <BuscaGlobal
        key={`busca-${versaoBusca}-${rota.tela}`}
        inicio
        focar={!mostrarResultados}
        onBuscar={onBuscar}
        onErro={onErro}
        termoInicial={termoAtual ? (termoAtual.termo ?? termoAtual.q) : undefined}
      />
      {!mostrarResultados && (
        <p className="estado-vazio">Busque por nome, CPF ou matrícula no campo acima ou no topo da tela.</p>
      )}
      {!mostrarResultados && inicio}
      {mostrarResultados && !consulta && (
        <EstadoConteudo
          tipo="vazio"
          texto="Faça a busca de novo."
          proximo="Por segurança, o termo da busca fica só nesta aba e não volta depois de recarregar a página."
        />
      )}
      {temBusca && (
        <p>
          Os resultados são locais: uma linha por pessoa, com os vínculos (matrícula e número do vínculo) como
          etiquetas.
        </p>
      )}
      <p className="aviso">Dados pessoais completos para atividades autorizadas do setor. O acesso é auditado.</p>
      {temBusca && (
        <ResultadosBusca busca={busca} trocarContexto={trocarContexto} onLimpar={onLimpar} onRota={onRota} />
      )}
    </section>
  );
}
