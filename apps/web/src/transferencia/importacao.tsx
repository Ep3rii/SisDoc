// Tela da importação única (spec 000-baseline, US4): envia o arquivo no layout do SisDoc, mostra a
// conferência, grava a importação e permite desfazer. Sem campo de origem; nada é corrigido.
// Glossário (spec 002 FR-033): carga → importação; pacote → arquivo; tabela → planilha; validar → conferir;
// rejeitada → não gravada; divergente → para conferir; carga completa → conferir ausências.
import { useEffect, useState, type JSX } from 'react';
import { Abas } from '../compartilhado/abas';
import { useConfirmacao } from '../compartilhado/dialogo-confirmacao';
import { FormularioImportacao } from './importacao/formulario-importacao';
import { Realizadas } from './importacao/importacoes-realizadas';
import { useImportacaoArquivo } from './importacao/use-importacao-arquivo';

type PropsImportacao = {
  csrf: string;
  /** Aba do endereço (fatia 6): `#/dados/importar` ou `#/dados/importacoes`. */
  aba?: 'importar' | 'realizadas';
  /** Troca de aba pelo operador: o endereço muda por replaceState, sem remontar a tela. */
  onAba?: (aba: 'importar' | 'realizadas') => void;
  onErro: (erro: unknown) => void;
  onMensagem: (mensagem: string) => void;
};

export function ImportacaoAdmin({
  csrf,
  aba: abaRota = 'importar',
  onAba,
  onErro,
  onMensagem,
}: PropsImportacao): JSX.Element {
  const [versao, setVersao] = useState(0);
  const [aba, setAbaLocal] = useState<string>(abaRota);
  // Voltar e Avançar entre as duas abas trocam a aba sem remontar a tela.
  useEffect(() => {
    setAbaLocal(abaRota);
  }, [abaRota]);
  const setAba = (destino: string): void => {
    setAbaLocal(destino);
    if (destino === 'importar' || destino === 'realizadas') onAba?.(destino);
  };
  const confirmar = useConfirmacao();
  const recarregarRealizadas = (): void => setVersao((atual) => atual + 1);
  const importacao = useImportacaoArquivo({ csrf, confirmar, onErro, onMensagem, onGravada: recarregarRealizadas });

  return (
    <section aria-labelledby="importacao-titulo">
      <h2 id="importacao-titulo">Importar planilhas</h2>
      <p>
        Envie o arquivo no layout do SisDoc: uma planilha XLSX com uma aba por tipo de dado, um ZIP com um arquivo por
        planilha (<code>pessoa.csv</code>, <code>vinculo.csv</code>…) ou um único CSV/XLSX de uma planilha.
      </p>
      <p className="aviso">
        O sistema não corrige dados: linhas inválidas não são gravadas, com o motivo, e a correção acontece no sistema
        de origem.
      </p>
      <Abas
        atual={aba}
        onSelecionar={setAba}
        rotulo="Importação"
        itens={[
          { id: 'importar', titulo: 'Importar', conteudo: <FormularioImportacao importacao={importacao} /> },
          {
            id: 'realizadas',
            titulo: 'Importações realizadas',
            conteudo: (
              <Realizadas
                csrf={csrf}
                versao={versao}
                onErro={onErro}
                onMensagem={onMensagem}
                onAlterada={recarregarRealizadas}
              />
            ),
          },
        ]}
      />
    </section>
  );
}
