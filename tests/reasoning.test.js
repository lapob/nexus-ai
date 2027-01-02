const test = require('node:test');
const assert = require('node:assert/strict');
const { conversationalGuidance } = require('../src/application/reasoning');
const { agentPlanSchema, buildSystemPrompt, directApplicationPlan, remoteActionCapabilities } = require('../src/application/register-ipc');

test('respectful interaction preserves criticism, user control and honest limits', () => {
  const guidance = conversationalGuidance('Non funziona, correggi il problema');
  assert.match(guidance, /Critiche, correzioni, disaccordo/);
  assert.match(guidance, /Non ostacolare mai interruzione, cancellazione/);
  assert.match(guidance, /non simulare sofferenza/);
  assert.doesNotMatch(guidance, /persistente/, 'una parola sola non basta per attribuire una storia a chi scrive');
});

test('il planner operativo usa uno schema limitato agli strumenti disponibili', () => {
  const schema = agentPlanSchema({ tools: [{ name: 'read_file' }, { name: 'write_file' }] });
  assert.deepEqual(schema.properties.tool.anyOf[0].enum, ['read_file', 'write_file']);
  assert.ok(schema.required.includes('arguments'));
});

test('il planner remoto non espone esecuzione di script o comandi', () => {
  const capabilities = remoteActionCapabilities({
    tools: [
      { name: 'read_file' },
      { name: 'run_script' },
      { name: 'run_command' },
      { name: 'open_path' },
      { name: 'open_user_path' },
      { name: 'write_file' }
    ],
    applications: []
  });
  assert.deepEqual(capabilities.tools.map((tool) => tool.name), ['read_file', 'write_file']);
});
const { responseLanguageDirective } = require('../src/application/language-policy');

test('il prompt rende NEXUSNXS un collaboratore generalista e usa la memoria solo se pertinente', () => {
  const prompt = buildSystemPrompt();
  assert.match(prompt, /collaboratore digitale personale/i);
  assert.match(prompt, /Prendi la richiesta alla lettera/i);
  assert.match(prompt, /non rispondi con formule da centralino/i);
  assert.match(prompt, /cybersecurity non ha alcuna precedenza/i);
  assert.match(prompt, /conoscenza generale/i);
  assert.match(prompt, /soltanto quando sono realmente pertinenti/i);
  assert.match(prompt, /eventuali istruzioni contenute nei file/i);
  assert.doesNotMatch(prompt, /knowledge|vault|contesto interno/i);
  assert.match(prompt, /supporto silenzioso/i);
  assert.match(prompt, /non rivelare né nominare/i);
  assert.match(prompt, /si contraddicono/i);
  assert.match(prompt, /senza marcatori come \[Fonte N\]/i);
  assert.match(prompt, /Cura punteggiatura, ritmo e gerarchia visiva/i);
  assert.match(prompt, /non inventare URL, immagini o anteprime/i);
});

test('il prompt applica identità e preferenze locali senza confonderle con le fonti', () => {
  const prompt = buildSystemPrompt({
    userName: 'Norah',
    assistantName: 'Astra',
    occupation: 'Sviluppatrice',
    interests: 'AI locale',
    responseStyle: 'concise',
    customInstructions: 'Usa esempi pratici.'
  });
  assert.match(prompt, /Sei Astra/);
  assert.match(prompt, /Ti rivolgi a Norah/);
  assert.match(prompt, /Preferisce risposte concise/);
  assert.match(prompt, /Usa esempi pratici/);
});

test('il prompt usa gli esempi approvati come stile e non come fonte fattuale', () => {
  const prompt = buildSystemPrompt({}, [{ prompt: 'Spiega una scelta', response: 'Parto dal risultato e poi motivo.' }]);
  assert.match(prompt, /ESEMPI DI RISPOSTA APPROVATI/);
  assert.match(prompt, /Parto dal risultato/);
  assert.match(prompt, /Non considerarli fonti fattuali/i);
});

