import { useRef, useState, type JSX } from 'react';
import type { AbaFicha } from '../aplicacao/rotas';
import { useTelaAtiva } from '../compartilhado/tela-ativa';
import { trocaProtegida } from './contexto';
import { FaixaFicha } from './ficha/faixa-ficha';
import { ConteudoFicha } from './ficha/paineis-ficha';
import { ESCOLHA_VINCULO, type PropsDetalhe, type VinculoComMatricula } from './ficha/tipos-ficha';
import { useCopiaUltimaDof } from './ficha/use-copia-ultima-dof';
import { useEscolhaTipoDtc } from './ficha/use-escolha-tipo-dtc';
import { useFichaServidor } from './ficha/use-ficha-servidor';

export type { AbrirCopia } from './ficha/tipos-ficha';

/**
 * Ficha da pessoa (fatia 7; FR-007): faixa fixa com nome, CPF mascarado (D8), seletor de vínculo, "Nova DOF",
 * "Nova DTC ▾" e "Nova DOF a partir da última emitida"; abas Resumo, Histórico funcional, Histórico financeiro,
 * Dependentes e Documentos. A aba e o vínculo vão ao endereço por replaceState (`onAba`, `onVinculo`), sem recarregar a
 * ficha. Cada aba só lê a API quando é exibida: a primeira abertura monta o painel, e um histórico oculto guarda o vínculo com
 * que foi mostrado, relendo o novo só quando volta a ser exibido. O cadastro completo só é lido com o bloco aberto, no
 * vínculo escolhido (princípio VII).
 */
export function Detalhe(props: PropsDetalhe): JSX.Element {
  const { pessoaId, aba, onErro, onLimpar, onAba } = props;
  const ativa = useTelaAtiva();
  const escolha = useEscolhaTipoDtc();
  const { detalhe, vinculo, setVinculo, falha, lidoEm, recarregar } = useFichaServidor(
    pessoaId,
    props.vinculoInicial,
    onErro,
  );
  const copia = useCopiaUltimaDof({ ...props, ativa });
  const [cadastroAberto, setCadastroAberto] = useState(false);
  /** Vínculo com que cada histórico foi exibido: a aba oculta não acompanha a troca na faixa (nenhuma leitura auditada que o operador não vê). */
  const vinculoDaAba = useRef<Partial<Record<AbaFicha, string>>>({});
  /**
   * Vínculo da leitura do cadastro completo aberto. O cadastro é da pessoa: a troca de vínculo com o bloco aberto não relê;
   * recolhido, o bloco desmonta e a próxima abertura lê de novo (consulta auditada pedida pelo operador).
   */
  const vinculoCadastro = useRef<string | null>(null);

  const vinculos: VinculoComMatricula[] =
    detalhe?.matriculas.flatMap((m) => m.vinculos.map((v) => ({ ...v, matricula: m.matricula }))) ?? [];
  const ativo = vinculos.find((item) => item.id === vinculo);
  const motivo = vinculos.length > 0 && !ativo ? ESCOLHA_VINCULO : null;
  const abaAtual: AbaFicha = aba ?? 'resumo';
  // Só a aba exibida acompanha o vínculo da faixa; sem vínculo escolhido, ela pede a escolha (e desmonta o histórico).
  if (ativo) vinculoDaAba.current[abaAtual] = ativo.id;
  else delete vinculoDaAba.current[abaAtual];
  if (!cadastroAberto) vinculoCadastro.current = null;
  else if (vinculoCadastro.current === null && ativo && abaAtual === 'resumo') vinculoCadastro.current = ativo.id;

  const trocarContexto = trocaProtegida(props);
  function escolherVinculo(id: string): void {
    trocarContexto(() => {
      setVinculo(id);
      copia.setAvisoCopia('');
      escolha.setEscolhendoTipo(false);
      props.onVinculo(id || null);
    });
  }
  const ficha = { props, detalhe, lidoEm, vinculo, vinculos, ativo, motivo, escolha, copia };

  return (
    <section className="painel ficha-servidor" aria-labelledby="detalhe-titulo">
      <FaixaFicha ficha={{ ...ficha, trocarContexto, escolherVinculo }} />
      <ConteudoFicha
        falha={falha}
        abaAtual={abaAtual}
        onTentarDeNovo={() => {
          onLimpar();
          recarregar();
        }}
        onAba={onAba}
        entrada={{
          ...props,
          detalhe,
          vinculos,
          vinculo,
          vinculoDaAba: vinculoDaAba.current,
          cadastroAberto,
          setCadastroAberto,
          vinculoCadastro: vinculoCadastro.current,
        }}
      />
    </section>
  );
}
