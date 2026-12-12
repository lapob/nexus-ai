'use strict';

/** Formule LaTeX leggibili nella web app: niente comandi nudi come "\textm" o graffe spaiate. */
const test = require('node:test');
const assert = require('node:assert/strict');

const load = () => import('../web/src/math-text.ts');

test('unità in \\text{} e spaziature diventano testo pulito', async () => {
  const { readableMath } = await load();
  assert.equal(readableMath('6.674 \\times 10^{-11} \\, \\text{m}^3 \\text{kg}^{-1} \\text{s}^{-2}'), '6.674 × 10⁻¹¹ m³ kg⁻¹ s⁻²');
  assert.equal(readableMath('3 \\times 10^8 \\, \\text{m/s}'), '3 × 10⁸ m/s');
  assert.equal(readableMath('1.989 \\times 10^{30} \\, \\text{kg}'), '1.989 × 10³⁰ kg');
});

test('frazioni annidate, radici, greche, pedici e gradi', async () => {
  const { readableMath } = await load();
  assert.equal(readableMath('R_s = \\frac{2GM}{c^2}'), 'Rₛ = (2GM)/(c²)');
  assert.equal(readableMath('\\frac{a^{2}}{b_{0}}'), '(a²)/(b₀)');
  assert.equal(readableMath('\\sqrt{x^2 + y^2}'), '√(x² + y²)');
  assert.equal(readableMath('\\Delta E = \\hbar \\omega'), 'Δ E = ℏ ω');
  assert.equal(readableMath('90^\\circ'), '90°');
  assert.equal(readableMath('\\left( a + b \\right)^{x+1}'), '( a + b )^(x+1)');
  assert.equal(readableMath('50\\%'), '50%');
});

test('nessun comando LaTeX resta visibile', async () => {
  const { readableMath } = await load();
  for (const source of ['\\mathrm{d}x', '\\vec{F} = m\\vec{a}', 'x \\to \\infty', '\\sum_{i=1}^{n} i', '\\operatorname{sen} x'])
    assert.doesNotMatch(readableMath(source), /\\|[{}]/, source);
});
