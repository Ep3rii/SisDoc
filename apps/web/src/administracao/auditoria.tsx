// Auditoria (fatia 9; US8 cena 2; FR-029; contracts/auditoria.md; contracts/rotas-web.md §2 e §4). Filtros aplicados
// no servidor, com o período sempre enviado (padrão: os últimos 7 dias); a ação em frase, o usuário com nome e
// matrícula, o alvo legível e a exportação em CSV. Período, ação e documento vão ao endereço por replaceState; usuário
// e matrícula do servidor ficam só na memória.
import { useId, useState, type JSX } from 'react';
import type { FiltrosAuditoria } from '../aplicacao/rotas';
import { iniciarDownload } from '../compartilhado/download-arquivo';
import { falhaDaLista } from '../compartilhado/estado-conteudo';
import { api } from '../infraestrutura/api';
import { ResultadoAuditoria } from './auditoria/eventos-auditoria';
import { FormularioAuditoria } from './auditoria/formulario-auditoria';
import { useConsultaAuditoria } from './auditoria/use-consulta-auditoria';

export function Auditoria({
  filtros,
  onFiltros,
  onErro,
}: {
  filtros: FiltrosAuditoria;
  onFiltros: (filtros: FiltrosAuditoria) => void;
  onErro: (erro: unknown) => void;
}): JSX.Element {
  const consulta = useConsultaAuditoria(filtros, onFiltros, onErro);
  const [exportando, setExportando] = useState(false);
  const idLimite = useId();
  const idAcao = useId();
  const { aplicada, avisoExportacao, setAvisoExportacao } = consulta;

  /** CSV com os filtros aplicados (os da tabela), baixado pelo navegador com o nome dado pelo servidor. */
  async function exportar(): Promise<void> {
    setExportando(true);
    setAvisoExportacao(null);
    try {
      const { nome, arquivo } = await api.exportarAuditoria(aplicada);
      iniciarDownload(nome, arquivo);
      setAvisoExportacao({ erro: false, texto: `Download iniciado: ${nome}.` });
    } catch (erro) {
      setAvisoExportacao({ erro: true, texto: falhaDaLista(erro, onErro) });
    } finally {
      setExportando(false);
    }
  }

  return (
    <section aria-labelledby="auditoria-titulo">
      <h2 id="auditoria-titulo">Auditoria</h2>
      <p>Quem fez o quê, e quando. Os eventos aparecem em frase, sem detalhes técnicos nem endereços de rede.</p>
      <FormularioAuditoria
        consulta={consulta}
        idLimite={idLimite}
        idAcao={idAcao}
        exportando={exportando}
        onExportar={() => void exportar()}
      />
      {avisoExportacao && (
        <p
          className={`aviso ${avisoExportacao.erro ? 'erro' : 'sucesso'}`}
          role={avisoExportacao.erro ? 'alert' : 'status'}
        >
          {avisoExportacao.texto}
        </p>
      )}
      <ResultadoAuditoria consulta={consulta} />
    </section>
  );
}
