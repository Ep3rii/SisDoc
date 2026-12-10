// Lista de blocos da DOF compartilhada pelo rascunho e pela prévia; interna, fora do index.ts, como era antes.
import { z } from 'zod';
import { blocoRascunhoDofSchema } from '../blocos-dof';

export const blocosDofSchema = z
  .array(blocoRascunhoDofSchema)
  .max(200)
  .superRefine((blocos, contexto) => {
    if (new Set(blocos.map((bloco) => bloco.id)).size !== blocos.length) {
      contexto.addIssue({ code: 'custom', message: 'Identificadores de bloco devem ser únicos.' });
    }
    if (blocos.reduce((total, bloco) => total + bloco.texto.length, 0) > 20000) {
      contexto.addIssue({ code: 'custom', message: 'O texto total dos blocos excede o limite técnico.' });
    }
  });
