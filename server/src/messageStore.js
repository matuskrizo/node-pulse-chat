import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * História správ v pamäti + priebežné ukladanie do JSON súboru.
 *
 * 💡 V praxi by tu bola databáza (Postgres, Redis, Mongo). Princípy sú ale rovnaké:
 *  - zápisy sa "zhlukujú" (debounce) – neukladáme pri každej správe, ale max. raz za sekundu,
 *  - zapisuje sa atomicky (najprv dočasný súbor, potom rename) – pád počas zápisu nepoškodí dáta.
 */
export class MessageStore {
  #file;
  #limit;
  #rooms = new Map(); // room -> message[]
  #saveTimer = null;
  #writing = Promise.resolve();

  constructor(file, { limit = 100 } = {}) {
    this.#file = file;
    this.#limit = limit;
  }

  async load() {
    try {
      const data = JSON.parse(await readFile(this.#file, 'utf8'));
      for (const [room, messages] of Object.entries(data)) this.#rooms.set(room, messages);
      const count = [...this.#rooms.values()].reduce((n, m) => n + m.length, 0);
      console.log(`💾 Načítaných ${count} správ z ${path.basename(this.#file)}`);
    } catch (err) {
      if (err.code !== 'ENOENT') throw err; // súbor ešte neexistuje = prvé spustenie, to je OK
    }
  }

  history(room) {
    return this.#rooms.get(room) ?? [];
  }

  add(room, message) {
    const list = this.#rooms.get(room) ?? [];
    list.push(message);
    if (list.length > this.#limit) list.splice(0, list.length - this.#limit);
    this.#rooms.set(room, list);
    this.#scheduleSave();
  }

  #scheduleSave() {
    if (this.#saveTimer) return;
    this.#saveTimer = setTimeout(() => {
      this.#saveTimer = null;
      this.flush().catch((err) => console.error('Ukladanie zlyhalo:', err));
    }, 1000);
  }

  /** Okamžite uloží všetko na disk (volá sa aj pri vypínaní servera). */
  flush() {
    clearTimeout(this.#saveTimer);
    this.#saveTimer = null;
    // Zápisy radíme za seba, aby sa dva súčasné flush() nebili o ten istý .tmp súbor.
    // .catch() na začiatku: jeden neúspešný zápis nesmie zablokovať všetky ďalšie.
    this.#writing = this.#writing.catch(() => {}).then(async () => {
      await mkdir(path.dirname(this.#file), { recursive: true });
      const tmp = `${this.#file}.tmp`;
      await writeFile(tmp, JSON.stringify(Object.fromEntries(this.#rooms), null, 2));
      await rename(tmp, this.#file);
    });
    return this.#writing;
  }
}
