# 💬 Pulse – real-time chat

Chat s miestnosťami, zoznamom ľudí online, indikátorom „píše…“ a históriou správ, ktorá prežije reštart servera.

**Toto je druhá doména, kde Node.js exceluje:** veľa súčasne otvorených spojení, ktoré väčšinu času len čakajú.
Jeden Node proces udrží tisíce WebSocket spojení, lebo čakanie neblokuje vlákno (event loop).

```bash
npm install
npm run dev      # → http://localhost:5174
npm test         # testy validácie a ukladania histórie
```

V produkcii nastav `ALLOWED_ORIGINS` na adresu, z ktorej sa chat otvára (napr. `ALLOWED_ORIGINS=https://chat.mojadomena.sk npm start`).

**Ako to vyskúšať:** otvor stránku v dvoch oknách (napr. bežné + anonymné), prihlás sa dvoma menami a píš.
Potom skús: prepnúť miestnosť, písať bez odoslania (druhé okno uvidí „píše…“), poslať 6 správ za sebou (anti-spam),
prihlásiť sa obsadeným menom, alebo reštartovať server (`Ctrl+C`, `npm run dev`) – klient sa sám pripojí späť
a história ostane (`server/data/messages.json`).

## Ako to funguje

```
             ┌─────────── jeden HTTP server (3001) ───────────┐
React ──────▶│ Express:   GET /api/rooms, /api/health, dist/  │
(Socket.IO   │ Socket.IO: /socket.io  ←→ trvalé spojenie      │──▶ data/messages.json
 klient)  ◀──│            udalosti: message, typing, presence │
             └────────────────────────────────────────────────┘
```

Komunikácia nie je „otázka → odpoveď“ ako pri REST, ale **udalosti v oboch smeroch**:

| Klient → server | Server → klient |
|-----------------|-----------------|
| `room:join` (s ack odpoveďou: história + členovia) | `welcome` – kto som, zoznam miestností |
| `message:send` (ack: ok / chyba) | `message` – nová správa v miestnosti |
| `typing` (true/false) | `typing` – kto práve píše |
| | `presence` – kto je v miestnosti, `rooms` – počty online |

## Kde v kóde nájdeš Node.js v praxi

| Koncept | Súbor | Prečo sa to robí |
|---------|-------|------------------|
| HTTP + WebSocket na jednom porte | `server/src/index.js` | `http.createServer(app)` → Socket.IO sa „prilepí“ na rovnaký server |
| Middleware pri pripojení | `server/src/chat.js` (`io.use`) | tu by v praxi bolo overenie JWT; odmietnuté spojenie = chyba na klientovi |
| Rooms, broadcast | `server/src/chat.js` | `io.to(room)` (všetci), `socket.to(room)` (všetci okrem mňa), `socket.emit` (len ja) |
| Acknowledgements | `server/src/chat.js`, `client/src/useChat.ts` | „RPC“ cez WebSocket – klient vie, či správa prešla, + `timeout()` |
| Stav v pamäti | `server/src/chat.js` (`users` Map) | pozor: pri viacerých inštanciách servera treba Redis adapter |
| Anti-spam (sliding window) | `server/src/chat.js` | rovnaký princíp ako rate limit v projekte 1, ale per spojenie |
| `fs/promises`, debounce, atomický zápis | `server/src/messageStore.js` | nezapisuj pri každej správe; `tmp + rename` = súbor sa nikdy nepoškodí |
| Top-level `await` | `server/src/index.js` | načítanie histórie pred štartom servera bez obaľovacej funkcie |
| Graceful shutdown | `server/src/index.js` | pred vypnutím sa história uloží na disk |
| Vite proxy pre WebSockety | `client/vite.config.ts` | `ws: true` – inak by WebSocket upgrade neprešiel |

Na strane Reactu: celé spojenie je zapuzdrené v custom hooku `useChat` (komponenty nevedia nič o Socket.IO),
typované udalosti (`client/src/types.ts`), upratanie spojenia v `useEffect` cleanup a obnovenie miestnosti po reconnecte.

## Bezpečnosť a kontroly

| Ochrana | Kde | Proti čomu |
|---------|-----|-----------|
| Kontrola hlavičky `Origin` pri pripojení | `index.js` → `allowRequest` | Cross-Site WebSocket Hijacking (cudzia stránka sa pripojí v mene návštevníka) |
| Validácia a čistenie mien a správ | `validation.js` | neviditeľné znaky, „bidi“ triky (`U+202E`), rezervované mená, netextové dáta |
| `maxHttpBufferSize: 16 kB` | `index.js` | obrovské správy zahodí Socket.IO ešte pred našim kódom |
| Max. 200 používateľov, 10 spojení z jednej IP | `chat.js` | vyčerpanie pamäte jedným klientom / botom |
| Škrtenie „píše…“, anti-spam správ | `chat.js` | zahltenie ostatných v miestnosti |
| Overenie histórie pri načítaní | `messageStore.js` | poškodený alebo podvrhnutý `messages.json` nezhodí server |
| Atomický zápis (`tmp` + `rename`) | `messageStore.js` | poškodenie súboru pri páde počas zápisu |
| Bezpečnostné hlavičky (CSP, `X-Frame-Options`, `nosniff`) | `index.js` | XSS a clickjacking na strane stránky |
| React escapuje text správ | `client/src/App.tsx` | XSS cez obsah správy (nikde nepoužívame `dangerouslySetInnerHTML`) |

## Úlohy na rozšírenie

1. **Súkromné správy** – `socket.to(userId).emit(...)` (každý socket je automaticky v miestnosti so svojím ID).
2. **Reakcie na správy** (👍 ❤️) – nová udalosť `message:react`, server pošle aktualizovanú správu všetkým.
3. **Nové miestnosti** – používateľ si môže vytvoriť vlastnú; ulož ich do súboru ako históriu.
4. **„Prečítané“** – sleduj, kto videl poslednú správu (udalosť pri scrollnutí na koniec).
5. **Škálovanie** – spusti 2 inštancie servera na rôznych portoch a pridaj `@socket.io/redis-adapter`. Prečo to bez neho nefunguje?
6. **Upload obrázkov** – REST endpoint na upload (stream na disk, viď projekt 3) + správa s odkazom na obrázok.
