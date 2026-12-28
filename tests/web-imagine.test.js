const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const load = (name) => import(pathToFileURL(path.join(__dirname, '..', 'web', 'src', name)).href);
const { cleanImagePrompt } = require('../src/ai/image-prompt');

test('richieste di immagine: comando e linguaggio naturale, in italiano e inglese', async () => {
  const { parseImageRequest } = await load('imagine.ts');
  const yes = [
    "Genera un'immagine di un gatto astronauta",
    'Crea una foto di una spiaggia al tramonto',
    'disegnami un drago di cristallo',
    'Disegna un faro sotto la tempesta',
    'Fammi un logo minimal per una caffetteria',
    'Puoi generare un’illustrazione di una città futuristica?',
    'Create an image of a red fox in the snow',
    'draw a cyberpunk street at night',
    'Vorrei un poster di un concerto jazz',
    'crea un wallpaper cosmico per il telefono'
  ];
  for (const text of yes) assert.ok(parseImageRequest(text), `dovrebbe generare: ${text}`);
  const no = [
    'Come si genera un’immagine con Stable Diffusion?',
    'Crea un sito web per una pizzeria',
    'Descrivi questa immagine',
    'Disegna lo schema di un database relazionale',
    'Crea un logo in SVG con il codice',
    "Crea un'immagine",
    'Spiegami la fotosintesi',
    'Genera un grafico delle vendite'
  ];
  for (const text of no) assert.equal(parseImageRequest(text), null, `non dovrebbe generare: ${text}`);
  assert.deepEqual(parseImageRequest('/immagine un astronauta che fa surf'), { prompt: 'un astronauta che fa surf', size: '1024x1024' });
  assert.equal(parseImageRequest('/img'), null, 'comando senza descrizione');
});

test('formato dalle parole: verticale, orizzontale, quadrato', async () => {
  const { sizeFor } = await load('imagine.ts');
  assert.equal(sizeFor('un ritratto verticale di una ballerina'), '1024x1536');
  assert.equal(sizeFor('sfondo per il telefono'), '1024x1536');
  assert.equal(sizeFor('un paesaggio panoramico delle Dolomiti'), '1536x1024');
  assert.equal(sizeFor('a 16:9 banner'), '1536x1024');
  assert.equal(sizeFor('un gatto'), '1024x1024');
});

test('prompt migliorato: pulito, senza ragionamento, link o virgolette; ripiego sull’originale', () => {
  assert.equal(cleanImagePrompt('<think>ok</think>\nPrompt: "A red fox in fresh snow at dawn, soft golden light, highly detailed"', 'volpe'),
    'A red fox in fresh snow at dawn, soft golden light, highly detailed');
  assert.equal(cleanImagePrompt('A cat https://evil.example/x on a sofa, cozy light', 'gatto'), 'A cat on a sofa, cozy light');
  assert.equal(cleanImagePrompt('ok', 'un gatto sul divano'), 'un gatto sul divano', 'risposta troppo corta');
  assert.equal(cleanImagePrompt('', 'un gatto'), 'un gatto');
  assert.equal(cleanImagePrompt('Minimal owl logo, simple线条 and modern shapes, flat vector', 'logo gufo'), 'Minimal owl logo, simple and modern shapes, flat vector');
  assert.equal(cleanImagePrompt('A tea house with a sign reading "茶屋", warm light, detailed', 'una casa del tè con insegna 茶屋'), 'A tea house with a sign reading "茶屋", warm light, detailed', 'CJK richiesto resta');
  assert.equal(cleanImagePrompt('x '.repeat(900), 'un gatto'), 'un gatto', 'risposta troppo lunga');
});

test('modifiche a parole dell ultima immagine: modifica, 4K e comandi', async () => {
  const { parseImageEdit } = await load('imagine.ts');
  const edits = ['Rendila notturna', 'ora rendila in stile acquerello', 'Falla più colorata', 'Togli lo sfondo', 'cambia il cielo in un tramonto',
    'aggiungi un arcobaleno', 'Trasformala in un dipinto a olio', 'make it snowy', 'Puoi renderla notturna?'.replace('renderla', 'rendila'), '/modifica cielo viola'];
  for (const text of edits) assert.equal(parseImageEdit(text)?.kind, 'edit', text);
  const upscales = ['Ingrandiscila in 2K', 'ingrandiscila', 'Portala in alta risoluzione', '2K', 'in 4k', 'upscale it', '/2k', '/4k', 'Ingrandiscila in 4K'];
  for (const text of upscales) assert.equal(parseImageEdit(text)?.kind, 'upscale', text);
  const none = ['Cosa rappresenta?', 'Grazie, bellissima!', 'Spiegami la fotosintesi', 'Come la rendo più nitida?', '/modifica', 'Perché è così scura?'];
  for (const text of none) assert.equal(parseImageEdit(text), null, text);
  assert.equal(parseImageEdit('/modifica cielo viola').instruction, 'cielo viola');
});

test('senza riscrittore il generatore riceve la scena, non il comando', () => {
  const { imageSubject } = require('../src/ai/image-prompt');
  assert.equal(imageSubject("Genera un'immagine di una nebulosa blu sopra un lago di montagna"), 'una nebulosa blu sopra un lago di montagna');
  assert.equal(imageSubject('Puoi crearmi una foto di un gatto rosso su un divano?'), 'un gatto rosso su un divano');
  assert.equal(imageSubject("Fammi un'illustrazione di una città futuristica"), 'una città futuristica');
  assert.equal(imageSubject('Create a picture of a lighthouse under the northern lights'), 'a lighthouse under the northern lights');
  assert.equal(imageSubject('un tramonto sul mare'), 'un tramonto sul mare', 'già una scena: invariata');
  assert.equal(imageSubject('Genera'), 'Genera', 'nulla da togliere senza scena');
  assert.equal(cleanImagePrompt('ok', "Genera un'immagine di un faro"), 'un faro', 'anche il ripiego del riscrittore');
});
