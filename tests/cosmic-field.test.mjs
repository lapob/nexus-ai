import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chapterPhase, FORMS } from '../app/components/cosmic-field.ts';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('ogni tratto di scorrimento cambia la forma: la storia non si ferma mai e non salta mai', () => {
  const last = 9;
  let before = chapterPhase(0, last);
  for (let at = .01; at <= last + 1; at += .01) {
    const now = chapterPhase(at, last);
    if (now.index === before.index) {
      assert.ok(now.from > before.from, `ferma a ${at.toFixed(2)}`);
      assert.ok(now.from - before.from < .02 && now.mix - before.mix < .03);
    } else {
      // La forma che arrivava diventa quella del capitolo nello stesso istante della sua storia.
      assert.ok(before.mix > .97 && now.mix === 0);
      assert.ok(Math.abs(now.from - before.to) < .02);
    }
    before = now;
  }
  assert.deepEqual(chapterPhase(-1, last), { index: 0, mix: 0, from: 0, to: 0 });
  assert.equal(chapterPhase(last + 5, last).mix, 0, 'dopo l’ultima non arriva nessuno');
});

test('ogni capitolo della pagina iniziale ha una forma sua, disegnata davvero', () => {
  const home = ['../app/components/AstralHero.tsx', '../app/page.tsx', '../app/components/CapabilityShowcase.tsx', '../app/components/SiteChrome.tsx'].map(read).join('');
  const used = [...home.matchAll(/data-cosmic-form="([a-z]+)"/g)].map((match) => match[1]);
  assert.ok(used.length >= 9);
  assert.equal(new Set(used).size, used.length, 'nessuna forma ripetuta');
  const shader = read('../app/components/cosmic-field.ts');
  for (const name of used) {
    assert.ok(name in FORMS, name);
    assert.match(shader, new RegExp(`f == ${FORMS[name]}\\) return ${name}\\(p\\)`));
  }
});
