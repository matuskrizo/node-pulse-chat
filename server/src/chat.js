import { randomUUID } from 'node:crypto';

export const ROOMS = [
  { id: 'vseobecne', name: 'Všeobecné', topic: 'Pokec o všetkom' },
  { id: 'node', name: 'Node.js', topic: 'Event loop, streamy, npm' },
  { id: 'react', name: 'React', topic: 'Hooky, komponenty, stav' },
  { id: 'off-topic', name: 'Off-topic', topic: 'Memes a káva ☕' },
];

const MAX_MESSAGE_LENGTH = 500;
const COLORS = ['#e11d48', '#ea580c', '#ca8a04', '#16a34a', '#0891b2', '#2563eb', '#7c3aed', '#c026d3'];

/**
 * Celá real-time logika chatu.
 *
 * 💡 Socket.IO drží s každým klientom otvorené spojenie (WebSocket). Server teda vie
 * posielať dáta klientovi kedykoľvek sám – bez toho, aby sa klient pýtal (na rozdiel od REST).
 * Komunikuje sa cez pomenované udalosti: socket.emit('nazov', data) / socket.on('nazov', handler).
 */
export function registerChat(io, store) {
  const users = new Map(); // socket.id -> { id, name, color, room }

  const roomsSummary = () =>
    ROOMS.map((r) => ({ ...r, online: [...users.values()].filter((u) => u.room === r.id).length }));

  const members = (room) =>
    [...users.values()]
      .filter((u) => u.room === room)
      .map(({ id, name, color }) => ({ id, name, color }))
      .sort((a, b) => a.name.localeCompare(b.name, 'sk'));

  const systemMessage = (room, text) => ({
    id: randomUUID(),
    type: 'system',
    room,
    text,
    sentAt: new Date().toISOString(),
  });

  /** Pošle aktuálny stav miestnosti všetkým v nej + počty online všetkým pripojeným. */
  const broadcastPresence = (room) => {
    io.to(room).emit('presence', members(room));
    io.emit('rooms', roomsSummary());
  };

  // ── Middleware pri pripájaní (handshake) ─────────────────────────────────────
  // Rovnaký princíp ako Express middleware: sem by v reálnej appke prišlo overenie JWT tokenu.
  io.use((socket, next) => {
    const name = String(socket.handshake.auth?.name ?? '').trim();
    if (name.length < 2 || name.length > 20) return next(new Error('Meno musí mať 2 až 20 znakov'));
    const taken = [...users.values()].some((u) => u.name.toLowerCase() === name.toLowerCase());
    if (taken) return next(new Error(`Meno „${name}“ už niekto používa`));
    socket.data.name = name;
    next();
  });

  io.on('connection', (socket) => {
    const user = {
      id: socket.id,
      name: socket.data.name,
      color: COLORS[hash(socket.data.name) % COLORS.length],
      room: null,
    };
    users.set(socket.id, user);
    console.log(`🟢 ${user.name} sa pripojil (${users.size} online)`);

    socket.emit('welcome', { user: { id: user.id, name: user.name, color: user.color }, rooms: roomsSummary() });

    const leaveCurrentRoom = () => {
      const room = user.room;
      if (!room) return;
      socket.leave(room);
      user.room = null;
      socket.to(room).emit('message', systemMessage(room, `${user.name} odišiel z miestnosti`));
      socket.to(room).emit('typing', { name: user.name, isTyping: false });
      broadcastPresence(room);
    };

    // "ack" = callback, ktorý klient dostane ako odpoveď (ako return value pri RPC volaní).
    socket.on('room:join', (roomId, ack) => {
      if (typeof ack !== 'function') return;
      if (!ROOMS.some((r) => r.id === roomId)) return ack({ ok: false, error: 'Taká miestnosť neexistuje' });
      if (user.room === roomId) return ack({ ok: true, history: store.history(roomId), members: members(roomId) });

      leaveCurrentRoom();
      socket.join(roomId); // Socket.IO "rooms" = skupiny socketov, ktorým sa dá poslať správa naraz
      user.room = roomId;

      socket.to(roomId).emit('message', systemMessage(roomId, `${user.name} sa pridal 👋`));
      broadcastPresence(roomId);
      ack({ ok: true, history: store.history(roomId), members: members(roomId) });
    });

    // Jednoduchý anti-spam: max 5 správ za 5 sekúnd na jedného používateľa.
    const recent = [];
    socket.on('message:send', (rawText, ack) => {
      if (typeof ack !== 'function') return;
      if (!user.room) return ack({ ok: false, error: 'Najprv vstúp do miestnosti' });

      const text = String(rawText ?? '').trim();
      if (!text) return ack({ ok: false, error: 'Prázdna správa' });
      if (text.length > MAX_MESSAGE_LENGTH) return ack({ ok: false, error: `Max. ${MAX_MESSAGE_LENGTH} znakov` });

      const now = Date.now();
      while (recent.length && now - recent[0] > 5000) recent.shift();
      if (recent.length >= 5) return ack({ ok: false, error: 'Spomaľ 🙂 Max. 5 správ za 5 sekúnd' });
      recent.push(now);

      const message = {
        id: randomUUID(),
        type: 'user',
        room: user.room,
        author: { id: user.id, name: user.name, color: user.color },
        text,
        sentAt: new Date().toISOString(),
      };

      store.add(user.room, message);
      io.to(user.room).emit('message', message); // všetkým v miestnosti vrátane odosielateľa
      ack({ ok: true });
    });

    socket.on('typing', (isTyping) => {
      if (!user.room) return;
      // socket.to(...) = všetkým v miestnosti OKREM mňa
      socket.to(user.room).emit('typing', { name: user.name, isTyping: Boolean(isTyping) });
    });

    socket.on('disconnect', (reason) => {
      leaveCurrentRoom();
      users.delete(socket.id);
      io.emit('rooms', roomsSummary());
      console.log(`🔴 ${user.name} sa odpojil (${reason}), online: ${users.size}`);
    });
  });

  return { roomsSummary, onlineCount: () => users.size };
}

function hash(str) {
  let h = 0;
  for (const ch of str.toLowerCase()) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return h;
}