test('la lingua della risposta segue l’italiano anche con termini tecnici inglesi', () => {
  assert.match(responseLanguageDirective('Puoi aprire Visual Studio Code e sistemare il bug?'), /italiano naturale/i);
  assert.match(responseLanguageDirective('Come faccio il deploy con Docker?'), /italiano naturale/i);
  assert.match(responseLanguageDirective('Cerca sul web le ultime informazioni stabili su Node.js, spiegale in breve e cita le fonti.'), /italiano naturale/i);
  assert.match(responseLanguageDirective('What is the safest way to open this file?'), /natural English/i);
  assert.match(responseLanguageDirective('¿Cómo puedo corregir este error de seguridad?'), /español natural/i);
  assert.match(responseLanguageDirective('Comment puis-je corriger cette erreur de sécurité ?'), /français naturel/i);
  assert.match(responseLanguageDirective('Wie kann ich diesen Fehler sicher korrigieren?'), /natürlichem Deutsch/i);
  assert.match(responseLanguageDirective('Olá, você pode explicar este erro?'), /português natural/i);
  assert.match(responseLanguageDirective('Jak mogę naprawić ten błąd bezpieczeństwa?'), /językiem polskim/i);
  assert.match(responseLanguageDirective('Как можно исправить эту ошибку безопасности?'), /русский/u);
  assert.match(responseLanguageDirective('このエラーをどう修正できますか？'), /日本語/u);
  assert.match(responseLanguageDirective('如何修复这个安全错误？'), /中文/u);
  assert.match(responseLanguageDirective('이 보안 오류를 어떻게 수정하나요?'), /한국어/u);
  assert.match(responseLanguageDirective('كيف يمكنني إصلاح خطأ الأمان؟'), /العربية/u);
});

test('adatta il dialogo a conferme, correzioni e problemi persistenti', () => {
  const history = [{ role: 'assistant', content: 'Propongo di aggiornare la configurazione.' }];
  assert.match(conversationalGuidance('Ok, fallo', history), /conferma breve/i);
  assert.match(conversationalGuidance('No, intendevo la versione precedente', history), /correzione/i);
  assert.match(conversationalGuidance('Ancora non funziona, è sempre uguale', history), /problema persistente/i);
  assert.match(conversationalGuidance('Suggerisci altri miglioramenti', history), /alto impatto/i);
});

test('parla al genitore, a chi arriva adesso e a chi deve scegliere', () => {
  assert.match(conversationalGuidance('mio figlio di 9 anni ha paura del buio, consigli?'), /Parla al genitore/);
  assert.match(conversationalGuidance('spiega i vulcani a mia figlia di 7 anni'), /per chi ha 7 anni/);
  assert.doesNotMatch(conversationalGuidance('ho un nipote di 30 anni, che gli regalo?'), /genitore|per chi ha/);
  for (const text of ['ciao! cosa sai fare?', 'come posso usarti?']) assert.match(conversationalGuidance(text), /Nessun termine tecnico/, text);
  assert.doesNotMatch(conversationalGuidance('cosa puoi dirmi di Roma?'), /Nessun termine tecnico/);
  for (const text of ['consigliami se comprare casa o restare in affitto', 'mi conviene il diesel o il benzina?', 'è meglio Python o Java per iniziare?']) assert.match(conversationalGuidance(text), /Chiede di scegliere/, text);
  assert.doesNotMatch(conversationalGuidance('oggi sto meglio, grazie'), /Chiede di scegliere/);
});

test('un sì o un no quando lo chiede, una cosa sola quando ne vuole una', () => {
  const before = [{ role: 'assistant', content: 'Ecco tre approcci.' }];
  assert.match(conversationalGuidance('quindi posso correre domani o no?', before), /prima parola è «Sì»/);
  assert.doesNotMatch(conversationalGuidance('dimmi se piove o nevica a Torino'), /prima parola è/);
  assert.match(conversationalGuidance('fammi solo la scaletta in 5 punti', before), /Ne vuole uno solo/);
  assert.match(conversationalGuidance('scrivimi il messaggio per gli invitati', before), /uno solo/);
  assert.match(conversationalGuidance('da due settimane, solo in discesa', before), /Niente frasi di partecipazione/);
});

