import '../env.js';
import { createPool, setupDatabase } from './index.js';

const pool = createPool();
await setupDatabase(pool);
const { rows: [c] } = await pool.query('SELECT (SELECT count(*) FROM pipelines)::int AS pipelines, (SELECT count(*) FROM nodes)::int AS nodes, (SELECT count(*) FROM sensors)::int AS sensors');
console.log(`Database ready: ${c.pipelines} pipelines, ${c.nodes} nodes, ${c.sensors} sensors`);
await pool.end();
