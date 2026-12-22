import { server } from './app.js';
import { stopAll } from './engine.js';
import { markInterrupted } from './db.js';

const PORT = Number(process.env.PORT || 6789);
const HOST = process.env.HOST || '127.0.0.1';

server.on('error', (err) => {
  console.error(err.code === 'EADDRINUSE' ? `Port ${PORT} is in use. AI Kanban may already be running; set PORT to use another port.` : err.message);
  process.exit(1);
});
server.listen(PORT, HOST, () => {
  markInterrupted();
  console.log(`AI Kanban is running at http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
});

const shutdown = () => {
  stopAll();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
