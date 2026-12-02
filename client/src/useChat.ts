import { useCallback, useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import type { ChatSocket, Message, Room, User } from './types';

export type Status = 'offline' | 'connecting' | 'online' | 'reconnecting';

/**
 * Celé napojenie na Socket.IO na jednom mieste.
 * Komponenty dostanú len stav (správy, miestnosti, ...) a akcie (joinRoom, send, setTyping).
 */
export function useChat(name: string | null) {
  const socketRef = useRef<ChatSocket | null>(null);
  const roomRef = useRef<string | null>(null);

  const [status, setStatus] = useState<Status>('offline');
  const [error, setError] = useState<string | null>(null);
  const [me, setMe] = useState<User | null>(null);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [room, setRoom] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [members, setMembers] = useState<User[]>([]);
  const [typing, setTyping] = useState<string[]>([]);

  const joinRoom = useCallback((roomId: string) => {
    socketRef.current?.emit('room:join', roomId, (res) => {
      if (!res.ok) return setError(res.error);
      roomRef.current = roomId;
      setRoom(roomId);
      setMessages(res.history);
      setMembers(res.members);
      setTyping([]);
    });
  }, []);

  useEffect(() => {
    if (!name) return;

    // io() bez URL = pripoj sa na ten istý server, z ktorého prišla stránka (v dev cez Vite proxy).
    const socket: ChatSocket = io({ auth: { name } });
    socketRef.current = socket;
    setStatus('connecting');
    setError(null);

    socket.on('connect', () => setStatus('online'));
    socket.on('disconnect', () => setStatus('reconnecting'));
    socket.on('connect_error', (err) => {
      // socket.active = klient to skúsi znova sám (napr. server sa reštartuje).
      // Ak je false, server nás odmietol (napr. obsadené meno) → vrátime sa na prihlásenie.
      if (socket.active) setStatus('reconnecting');
      else {
        setStatus('offline');
        setError(err.message);
      }
    });

    // Po každom (aj opätovnom) pripojení pošle server "welcome" → vrátime sa do poslednej miestnosti.
    socket.on('welcome', ({ user, rooms }) => {
      setMe(user);
      setRooms(rooms);
      joinRoom(roomRef.current ?? rooms[0].id);
    });
    socket.on('rooms', setRooms);
    socket.on('presence', setMembers);
    socket.on('message', (message) => {
      if (message.room === roomRef.current) setMessages((prev) => [...prev, message]);
    });
    socket.on('typing', ({ name, isTyping }) => {
      setTyping((prev) => (isTyping ? [...new Set([...prev, name])] : prev.filter((n) => n !== name)));
    });

    // Upratanie pri odhlásení / unmount – inak by ostávali visieť spojenia.
    return () => {
      socket.disconnect();
      socketRef.current = null;
      roomRef.current = null;
      setRoom(null);
      setMessages([]);
      setMe(null);
      setStatus('offline');
    };
  }, [name, joinRoom]);

  const send = useCallback(
    (text: string) =>
      new Promise<string | null>((resolve) => {
        const socket = socketRef.current;
        if (!socket?.connected) return resolve('Nie si pripojený');
        // timeout(): ak server do 5 s neodpovie, ack dostane chybu namiesto večného čakania.
        socket.timeout(5000).emit('message:send', text, (err, res) => {
          if (err) return resolve('Server neodpovedá');
          resolve(res.ok ? null : res.error);
        });
      }),
    [],
  );

  const sendTyping = useCallback((isTyping: boolean) => {
    socketRef.current?.emit('typing', isTyping);
  }, []);

  return { status, error, me, rooms, room, messages, members, typing, joinRoom, send, sendTyping };
}
