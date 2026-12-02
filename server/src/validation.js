// Kontrola a "upratanie" všetkého, čo posiela klient. Pravidlo č. 1: klientovi never –
// cez Socket.IO ti môže hocikto poslať hocičo (číslo, objekt, 10 MB text, neviditeľné znaky...).

export const NAME_MIN = 2;
export const NAME_MAX = 20;
export const MESSAGE_MAX = 500;

const RESERVED_NAMES = new Set(['system', 'admin', 'administrator', 'moderator', 'pulse', 'server']);

// Riadiace znaky (okrem nového riadku a tabulátora).
const CONTROL_CHARS = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F]/g;
// Neviditeľné a smer-meniace znaky: zero-width medzery, BOM a "bidi override" (U+202E),
// ktorým sa dá text vizuálne otočiť a napr. "exe.txt" zobraziť ako "txt.exe".
const INVISIBLE_CHARS = /[​-‏‪-‮⁠-⁤⁦-⁩﻿]/g;

/**
 * @returns {{ ok: true, value: string } | { ok: false, error: string }}
 */
export function validateName(input) {
  if (typeof input !== 'string') return { ok: false, error: 'Meno musí byť text' };

  // NFC: "š" napísané ako jeden znak aj ako "s + mäkčeň" sa porovnáva rovnako.
  const value = input.normalize('NFC').replace(INVISIBLE_CHARS, '').replace(/\s+/g, ' ').trim();

  if (value.length < NAME_MIN || value.length > NAME_MAX) {
    return { ok: false, error: `Meno musí mať ${NAME_MIN} až ${NAME_MAX} znakov` };
  }
  // \p{L} = písmeno v akomkoľvek jazyku (aj á, ž, ö), \p{N} = číslica.
  if (!/^[\p{L}\p{N}][\p{L}\p{N} ._-]*$/u.test(value)) {
    return { ok: false, error: 'Meno môže obsahovať len písmená, čísla, medzeru, bodku, - a _' };
  }
  if (RESERVED_NAMES.has(value.toLowerCase())) {
    return { ok: false, error: 'Toto meno je rezervované' };
  }
  return { ok: true, value };
}

/**
 * @returns {{ ok: true, value: string } | { ok: false, error: string }}
 */
export function validateMessage(input) {
  if (typeof input !== 'string') return { ok: false, error: 'Správa musí byť text' };
  // Rýchla kontrola ešte pred akoukoľvek prácou s textom (ochrana pred obrovskými vstupmi).
  if (input.length > MESSAGE_MAX * 4) return { ok: false, error: `Max. ${MESSAGE_MAX} znakov` };

  const value = input
    .normalize('NFC')
    .replace(/\r\n?/g, '\n')
    .replace(CONTROL_CHARS, '')
    .replace(INVISIBLE_CHARS, '')
    .replace(/\n{3,}/g, '\n\n') // max. jeden prázdny riadok za sebou
    .trim();

  if (!value) return { ok: false, error: 'Prázdna správa' };
  if (value.length > MESSAGE_MAX) return { ok: false, error: `Max. ${MESSAGE_MAX} znakov` };
  return { ok: true, value };
}
