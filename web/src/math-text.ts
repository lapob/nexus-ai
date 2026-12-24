/**
 * @module web/math-text
 * @description Formule LaTeX rese leggibili senza motore TeX (niente chunk pesanti): unità in
 * \text{}, spaziature, lettere greche, operatori, frazioni, radici, apici e pedici in Unicode.
 * Ciò che non si può rendere fedelmente resta esplicito (es. "^(x+1)"), mai comandi nudi.
 */

/** Nomi separati da spazi e, nello stesso ordine, un carattere ciascuno. */
const pairs = (names: string, signs: string): Record<string, string> => {
  const values = [...signs];
  return Object.fromEntries(names.split(' ').map((name, index) => [name, values[index]]));
};
const SUPERSCRIPTS = pairs('0 1 2 3 4 5 6 7 8 9 + - = ( ) n i', '⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁿⁱ');
const SUBSCRIPTS = pairs('0 1 2 3 4 5 6 7 8 9 + - = ( ) a e o x h k l m n p s t i j r u v', '₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎ₐₑₒₓₕₖₗₘₙₚₛₜᵢⱼᵣᵤᵥ');
const GREEK = pairs(
  'alpha beta gamma delta epsilon varepsilon zeta eta theta vartheta iota kappa lambda mu nu xi pi rho sigma '
  + 'tau upsilon phi varphi chi psi omega Gamma Delta Theta Lambda Xi Pi Sigma Phi Psi Omega',
  'αβγδεεζηθϑικλμνξπρστυφφχψωΓΔΘΛΞΠΣΦΨΩ');
const SYMBOLS: Record<string, string> = {
  ...pairs(
    'cdot times div pm mp le leq ge geq neq ne approx sim equiv propto infty sum prod int oint partial nabla '
    + 'to rightarrow leftarrow Rightarrow Leftrightarrow in notin subset cup cap forall exists ldots dots cdots '
    + 'circ degree hbar ell',
    '·×÷±∓≤≤≥≥≠≠≈∼≡∝∞∑∏∫∮∂∇→→←⇒⇔∈∉⊂∪∩∀∃……⋯∘°ℏℓ'),
  ...Object.fromEntries('log ln sin cos tan exp lim max min'.split(' ').map((name) => [name, name]))
};

function script(value: string, table: Record<string, string>, marker: string): string {
  const chars = [...value.replace(/\s+/g, '')];
  return chars.length && chars.every((char) => table[char]) ? chars.map((char) => table[char]).join('') : `${marker}(${value})`;
}

/** Sostituisce `\cmd{...}` gestendo graffe annidate (es. \frac{a^{2}}{b}). */
function replaceGroups(source: string, command: string, arity: number, render: (...args: string[]) => string): string {
  let output = '';
  let index = 0;
  const token = `\\${command}`;
  for (;;) {
    const start = source.indexOf(token, index);
    if (start < 0) return output + source.slice(index);
    const after = source[start + token.length];
    if (after !== '{' && after !== ' ') { output += source.slice(index, start + token.length); index = start + token.length; continue; }
    let cursor = start + token.length;
    const args: string[] = [];
    while (args.length < arity) {
      while (source[cursor] === ' ') cursor += 1;
      if (source[cursor] !== '{') break;
      let depth = 0;
      let end = cursor;
      for (; end < source.length; end += 1) {
        if (source[end] === '{') depth += 1;
        else if (source[end] === '}' && --depth === 0) break;
      }
      if (end >= source.length) break;
      args.push(source.slice(cursor + 1, end));
      cursor = end + 1;
    }
    if (args.length < arity) { output += source.slice(index, start + token.length); index = start + token.length; continue; }
    output += source.slice(index, start) + render(...args);
    index = cursor;
  }
}

export function readableMath(source: string): string {
  let text = source;
  // Testo e stili: \text{m}, \mathrm{kg}, \mathbf{F} → contenuto.
  for (const command of ['text', 'textrm', 'textit', 'textbf', 'mathrm', 'mathbf', 'mathit', 'mathsf', 'mathcal', 'operatorname', 'boldsymbol', 'vec', 'hat', 'bar', 'overline'])
    text = replaceGroups(text, command, 1, (value) => value);
  text = replaceGroups(text, 'sqrt', 1, (value) => `√(${value})`);
  for (const command of ['frac', 'dfrac', 'tfrac']) text = replaceGroups(text, command, 2, (top, bottom) => `(${top})/(${bottom})`);
  text = text
    .replace(/\\left|\\right/g, '')
    .replace(/\\(?:,|;|:|!|quad|qquad)|~/g, (spacing) => (spacing === '\\!' ? '' : ' '))
    .replace(/\\([%$&#_{}])/g, '$1')
    .replace(/\^\s*\\circ/g, '°')
    .replace(/\\([A-Za-z]+)/g, (_, name: string) => GREEK[name] ?? SYMBOLS[name] ?? name);
  text = text
    .replace(/\^\{([^{}]+)\}|\^([\w+-])/g, (_, group: string | undefined, single: string | undefined) => script(group ?? single ?? '', SUPERSCRIPTS, '^'))
    .replace(/_\{([^{}]+)\}|_([A-Za-z0-9])/g, (_, group: string | undefined, single: string | undefined) => script(group ?? single ?? '', SUBSCRIPTS, '_'))
    .replace(/[{}]/g, '');
  return text.replace(/[ \t]{2,}/g, ' ').trim();
}
