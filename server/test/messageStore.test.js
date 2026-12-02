import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { MessageStore } from '../src/messageStore.js';

describe('MessageStore', () => {
  let dir;
  before(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), 'pulse-test-')); // každý test má vlastný dočasný priečinok
  });
  after(() => rm(dir, { recursive: true, force: true }));

  const msg = (room, text, extra = {}) => ({
    id: Math.random().toString(36),
    type: 'user',
    room,
    author: { id: 'x', name: 'Jana', color: '#000' },
    text,
    sentAt: new Date().toISOString(),
    ...extra,
  });

  test('uloží a znova načíta históriu', async () => {
    const file = path.join(dir, 'ok.json');
    const a = new MessageStore(file, { rooms: ['node'] });
    a.add('node', msg('node', 'Ahoj'));
    await a.flush();

    const b = new MessageStore(file, { rooms: ['node'] });
    await b.load();
    assert.equal(b.history('node')[0].text, 'Ahoj');
  });

  test('poškodený súbor odloží bokom a nespadne', async () => {
    const file = path.join(dir, 'broken.json');
    await writeFile(file, '{"node": [ {"id": "1", ');
    const store = new MessageStore(file, { rooms: ['node'] });
    await store.load();

    assert.deepEqual(store.history('node'), []);
    const files = await readdir(dir);
    assert.ok(files.some((f) => f.startsWith('broken.corrupt-')), 'chýba záloha poškodeného súboru');
  });

  test('preskočí neplatné správy a neznáme miestnosti', async () => {
    const file = path.join(dir, 'mixed.json');
    await writeFile(
      file,
      JSON.stringify({
        node: [
          msg('node', 'platná'),
          msg('node', 'zlý dátum', { sentAt: 'včera' }),
          msg('node', 'zlý typ', { type: 'admin' }),
          { text: 'bez všetkého' },
          null,
          msg('react', 'patrí inam'),
        ],
        hacker: [msg('hacker', 'neznáma miestnosť')],
      }),
    );
    const store = new MessageStore(file, { rooms: ['node'] });
    await store.load();

    assert.deepEqual(store.history('node').map((m) => m.text), ['platná']);
    assert.deepEqual(store.history('hacker'), []);
  });

  test('drží len posledných N správ', async () => {
    const file = path.join(dir, 'limit.json');
    const store = new MessageStore(file, { limit: 3 });
    for (let i = 1; i <= 5; i++) store.add('node', msg('node', `správa ${i}`));
    await store.flush();
    const saved = JSON.parse(await readFile(file, 'utf8'));
    assert.deepEqual(saved.node.map((m) => m.text), ['správa 3', 'správa 4', 'správa 5']);
  });
});
