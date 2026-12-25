/**
 * @module web/translate-languages
 * @description Lingue in cui si traduce un documento: le stesse che accetta il server (src/application/text-translation.js).
 */
export const LANGUAGES = [
  ['it', 'Italiano'], ['en', 'Inglese'], ['es', 'Spagnolo'], ['fr', 'Francese'], ['de', 'Tedesco'], ['pt', 'Portoghese'], ['nl', 'Olandese'], ['pl', 'Polacco'],
  ['ro', 'Rumeno'], ['sv', 'Svedese'], ['el', 'Greco'], ['tr', 'Turco'], ['ru', 'Russo'], ['uk', 'Ucraino'], ['zh', 'Cinese semplificato'], ['ja', 'Giapponese'], ['ko', 'Coreano']
].map(([value, label]) => ({ value, label }));
