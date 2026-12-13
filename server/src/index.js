import http from 'node:http';
import { createPool, setupDatabase } from './db/index.js';
import { createApp } from './app.js';
import { attachRealtime } from './realtime.js';

const pool = createPool();
await setupDatabase(pool);

const server = http.createServer();
const realtime = attachRealtime(server);
server.on('request', createApp(pool, realtime));

const port = Number(process.env.PORT || 4000);
server.listen(port, () => console.log(`BWSSD.ai server listening on http://localhost:${port}`));