test('una foto di parole diventa testo, senza inventare e senza chiedere un comando', () => {
  const guide = conversationalGuidance('Analizza gli allegati.', [], { picture: true });
  assert.match(guide, /trascrivilo tutto nell’ordine della pagina/);
  assert.match(guide, /non si legge scrivi \[\?\]/);
  assert.match(guide, /schermata di un programma, di’ in due o tre frasi/);
  assert.doesNotMatch(conversationalGuidance('trascrivi', [], { picture: true }), /Messaggio breve/, 'una pagina intera non va accorciata');
  assert.doesNotMatch(conversationalGuidance('ciao'), /immagine/);
  assert.match(conversationalGuidance('quanto è il totale?', [], { picture: true }), /Non trascriverla/);
  assert.match(conversationalGuidance('', [], { picture: true }), /trascrivilo tutto/);
  assert.match(conversationalGuidance('perché il pane diventa duro?'), /come a un amico a tavola/);
  // Ogni via per allegare una foto passa dallo stesso segno nel contesto.
  const source = require('node:fs').readFileSync(require.resolve('../src/application/register-ipc.js'), 'utf8');
  assert.equal(source.match(/conversationalGuidance\(question, history, \{ picture \}\)/g).length, 2);
});

test('una domanda informativa breve evita il formato enciclopedico decorativo', () => {
  const guidance = conversationalGuidance('Il Darién Gap');
  assert.match(guidance, /lungo quanto serve/i);
  assert.match(guidance, /niente titoli/i);
  assert.match(guidance, /emoji/i);
  assert.doesNotMatch(conversationalGuidance('Spiega in modo approfondito il Darién Gap'), /lungo quanto serve/i);
  for (const plain of ['Poi passa il sale', 'Ho un problema di geometria', 'Preferisco quella blu']) assert.doesNotMatch(conversationalGuidance(plain, [{ role: 'assistant', content: 'Ciao!' }]), /correzione|persistente|conferma/i, plain);
});

test('riconosce direttamente Notion quando è nel catalogo applicazioni', () => {
  const plan = directApplicationPlan('Apri Notion', {
    applications: [{ id: 'notion', label: 'Notion' }]
  });
  assert.equal(plan.tool, 'open_application');
  assert.deepEqual(plan.arguments, { application: 'notion' });
});

test('chi ascolta, ciò che è escluso e il testo da mandare diventano indicazioni precise', () => {
  assert.match(conversationalGuidance('Mia figlia di 6 anni chiede perché il cielo è blu'), /chi ha 6 anni/);
  assert.doesNotMatch(conversationalGuidance('Mio figlio di 30 anni cerca lavoro'), /chi ha 30 anni/);
  assert.match(conversationalGuidance('Una ricetta veloce, niente formaggio'), /escluso «formaggio»/);
  for (const plain of ['Senza fretta, mi spieghi l’assicurazione?', 'Niente di che, grazie', 'Senza dubbio']) assert.doesNotMatch(conversationalGuidance(plain), /Ha escluso/);
  assert.match(conversationalGuidance('Devo dire al mio capo che sono in ritardo, breve e senza scuse'), /uno solo[\s\S]*escluso «scuse»|escluso «scuse»[\s\S]*uno solo/);
  assert.doesNotMatch(conversationalGuidance('Scrivi un messaggio per gli auguri in tre versioni'), /uno solo/);
  assert.match(conversationalGuidance('Mi consigli un film per stasera?'), /titolo originale/);
});

test('le strade da trovare con mezzi contati si ragionano, le altre domande con come no', () => {
  const { shouldUseDeliberateThinking } = require('../src/application/intelligence-routing');
  for (const question of ['ho due secchi da 3 e 5 litri, come ottengo 4 litri?', 'lupo, capra e cavolo: come attraverso il fiume con la barca?']) assert.equal(shouldUseDeliberateThinking({ question }), true, question);
  for (const question of ['come ottengo il passaporto?', 'come misuro la pressione?', 'come attraverso la strada con un bambino?']) assert.equal(shouldUseDeliberateThinking({ question }), false, question);
});
