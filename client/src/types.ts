import type { Socket } from 'socket.io-client';

export type User = { id: string; name: string; color: string };
export type Room = { id: string; name: string; topic: string; online: number };

export type Message =
  | { id: string; type: 'user'; room: string; author: User; text: string; sentAt: string }
  | { id: string; type: 'system'; room: string; text: string; sentAt: string };

type Ack<T = object> = (res: ({ ok: true } & T) | { ok: false; error: string }) => void;

// Typy udalostí: TypeScript potom stráži, že emit/on používame so správnymi dátami.
export interface ServerToClientEvents {
  welcome: (data: { user: User; rooms: Room[] }) => void;
  rooms: (rooms: Room[]) => void;
  presence: (members: User[]) => void;
  message: (message: Message) => void;
  typing: (data: { name: string; isTyping: boolean }) => void;
}

export interface ClientToServerEvents {
  'room:join': (roomId: string, ack: Ack<{ history: Message[]; members: User[] }>) => void;
  'message:send': (text: string, ack: Ack) => void;
  typing: (isTyping: boolean) => void;
}

export type ChatSocket = Socket<ServerToClientEvents, ClientToServerEvents>;
