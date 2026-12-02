import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { Message } from './types';
import { useChat, type Status } from './useChat';

export function App() {
  const [name, setName] = useState<string | null>(null);
  const chat = useChat(name);

  // Server nás odmietol (napr. obsadené meno) → späť na prihlásenie aj s chybou.
  useEffect(() => {
    if (chat.status === 'offline' && chat.error) setName(null);
  }, [chat.status, chat.error]);

  if (!name) return <Login error={chat.error} onLogin={setName} />;

  const current = chat.rooms.find((r) => r.id === chat.room);

  return (
    <div className="chat">
      <aside className="sidebar">
        <div className="brand">
          💬 Pulse <StatusDot status={chat.status} />
        </div>
        <h3>Miestnosti</h3>
        <ul className="rooms">
          {chat.rooms.map((r) => (
            <li key={r.id}>
              <button className={r.id === chat.room ? 'active' : ''} onClick={() => chat.joinRoom(r.id)}>
                <span># {r.name}</span>
                {r.online > 0 && <span className="count">{r.online}</span>}
              </button>
            </li>
          ))}
        </ul>
        <div className="me">
          {chat.me && <Avatar name={chat.me.name} color={chat.me.color} />}
          <span>{name}</span>
          <button className="link" onClick={() => setName(null)}>
            Odhlásiť
          </button>
        </div>
      </aside>

      <main className="main">
        <header className="room-head">
          <div>
            <h2># {current?.name ?? '…'}</h2>
            <span className="muted">{current?.topic}</span>
          </div>
        </header>
        <MessageList messages={chat.messages} myId={chat.me?.id} />
        <TypingIndicator names={chat.typing} />
        <Composer
          disabled={chat.status !== 'online'}
          roomName={current?.name}
          onSend={chat.send}
          onTyping={chat.sendTyping}
        />
      </main>

      <aside className="members">
        <h3>Online v miestnosti · {chat.members.length}</h3>
        <ul>
          {chat.members.map((m) => (
            <li key={m.id}>
              <Avatar name={m.name} color={m.color} />
              {m.name}
              {m.id === chat.me?.id && <span className="muted"> (ty)</span>}
            </li>
          ))}
        </ul>
        <p className="hint">
          Tip: otvor túto stránku v ďalšom okne (alebo inom prehliadači), prihlás sa iným menom a píš si sám so sebou.
        </p>
      </aside>
    </div>
  );
}

function Login({ error, onLogin }: { error: string | null; onLogin: (name: string) => void }) {
  const [value, setValue] = useState('');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (value.trim()) onLogin(value.trim());
  };

  return (
    <div className="login">
      <form className="login-card" onSubmit={submit}>
        <h1>💬 Pulse</h1>
        <p className="muted">Real-time chat · Node.js + Socket.IO</p>
        <input autoFocus placeholder="Tvoja prezývka" value={value} maxLength={20} onChange={(e) => setValue(e.target.value)} />
        {error && <p className="error">{error}</p>}
        <button disabled={value.trim().length < 2}>Vstúpiť do chatu</button>
      </form>
    </div>
  );
}

function MessageList({ messages, myId }: { messages: Message[]; myId?: string }) {
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  if (!messages.length) return <div className="messages empty muted">Zatiaľ ticho. Napíš prvú správu 👇</div>;

  return (
    <div className="messages">
      {messages.map((m, i) => {
        if (m.type === 'system') {
          return (
            <div key={m.id} className="system">
              {m.text}
            </div>
          );
        }
        const prev = messages[i - 1];
        // Po sebe idúce správy od toho istého autora (do 2 min) zoskupíme – ako Slack/Discord.
        const grouped =
          prev?.type === 'user' &&
          prev.author.name === m.author.name &&
          new Date(m.sentAt).getTime() - new Date(prev.sentAt).getTime() < 120_000;
        const mine = m.author.id === myId;

        return (
          <div key={m.id} className={`msg ${mine ? 'mine' : ''} ${grouped ? 'grouped' : ''}`}>
            {!grouped && (
              <div className="msg-meta">
                <strong style={{ color: m.author.color }}>{m.author.name}</strong>
                <time>{new Date(m.sentAt).toLocaleTimeString('sk-SK', { hour: '2-digit', minute: '2-digit' })}</time>
              </div>
            )}
            <div className="bubble">{m.text}</div>
          </div>
        );
      })}
      <div ref={endRef} />
    </div>
  );
}

function TypingIndicator({ names }: { names: string[] }) {
  const text =
    names.length === 0
      ? ''
      : names.length === 1
        ? `${names[0]} píše…`
        : names.length <= 3
          ? `${names.join(', ')} píšu…`
          : 'Viacerí ľudia píšu…';
  return <div className="typing">{text}</div>;
}

function Composer({
  disabled,
  roomName,
  onSend,
  onTyping,
}: {
  disabled: boolean;
  roomName?: string;
  onSend: (text: string) => Promise<string | null>;
  onTyping: (isTyping: boolean) => void;
}) {
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const typingTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const isTyping = useRef(false);

  const stopTyping = () => {
    clearTimeout(typingTimer.current);
    if (isTyping.current) onTyping(false);
    isTyping.current = false;
  };

  const onChange = (value: string) => {
    setText(value);
    // "píše…" posielame len pri zmene stavu, nie pri každom stlačení klávesy → menej prevádzky.
    if (!isTyping.current) {
      isTyping.current = true;
      onTyping(true);
    }
    clearTimeout(typingTimer.current);
    typingTimer.current = setTimeout(stopTyping, 2000);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    stopTyping();
    const err = await onSend(text);
    setError(err);
    if (!err) setText('');
  };

  return (
    <form className="composer" onSubmit={submit}>
      <input
        value={text}
        disabled={disabled}
        maxLength={500}
        placeholder={disabled ? 'Pripájam sa…' : `Napíš do #${roomName ?? ''}`}
        onChange={(e) => onChange(e.target.value)}
      />
      <button disabled={disabled || !text.trim()}>Odoslať</button>
      {error && <span className="error">{error}</span>}
    </form>
  );
}

function Avatar({ name, color }: { name: string; color: string }) {
  return (
    <span className="avatar" style={{ background: color }}>
      {name.slice(0, 1).toUpperCase()}
    </span>
  );
}

function StatusDot({ status }: { status: Status }) {
  const labels: Record<Status, string> = {
    online: 'online',
    connecting: 'pripájam…',
    reconnecting: 'obnovujem spojenie…',
    offline: 'offline',
  };
  return <span className={`status ${status}`}>{labels[status]}</span>;
}
