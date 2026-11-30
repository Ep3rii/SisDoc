import { perfilPermiteAcao, type FichaServidor, type Papel } from '@sisdoc/contratos';
import { useEffect, useRef, useState } from 'react';
import { etapaDaAbaDof } from '../aplicacao/etapas';
import type { Rota } from '../aplicacao/rotas';
import { EstadoConteudo, falhaDaLista } from '../compartilhado/estado-conteudo';
import { api } from '../infraestrutura/api';
import { CalculoDof } from './calculo-dof';

/**
 * DOF nova (`#/dofs/nova?vinculo={id}`, fatia 6). A API só cria o rascunho com o cálculo, então não há id antes do
 * primeiro salvamento; aí o endereço vira `#/dofs/{id}` por replaceState, sem remontar o editor. A pessoa do vínculo
 * vem da memória da tela ou do history.state (só o UUID); sem ela, a tela pede para abrir a ficha de novo.
 */
export function NovaDof({ pessoaId, vinculoId, csrf, papel, onRota, onErro, onLimpar, onPendente, confirmarSaida }: {
  pessoaId: string | null; vinculoId: string | null; csrf: string; papel: Papel;
  onRota: (rota: Rota, modo: 'push' | 'replace') => void;
  onErro: (erro: unknown) => void; onLimpar: () => void; onPendente: (valor: boolean) => void; confirmarSaida: () => boolean;
}) {
  const [ficha, setFicha] = useState<FichaServidor | null>(null);
  const [falha, setFalha] = useState<string | null>(null);
  const [versao, setVersao] = useState(0);
  /** Id do rascunho depois do primeiro salvamento: a etapa passa a ir para o endereço do documento. */
  const salvo = useRef<string | null>(null);
  useEffect(() => {
    if (!pessoaId) return;
    let ativa = true;
    setFalha(null);
    api.fichaServidor(pessoaId).then((dados) => { if (ativa) setFicha(dados); })
      .catch((erro: unknown) => { if (ativa) setFalha(falhaDaLista(erro, onErro)); });
    return () => { ativa = false; };
  }, [pessoaId, versao, onErro]);

  const reabrir = <EstadoConteudo tipo="vazio" texto="Abra a ficha do servidor para calcular a DOF."
    proximo="O endereço da DOF nova guarda só o vínculo; a pessoa vem da ficha aberta nesta aba."
    acao={<button type="button" className="secundario" onClick={() => onRota({ tela: 'inicio' }, 'push')}>Buscar servidor</button>} />;
  if (!pessoaId || !vinculoId) return reabrir;
  if (falha !== null) return <EstadoConteudo tipo="erro" titulo="Não foi possível abrir a ficha do servidor." detalhe={falha}
    onTentarDeNovo={() => { onLimpar(); setVersao((atual) => atual + 1); }} />;
  if (!ficha) return <EstadoConteudo tipo="carregando" texto="Carregando ficha..." />;
  const matricula = ficha.matriculas.find((item) => item.vinculos.some((vinculo) => vinculo.id === vinculoId));
  const vinculo = matricula?.vinculos.find((item) => item.id === vinculoId);
  if (!matricula || !vinculo) return reabrir;
  const podeSalvar = perfilPermiteAcao(papel, 'criar_rascunho');
  return <CalculoDof key={vinculoId} pessoaId={pessoaId} vinculoId={vinculoId} nome={ficha.pessoa.nome} matricula={matricula.matricula}
    admissao={vinculo.admissao} csrf={csrf} podeSalvar={podeSalvar} podeConferir={podeSalvar}
    onFechar={() => onRota({ tela: 'servidor', pessoaId, vinculo: vinculoId }, 'push')}
    onSalvo={(rascunho) => {
      if (salvo.current === rascunho.id) return;
      salvo.current = rascunho.id;
      onRota({ tela: 'documento', grupo: 'DOF', id: rascunho.id }, 'replace');
    }}
    onAba={(aba) => {
      if (salvo.current) onRota({ tela: 'documento', grupo: 'DOF', id: salvo.current, etapa: etapaDaAbaDof(aba) }, 'replace');
    }}
    onErro={onErro} onLimpar={onLimpar} onPendente={onPendente} confirmarSaida={confirmarSaida} />;
}
