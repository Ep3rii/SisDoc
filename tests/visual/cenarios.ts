// Cenários da auditoria visual, na ordem de captura (login … menu-aberto); cada grupo fica no próprio arquivo.
import { cenariosDofERevisao } from './cenarios-dof';
import { cenariosDtcEAdministracao } from './cenarios-dtc-admin';
import { cenariosInicioEFicha } from './cenarios-inicio-ficha';
import type { Cenario } from './cenarios-comum';

export type { Cenario } from './cenarios-comum';

export const cenarios: Cenario[] = [...cenariosInicioEFicha, ...cenariosDofERevisao, ...cenariosDtcEAdministracao];
