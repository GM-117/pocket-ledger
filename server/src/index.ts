import { buildApp, ensureAdmin } from './app.js';
import { config } from './config.js';
import { prisma } from './db.js';
import { startRecurrenceScheduler } from './recurrences.js';

const app = await buildApp();
try {
  await ensureAdmin();
  startRecurrenceScheduler();
  await app.listen({ host: '0.0.0.0', port: config.port });
} catch (error) {
  app.log.error(error);
  await prisma.$disconnect();
  process.exit(1);
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, async () => {
    await app.close();
    await prisma.$disconnect();
    process.exit(0);
  });
}
