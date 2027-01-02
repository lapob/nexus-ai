'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const test = require('node:test');
const { webResearchPolicy } = require('../src/research/research-policy');
const { conversationalGuidance } = require('../src/application/reasoning');

const level = (question) => webResearchPolicy({ question }).level;

test('il web risponde ai fatti di oggi in ogni lingua principale', () => {
  for (const question of ['¿Qué tiempo hará mañana en Madrid?', 'Quelles sont les dernières nouvelles ?', 'Wie wird das Wetter in Berlin?', 'Quais são as notícias de hoje?', 'Wat is het nieuws van vandaag?', 'Jaka będzie pogoda w Krakowie?', 'Какая погода в Казани?', 'Які новини сьогодні?', "İstanbul'da hava durumu nasıl?", '東京の天気は？', '今天北京天气怎么样', '오늘 서울 날씨 어때?', 'दिल्ली में मौसम कैसा है?', 'ما أخبار اليوم؟', 'Thời tiết Hà Nội hôm nay'])
    assert.equal(level(question), 'preferred', question);
});

test('scrivere, tradurre e chiacchierare restano al modello', () => {
  for (const question of ['Escribe un poema sobre el mar', 'Schreib eine Geschichte über das Wetter', 'Traduis ce texte en anglais', '天気についての詩を書いて', 'Hola, ¿cómo estás?', 'Was ist die Hauptstadt von Peru?', 'Напиши стих о погоде', 'Merci beaucoup !'])
    assert.equal(level(question), 'none', question);
});

test('le immagini si chiedono nella propria lingua', async () => {
  const { parseImageRequest } = await import(pathToFileURL(path.join(__dirname, '..', 'web', 'src', 'imagine.ts')).href);
  for (const text of ['Dibuja un gato con sombrero', 'Crea una imagen de un faro al amanecer', 'Dessine-moi un mouton', 'Erstelle ein Bild von einem Leuchtturm', 'Zeichne einen Drachen', 'Crie uma imagem de uma praia', 'Нарисуй кота в космосе', 'Создай картинку с маяком', '猫の絵を描いて', '宇宙の画像を作って', '画一只戴帽子的猫', '우주에 있는 고양이를 그려줘', 'अंतरिक्ष में बिल्ली का चित्र बनाओ', 'ارسم قطة في الفضاء', 'Uzayda bir kedi resmi çiz', 'Buatkan gambar kucing di luar angkasa'])
    assert.ok(parseImageRequest(text), text);
  for (const text of ['¿Cómo se crea una imagen ISO?', 'Crea una lista de la compra', 'Erstelle einen Plan für die Woche', 'Maak een samenvatting van dit boek', 'Создай план тренировок', '这张图片是什么意思？', 'Cria um texto sobre fotografia'])
    assert.equal(parseImageRequest(text), null, text);
});

test('una foto senza domanda si legge in ogni lingua', () => {
  assert.match(conversationalGuidance('Analysiere die Anhänge.', [], { picture: true }), /trascrivilo tutto/);
  assert.doesNotMatch(conversationalGuidance('Welche Pflanze ist das?', [], { picture: true }), /trascrivilo tutto/);
});
