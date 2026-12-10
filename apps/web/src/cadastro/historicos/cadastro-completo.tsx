import { useState, type JSX } from 'react';
import { dataCivilTexto } from '../../compartilhado/datas-tabela';
import { EstadoConteudo } from '../../compartilhado/estado-conteudo';
import type { Props } from '../contexto';
import { useReferencia } from './use-referencia';

/** CPF completo com pontuação, só no cadastro completo da ficha (D8). */
function cpfComPontuacao(cpf: string): string {
  return /^\d{11}$/.test(cpf) ? `${cpf.slice(0, 3)}.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-${cpf.slice(9)}` : cpf;
}

/**
 * "Cadastro completo" do Resumo, recolhido: só é lido (consulta auditada) quando o operador o abre, no vínculo escolhido na
 * faixa, porque traz o CPF completo e os demais dados pessoais (princípio VII; spec, "Dados pessoais exibidos"). Recolher
 * desmonta o bloco; a troca de vínculo com ele aberto não relê (o cadastro é da pessoa).
 *
 * Limitação conhecida (sem mudança de API nesta fatia): a API não tem consulta só do cadastro. A leitura usa
 * `tipo=dependentes&limite=1`, então a auditoria registra uma consulta de dependentes do vínculo, e o primeiro dependente
 * chega na resposta, decifrado, sem ser exibido. Pendência: tipo `cadastro` (ou `limite=0`) no endpoint.
 */
export function CadastroCompleto({
  pessoaId,
  vinculoId,
  onErro,
}: {
  pessoaId: string;
  vinculoId: string;
  onErro: Props['onErro'];
}): JSX.Element {
  const [versao, setVersao] = useState(0);
  // Uma linha de dependentes basta: a mesma consulta traz o cadastro da pessoa.
  const { dados, falha } = useReferencia(pessoaId, vinculoId, 'dependentes', null, undefined, versao, onErro, 1);
  // Só o cadastro da pessoa fica na tela; os registros de dependentes da resposta não são exibidos.
  if (falha !== null)
    return (
      <EstadoConteudo
        tipo="erro"
        titulo="Não foi possível carregar o cadastro completo."
        detalhe={falha}
        onTentarDeNovo={() => setVersao((v) => v + 1)}
      />
    );
  if (!dados) return <EstadoConteudo tipo="carregando" texto="Carregando cadastro completo..." />;
  return (
    <>
      <p className="aviso">
        Dados pessoais completos. Consulte apenas para atividades autorizadas do setor; o acesso é auditado.
      </p>
      <dl className="dados-servidor">
        {Object.entries(dados.pessoa).map(([nome, valor]) => (
          <div key={nome}>
            <dt>{nome.replace(/_/g, ' ')}</dt>
            <dd>{nome === 'CPF' && valor ? cpfComPontuacao(valor) : dataCivilTexto(valor)}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}
