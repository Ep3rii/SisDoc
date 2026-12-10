import type { InteracaoTroca } from './contratos-troca';
import { ErroRecriacao } from './erro-recriacao';

/** Health em loopback (obrigatório) e no endereço HTTPS público (ou confirmação do operador no navegador). */
export async function verificarSaudePadrao(
  porta: number,
  origemPublica: string,
  interacao: InteracaoTroca,
): Promise<void> {
  await aguardarSaude(`http://127.0.0.1:${porta}/api/v1/health`);
  try {
    await aguardarSaude(`${origemPublica}/api/v1/health`, 15000);
  } catch {
    const confirmado = await interacao.confirmar(
      `O Node não validou ${origemPublica} (o certificado interno pode não estar no repositório do Node).\n` +
        `Abra ${origemPublica}/api/v1/health no navegador de um operador e digite OK se respondeu normalmente: `,
      'OK',
    );
    if (!confirmado) throw new ErroRecriacao('O endereço HTTPS não foi confirmado.');
  }
}

async function respondeuComSucesso(url: string): Promise<boolean> {
  try {
    const resposta = await fetch(url, { signal: AbortSignal.timeout(5000) });
    return resposta.status === 200;
  } catch {
    // serviço ainda subindo
    return false;
  }
}

export async function aguardarSaude(url: string, limiteMs = 60000): Promise<void> {
  const fim = Date.now() + limiteMs;
  for (;;) {
    if (await respondeuComSucesso(url)) return;
    if (Date.now() > fim) throw new ErroRecriacao(`Sem resposta 200 em ${url}.`);
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
}
