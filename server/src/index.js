import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { Server } from 'socket.io';
import { registerChat, ROOMS } from './chat.js';
import { MessageStore } from './messageStore.js';

const PORT = Number(process.env.PORT ?? 3001);
const clientDist = path.resolve(import.meta.dirname, '../../client/dist');

const store = new MessageStore(path.resolve(import.meta.dirname, '../data/messages.json'), {
  rooms: ROOMS.map((r) => r.id),
});
await store.load(); // 💡 top-level await – v ES moduloch funguje priamo, bez async wrappera

// 💡 Jeden HTTP server, dve veci na ňom:
//  - Express vybavuje bežné HTTP požiadavky (REST + statické súbory),
//  - Socket.IO sa "prilepí" na ten istý server a preberá WebSocket spojenia na /socket.io.
// Z ktorých stránok sa smie prehliadač pripojiť. V produkcii nastav napr. ALLOWED_ORIGINS=https://chat.mojadomena.sk
const ALLOWED_ORIGINS = (
  process.env.ALLOWED_ORIGINS ??
  ['http://localhost:5174', 'http://127.0.0.1:5174', `http://localhost:${PORT}`, `http://127.0.0.1:${PORT}`].join(',')
)
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  // 🔒 Max. veľkosť jednej správy na úrovni protokolu (predvolene 1 MB). Chat posiela pár stoviek bajtov,
  // takže 16 kB stačí s rezervou. Väčšiu správu Socket.IO zahodí a spojenie ukončí ešte pred našim kódom.
  maxHttpBufferSize: 16 * 1024,
  // 🔒 Cross-Site WebSocket Hijacking: WebSockety nepodliehajú CORS. Ak by si niekto otvoril
  // zlú stránku, tá by sa vedela pripojiť na náš chat v mene návštevníka (s jeho cookies).
  // Prehliadač však vždy pošle hlavičku Origin – a tú tu kontrolujeme.
  // Klienti mimo prehliadača (skripty) Origin neposielajú a vedia ho sfalšovať, preto ich nechávame
  // prejsť – táto kontrola chráni používateľov prehliadačov, nie server pred skriptami.
  allowRequest: (req, callback) => {
    const origin = req.headers.origin;
    const allowed = !origin || ALLOWED_ORIGINS.includes(origin);
    if (!allowed) console.warn(`🚫 Odmietnuté spojenie z ${origin}`);
    callback(null, allowed);
  },
});

const chat = registerChat(io, store);

app.disable('x-powered-by');

// 🔒 Bezpečnostné hlavičky pre stránku aj API. connect-src 'self' povoľuje aj WebSocket na ten istý server.
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy':
      "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'",
  });
  next();
});

// Klasické REST endpointy môžu žiť vedľa real-time komunikácie.
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    online: chat.onlineCount(),
    memoryMb: Math.round(process.memoryUsage().rss / 1024 / 1024),
  });
});
app.get('/api/rooms', (req, res) => res.json(chat.roomsSummary()));

if (fs.existsSync(clientDist)) {
  app.use(express.static(clientDist));
} else {
  app.get('/', (req, res) => res.type('text').send('Pulse server beží. Frontend v dev režime: http://localhost:5174'));
}

server.listen(PORT, () => console.log(`💬 Pulse chat server beží na http://localhost:${PORT}`));

async function shutdown(signal) {
  console.log(`\n${signal} → ukladám správy a vypínam...`);
  setTimeout(() => process.exit(1), 5000).unref();
  io.close(); // odpojí klientov a zavrie aj HTTP server
  await store.flush();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
