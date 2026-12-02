import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { MESSAGE_MAX, validateMessage, validateName } from '../src/validation.js';

describe('validateName', () => {
  test('prijme bežné mená aj s diakritikou', () => {
    assert.deepEqual(validateName('Matúš'), { ok: true, value: 'Matúš' });
    assert.deepEqual(validateName('  Jana   Nováková '), { ok: true, value: 'Jana Nováková' });
    assert.deepEqual(validateName('dev_42'), { ok: true, value: 'dev_42' });
  });

  test('zjednotí zápis diakritiky (NFC)', () => {
    const decomposed = 'Matúš'; // "Matúš" poskladané z písmen + mäkčeňov
    assert.equal(validateName(decomposed).value, 'Matúš');
  });

  test('odmietne zlé typy, dĺžky a znaky', () => {
    for (const bad of [undefined, 42, { name: 'x' }, 'a', 'x'.repeat(21), '<script>', 'ja😀', '-meno']) {
      assert.equal(validateName(bad).ok, false, `mal som odmietnuť ${JSON.stringify(bad)}`);
    }
  });

  test('neviditeľné znaky nepomôžu obísť kontrolu', () => {
    assert.equal(validateName('Ad​min').ok, false); // "Admin" so zero-width medzerou
    assert.equal(validateName('​​').ok, false);
  });

  test('odmietne rezervované mená', () => {
    assert.equal(validateName('System').ok, false);
    assert.equal(validateName('ADMIN').ok, false);
  });
});

describe('validateMessage', () => {
  test('prijme bežnú správu a oreže medzery', () => {
    assert.deepEqual(validateMessage('  Ahoj 👋  '), { ok: true, value: 'Ahoj 👋' });
  });

  test('odstráni riadiace a smer-meniace znaky', () => {
    assert.equal(validateMessage('a\u0007b‮c').value, 'abc');
  });

  test('zredukuje kopu prázdnych riadkov', () => {
    assert.equal(validateMessage('a\n\n\n\n\nb').value, 'a\n\nb');
  });

  test('odmietne prázdne, príliš dlhé a netextové správy', () => {
    assert.equal(validateMessage('   ').ok, false);
    assert.equal(validateMessage('​').ok, false);
    assert.equal(validateMessage('x'.repeat(MESSAGE_MAX + 1)).ok, false);
    assert.equal(validateMessage(['pole']).ok, false);
    assert.equal(validateMessage(null).ok, false);
  });
});
