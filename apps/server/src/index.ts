import fs from 'node:fs';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import websocket from '@fastify/websocket';
import fastifyStatic from '@fastify/static';
import { env } from './env.ts';
import { applySchema } from './db.ts';
import { routes } from './routes.ts';

const app = Fastify({ logger: { level: 'info' }, bodyLimit: 2 * 1024 * 1024 });

await applySchema();
fs.mkdirSync(env.storageDir, { recursive: true });

await app.register(cors, { origin: true });
await app.register(websocket, { options: { maxPayload: 8 * 1024 * 1024 } });
await app.register(fastifyStatic, { root: env.storageDir, prefix: '/files/' });
await app.register(routes);

app.get('/api/health', async () => ({ ok: true }));

await app.listen({ port: env.port, host: '0.0.0.0' });
console.log(`Scale OCR: ${env.aiEnabled ? env.aiModel : 'nonaktif (input manual + foto)'}`);
