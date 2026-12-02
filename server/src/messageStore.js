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
  #allowedRooms;
  #rooms = new Map(); // room -> message[]
  #saveTimer = null;
  #writing = Promise.resolve();

  constructor(file, { limit = 100, rooms = null } = {}) {
    this.#file = file;
    this.#limit = limit;
    this.#allowedRooms = rooms ? new Set(rooms) : null;
  }

  /**
   * Načíta históriu z disku.
   * 🔒 Súbor na disku je tiež "vstup zvonka" – mohol sa poškodiť (výpadok prúdu, ručná úprava)
   * alebo ho niekto podvrhol. Preto ho overíme a radšej naštartujeme s prázdnou históriou,
   * než aby server spadol alebo poslal klientom nezmysly.
   */
  async load() {
    let raw;
    try {
      raw = await readFile(this.#file, 'utf8');
    } catch (err) {
      if (err.code === 'ENOENT') return; // súbor ešte neexistuje = prvé spustenie, to je OK
      throw err;
    }

    let data;
    try {
      data = JSON.parse(raw);
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('očakávam objekt { miestnosť: správy[] }');
    } catch (err) {
      // Poškodený súbor nemažeme – odložíme ho bokom, aby sa dal neskôr preskúmať.
      const backup = this.#file.replace(/\.json$/, `.corrupt-${Date.now()}.json`);
      await rename(this.#file, backup);
      console.warn(`⚠️  História je poškodená (${err.message}). Odložená do ${path.basename(backup)}, začínam odznova.`);
      return;
    }

    let loaded = 0;
    let skipped = 0;
    for (const [room, messages] of Object.entries(data)) {
      if ((this.#allowedRooms && !this.#allowedRooms.has(room)) || !Array.isArray(messages)) {
        skipped += Array.isArray(messages) ? messages.length : 1;
        continue;
      }
      const valid = messages.filter((m) => isValidMessage(m, room));
      skipped += messages.length - valid.length;
      loaded += Math.min(valid.length, this.#limit);
      this.#rooms.set(room, valid.slice(-this.#limit));
    }
    console.log(`💾 Načítaných ${loaded} správ z ${path.basename(this.#file)}${skipped ? `, preskočených neplatných: ${skipped}` : ''}`);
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

function isValidMessage(m, room) {
  return (
    m !== null &&
    typeof m === 'object' &&
    typeof m.id === 'string' &&
    m.room === room &&
    (m.type === 'user' || m.type === 'system') &&
    typeof m.text === 'string' &&
    m.text.length <= 2000 &&
    typeof m.sentAt === 'string' &&
    !Number.isNaN(Date.parse(m.sentAt)) &&
    (m.type === 'system' || (typeof m.author?.name === 'string' && typeof m.author?.color === 'string'))
  );
}
