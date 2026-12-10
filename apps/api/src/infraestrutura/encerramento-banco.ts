import { Inject, Injectable, type OnApplicationShutdown } from '@nestjs/common';
import type { Pool } from 'pg';
import { BANCO } from '../injecao';

@Injectable()
export class EncerramentoBanco implements OnApplicationShutdown {
  /** Recebe o pool único da aplicação; não cria conexões ou outro pool. */
  constructor(@Inject(BANCO) private readonly banco: Pool) {}

  /** Fecha o pool após os hooks de destruição dos workers e demais módulos. */
  async onApplicationShutdown(): Promise<void> {
    await this.banco.end();
  }
}
