import { perfilPermiteAcao, type Papel, type RecenteArmazenado, type SituacaoRecente } from '@sisdoc/contratos';
import type { JSX } from 'react';
import { temFilasDeDocumento } from '../aplicacao/permissoes-rota';
import type { Rota } from '../aplicacao/rotas';
import { PainelAdmin } from './painel-admin';
import { CartoesPendencias, type AbrirContagem, type EstadoPendencias } from './pendencias-inicio';
import { ContinuarDeOndeParei } from './recentes-inicio';

/**
 * Início como área de trabalho (fatia 8; US5; FR-023, FR-024): quem prepara ou confere vê "Minhas pendências"; o admin
 * vê o painel de dados, sem filas de documento; todos veem "Continuar de onde parei".
 */
export function Inicio({
  papel,
  usuarioId,
  pendencias,
  onAbrirContagem,
  onAbrirRecente,
  onIr,
  onTentarDeNovo,
  onErro,
}: {
  papel: Papel;
  usuarioId: string;
  pendencias: EstadoPendencias | null;
  onAbrirContagem: AbrirContagem;
  onAbrirRecente: (item: RecenteArmazenado, situacao: SituacaoRecente | null) => void;
  onIr: (rota: Rota) => void;
  onTentarDeNovo: () => void;
  onErro: (erro: unknown) => void;
}): JSX.Element {
  return (
    <div className="inicio-trabalho">
      {temFilasDeDocumento(papel) ? (
        <CartoesPendencias estado={pendencias} onAbrir={onAbrirContagem} onTentarDeNovo={onTentarDeNovo} />
      ) : (
        perfilPermiteAcao(papel, 'administrar_importacao') && <PainelAdmin onIr={onIr} onErro={onErro} />
      )}
      <ContinuarDeOndeParei usuarioId={usuarioId} onAbrir={onAbrirRecente} onErro={onErro} />
    </div>
  );
}
