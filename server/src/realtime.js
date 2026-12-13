import { WebSocketServer } from 'ws';
import { COOKIE, verifyToken } from './auth.js';

const readCookie = (header, name) => {
  const m = (header || '').split(';').map(s => s.trim()).find(s => s.startsWith(name + '='));
  return m ? decodeURIComponent(m.slice(name.length + 1)) : null;
};

// Documentation 12: pushes change notices to every signed-in client. Clients
// refetch the affected data, so the database stays the single source of truth.
export function attachRealtime(server) {
  const wss = new WebSocketServer({ noServer: true });
  server.on('upgrade', (req, socket, head) => {
    if (!req.url.startsWith('/ws') || !verifyToken(readCookie(req.headers.cookie, COOKIE))) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, ws => wss.emit('connection', ws, req));
  });
  return {
    broadcast(message) {
      const data = JSON.stringify(message);
      for (const ws of wss.clients) if (ws.readyState === ws.OPEN) ws.send(data);
    },
    close: () => wss.close(),
  };
}
