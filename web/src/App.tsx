/**
 * @module web/App
 * @description Shell della nuova web app NexusNXS AI: conversazioni locali, streaming con fasi, nucleo WebGPU, palette comandi e preferenze.
 */
import { lang, say } from './locale.ts';
import { AnimatePresence, LazyMotion, MotionConfig, m } from 'framer-motion';
import { MENU, MESSAGE, SPRING, loadMotionFeatures } from './motion';
import { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { ACCESS_CLOSED, type Capabilities, type ImageOperation } from './api';
import { useDesktopPresence, useDesktopUpdate } from './desktopPresence';
import { desktopBridge, platform } from './platform';
import { pairedToken } from './paired';
import brandIcon from './assets/nexus-mark-ui.png';
import { ACCEPT, formatSize, limitsFor, type Pending } from './attachments';
import { Core, pulseCore, type CoreState } from './Core';
import { Icon } from './Icon';
import { mindName } from './minds';
import { useMenuPlacement } from './menu-placement';
import { VoiceWave } from './VoiceWave';
import { CATEGORIES, greeting, needsInput, sample } from './prompts';
import type { SlashCommand } from './slash-commands';
import { useFocusMode } from './focus';
import { getAppearance, onAppearance } from './appearance';
import { splitSentences } from './caption';
import type { CaptionSource } from './VoiceCaption';
import type { SettingsSection } from './Settings';
import type { Recording } from './voice';
import { loadChunk } from './chunks';
/** Ultimo grado di raccoglimento della home (`data-fit` in styles.css). */
const HOME_FITS = 6;
// Solo desktop: caricati a parte, così la web app non ne paga il peso all'avvio.
const PairingScreen = lazy(loadChunk(() => import('./PairingScreen').then((module) => ({ default: module.PairingScreen }))));
const loadAgentExtras = loadChunk(() => import('./AgentExtras'));
const PlanCard = lazy(() => loadAgentExtras().then((module) => ({ default: module.PlanCard })));
const MemoryChip = lazy(() => loadAgentExtras().then((module) => ({ default: module.MemoryChip })));
const WindowControls = lazy(loadChunk(() => import('./WindowControls').then((module) => ({ default: module.WindowControls }))));
import { confirmDialog, currentConfirm, subscribeConfirm } from './confirm';
import { createFollower, nextFollowState, type Follower } from './follow-scroll';
import { createPace } from './stream-pace';
import { drawingIn, filesIn, missingFile, withoutOrders } from './drawing';
import { growTrail, settleTrail } from './steps';
import { Thinking, Trail } from './Trail';
import { easeSpeed } from './living-speed';
import { keepSiteIcon } from './site-icon';
import type { ImageEdit, ImageRequest, ImageSize } from './imagine';
// Le immagini compaiono solo dopo una richiesta: il componente resta fuori dal modulo d'ingresso.
const loadGeneratedImage = loadChunk(() => import('./GeneratedImage').then((module) => ({ default: module.GeneratedImage })));
const GeneratedImage = lazy(loadGeneratedImage);
// Cerca (popup come in Claude): modulo a parte con il motore di ricerca, caricato al primo uso.
// Nexo, il compagno dello spazio Codice: arriva solo quando si apre Codice.
const loadCompanion = loadChunk(() => import('./Companion'));
const CompanionLazy = lazy(() => loadCompanion().then((module) => ({ default: function CompanionHost(props: { busy: boolean; thinking: boolean; failed: boolean; waiting: boolean; voice: 'listening' | 'speaking' | null; level: { readonly current: number } }) {
  return <module.Companion mood={module.useCompanionMood(props.busy, props.thinking, props.failed, { waiting: props.waiting, voice: props.voice })} level={props.level} />;
} })));
const Shortcuts = lazy(loadChunk(() => import('./CommandPalette').then((module) => ({ default: module.Shortcuts }))));
const CommandPalette = lazy(loadChunk(() => import('./CommandPalette').then((module) => ({ default: module.CommandPalette }))));
// Palette e Cerca si precaricano a browser libero (import semplice: un errore qui non ricarica la pagina).
// Voce live: origine del portale e barre della voce, precaricate a browser libero (senza, il portale parte dal basso).
let liveMotion: typeof import('./live-motion') | null = null;
let slashCommands: typeof import('./slash-commands') | null = null;
const loadSlash = () => import('./slash-commands').then((module) => { slashCommands = module; });
if (typeof window !== 'undefined') (window.requestIdleCallback ?? ((run: () => void) => window.setTimeout(run, 1_500)))(() => { void import('./CommandPalette').catch(() => null); void import('./SearchDialog').catch(() => null); void import('./live-motion').then((module) => { liveMotion = module; }).catch(() => null); void import('./device-profile').then((module) => module.startDeviceProfile()).catch(() => null); void loadSlash().catch(() => null); });
// Ambiente dello spazio Codice (Locale sul desktop, Cloud ovunque): arriva solo in Codice.
// Riga di contesto sotto il messaggio (progetto, ambiente di Codice, modalità): arriva subito dopo il primo disegno.
const ComposerContext = lazy(loadChunk(() => import('./ComposerContext').then((module) => ({ default: module.ComposerContext }))));
const SearchDialog = lazy(loadChunk(() => import('./SearchDialog').then((module) => ({ default: module.SearchDialog }))));
// Telemetria HUD attorno al nucleo: decorativa, entra in dissolvenza; arriva subito dopo il primo disegno.
// Suggerimenti a comparsa: servono solo al primo passaggio del puntatore, non al primo disegno.
// Azioni sotto la risposta: servono solo a conversazione avviata, arrivano a parte.
const AnswerActions = lazy(loadChunk(() => import('./AnswerActions')));
const MadeFiles = lazy(() => import('./MadeFiles'));
// Rami: solo per le chat che si dividono.
const loadBranches = loadChunk(() => import('./BranchMap'));
const BranchSwitch = lazy(() => loadBranches().then((module) => ({ default: module.BranchSwitch })));
const BranchMap = lazy(() => loadBranches().then((module) => ({ default: module.BranchMap })));
// Traduzione dei documenti: foglio, lettura dei formati e lavoro arrivano solo quando serve.
const TranslateSheet = lazy(loadChunk(() => import('./TranslateSheet').then((module) => ({ default: module.TranslateSheet }))));
const Tooltips = lazy(loadChunk(() => import('./Tooltips').then((module) => ({ default: module.Tooltips }))));
import { keepExtras, shownImageId } from './store';
import { leave, still } from './leave';
import { useBackLayer } from './back-stack';
import { activeConversation, appendMessage, assignProject, branchConversation, createProject, deleteConversation, getState, groupConversations, isCodeConversation, isPinned, newConversation, openProject, projectContext, projectFor, renameConversation, setState, setWorkspace, togglePin, uid, updateConversation, useStore, type Conversation, type Message, type Workspace } from './store';
import type { Seam } from './branch-merge';
import { family, onePerFamily } from './branches';
import { OrbitRail } from './Sidebar';
// Fuori dal modulo d'ingresso ma precaricati appena il browser è libero: Markdown (risposte), progetti e sottotitoli vocali.
// Voce e microfono: modulo a parte, precaricato a browser libero; il primo uso lo attende se serve.
const loadVoiceModule = loadChunk(() => import('./voice'));
let voiceApi: typeof import('./voice') | null = null;
const loadVoice = async () => voiceApi ?? (voiceApi = await loadVoiceModule());
// Immagini (riconoscimento della richiesta e archivio locale): a parte, precaricate a browser libero.
const loadImagineModule = loadChunk(() => import('./imagine'));
let imagineApi: typeof import('./imagine') | null = null;
const loadImagine = async () => imagineApi ?? (imagineApi = await loadImagineModule());
const loadAttachmentFiles = loadChunk(() => import('./attachment-files'));
const loadMarkdown = loadChunk(() => import('./Markdown'));
const Markdown = lazy(() => loadMarkdown().then((module) => ({ default: module.Markdown })));
const loadSourceList = loadChunk(() => import('./SourceList'));
const SourceList = lazy(() => loadSourceList().then((module) => ({ default: module.SourceList })));
const loadProjects = loadChunk(() => import('./Projects'));
const ProjectsPage = lazy(() => loadProjects().then((module) => ({ default: module.ProjectsPage })));
const BoardPage = lazy(loadChunk(() => import('./Board').then((module) => ({ default: module.Board }))));
const ProjectSheet = lazy(() => loadProjects().then((module) => ({ default: module.ProjectSheet })));
const VoiceCaption = lazy(loadChunk(() => import('./VoiceCaption').then((module) => ({ default: module.VoiceCaption }))));
if (typeof window !== 'undefined') {
  const warm = () => { void loadMarkdown().catch(() => null); void loadSourceList().catch(() => null); void loadAttachmentFiles().catch(() => null); void loadProjects().catch(() => null); void loadVoice().catch(() => null); void loadSettings().catch(() => null); void loadImagine().catch(() => null); void loadAgentExtras().catch(() => null); };
  if ('requestIdleCallback' in window) window.requestIdleCallback(warm, { timeout: 2_500 }); else setTimeout(warm, 1_200);
}
// Fuori dal primo caricamento: il pannello documenti si apre su richiesta, la scheda di aggiornamento esiste solo sul desktop.
const Panel = lazy(loadChunk(() => import('./Panel').then((module) => ({ default: module.Panel }))));
const UpdateCard = lazy(loadChunk(() => import('./UpdateCard').then((module) => ({ default: module.UpdateCard }))));
import { closePanel, openPanel, siteVersions, syncSite, usePanel } from './panelStore';
import { STARTING_LIMIT_MS, STATUS_LABEL, nextAccess, type Access, type ServiceStatus } from './service-status';

// Impostazioni (con selettore e informazioni legali): caricate alla prima apertura, fuori dal bundle di avvio.
const loadSettings = loadChunk(() => import('./Settings'));
const Settings = lazy(() => loadSettings().then((module) => ({ default: module.Settings })));
// Conferme: il dialogo si carica alla prima richiesta (montato alla radice: overlay fisso sopra ogni foglio).
const ConfirmDialog = lazy(loadChunk(() => import('./ConfirmDialog').then((module) => ({ default: module.ConfirmDialog }))));
// Menu «…» delle conversazioni: piccolo chunk caricato al primo clic.
const RowMenu = lazy(loadChunk(() => import('./RowMenu')));
// Revisione delle azioni dell'agente (diff, comando): solo sul desktop, caricata alla prima richiesta.
const DiffReview = lazy(loadChunk(() => import('./DiffReview')));
function Confirmations() {
  const request = useSyncExternalStore(subscribeConfirm, currentConfirm, () => null);
  // Desktop: consensi e conferme del processo principale. «shown» avvisa che il dialogo è visibile
  // (altrimenti il PC ripiega sul dialogo di sistema); la scelta torna con lo stesso id monouso.
  useEffect(() => {
    if (!desktopBridge?.onConfirmRequest) return;
    return desktopBridge.onConfirmRequest((request: { id: string; title: string; message: string; detail: string; confirmLabel: string; cancelLabel: string; tone: 'default' | 'danger' | 'warning' }) => {
      void desktopBridge?.answerConfirm(request.id, 'shown');
      void confirmDialog({ title: say(request.title || request.message), message: request.title ? say(request.message) : undefined, detail: say(request.detail) || undefined,
        confirmLabel: say(request.confirmLabel) || undefined, cancelLabel: say(request.cancelLabel) || undefined, tone: request.tone })
        .then((approved) => desktopBridge?.answerConfirm(request.id, approved));
    }) as () => void;
  }, []);
  return <AnimatePresence>{request && <Suspense key={request.id} fallback={null}><ConfirmDialog request={request} /></Suspense>}</AnimatePresence>;
}

/** Rinomina e, dove la cronologia vive altrove (desktop), salva subito anche le conversazioni non attive. */
function rename(id: string, title: string) {
  renameConversation(id, title);
  const updated = getState().conversations.find((item) => item.id === id);
  if (updated?.messages.length) platform.saveConversation(updated);
}

/**
 * Spazio Codice: come una sessione di codice di Claude, separata dalla chat. Il modello lavora da ingegnere del
 * software: piano breve, codice completo e verificabile, rischi e test, nessuna API inventata.
 */
const CODE_PREFACE = 'Spazio Codice di NexusNXS. Lavora come un ingegnere del software senior. Per compiti ampi apri con un piano di 2-4 punti. '
  + 'Scrivi codice completo e funzionante in blocchi con il linguaggio indicato e il nome del file quando serve; spiega in poche righe le scelte, '
  + 'segnala rischi, casi limite e come verificarlo (test o comandi). Non inventare API o pacchetti: se non sei sicuro, dillo. Rispondi nella lingua di chi scrive.';

/** Contesto della conversazione per i trasporti (Codice e progetto): si costruisce al budget di ciascun canale. */
function projectRef(conversationId: string) {
  const project = projectFor(conversationId);
  const code = isCodeConversation(conversationId);
  if (!project && !code) return null;
  return {
    name: project?.name ?? 'Codice',
    context: (budget: number) => {
      const preface = code ? `${CODE_PREFACE}\n\n` : '';
      return (preface + (project ? projectContext(project, Math.max(0, budget - preface.length)) : '')).trim().slice(0, budget);
    }
  };
}

const timeLabel = (at: number) => new Date(at).toLocaleString(lang, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });


/** Esportazioni caricate a parte: il modulo d'ingresso resta leggero. */
const exportConversation = (conversation: { title: string; messages: Message[] }) => void import('./conversation-page').then((module) => module.exportConversationMarkdown(conversation));
const exportPdf = async (conversation: { title: string; messages: Message[] }, notify: (text: string) => void) => {
  try {
    const { exportConversationPdf } = await import('./conversation-page');
    const save = desktopBridge?.saveConversationPdf;
    const outcome = await exportConversationPdf(conversation, save && ((name) => save(name)));
    if (outcome === 'saved') notify('PDF salvato.');
    else if (outcome === 'unavailable') notify('Questo browser non crea PDF: usa «Esporta come pagina».');
  } catch { notify('PDF non creato. Riprova.'); }
};

/**
 * Cambi di contesto senza View Transitions: la cattura sospende i fotogrammi della pagina (il nucleo
 * si fermava 30–40 ms al primo cambio in Electron). Il nuovo contenuto entra con animazioni CSS sul
 * compositor (.thread, .title), quindi il nucleo non perde mai un fotogramma.
 */
function transition(update: () => void) { update(); }

/** Nuovo ramo dai primi `keep` messaggi, anche dove la cronologia vive sul server. */
function sprout(source: Conversation, keep: number): string | null {
  const id = branchConversation(source.id, keep);
  if (id) platform.branchConversation?.(source.id, id, source.messages.slice(0, keep).filter((message) => !message.error).length);
  return id;
}

/** Riparte da `keep`: se dopo c'è una risposta vera nasce un ramo e non si perde nulla, altrimenti si accorcia. */
function splitAt(source: Conversation, keep: number) {
  if (source.messages.slice(keep).some((message) => message.role === 'assistant' && message.content && !message.error)) sprout(source, keep);
  else updateConversation(source.id, (item) => ({ ...item, messages: item.messages.slice(0, keep) }));
}

function useMedia(query: string) {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const update = () => setMatches(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, [query]);
  return matches;
}

/** Ogni quanto si guarda se l'ingresso è ancora aperto. */
const ACCESS_LOOK_MS = 6_000;

function useServiceStatus() {
  const [status, setStatus] = useState<ServiceStatus>('unknown');
  useEffect(() => {
    let alive = true;
    let timer = 0;
    let startingSince = 0;
    let doubted = false;
    // Offline si riprova ogni 5 s per sbloccare l'invio appena il PC torna; online ogni 30 s.
    const check = async () => {
      window.clearTimeout(timer);
      let next = navigator.onLine === false ? 'offline' : await platform.status().catch(() => 'offline' as const);
      if (!alive) return;
      // Una lettura caduta da sola (Wi-Fi che cambia, server che riparte) non basta per dirlo irraggiungibile: si riguarda subito.
      if (next === 'offline' && !doubted) { doubted = true; timer = window.setTimeout(check, 1_200); return; }
      doubted = next === 'offline';
      // Un'accensione che non finisce mai non è un'accensione.
      startingSince = next === 'preparing' ? startingSince || Date.now() : 0;
      if (startingSince && Date.now() - startingSince > STARTING_LIMIT_MS) next = 'offline';
      setStatus(next);
      timer = window.setTimeout(check, next === 'ready' ? 30_000 : 5_000);
    };
    const visible = () => { if (document.visibilityState === 'visible') void check(); };
    void check();
    window.addEventListener('online', check);
    window.addEventListener('offline', check);
    document.addEventListener('visibilitychange', visible);
    return () => { alive = false; window.clearTimeout(timer); window.removeEventListener('online', check); window.removeEventListener('offline', check); document.removeEventListener('visibilitychange', visible); };
  }, []);
  return status;
}

/** Lo stato d'ingresso della pagina, uno solo per volta. */
function useAccess(status: ServiceStatus, allowed: boolean | null, busy: boolean, pairing: boolean): Access {
  const last = useRef<Access>('unknown');
  last.current = pairing ? 'open' : nextAccess(last.current, status, allowed, busy);
  return last.current;
}

/** Per mezzo secondo dopo un passaggio vero: ciò che c'è sfuma, o compare, invece di scattare. */
function useTurn(access: Access): Access | undefined {
  const [turn, setTurn] = useState<Access>();
  const before = useRef(access);
  useLayoutEffect(() => {
    if (before.current === access) return undefined;
    const first = before.current === 'unknown' && access === 'shut';
    before.current = access;
    if (first) return undefined;
    setTurn(access);
    const timer = window.setTimeout(() => setTurn(undefined), 620);
    return () => window.clearTimeout(timer);
  }, [access]);
  return turn;
}

export function App() {
  const conversations = useStore((state) => state.conversations);
  const activeId = useStore((state) => state.activeId);
  const mode = useStore((state) => state.mode);
  const generating = useStore((state) => state.generating);
  const phase = useStore((state) => state.phase);
  const preferences = useStore((state) => state.preferences);
  const conversation = useMemo(() => conversations.find((item) => item.id === activeId) ?? null, [conversations, activeId]);
  // Siti costruiti in chat: il pannello si apre da solo mentre nasce una pagina e segue ogni nuova versione,
  // anche quando la modifica è chiesta a voce ("rendi il titolo più grande").
  useEffect(() => {
    if (conversation) syncSite(conversation.id, siteVersions(conversation.messages), generating);
    else syncSite('', [], false);
  }, [conversation, generating]);
  const status = useServiceStatus();
  /** L'AI è spenta o il server non si raggiunge: nessun invio, il testo resta nel campo. */
  const offline = status === 'paused' || status === 'offline';
  const offlineRef = useRef(offline);
  offlineRef.current = offline;
  const [draft, setDraft] = useState('');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  // Barra laterale nascondibile su schermi larghi: la scelta resta per le visite successive.
  const [sidebarHidden, setSidebarHidden] = useState(() => { try { return localStorage.getItem('nxs.sidebar') === 'hidden'; } catch { return false; } });
  const compact = useMedia('(max-width: 839px)');
  // Fuori vista = fuori dal Tab e dagli screen reader: sul telefono quando è chiusa, su desktop quando è nascosta.
  const sidebarAway = compact ? !sidebarOpen : sidebarHidden && !sidebarOpen;
  const toggleSidebar = useCallback(() => setSidebarHidden((hidden) => {
    try { localStorage.setItem('nxs.sidebar', hidden ? 'shown' : 'hidden'); } catch { /* archiviazione non disponibile */ }
    return !hidden;
  }), []);
  // Dalla colonna di icone: apre la barra e porta il focus (o la vista) sull'elemento scelto.
  const [showJump, setShowJump] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  // Impostazioni aperte su una sezione (sul desktop includono modelli, memoria, telefono e sistema).
  const [settingsOpen, setSettingsOpen] = useState<false | SettingsSection>(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [focusMode, setFocusMode] = useFocusMode();
  // Animazioni scelte nelle impostazioni: «auto» segue il sistema, le altre lo sovrascrivono anche per framer-motion.
  const [motionPreference, setMotionPreference] = useState(() => getAppearance().motion);
  useEffect(() => onAppearance((value) => setMotionPreference(value.motion)), []);
  const fixed = useStore((state) => Boolean(state.activeId && isPinned(state.activeId, state)));
  const projects = useStore((state) => state.projects);
  const projectView = useStore((state) => state.projectView);
  const currentProject = useStore((state) => projectFor(state.activeId, state));
  const viewedProject = projects.find((item) => item.id === projectView) ?? null;
  const [projectSheet, setProjectSheet] = useState<string | null>(null);
  const closeProjectSheet = useCallback(() => setProjectSheet(null), []);
  const workspace = useStore((state) => state.workspace);
  // Progetti fuori dal browser (disco del desktop o tuo server): il modulo arriva dopo l'avvio, solo dove serve.
  useEffect(() => {
    const target = platform.projects;
    if (!target) return;
    let stop: (() => void) | null = null;
    let cancelled = false;
    let stopFolders: (() => void) | null = null;
    void import('./project-sync').then(({ startProjectSync }) => { if (!cancelled) stop = startProjectSync(target, notify); });
    if (desktopBridge) void import('./project-folders').then(({ startProjectFolders }) => { if (!cancelled) stopFolders = startProjectFolders(); });
    return () => { cancelled = true; stop?.(); stopFolders?.(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // Pagina Progetti (al posto della conversazione) e ricerca nella cronologia, aperta da «Cerca» nel pannello in fondo.
  /** Pagina aperta al posto della conversazione; chiudere i progetti chiude qualsiasi pagina. */
  const [page, setPage] = useState<'projects' | 'board' | null>(null);
  const projectsOpen = page === 'projects';
  const boardOpen = page === 'board';
  const setProjectsOpen = useCallback((open: boolean) => setPage(open ? 'projects' : null), []);
  const [searchOpen, setSearchOpen] = useState(false);
  // Cambio Chat/Codice in due tempi, come in Claude: il contenuto attuale si dissolve (150 ms, sfocato verso il lato
  // che lascia), poi arriva il nuovo spazio dal lato scelto. Il selettore risponde subito; con animazioni ridotte è istantaneo.
  const [swap, setSwap] = useState<{ to: Workspace; phase: 'out' | 'in' } | null>(null);
  const swapTimer = useRef(0);
  const chooseWorkspace = useCallback((next: Workspace) => {
    window.clearTimeout(swapTimer.current);
    if (next === getState().workspace) { setSwap(null); return; }
    const apply = () => transition(() => { setProjectsOpen(false); setWorkspace(next); setCategory(null); setRoll((value) => value + 1); });
    const motion = document.documentElement.dataset.motion;
    if (motion === 'reduced' || (motion !== 'full' && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) { setSwap(null); apply(); return; }
    setSwap({ to: next, phase: 'out' });
    swapTimer.current = window.setTimeout(() => {
      apply();
      setSwap({ to: next, phase: 'in' });
      swapTimer.current = window.setTimeout(() => setSwap(null), 620);
    }, 170);
  }, []);
  useEffect(() => () => window.clearTimeout(swapTimer.current), []);
  const shownWorkspace = swap?.to ?? workspace;
  /** Voce di Orbita: dai Progetti si torna allo spazio scelto, altrimenti si cambia spazio con il passaggio animato. */
  const openWorkspace = useCallback((next: Workspace) => {
    if (next === getState().workspace) transition(() => setProjectsOpen(false)); else chooseWorkspace(next);
  }, [chooseWorkspace]);
  const panelDoc = usePanel();
  // Home: saluto, casella e temi. Gli esempi arrivano toccando un tema, ogni volta diversi.
  const [category, setCategory] = useState<string | null>(null);
  const [roll, setRoll] = useState(0);
  const suggestions = useMemo(() => {
    const picked = CATEGORIES.find((item) => item.id === category);
    return picked ? sample(picked.prompts, 4).map((text) => ({ text, icon: picked.icon })) : [];
  }, [category]);
  const newcomer = useStore((state) => !state.conversations.some((item) => item.messages.length));
  const hello = useMemo(() => greeting(), [roll]); // eslint-disable-line react-hooks/exhaustive-deps
  const [slashIndex, setSlashIndex] = useState(0);
  const slash = slashCommands?.matchSlash(draft) ?? null;
  // Primo «/» prima del precaricamento: il menu arriva appena il modulo è pronto.
  const [, slashLoaded] = useState(0);
  useEffect(() => { if (draft.startsWith('/') && !slashCommands) void loadSlash().then(() => slashLoaded((value) => value + 1)).catch(() => null); }, [draft]);
  const [toast, setToast] = useState('');
  const controller = useRef<AbortController | null>(null);
  const pendingId = useRef('');
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const coreLayerRef = useRef<HTMLDivElement>(null);
  const coreSlotRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);
  const touchY = useRef(0);
  // Ultimo gesto verso l'alto e ultima posizione: servono a non riagganciare il fondo mentre l'utente sale.
  const upGestureAt = useRef(0);
  const goingUp = useRef(false);
  const lastScrollTop = useRef(0);
  const releaseBottom = useCallback(() => { stickToBottom.current = false; goingUp.current = true; upGestureAt.current = Date.now(); }, []);
  const [caps, setCaps] = useState<Capabilities>({ voiceInput: false, voiceOutput: false, attachments: true });
  const [pending, setPending] = useState<Pending[]>([]);
  const [recording, setRecording] = useState<Recording | null>(null);
  const [transcribing, setTranscribing] = useState(false);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const micLevel = useRef(0);
  const player = useRef<{ stop: () => void; abort: AbortController; level: () => number } | null>(null);
  // Voce letta dal nucleo: il microfono solo mentre ascolta (l'ultimo livello non resta acceso), la sintesi mentre parla.
  const listeningRef = useRef(false);
  const captionRef = useRef<CaptionSource | null>(null);
  const voiceLevel = useMemo(() => ({ get current() { return Math.max(listeningRef.current ? micLevel.current : 0, player.current?.level() ?? 0); } }), []);

  useEffect(() => { void platform.capabilities().then(setCaps); }, []);

  // Desktop: la cronologia su disco è la fonte di verità (alimenta anche la memoria automatica).
  // Modalità associata: le conversazioni sono quelle del PC, dopo l'associazione con il codice.
  const [paired, setPaired] = useState(() => platform.kind !== 'paired' || Boolean(pairedToken()));
  useEffect(() => {
    if (!paired) return;
    void platform.loadConversations().then((loaded) => {
      if (loaded) setState((state) => ({ ...state, conversations: loaded.map((item) => keepExtras(item, state.conversations.find((known) => known.id === item.id))).sort((a, b) => b.updatedAt - a.updatedAt), activeId: loaded.some((item) => item.id === state.activeId) ? state.activeId : null }));
    }).catch(() => notify(platform.kind === 'paired' ? 'Conversazioni non raggiungibili: il server non risponde.' : 'Cronologia locale non disponibile.'));
  }, [paired]); // eslint-disable-line react-hooks/exhaustive-deps
  // Il proprietario può chiudere l'ingresso agli altri. Null finché il server non ha risposto.
  const [allowed, setAllowed] = useState<boolean | null>(() => (platform.admitted ? null : true));
  useEffect(() => {
    if (!platform.admitted) return undefined;
    let alive = true, timer = 0, shut = false;
    const turn = (next: boolean) => {
      if (!alive) return;
      setAllowed(!next);
      if (shut && !next) void platform.capabilities().then(setCaps);
      shut = next;
    };
    // Chiude e riapre da sé, con la pagina aperta davanti; fuori vista non chiede nulla e guarda appena si torna.
    const look = async () => {
      window.clearTimeout(timer);
      if (document.hidden) return;
      const answer = await platform.admitted!().catch(() => null);
      if (!alive) return;
      // Senza risposta decide lo stato del servizio; ciò che si sapeva resta.
      if (answer !== null) turn(!answer); else setAllowed((known) => known ?? true);
      window.clearTimeout(timer);
      timer = window.setTimeout(look, ACCESS_LOOK_MS);
    };
    const refused = () => turn(true);
    void look();
    window.addEventListener(ACCESS_CLOSED, refused);
    window.addEventListener('focus', look);
    document.addEventListener('visibilitychange', look);
    return () => { alive = false; window.clearTimeout(timer); window.removeEventListener(ACCESS_CLOSED, refused); window.removeEventListener('focus', look); document.removeEventListener('visibilitychange', look); };
  }, []);
  useEffect(() => {
    const expired = () => setPaired(false);
    window.addEventListener('nxs-paired-expired', expired);
    return () => window.removeEventListener('nxs-paired-expired', expired);
  }, []);
  useEffect(() => { if (conversation && !generating && conversation.messages.length) platform.saveConversation(conversation); }, [conversation, generating]);

  listeningRef.current = Boolean(recording);
  const coreState: CoreState = recording ? 'listening'
    : transcribing ? 'thinking'
      : generating ? (phase && !conversation?.messages.at(-1)?.content ? 'thinking' : 'responding')
        : speakingId ? 'speaking' : 'idle';

  // Accensione: quando il pensiero diventa risposta (prima parola vera) il nucleo emette una sola onda.
  const [ignition, setIgnition] = useState(0);
  const previousCoreState = useRef<CoreState>(coreState);
  useEffect(() => {
    if (previousCoreState.current === 'thinking' && coreState === 'responding') setIgnition((value) => value + 1);
    previousCoreState.current = coreState;
  }, [coreState]);

  const notify = useCallback((message: string) => { setToast(say(message)); window.setTimeout(() => setToast(''), 4_000); }, []);

  const stopSpeaking = useCallback(() => {
    player.current?.abort.abort();
    player.current?.stop();
    player.current = null;
    captionRef.current = null;
    setSpeakingId(null);
  }, []);

  /** Legge una risposta con la voce NexusNXS, riproducendo i segmenti man mano che arrivano. */
  const speak = useCallback(async (id: string, markdown: string) => {
    stopSpeaking();
    const voice = voiceApi ?? await loadVoice();
    const text = voice.speakableText(markdown);
    if (!text) return;
    const abort = new AbortController();
    const audio = voice.createPlayer();
    player.current = { stop: audio.stop, abort, level: audio.level };
    const caption: CaptionSource = { sentences: splitSentences(text), audioSeconds: null, elapsed: audio.elapsed, level: audio.level };
    captionRef.current = caption;
    setSpeakingId(id);
    try {
      await platform.synthesize(text, { signal: abort.signal, onSegment: (wav) => audio.enqueue(wav) });
      caption.audioSeconds = audio.scheduled();
      await audio.finish();
    } catch (error) {
      if (!abort.signal.aborted) notify(String((error as Error)?.message || 'Voce non disponibile.'));
    } finally {
      if (player.current?.abort === abort) { player.current = null; setSpeakingId(null); }
      if (captionRef.current === caption) captionRef.current = null;
    }
  }, [notify, stopSpeaking]);

  const addFiles = useCallback(async (files: File[]) => {
    if (!files.length) return;
    const { prepareFiles } = await loadAttachmentFiles();
    const { accepted, errors } = await prepareFiles(files, pending, limitsFor(platform.kind));
    if (accepted.length) setPending((current) => [...current, ...accepted]);
    if (errors.length) notify(errors[0]);
  }, [notify, pending]);

  const removePending = (id: string) => setPending((current) => {
    const removed = current.find((item) => item.id === id);
    if (removed?.preview) URL.revokeObjectURL(removed.preview);
    return current.filter((item) => item.id !== id);
  });

  /** Crea un'immagine sul server e la mostra nel thread; il file resta solo su questo dispositivo. */
  const createImage = useCallback(async (text: string, request: ImageRequest, edit?: { kind: ImageEdit['kind']; source: string; base: string }, into?: { conversationId: string; messageId: string }) => {
    if (getState().generating || !platform.generateImage) return;
    void loadGeneratedImage().catch(() => {});
    stopSpeaking();
    const conversationId = into?.conversationId ?? activeConversation()?.id ?? newConversation();
    if (!into) appendMessage(conversationId, { id: uid(), role: 'user', content: text, createdAt: Date.now() });
    const startedAt = Date.now();
    const assistant: Message = { id: into?.messageId ?? uid(), role: 'assistant', createdAt: startedAt,
      // Il testo entra nella cronologia del modello: così può parlare dell'immagine nei turni successivi.
      content: edit?.kind === 'upscale' ? `Ho ingrandito l'immagine in 4K: ${edit.base}`
        : edit ? `Ho modificato l'immagine (${request.prompt}): ${edit.base}` : `Ho creato un'immagine: ${request.prompt}`,
      image: { id: uid(), prompt: request.prompt, size: request.size, status: 'generating', startedAt, ...(edit ? { kind: edit.kind, source: edit.source, base: edit.base } : {}) } };
    // Chiesta dal modello: prende il posto della sua risposta, con la traccia di come ci è arrivato.
    if (into) updateConversation(conversationId, (item) => ({ ...item, messages: item.messages.map((message) => message.id === assistant.id ? { ...message, content: assistant.content, image: assistant.image } : message) }));
    else { appendMessage(conversationId, assistant); setDraft(''); }
    stickToBottom.current = true;
    const abort = new AbortController();
    controller.current = abort;
    pendingId.current = '';
    setState((state) => ({ ...state, generating: true, phase: edit?.kind === 'upscale' ? 'Ingrandisco l’immagine…' : edit ? 'Modifico l’immagine…' : 'Creo l’immagine…' }), { durable: false });
    const patch = (update: (message: Message) => Message) => updateConversation(conversationId, (item) => ({
      ...item, messages: item.messages.map((message) => message.id === assistant.id ? update(message) : message)
    }));
    try {
      let operation: ImageOperation | undefined;
      if (edit) {
        const image = await (await loadImagine()).imageBlob(edit.source);
        if (!image) throw new Error('L’immagine di partenza non è più disponibile su questo dispositivo.');
        operation = { mode: edit.kind, image, base: edit.base };
      }
      const result = await platform.generateImage(request.prompt, request.size, abort.signal, operation);
      await (await loadImagine()).saveImage(assistant.image!.id, result.blob);
      const seconds = (Date.now() - startedAt) / 1000;
      patch((message) => ({ ...message, image: { ...message.image!, status: 'done', seconds, ...(result.prompt !== request.prompt ? { refined: result.prompt } : {}) } }));
    } catch (error) {
      const aborted = abort.signal.aborted;
      const reason = aborted ? 'Immagine annullata.' : say(String((error as Error)?.message || 'Generazione immagine non riuscita.'));
      patch((message) => ({ ...message, content: reason, image: { ...message.image!, status: 'error' } }));
      if (!aborted) notify(reason);
    } finally {
      if (controller.current === abort) controller.current = null;
      setState((state) => ({ ...state, generating: false, phase: '' }));
    }
  }, [notify, stopSpeaking]);

  /** Intensità Leggera · Media · Forte di una modifica (modulo caricato al primo tocco). */
  const intensify = useCallback((messageId: string, strength: number) => import('./intensify')
    .then((module) => module.intensify(messageId, strength, controller, notify))
    .catch(() => notify('Modifica non riuscita.')), [notify]);

  const send = useCallback(async (raw: string, { voice = false, autoSpeak = true, forceDeep = false, attach, seam }: { voice?: boolean; autoSpeak?: boolean; forceDeep?: boolean; attach?: Pending[]; seam?: Seam } = {}): Promise<{ id: string; text: string } | null> => {
    const attachments = attach ?? (seam ? [] : pending);
    const text = raw.trim() || (attachments.length ? 'Analizza gli allegati.' : '');
    if (!text || getState().generating) return null;
    // Invio: un'onda piena parte dal cuore del nucleo.
    pulseCore(1);
    // Offline nessun invio: il testo resta nel composer e si invia quando il PC torna raggiungibile.
    if (offlineRef.current) { notify('Non disponibile: il messaggio resta qui, pronto per dopo.'); return null; }
    // Modifica dell'immagine appena creata ("rendila notturna", "ingrandiscila in 4K", /modifica, /4k).
    const lastMessage = activeConversation()?.messages.at(-1);
    const lastImage = lastMessage?.role === 'assistant' && lastMessage.image?.status === 'done' ? lastMessage.image : null;
    const imagine = await loadImagine().catch(() => null);
    const edit = attachments.length || seam || !lastImage || !imagine ? null : imagine.parseImageEdit(text);
    const imageRequest = attachments.length || seam || !imagine ? null : imagine.parseImageRequest(text);
    // Pagina appena aperta, o immagini riaccese dopo: si chiede adesso, altrimenti la richiesta finirebbe alla chat.
    const able = (edit && !caps.imageEdit) || (imageRequest && !caps.images) ? await platform.capabilities() : caps;
    if (able !== caps) setCaps(able);
    if (edit && lastImage && platform.generateImage && able.imageEdit) {
      const base = lastImage.refined || lastImage.base || lastImage.prompt;
      // Una modifica ridisegna a grandezza normale: da un 4K riparte dal suo originale, uguale e molto più leggero da inviare.
      const source = lastImage.kind === 'upscale' && lastImage.source ? lastImage.source : shownImageId(lastImage);
      void createImage(text, { prompt: edit.kind === 'upscale' ? base : edit.instruction, size: lastImage.size as ImageSize }, { kind: edit.kind, source, base });
      return null;
    }
    if (/^\/(?:modifica|edit|[24]k|upscale|ingrandisci)\b/i.test(text)) {
      notify(lastImage ? 'La modifica delle immagini non è disponibile in questo momento.' : 'Crea prima un’immagine: poi puoi modificarla a parole o ingrandirla in 4K.');
      return null;
    }
    // Richiesta di immagine ("genera un'immagine di…", "disegnami…", /immagine): la crea il generatore del server.
    if (imageRequest && platform.generateImage && able.images) { void createImage(text, imageRequest); return null; }
    if (imageRequest && text.startsWith('/')) { notify('La creazione di immagini non è disponibile in questo momento.'); return null; }
    stopSpeaking();
    const conversationId = activeConversation()?.id ?? newConversation();
    const history = (activeConversation()?.messages ?? []).filter((message) => !message.error).map(({ role, content }) => ({ role, content }));
    // Unione di due rami: la domanda è già nella chat e nella richiesta.
    if (seam) { if (history.at(-1)?.role === 'user') history.pop(); }
    else appendMessage(conversationId, { id: uid(), role: 'user', content: text, createdAt: Date.now(), voice,
      ...(attachments.length ? { attachments: attachments.map(({ name, mime, size }) => ({ name, mime, size })) } : {}) });
    const requestId = uid();
    const assistant: Message = { id: uid(), role: 'assistant', content: '', createdAt: Date.now(), requestId, ...(seam?.sources.length ? { sources: seam.sources } : {}) };
    appendMessage(conversationId, assistant);
    if (!seam) setDraft('');
    for (const item of attachments) if (item.preview?.startsWith('blob:')) URL.revokeObjectURL(item.preview);
    if (!attach && !seam) setPending([]);
    let finalText = '';
    stickToBottom.current = true;
    const abort = new AbortController();
    controller.current = abort;
    pendingId.current = requestId;
    setState((state) => ({ ...state, generating: true, phase: '' }), { durable: false });
    const patch = (update: (message: Message) => Message, durable = false) => updateConversation(conversationId, (item) => ({
      ...item, messages: item.messages.map((message) => message.id === assistant.id ? update(message) : message)
    }), { durable });
    let buffered = '', thought = '';
    let drawing = '';
    const pace = createPace((content) => patch((message) => ({ ...message, content })), still);
    // Il pensiero scorre con lo stesso passo della risposta.
    const muse = createPace((text) => patch((message) => ({ ...message, trail: growTrail(message.trail, { type: 'thought', text }) })), still);
    const thinkTo = (text: string) => { muse.stop(); if (text) patch((message) => ({ ...message, trail: settleTrail(growTrail(message.trail, { type: 'thought', text })) })); thought = ''; };
    try {
      await platform.send({
        text, history, mode: forceDeep ? 'deep' : getState().mode, effort: getState().effort, clientMessageId: pendingId.current, preferences: getState().preferences, signal: abort.signal, attachments, conversationId, project: projectRef(conversationId), canDraw: Boolean(able.images && platform.generateImage && !seam), canSave: !seam,
        onEvent: (event) => {
          if (event.type === 'token' || event.type === 'replace') {
            if (thought) thinkTo(thought);
            buffered = event.type === 'token' ? buffered + event.token : event.text;
            pace.show(withoutOrders(buffered));
            if (getState().phase) setState((state) => ({ ...state, phase: '' }), { durable: false });
          } else if (event.type === 'phase') {
            setState((state) => ({ ...state, phase: say(event.label) }), { durable: false });
            // Restano nella traccia solo i passaggi veri (strumenti, verifiche): attese e code si leggono e passano.
            if (event.step) { if (thought) thinkTo(thought); patch((message) => ({ ...message, trail: growTrail(message.trail, { type: 'step', label: say(event.label) }) })); }
          } else if (event.type === 'site-icon') keepSiteIcon(event.host, event.icon);
          else if (event.type === 'research') {
            setState((state) => (state.phase ? { ...state, phase: '' } : state), { durable: false });
            if (thought) thinkTo(thought);
            patch((message) => ({ ...message, trail: growTrail(message.trail, event) }));
          } else if (event.type === 'thought') {
            setState((state) => (state.phase ? { ...state, phase: '' } : state), { durable: false });
            thought += event.text; muse.show(thought);
          } else if (event.type === 'sources') { if (!seam) patch((message) => ({ ...message, sources: event.sources })); }
          else if (event.type === 'memory') patch((message) => ({ ...message, memory: event.memory }), true);
          else if (event.type === 'plan') patch((message) => ({ ...message, plan: event.plan }), true);
          else if (event.type === 'approval') patch((message) => ({ ...message, approvals: [...(message.approvals ?? []).filter((item) => item.ticketId !== event.approval.ticketId), event.approval].slice(-12) }));
          // Decisa: resta il resoconto (file, righe, esito), non il diff intero, così la cronologia salvata resta leggera.
          else if (event.type === 'approval-settled') patch((message) => ({ ...message, approvals: message.approvals?.map((item) => item.ticketId === event.ticketId
            ? { ...item, status: event.approved ? 'approved' as const : 'denied' as const, files: item.files.map((file) => ({ ...file, hunks: [] })),
              ...(event.applied !== undefined && event.total !== undefined ? { applied: event.applied, total: event.total } : {}), ...(event.by ? { decidedBy: event.by } : {}) } : item) }), true);
          else if (event.type === 'approval-check') patch((message) => ({ ...message, approvals: message.approvals?.map((item) => item.ticketId === event.ticketId ? { ...item, check: event.check } : item) }), true);
          else if (event.type === 'complete') {
            if (thought) thinkTo(thought);
            pace.stop();
            const whole = event.message || buffered || seam?.text || '';
            drawing = seam ? '' : drawingIn(whole);
            const named = filesIn(whole), files = named.length || seam || drawing ? named : missingFile(text, whole);
            finalText = drawing || files.length ? withoutOrders(whole) : whole;
            patch((message) => ({ ...message, trail: settleTrail(message.trail), content: finalText, ...(files.length ? { files } : {}), ...(event.sources.length && !seam ? { sources: event.sources } : {}) }), true);
          }
          else if (event.type === 'error') { pace.stop(); patch((message) => seam ? { ...message, content: seam.text } : ({ ...message, content: buffered || say(event.error), error: !buffered, interrupted: Boolean(buffered) }), true); }
        }
      });
    } catch (error) {
      pace.stop(); muse.stop();
      const aborted = abort.signal.aborted;
      // Senza fusione le parti scelte restano comunque una risposta, una dopo l'altra.
      patch((message) => seam ? { ...message, content: seam.text } : ({ ...message, content: buffered || (aborted ? 'Risposta interrotta.' : say(String((error as Error)?.message || 'Richiesta non riuscita.'))), error: !buffered && !aborted, interrupted: aborted || Boolean(buffered) }), true);
      if (!aborted && !seam) notify(String((error as Error)?.message || 'Richiesta non riuscita.'));
    } finally {
      controller.current = null;
      answeredAt.current = performance.now();
      setState((state) => ({ ...state, generating: false, phase: '' }));
    }
    if (drawing && platform.generateImage) { void createImage(text, { prompt: drawing, size: imagine?.sizeFor(`${text} ${drawing}`) ?? '1024x1024' }, undefined, { conversationId, messageId: assistant.id }); return null; }
    // Conversazione vocale: se hai parlato, l'entità risponde a voce.
    if (voice && autoSpeak && finalText && caps.voiceOutput) void speak(assistant.id, finalText);
    return finalText ? { id: assistant.id, text: finalText } : null;
  }, [caps.imageEdit, caps.images, caps.voiceOutput, createImage, notify, pending, speak, stopSpeaking]);

  /** Rifà la risposta dalla stessa domanda; quella di prima resta a una freccia di distanza. */
  const retryAnswer = useCallback((messageId: string, deep = false) => {
    const current = activeConversation();
    const index = current?.messages.findIndex((item) => item.id === messageId) ?? -1;
    const question = current?.messages[index - 1];
    if (!current || question?.role !== 'user') return;
    splitAt(current, index - 1);
    void send(question.content, { forceDeep: deep });
  }, [send]);

  /** Le parti scelte da due rami diventano una risposta sola, in un ramo nuovo: gli altri due restano. */
  const mergeBranches = useCallback((seam: Seam) => {
    const source = getState().conversations.find((item) => item.id === seam.id);
    const fork = source && sprout(source, seam.keep);
    if (!fork) return;
    if (offlineRef.current || seam.prompt.length > (platform.kind === 'desktop' ? 48_000 : 12_000)) appendMessage(fork, { id: uid(), role: 'assistant', content: seam.text, createdAt: Date.now(), ...(seam.sources.length ? { sources: seam.sources } : {}) });
    else void send(seam.prompt, { seam });
  }, [send]);

  // Riferimenti sempre aggiornati: il ciclo live dura molti turni e non deve usare chiusure vecchie.
  const sendRef = useRef(send); sendRef.current = send;
  const speakRef = useRef(speak); speakRef.current = speak;
  const [live, setLive] = useState(false);
  const liveRef = useRef(false);
  const liveRecording = useRef<Recording | null>(null);
  const stopBargeIn = useRef<(() => void) | null>(null);

  // Coreografia della voce live: un portale di luce si apre dal pulsante (o si richiude sulla pillola), il nucleo
  // arriva al centro con un'onda d'urto. `livePhase` vive solo per la durata dell'animazione.
  const [livePhase, setLivePhase] = useState<'enter' | 'exit' | null>(null);
  const livePhaseTimer = useRef(0);
  const markLivePhase = useCallback((phase: 'enter' | 'exit', origin: string) => {
    liveMotion?.placeLiveOrigin(origin);
    window.clearTimeout(livePhaseTimer.current);
    setLivePhase(phase);
    livePhaseTimer.current = window.setTimeout(() => setLivePhase(null), phase === 'enter' ? 1_250 : 760);
  }, []);
  useEffect(() => () => window.clearTimeout(livePhaseTimer.current), []);
  // Livello della voce (--lv, 0–1) su pillola live o casella: un aggiornamento per fotogramma, solo mentre si ascolta o si parla.
  const livePanelRef = useRef<HTMLElement>(null);
  const listeningNow = Boolean(recording);
  useEffect(() => {
    if (!live && !listeningNow) return undefined;
    let stop: (() => void) | null = null; let gone = false;
    void import('./live-motion').then((module) => { liveMotion = module; if (!gone) stop = module.trackVoiceLevel(() => livePanelRef.current ?? composerRef.current?.querySelector<HTMLElement>('.mic') ?? null, voiceLevel); }).catch(() => null);
    return () => { gone = true; stop?.(); };
  }, [live, listeningNow, voiceLevel]);

  const endLive = useCallback(() => {
    if (liveRef.current) markLivePhase('exit', '.live-panel');
    liveRef.current = false;
    setLive(false);
    liveRecording.current?.cancel();
    stopBargeIn.current?.();
    stopBargeIn.current = null;
    stopSpeaking();
  }, [markLivePhase, stopSpeaking]);

  /**
   * Voce live: ascolta → trascrive → risponde → parla → torna ad ascoltare, finché
   * non la chiudi. Parlare sopra l'entità la interrompe e riapre subito l'ascolto.
   */
  const startLive = useCallback(async () => {
    if (liveRef.current || !caps.voiceInput) return;
    stopSpeaking();
    controller.current?.abort();
    markLivePhase('enter', '.live-toggle');
    pulseCore(1);
    liveRef.current = true;
    setLive(true);
    let failures = 0;
    while (liveRef.current) {
      let wav: Blob;
      try {
        const session = await (await loadVoice()).startRecording((level) => { micLevel.current = level; });
        liveRecording.current = session;
        setRecording(session);
        wav = await session.done.finally(() => { setRecording(null); liveRecording.current = null; });
      } catch (error) {
        const name = (error as DOMException)?.name;
        if (!liveRef.current || name === 'AbortError') break;
        if (name === 'NoSpeech') continue;
        notify(name === 'NotAllowedError' ? 'Consenti l’accesso al microfono per parlare con NexusNXS.' : String((error as Error)?.message || 'Microfono non disponibile.'));
        break;
      }
      let text = '';
      setTranscribing(true);
      try { text = await platform.transcribe(wav); failures = 0; }
      catch (error) {
        if (++failures >= 3) { notify(String((error as Error)?.message || 'Trascrizione non disponibile.')); break; }
        continue;
      } finally { setTranscribing(false); }
      if (!liveRef.current) break;
      if ((await loadVoice()).isNoiseTranscript(text)) continue;
      const reply = await sendRef.current(text, { voice: true, autoSpeak: false });
      if (!liveRef.current || !reply || !caps.voiceOutput) continue;
      stopBargeIn.current = await (await loadVoice()).listenForBargeIn(() => { stopBargeIn.current = null; stopSpeaking(); }).catch(() => null);
      await speakRef.current(reply.id, reply.text);
      stopBargeIn.current?.();
      stopBargeIn.current = null;
    }
    if (liveRef.current) endLive();
  }, [caps.voiceInput, caps.voiceOutput, endLive, markLivePhase, notify, stopSpeaking]);

  useEffect(() => () => { liveRef.current = false; liveRecording.current?.cancel(); stopBargeIn.current?.(); }, []);

  // Privata o spenta: la pagina si raccoglie nel nucleo. Un dispositivo ancora da collegare vede il suo invito.
  const access = useAccess(status, paired ? allowed : true, generating || live, !paired);
  const turning = useTurn(access);
  useEffect(() => {
    if (access !== 'shut') return;
    if (liveRef.current) endLive();
    recording?.cancel();
    stopSpeaking();
  }, [access, endLive, recording, stopSpeaking]);

  // Desktop: «Nexus» apre la voce live; la Presence segue lo stato dell'entità; avvisi del PC come toast.
  useDesktopPresence({ state: coreState, live, onWake: () => { void startLive(); }, notify });
  const update = useDesktopUpdate();
  // Revisione settimanale della memoria: un invito discreto se ci sono ricordi dedotti da confermare
  // e la memoria non è stata aperta negli ultimi 7 giorni («Più tardi» rimanda di un giorno).
  const [memoryReview, setMemoryReview] = useState(0);
  useEffect(() => {
    if (!desktopBridge?.memoryDigest) return;
    let last = 0;
    try { last = Number(localStorage.getItem('nxs.memory.reviewedAt')) || 0; } catch { return; }
    if (Date.now() - last < 7 * 86_400_000) return;
    const timer = window.setTimeout(() => {
      Promise.resolve(desktopBridge!.memoryDigest()).then((digest: { toConfirm?: unknown[] }) => setMemoryReview(Array.isArray(digest?.toConfirm) ? digest.toConfirm.length : 0)).catch(() => {});
    }, 20_000);
    return () => window.clearTimeout(timer);
  }, []);
  // Barra rapida Ctrl+Maiusc+Spazio: la domanda arriva qui e parte in una conversazione nuova
  // (se una risposta è in corso, resta nel composer per non interromperla).
  const quickSend = useRef(send); quickSend.current = send;
  useEffect(() => {
    if (!desktopBridge?.onQuickPrompt) return;
    return desktopBridge.onQuickPrompt(({ text, attachment }: { text: string; attachment?: { id: string; name: string; mime: string; size: number } }) => {
      // Cattura dello schermo già registrata dal processo principale: qui viaggia solo il suo id.
      const screen: Pending[] = attachment && typeof attachment.id === 'string'
        ? [{ id: attachment.id.slice(0, 128), name: String(attachment.name || 'Schermo.jpg').slice(0, 120), mime: 'image/jpeg', size: Math.max(0, Number(attachment.size) || 0), data: '' }]
        : [];
      if (getState().generating || offlineRef.current) {
        setDraft(text);
        if (screen.length) setPending((current) => [...current, ...screen]);
        inputRef.current?.focus();
        return;
      }
      newConversation();
      void quickSend.current(text, screen.length ? { attach: screen } : {});
    }) as () => void;
  }, []);

  /** Microfono: un tocco avvia, un tocco (o il silenzio) ferma; il testo riconosciuto viene inviato. */
  const toggleMic = useCallback(async () => {
    if (recording) { recording.stop(); return; }
    if (getState().generating || transcribing) return;
    stopSpeaking();
    try {
      const session = await (await loadVoice()).startRecording((level) => { micLevel.current = level; });
      setRecording(session);
      const wav = await session.done.finally(() => setRecording(null));
      setTranscribing(true);
      const text = await platform.transcribe(wav).finally(() => setTranscribing(false));
      void send(text, { voice: true });
    } catch (error) {
      setRecording(null);
      const name = (error as DOMException)?.name;
      if (name === 'AbortError') return;
      notify(name === 'NotAllowedError' ? 'Consenti l’accesso al microfono per parlare con NexusNXS.' : String((error as Error)?.message || 'Voce non disponibile.'));
    }
  }, [notify, recording, send, stopSpeaking, transcribing]);

  const stop = useCallback(() => {
    controller.current?.abort();
    if (pendingId.current) void platform.cancel(pendingId.current);
  }, []);

  // Scritto mentre la risposta arriva: aspetta qui e parte appena finisce, o subito se la si interrompe.
  const [waiting, setWaiting] = useState('');
  const submit = useCallback((text: string) => {
    if (!getState().generating) { void send(text); return; }
    if (!text.trim()) return;
    setWaiting((current) => [current, text.trim()].filter(Boolean).join('\n'));
    setDraft('');
  }, [send]);
  useEffect(() => {
    if (generating || !waiting) return;
    setWaiting('');
    // Se la risposta non è arrivata, il testo torna nella casella: decide chi scrive.
    if (offlineRef.current || activeConversation()?.messages.at(-1)?.error) setDraft((draft) => [waiting, draft].filter(Boolean).join('\n'));
    else void send(waiting, { attach: [] });
  }, [generating, waiting, send]);

  const startNew = useCallback(() => { if (!getState().generating) transition(() => { setProjectsOpen(false); newConversation(); setSidebarOpen(false); setCategory(null); setRoll((value) => value + 1); }); inputRef.current?.focus(); }, []);

  /** Mette un testo nel composer con il cursore in fondo (suggerimenti da completare, comandi «/»). */
  const prefill = useCallback((text: string) => {
    setDraft(text);
    window.requestAnimationFrame(() => { const input = inputRef.current; if (input) { input.focus(); input.setSelectionRange(text.length, text.length); } });
  }, []);
  /** Foglio della traduzione: chiuso, vuoto o già con il documento allegato alla chat. */
  const [translating, setTranslating] = useState<true | File | null>(null);
  const applySlash = useCallback((command: SlashCommand) => { prefill(command.template); setSlashIndex(0); if (command.opens) setTranslating(true); }, [prefill]);

  // «Chiedi a NexusNXS» dal sito: la domanda arriva nel frammento #ask=… (mai inviato al server),
  // finisce nel composer senza partire da sola e il frammento viene tolto dalla barra degli indirizzi.
  useEffect(() => {
    const take = () => {
      const asked = new URLSearchParams(window.location.hash.slice(1)).get('ask')?.trim().slice(0, 2_000);
      if (!asked) return;
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
      prefill(asked);
    };
    take();
    window.addEventListener('hashchange', take);
    return () => window.removeEventListener('hashchange', take);
  }, [prefill]);

  // Mentre si scrive una richiesta di immagine il server carica già il generatore: al momento
  // dell'invio resta solo il disegno. Al massimo un preriscaldamento al minuto, nessun testo inviato.
  const lastWarm = useRef(0);
  useEffect(() => {
    if (!caps.images || !platform.warmImages || Date.now() - lastWarm.current < 60_000) return;
    const text = draft.trim();
    if (text.length < 6 || !imagineApi) return;
    const last = activeConversation()?.messages.at(-1);
    const wantsImage = imagineApi.parseImageRequest(text) || (last?.image?.status === 'done' && imagineApi.parseImageEdit(text));
    if (!wantsImage) return;
    const timer = window.setTimeout(() => { lastWarm.current = Date.now(); platform.warmImages?.(); }, 600);
    return () => window.clearTimeout(timer);
  }, [caps.images, draft]);
  const branch = useCallback((messageId: string) => {
    const current = activeConversation();
    if (!current || getState().generating) return;
    transition(() => { if (sprout(current, current.messages.findIndex((message) => message.id === messageId) + 1)) notify('Nuovo ramo: continua da qui.'); });
    inputRef.current?.focus();
  }, [notify]);
  const [branchMap, setBranchMap] = useState(false);
  const branches = useStore((state) => state.activeId && state.familyOf[state.activeId] ? family(state.activeId, state).length : 1);
  /** Passa a un'altra versione tenendo fermo sullo schermo il messaggio che cambia. */
  const switchBranch = useCallback((id: string, index?: number) => {
    const place = () => (index === undefined ? null : scrollRef.current?.querySelectorAll('.thread > .message')[index]?.getBoundingClientRect().top ?? null);
    const before = place();
    stickToBottom.current = before === null;
    setState((state) => ({ ...state, activeId: id }));
    if (before !== null) requestAnimationFrame(() => { const after = place(); if (after !== null && scrollRef.current) scrollRef.current.scrollTop += after - before; });
  }, []);
  const toggleMode = useCallback(() => setState((state) => ({ ...state, mode: state.mode === 'fast' ? 'deep' : 'fast' })), []);

  // Mentre lavora la casella vuota lascia il fuoco: su alcuni schermi il cursore del sistema restava acceso fuori dal suo posto.
  // Basta scrivere e torna; a risposta finita torna da solo dove c'è una tastiera vera.
  useEffect(() => {
    const box = inputRef.current;
    if (!box) return;
    if (!generating) { if (document.activeElement === document.body && window.matchMedia('(hover: hover) and (pointer: fine)').matches) box.focus({ preventScroll: true }); return; }
    if (!box.value && document.activeElement === box) box.blur();
    const back = (event: KeyboardEvent) => {
      if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey && document.activeElement === document.body) inputRef.current?.focus({ preventScroll: true });
    };
    window.addEventListener('keydown', back);
    return () => window.removeEventListener('keydown', back);
  }, [generating]);

  // Scorciatoie globali: ⌘K palette, ⌘⇧O nuova chat, Esc chiude i pannelli o ferma.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const meta = event.metaKey || event.ctrlKey;
      if (meta && event.shiftKey && event.key.toLowerCase() === 'k') { event.preventDefault(); setPaletteOpen(false); setSearchOpen((open) => !open); }
      else if (meta && event.key.toLowerCase() === 'k') { event.preventDefault(); setPaletteOpen((open) => !open); }
      else if (meta && event.shiftKey && event.key.toLowerCase() === 'o') { event.preventDefault(); startNew(); }
      else if (meta && !event.shiftKey && event.key.toLowerCase() === 'b') { event.preventDefault(); if (window.matchMedia('(min-width: 840px)').matches) toggleSidebar(); else setSidebarOpen((open) => !open); }
      else if (meta && event.shiftKey && event.key.toLowerCase() === 'l') { event.preventDefault(); if (liveRef.current) endLive(); else void startLive(); }
      // Ctrl+. (tasto diretto anche sulla tastiera italiana); Ctrl+/ resta come alias.
      else if (meta && !event.shiftKey && (event.key === '.' || event.code === 'Period' || event.key === '/')) { event.preventDefault(); setShortcutsOpen((open) => !open); }
      else if (meta && event.shiftKey && event.key.toLowerCase() === 'f') { event.preventDefault(); setFocusMode((on) => !on); }
      // Ctrl+, apre le impostazioni come in ogni app desktop (anche dalla tastiera italiana).
      else if (meta && !event.shiftKey && (event.key === ',' || event.code === 'Comma')) { event.preventDefault(); setPaletteOpen(false); setSettingsOpen((open) => open ? false : 'general'); }
      else if (event.key === 'Escape') {
        if (event.defaultPrevented) return;
        if (liveRef.current && !paletteOpen && !settingsOpen) endLive();
        else if (paletteOpen || settingsOpen || sidebarOpen || shortcutsOpen || projectSheet || translating || branchMap) { setTranslating(null); setBranchMap(false); setPaletteOpen(false); setSettingsOpen(false); setSidebarOpen(false); setShortcutsOpen(false); setProjectSheet(null); }
        else if (page) setPage(null);
        else if (panelDoc) closePanel();
        else if (recording) recording.cancel();
        else if (getState().generating) stop();
        else if (player.current) stopSpeaking();
        else if (focusMode) setFocusMode(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [endLive, focusMode, paletteOpen, page, panelDoc, projectSheet, translating, branchMap, recording, setFocusMode, settingsOpen, shortcutsOpen, sidebarOpen, startLive, startNew, stop, stopSpeaking, toggleSidebar]);

  // Indietro del telefono: dal livello più basso al più alto, chiude sempre quello in cima.
  useBackLayer(Boolean(page), () => transition(() => setPage(null)));
  useBackLayer(Boolean(panelDoc), closePanel);
  useBackLayer(live, endLive);
  useBackLayer(compact && sidebarOpen, () => setSidebarOpen(false));
  useBackLayer(Boolean(settingsOpen), () => setSettingsOpen(false));
  useBackLayer(Boolean(projectSheet), () => setProjectSheet(null));
  useBackLayer(branchMap, () => setBranchMap(false));
  useBackLayer(Boolean(translating), () => setTranslating(null));
  useBackLayer(shortcutsOpen, () => setShortcutsOpen(false));
  useBackLayer(paletteOpen, () => setPaletteOpen(false));
  useBackLayer(searchOpen, () => setSearchOpen(false));

  // Gesti a scorrimento: solo su schermi touch, modulo caricato a parte (mouse e tastiera non lo scaricano).
  // Un foglio aperto (impostazioni, ricerca, comandi…) è in primo piano: niente gesti sotto di lui e,
  // sui telefoni, la barra laterale si chiude perché i due pannelli non stiano mai insieme.
  const overlayOpen = Boolean(settingsOpen || searchOpen || paletteOpen || shortcutsOpen || projectSheet || translating || branchMap);
  useEffect(() => { if (overlayOpen && window.matchMedia('(max-width: 839px)').matches) setSidebarOpen(false); }, [overlayOpen]);
  const swipe = useRef({ state: { sidebarOpen, panelOpen: Boolean(panelDoc), overlayOpen }, actions: { openSidebar: () => setSidebarOpen(true), closeSidebar: () => setSidebarOpen(false), closePanel } });
  // Sulla lavagna il dito sposta il piano: nessun gesto apre la barra laterale.
  swipe.current.state = { sidebarOpen, panelOpen: Boolean(panelDoc), overlayOpen: overlayOpen || boardOpen };
  useEffect(() => {
    if (!window.matchMedia('(any-pointer: coarse)').matches) return;
    let detach: (() => void) | null = null;
    let cancelled = false;
    void import('./gestures').then(({ attachSwipeGestures }) => { if (!cancelled) detach = attachSwipeGestures(swipe); }).catch(() => null);
    return () => { cancelled = true; detach?.(); };
  }, []);

  const jumpToBottom = useCallback(() => {
    const element = scrollRef.current;
    if (!element) return;
    stickToBottom.current = true;
    follower.current?.follow(!still());
  }, []);
  const follower = useRef<Follower | null>(null);
  const followedId = useRef<string | null>(null);
  /** La risposta scorre ancora, o è appena finita e sotto compaiono fonti e pulsanti. */
  const answeredAt = useRef(0);
  const answering = () => !still() && (getState().generating || performance.now() - answeredAt.current < 1_200);

  // Segue la risposta solo se l'utente è già in fondo: leggere sopra non viene interrotto.
  useEffect(() => {
    const element = scrollRef.current;
    if (!element) return;
    // Home senza messaggi: si legge dall'alto (titolo e idee), su schermi bassi non deve sparire sopra.
    if (!conversation?.messages.length) { element.scrollTop = 0; return; }
    // Aprendo una chat si è già in fondo; mentre la risposta cresce la pagina la accompagna.
    const same = followedId.current === conversation.id;
    followedId.current = conversation.id;
    if (stickToBottom.current) {
      if (follower.current?.element !== element) { follower.current?.stop(); follower.current = createFollower(element, () => stickToBottom.current); }
      follower.current.follow(same && answering());
    }
  }, [conversation?.messages]);
  useEffect(() => () => follower.current?.stop(), []);
  // L'altezza può crescere anche dopo il cambio dei messaggi (font, tabelle, azioni, parti caricate su richiesta):
  // se l'utente è agganciato al fondo ci resta, invece di fermarsi qualche pixel sopra.
  useEffect(() => {
    const element = scrollRef.current;
    const thread = element?.querySelector('.thread');
    if (!element || !thread || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => { if (stickToBottom.current) follower.current?.follow(answering()); });
    observer.observe(thread);
    return () => observer.disconnect();
  }, [conversation?.id, Boolean(conversation?.messages.length)]);

  const onComposerKey = (event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    // Menu dei comandi «/»: frecce per scegliere, Invio o Tab per applicare, Esc per chiudere.
    if (slash?.length) {
      const selected = Math.min(slashIndex, slash.length - 1);
      if (event.key === 'ArrowDown') { event.preventDefault(); setSlashIndex((selected + 1) % slash.length); return; }
      if (event.key === 'ArrowUp') { event.preventDefault(); setSlashIndex((selected - 1 + slash.length) % slash.length); return; }
      if ((event.key === 'Enter' && !event.shiftKey) || event.key === 'Tab') { event.preventDefault(); applySlash(slash[selected]); return; }
      if (event.key === 'Escape') { event.preventDefault(); setDraft(''); return; }
    }
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); submit(draft); }
  };

  const empty = !conversation || conversation.messages.length === 0;
  const composerRef = useRef<HTMLFormElement>(null);
  const composerSlotRef = useRef<HTMLDivElement>(null);
  const slashOpen = Boolean(slash?.length);
  useMenuPlacement(slashOpen, composerRef, '.slash-menu', 380);
  // Con le frecce la voce scelta resta sempre in vista, anche quando l'elenco scorre.
  useEffect(() => { if (slashOpen) composerRef.current?.querySelector('.slash-menu [data-selected="true"]')?.scrollIntoView({ block: 'nearest' }); }, [slashOpen, slashIndex]);

  // Home come in Claude: la casella del messaggio si posa al centro, sotto il saluto, e al primo messaggio scivola in
  // fondo. La composizione si misura, non si indovina: si parte dalla più ricca (data-fit 0) e si raccoglie finché sta
  // intera nella finestra, con qualsiasi testo. Se non basta nemmeno l'ultima, la casella resta in basso.
  useLayoutEffect(() => {
    const form = composerRef.current;
    const slot = composerSlotRef.current;
    if (!form) return;
    const welcome = slot?.parentElement;
    const scroller = scrollRef.current;
    let settle = 0, measured = '';
    const release = () => { form.style.removeProperty('--home-y'); form.removeAttribute('data-home'); };
    const overflows = () => scroller!.scrollHeight > scroller!.clientHeight + 1;
    const place = (from = Number(welcome?.dataset.fit ?? 0)) => {
      if (!slot?.isConnected || !welcome || !scroller) { release(); return; }
      // La riga di contesto sta sotto la casella (fuori dal riquadro): lo spazio della home la include.
      const context = form.querySelector<HTMLElement>(':scope > .composer-context');
      slot.style.height = `${form.offsetHeight + (context ? context.offsetHeight + 8 : 0)}px`;
      const roomy = window.innerWidth >= 700 && window.innerHeight >= 540;
      const wide = window.innerWidth >= 600 && window.innerHeight > 500;
      const arriving = !form.hasAttribute('data-home');
      slot.dataset.active = String(roomy);
      if (roomy) form.dataset.home = 'true'; else form.removeAttribute('data-home');
      if (!wide) delete welcome.dataset.fit;
      else {
        let fit = from; welcome.dataset.fit = String(fit);
        while (overflows() && fit < HOME_FITS) welcome.dataset.fit = String(fit += 1);
      }
      if (roomy && overflows()) { slot.dataset.active = 'false'; release(); return; }
      // Posizione di layout (offsetTop ignora translate): stabile anche mentre la casella sta scivolando.
      const parent = form.offsetParent as HTMLElement | null;
      const resting = (parent?.getBoundingClientRect().top ?? 0) + form.offsetTop;
      const target = slot.getBoundingClientRect().top;
      const shift = Math.round(target - resting);
      if (!roomy) { release(); return; }
      if (!arriving) { form.style.setProperty('--home-y', `${shift}px`); return; }
      // Arrivando in home compare già al suo posto: scivolando dal fondo passerebbe sopra i pulsanti.
      form.style.transition = 'none';
      form.style.setProperty('--home-y', `${shift}px`);
      void getComputedStyle(form).translate;
      form.style.removeProperty('transition');
      form.animate({ opacity: [0, 1] }, { duration: 260, easing: 'cubic-bezier(.2, 0, .2, 1)' });
    };
    // Mentre la finestra o l'elenco si muovono la home può solo raccogliersi; torna ad aprirsi a movimento finito.
    const follow = () => {
      place();
      const size = `${scroller?.clientWidth}x${window.innerHeight}x${form.offsetHeight}`;
      if (size === measured) return;
      measured = size; window.clearTimeout(settle); settle = window.setTimeout(() => place(0), 140);
    };
    const track = () => place();
    place(0);
    const observer = new ResizeObserver(follow);
    observer.observe(form);
    // Anche i singoli blocchi: un testo più lungo sposta la casella pur lasciando uguale la home.
    if (welcome) for (const block of [welcome, ...welcome.children]) if (block !== slot) observer.observe(block);
    scroller?.addEventListener('scroll', track, { passive: true });
    window.addEventListener('resize', follow);
    return () => { window.clearTimeout(settle); observer.disconnect(); scroller?.removeEventListener('scroll', track); window.removeEventListener('resize', follow); };
  }, [empty, live, projectsOpen, category, roll, workspace]);

  // L'entità della home si posa sul suo spazio nel layout: niente sovrapposizioni
  // con titolo e pulsanti, a qualsiasi dimensione e anche scorrendo.
  useLayoutEffect(() => {
    const layer = coreLayerRef.current;
    const slot = coreSlotRef.current;
    const stage = layer?.parentElement;
    if (!layer || !stage) return;
    const place = () => {
      // Da solo, il nucleo sta al centro della finestra e non della sola conversazione.
      const room = stage.getBoundingClientRect();
      layer.style.setProperty('--alone-x', `${Math.round(window.innerWidth / 2 - (room.left + room.width / 2))}px`);
      layer.style.setProperty('--alone-y', `${Math.round(window.innerHeight / 2 - (room.top + room.height / 2))}px`);
      if (!slot?.isConnected) { for (const name of ['--hero-x', '--hero-y', '--hero-scale']) layer.style.removeProperty(name); return; }
      const area = room;
      const target = slot.getBoundingClientRect();
      // La sfera occupa circa il 60% del riquadro del nucleo, largo min(80vmin, 760px) (il canvas è il doppio).
      const sphere = Math.min(Math.min(window.innerWidth, window.innerHeight) * 0.8, 760) * 0.6;
      layer.style.setProperty('--hero-x', `${Math.round(target.left + target.width / 2 - (area.left + area.width / 2))}px`);
      layer.style.setProperty('--hero-y', `${Math.round(target.top + target.height / 2 - (area.top + area.height / 2))}px`);
      layer.style.setProperty('--hero-scale', (target.width / sphere).toFixed(3));
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(stage);
    if (slot) observer.observe(slot);
    const scroller = scrollRef.current;
    scroller?.addEventListener('scroll', place, { passive: true });
    window.addEventListener('resize', place);
    return () => { observer.disconnect(); scroller?.removeEventListener('scroll', place); window.removeEventListener('resize', place); };
  }, [empty, live, projectsOpen]);

  return (
    <LazyMotion features={loadMotionFeatures} strict><MotionConfig reducedMotion={motionPreference === 'auto' ? 'user' : motionPreference === 'reduced' ? 'always' : 'never'}>
      <div className="app" data-sidebar={sidebarOpen ? 'open' : 'closed'} data-collapsed={sidebarHidden} data-live={live} data-live-phase={livePhase ?? undefined} data-panel={Boolean(panelDoc)} data-focus={focusMode} data-workspace={workspace} data-projects={projectsOpen} data-board={boardOpen} data-swap={swap?.to} data-swap-phase={swap?.phase} data-access={access} data-turn={turning}>
        <aside className="sidebar glass" aria-label="Conversazioni" aria-hidden={compact && sidebarAway ? true : undefined} inert={compact && sidebarAway ? true : undefined}>
          <OrbitRail brand={brandIcon} listOpen={compact || !sidebarHidden} onToggleList={compact ? () => setSidebarOpen(false) : toggleSidebar}
            create={{ id: 'new', label: 'Nuova', icon: 'compose', run: startNew, disabled: generating }}
            items={[
              { id: 'chat', label: 'Chat', icon: 'chat', active: !page && shownWorkspace === 'chat', disabled: generating, run: () => openWorkspace('chat') },
              { id: 'code', label: 'Codice', icon: 'code', active: !page && shownWorkspace === 'code', disabled: generating, run: () => openWorkspace('code') },
              { id: 'projects', label: 'Progetti', icon: 'stack', active: projectsOpen, run: () => { if (!projectsOpen) transition(() => { setProjectsOpen(true); setSidebarOpen(false); }); } },
              { id: 'board', label: 'Lavagna', icon: 'board', active: boardOpen, run: () => { if (!boardOpen) transition(() => { setPage('board'); setSidebarOpen(false); }); } },
              { id: 'search', label: 'Cerca', icon: 'search', run: () => { setSearchOpen(true); setSidebarOpen(false); } }
            ]}
            profile={<ProfileMenu status={status} onSettings={() => setSettingsOpen('general')} onShortcuts={() => setShortcutsOpen(true)} />} />
          <div className="sidebar-panel" inert={!compact && sidebarHidden ? true : undefined}><div className="sidebar-full">
            <div className="sidebar-head"><h2>{workspace === 'code' ? 'Codice' : 'Chat'}</h2></div>
            <ConversationList workspace={workspace} onEditProject={setProjectSheet}
              onPick={(id) => transition(() => { setProjectsOpen(false); setState((state) => ({ ...state, activeId: id })); setSidebarOpen(false); })} disabled={generating} />
          </div></div>
        </aside>
        <button type="button" className="scrim" aria-label="Chiudi menu" tabIndex={sidebarOpen ? 0 : -1} onClick={() => setSidebarOpen(false)} />

        <main className="stage"
          onDragOver={(event) => { if (caps.attachments && platform.acceptsDroppedFiles && event.dataTransfer.types.includes('Files')) { event.preventDefault(); setDragging(true); } }}
          onDragLeave={(event) => { if (event.currentTarget === event.target || !event.currentTarget.contains(event.relatedTarget as Node)) setDragging(false); }}
          onDrop={(event) => { event.preventDefault(); setDragging(false); if (caps.attachments && platform.acceptsDroppedFiles) void addFiles([...event.dataTransfer.files]); }}>
          <header className="topbar">
            <button type="button" className="icon-button only-compact sidebar-toggle" aria-label="Apri barra laterale" aria-expanded={sidebarOpen} onClick={() => setSidebarOpen(true)}><Icon name="sidebar" /></button>
            {boardOpen ? <h1 className="title">Lavagna</h1> : conversation && !empty
              ? <TitleEditor key={conversation.id} conversation={conversation} disabled={generating} />
              : <h1 className="title">{viewedProject ? viewedProject.name : <><img className="title-mark" src={brandIcon} alt="" width="24" height="24" />NexusNXS AI</>}</h1>}
            {currentProject && !empty && !boardOpen && <button type="button" className="project-chip only-wide" title="Istruzioni e file del progetto" onClick={() => setProjectSheet(currentProject.id)}><Icon name="folder" size={15} /><span>{currentProject.name}</span></button>}
            {conversation && !empty && !boardOpen && <span className="title-actions only-wide">
              <button type="button" className="icon-button small" aria-label={fixed ? 'Rimuovi dalle fissate' : 'Fissa conversazione'} title={fixed ? 'Rimuovi dalle fissate' : 'Fissa in cima'}
                aria-pressed={fixed} data-active={fixed} onClick={() => togglePin(conversation.id)}><Icon name="pin" size={18} /></button>
              <button type="button" className="icon-button small" aria-label="Esporta in PDF" title="Esporta in PDF" disabled={generating} onClick={() => void exportPdf(conversation, notify)}><Icon name="download" size={18} /></button>
            </span>}
            {branches > 1 && !empty && !boardOpen && <button type="button" className="icon-button" aria-label={`Rami di questa conversazione: ${branches}`} title="Rami" disabled={generating} onClick={() => setBranchMap(true)}><Icon name="branch" size={19} /></button>}
            <span className="status" data-status={status} role="status" aria-live="polite">
              <i aria-hidden="true" /><span className="status-text sr-only">{STATUS_LABEL[status]}</span>
            </span>
            <button type="button" className="icon-button" aria-label="Comandi (Ctrl+K)" onClick={() => setPaletteOpen(true)}><Icon name="command" /></button>
            {focusMode && <button type="button" className="icon-button focus-exit" aria-label="Esci dalla modalità focus (Esc)" title="Esci dalla modalità focus" onClick={() => setFocusMode(false)}><Icon name="focus" /></button>}
            {typeof desktopBridge?.windowAction === 'function' && <Suspense fallback={<span className="window-controls" aria-hidden="true" data-placeholder="true" />}><WindowControls /></Suspense>}
          </header>

          {(live || livePhase === 'exit') && <div className="live-veil" data-phase={livePhase ?? 'on'} aria-hidden="true" />}
            <div ref={coreLayerRef} className={`core-layer ${(empty && !page) || live ? 'hero' : 'ambient'}`} data-alone={access !== 'open' || undefined} data-state={coreState}><Core state={coreState} className="core" level={voiceLevel} offline={access === 'shut' || offline} />{ignition > 0 && <span key={ignition} className="core-ignite" aria-hidden="true" />}</div>
          {/* Nexo vive solo nello spazio Codice (scelta del proprietario): in Chat la scena resta pulita. */}
          {!live && !focusMode && workspace === 'code' && <Suspense fallback={null}><CompanionLazy busy={generating} thinking={coreState === 'thinking'} failed={Boolean(conversation?.messages.at(-1)?.error)}
          waiting={Boolean(conversation?.messages.at(-1)?.approvals?.some((item) => item.status === 'pending'))} voice={coreState === 'listening' || coreState === 'speaking' ? coreState : null} level={voiceLevel} /></Suspense>}
          {speakingId && <Suspense fallback={null}><VoiceCaption source={captionRef} /></Suspense>}
          {dragging && <div className="dropzone" aria-hidden="true"><span className="glass"><Icon name="paperclip" />{Number.isFinite(limitsFor(platform.kind).maxCount) ? 'Rilascia per allegare (max 2 file, 1,5 MB)' : 'Rilascia per allegare'}</span></div>}

          {boardOpen && !live && <Suspense fallback={null}><BoardPage notify={notify} onClose={() => transition(() => setPage(null))}
            onOpenChat={(id) => transition(() => { setPage(null); setState((state) => ({ ...state, workspace: state.workspaceOf[id] === 'code' ? 'code' : 'chat', projectView: state.projectOf[id] ?? null, activeId: id })); })}
            onAsk={!caps.attachments || generating ? null : (document) => { transition(() => { setPage(null); newConversation(); }); void addFiles([new File([document], 'Lavagna.md', { type: 'text/markdown' })]); inputRef.current?.focus(); }} /></Suspense>}

          <div className="scroll" ref={scrollRef}
            // Intenzione dell'utente, non posizione: il primo gesto verso l'alto stacca subito lo scorrimento
            // automatico (prima un piccolo scroll entro 80px veniva riportato giù a ogni token: effetto glitch).
            onWheel={(event) => { if (event.deltaY < 0) releaseBottom(); else if (event.deltaY > 0) goingUp.current = false; }}
            onTouchStart={(event) => { touchY.current = event.touches[0]?.clientY ?? 0; }}
            onTouchMove={(event) => { const y = event.touches[0]?.clientY ?? 0; if (y > touchY.current + 4) releaseBottom(); else if (y < touchY.current - 1) goingUp.current = false; touchY.current = y; }}
            onKeyDown={(event) => { if (['ArrowUp', 'PageUp', 'Home'].includes(event.key)) releaseBottom(); else if (['ArrowDown', 'PageDown', 'End', ' '].includes(event.key)) goingUp.current = false; }}
            onPointerDown={(event) => {
              // Trascinamento della barra di scorrimento: il puntatore è sulla barra, fuori dal contenuto.
              const element = event.currentTarget;
              if (event.clientX > element.getBoundingClientRect().left + element.clientWidth) { releaseBottom(); goingUp.current = false; }
            }}
            onScroll={(event) => {
              const element = event.currentTarget;
              const top = element.scrollTop;
              const distance = element.scrollHeight - top - element.clientHeight;
              // Si riaggancia solo scendendo davvero fino in fondo, o a gesto verso l'alto ormai concluso.
              stickToBottom.current = nextFollowState({ stuck: stickToBottom.current, previousTop: lastScrollTop.current, top, distance, sinceUpGestureMs: Date.now() - upGestureAt.current, goingUp: goingUp.current });
              lastScrollTop.current = top;
              const far = distance > 240 && !stickToBottom.current;
              if (far !== showJump) setShowJump(far);
            }}>
            {projectsOpen ? (
              <Suspense fallback={null}><ProjectsPage onEdit={setProjectSheet} onClose={() => transition(() => { setProjectsOpen(false); setSidebarOpen(false); })} disabled={generating}
                storage={platform.kind === 'desktop' ? 'Salvati su questo computer, condivisi con i dispositivi collegati.' : platform.kind === 'paired' ? 'Salvati sul tuo server: li ritrovi da ogni dispositivo collegato.' : 'Salvati in questo browser.'} /></Suspense>
            ) : empty ? (
              <section className="welcome" aria-label="Inizia">
                <div ref={coreSlotRef} className="core-slot" aria-hidden="true" onPointerDown={() => pulseCore(1)} />
                {viewedProject && <m.p className="project-eyebrow" initial={{ opacity: 0 }} animate={{ opacity: 1 }}><Icon name="folder" size={15} />{viewedProject.name}{viewedProject.files.length ? ` · ${viewedProject.files.length} file` : ''}{viewedProject.instructions.trim() ? ' · istruzioni attive' : ''}</m.p>}
                <m.h2 initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, ease: [0.2, 0, 0, 1] }}>
                  {hello} <span className="accent" data-core-breath="">{workspace === 'code' ? 'Cosa costruiamo?' : 'Cosa creiamo?'}</span>
                </m.h2>
                {/* A chi arriva la prima volta si dice che cosa può fare; dalla prima chat in poi la riga lascia il posto. */}
                {newcomer && <m.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: .15 }}>{workspace === 'code' ? 'Descrivi un’idea o incolla il codice: lo scrive, lo spiega e lo corregge.' : 'Chiedi quello che vuoi, allega una foto o un documento, crea un’immagine.'}</m.p>}
                {!live && <div ref={composerSlotRef} className="composer-slot" aria-hidden="true" />}
                {workspace !== 'code' && <div className="categories" role="group" aria-label="Categorie di suggerimenti">
                  {CATEGORIES.map((item) => (
                    <button key={item.id} type="button" className="category" aria-pressed={category === item.id} data-active={category === item.id}
                      onClick={() => setCategory((current) => current === item.id ? null : item.id)}><Icon name={item.icon} size={17} />{item.label}</button>
                  ))}
                </div>}
                {suggestions.length > 0 && <div className="suggestions" key={category}>
                  {suggestions.map((suggestion, index) => (
                    <m.button key={suggestion.text} type="button" className="chip glass" onClick={() => offline || needsInput(suggestion.text) ? prefill(suggestion.text) : void send(suggestion.text)}
                      initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ ...SPRING, delay: 0.05 * index + 0.08 }}>
                      <Icon name={suggestion.icon} size={17} /><span>{suggestion.text.replace(/:\s$/, '…')}</span>
                    </m.button>
                  ))}
                </div>}
              </section>
            ) : (
              <ol className="thread" key={conversation!.id} aria-live="polite" aria-busy={generating}>
                {/* Chiave sulla conversazione: cambiandola la lista entra intera con thread-in (solo opacità e
                    spostamento); i messaggi non rientrano uno a uno, si animano solo quelli nuovi. Misurato: il
                    rientro sfocato di una risposta lunga costava fotogrammi GPU da 12–25 ms a ogni cambio. */}
                <AnimatePresence initial={false}>
                  {conversation!.messages.map((message, position) => (
                    <m.li key={message.id} className={`message ${message.role}${message.error ? ' error' : ''}`} {...MESSAGE[message.role]}>
                      {message.role === 'user' ? (
                        <UserTurn message={message} disabled={generating} onResend={(text) => {
                          // Le risposte già scritte restano nel ramo di prima.
                          splitAt(conversation!, position);
                          void send(text);
                        }} />
                      ) : (
                        message.image ? (
                          <div className="answer">
                            <Suspense fallback={<div className="gen-canvas" role="img" aria-label="Immagine in caricamento" />}>
                            <GeneratedImage notice={message.image}
                              onIntensity={generating || !caps.imageEdit || message.image.kind !== 'edit' ? undefined : (strength) => void intensify(message.id, strength)}
                              onVariant={generating ? undefined : () => {
                                // Una variante ridisegna da zero la descrizione completa (anche dopo una modifica).
                                const description = message.image!.refined || message.image!.base || message.image!.prompt;
                                void createImage(`Variante: ${description}`, { prompt: description, size: message.image!.size as ImageSize });
                              }}
                              onRetry={generating ? undefined : () => {
                                const image = message.image!;
                                void createImage(image.prompt, { prompt: image.prompt, size: image.size as ImageSize },
                                  image.kind && image.source && image.base ? { kind: image.kind, source: image.source, base: image.base } : undefined);
                              }}
                              // Modifica e 4K agiscono sull'ultima immagine: i pulsanti compaiono solo lì.
                              onEdit={generating || !caps.imageEdit || message.id !== conversation!.messages.at(-1)?.id ? undefined : () => prefill('Rendila ')}
                              onUpscale={generating || !caps.imageEdit || message.image.kind === 'upscale' || message.id !== conversation!.messages.at(-1)?.id ? undefined : () => void send('Ingrandiscila in 4K')} />
                            </Suspense>
                          </div>
                        ) : <div className="answer">
                          {message.plan?.length ? <Suspense fallback={null}><PlanCard plan={message.plan} live={generating && message.id === conversation!.messages.at(-1)?.id} /></Suspense> : null}
                          {message.approvals?.length ? <Suspense fallback={null}><DiffReview reviews={message.approvals} onDecide={(ticketId, approved, selection) => platform.decideApproval?.(ticketId, approved, selection) ?? Promise.resolve({ accepted: false })} /></Suspense> : null}
                          <Trail items={message.trail} note={phase} live={generating && message.id === conversation!.messages.at(-1)?.id} writing={Boolean(message.content)} />
                          {message.content ? <div className="answer-text" data-ignite={generating && message.id === conversation!.messages.at(-1)?.id ? '' : undefined}><Suspense fallback={<div className="markdown markdown-pending">{message.content}</div>}><Markdown text={message.content} sources={message.sources} /></Suspense></div> : message.trail?.length ? null : <Thinking label={phase} />}
                          {message.files?.length ? <Suspense fallback={null}><MadeFiles names={message.files} text={message.content} notify={notify} /></Suspense> : null}
                          {message.content && message.sources?.length ? <Suspense fallback={null}><SourceList sources={message.sources} /></Suspense> : null}
                          {message.memory && <Suspense fallback={null}><MemoryChip notice={message.memory} onView={desktopBridge ? () => setSettingsOpen('memory') : undefined}
                            onUndo={desktopBridge && message.memory.action === 'remember' && message.memory.id && !message.memory.undone ? async () => {
                              try {
                                await desktopBridge!.forgetMemory(message.memory!.id);
                                updateConversation(conversation!.id, (item) => ({ ...item, messages: item.messages.map((entry) => entry.id === message.id && entry.memory ? { ...entry, memory: { ...entry.memory, undone: true } } : entry) }));
                                notify('Ricordo annullato');
                              } catch { notify('Non sono riuscito ad annullare il ricordo.'); }
                            } : undefined} /></Suspense>}
                          {message.interrupted && <p className="note">Risposta interrotta.
                            {!generating && message.id === conversation!.messages.at(-1)?.id && <button type="button" className="inline-action" onClick={() => void send('Continua esattamente da dove ti sei fermato, senza ripetere.')}><Icon name="forward" size={16} />Continua</button>}
                          </p>}
                          {/* Un errore non si copia e non si valuta: serve solo riprovare. */}
                          {message.error && !generating && <button type="button" className="inline-action retry-answer" onClick={() => retryAnswer(message.id)}><Icon name="retry" size={16} />Riprova</button>}
                          {message.content && !message.error && !(generating && message.id === conversation!.messages.at(-1)?.id) && <Suspense fallback={null}><AnswerActions busy={generating} text={message.content} at={message.createdAt} onBranch={() => branch(message.id)}
                            onOpen={message.content.length > 1_200 ? () => openPanel({ language: 'markdown', text: message.content }) : undefined}
                            rating={message.rating} onRate={message.requestId ? async (rating) => {
                              const previous = message.rating;
                              updateConversation(conversation!.id, (item) => ({ ...item, messages: item.messages.map((entry) => entry.id === message.id ? { ...entry, rating } : entry) }));
                              try { await platform.rate(message.requestId!, rating); }
                              catch {
                                updateConversation(conversation!.id, (item) => ({ ...item, messages: item.messages.map((entry) => entry.id === message.id ? { ...entry, rating: previous } : entry) }));
                                notify('Valutazione non registrata: la risposta non è più disponibile.');
                              }
                            } : undefined}
                            speaking={speakingId === message.id} canSpeak={caps.voiceOutput}
                            onSpeak={() => speakingId === message.id ? stopSpeaking() : void speak(message.id, message.content)} onRetry={(deep) => retryAnswer(message.id, deep)} canDeepen={mode === 'fast'} /></Suspense>}
                        </div>
                      )}
                      {branches > 1 && <Suspense fallback={null}><BranchSwitch index={position} disabled={generating} onSwitch={switchBranch} onMap={() => setBranchMap(true)} /></Suspense>}
                    </m.li>
                  ))}
                </AnimatePresence>
              </ol>
            )}
          </div>

          {live ? (
            <section ref={livePanelRef} className="live-panel glass" aria-label="Voce live">
              <span className="live-state" role="status" aria-live="polite" data-state={coreState}>
                {/* L'onda segue il livello reale (microfono o audio): la muove live-motion. */}
                <VoiceWave size={28} />
                <span key={`${coreState}${phase}`} className="live-text">{recording ? 'Ti ascolto…' : transcribing ? 'Comprendo…' : generating ? (phase || 'Penso…') : speakingId ? 'Parlo · parla sopra per interrompermi' : 'In attesa…'}</span>
              </span>
              <span className="live-actions">
                {(speakingId || generating) && <button type="button" className="row-button" onClick={() => { if (generating) stop(); stopSpeaking(); }}><Icon name="stop" size={16} />Interrompi</button>}
                <button type="button" className="live-end" onClick={endLive}><Icon name="close" size={16} />Termina</button>
              </span>
            </section>
          ) : (
          <form ref={composerRef} className="composer glass" data-core-breath="" data-recording={Boolean(recording)} data-offline={offline} data-service={status} data-generating={generating} onSubmit={(event) => { event.preventDefault(); submit(draft); }}>
            {generating && <span className="composer-flow" aria-hidden="true"><i /><i /></span>}
            <AnimatePresence>
              {showJump && !empty && (
                <m.button key="jump" type="button" className="jump glass" aria-label="Torna in fondo" onClick={jumpToBottom}
                  initial={{ opacity: 0, y: 8, scale: 0.9 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 8, scale: 0.9 }} transition={SPRING}>
                  <Icon name="down" size={18} />
                </m.button>
              )}
            </AnimatePresence>
            <AnimatePresence>{slash && slash.length > 0 && (
              <m.ul key="slash" {...MENU} className="slash-menu glass" role="listbox" aria-label="Comandi rapidi">
                {slash.map((item, position) => (
                  <li key={item.command} role="option" aria-selected={position === Math.min(slashIndex, slash.length - 1)} data-selected={position === Math.min(slashIndex, slash.length - 1)}
                    onMouseEnter={() => setSlashIndex(position)} onMouseDown={(event) => { event.preventDefault(); applySlash(item); }}>
                    <Icon name={item.icon} size={18} /><span>/{item.command}</span><small>{item.label}</small>
                  </li>
                ))}
              </m.ul>
            )}</AnimatePresence>
            {waiting && <p className="waiting"><Icon name="forward" size={15} /><button type="button" title="Riprendi e modifica" onClick={() => { setWaiting(''); prefill([waiting, draft].filter(Boolean).join('\n')); }}>{waiting}</button>
              <button type="button" className="icon-button small" aria-label="Togli il messaggio in attesa" onClick={() => setWaiting('')}><Icon name="close" /></button></p>}
            {pending.length > 0 && <ul className="attachment-list">{pending.map((item) => (
              <li key={item.id} className="attachment">
                {item.preview ? <img src={item.preview} alt="" width="28" height="28" /> : <Icon name="file" size={16} />}
                <span>{item.original?.name ?? item.name}</span><small>{formatSize(item.original?.size ?? item.size)}</small>
                {item.original && <button type="button" className="icon-button small" aria-label={`Traduci ${item.original.name}`} title="Traduci il documento" onClick={() => setTranslating(item.original!)}><Icon name="translate" size={15} /></button>}
                <button type="button" className="icon-button small" aria-label={`Rimuovi ${item.name}`} onClick={(event) => void leave([event.currentTarget.closest('.attachment')], () => removePending(item.id), 'shrink')}><Icon name="close" /></button>
              </li>
            ))}</ul>}
            <textarea ref={inputRef} value={draft} rows={1} maxLength={platform.kind === 'desktop' ? 48_000 : 12_000}
              placeholder={recording ? 'Ti ascolto… parla, mi fermo quando fai una pausa' : transcribing ? 'Trascrivo…' : workspace === 'code' ? 'Descrivi cosa costruire…' : 'Scrivi a NexusNXS…'} aria-label="Messaggio"
              onChange={(event) => { setDraft(event.target.value); setSlashIndex(0); pulseCore(0.22); }} onKeyDown={onComposerKey} autoFocus readOnly={Boolean(recording) || transcribing}
              onPaste={(event) => { const files = [...event.clipboardData.files]; if (files.length && caps.attachments && platform.acceptsDroppedFiles) { event.preventDefault(); void addFiles(files); } }} />
            <div className="composer-bar">
              {caps.attachments && <>
                <input ref={fileRef} type="file" accept={ACCEPT} multiple hidden onChange={(event) => { void addFiles([...(event.target.files ?? [])]); event.target.value = ''; }} />
                <button type="button" className="icon-button small" aria-label="Allega file" disabled={generating || (!platform.pickAttachments && pending.length >= limitsFor(platform.kind).maxCount)} onClick={async () => {
                  // Desktop: selettore nativo, il main process estrae il contenuto. Web: input del browser.
                  if (!platform.pickAttachments) { fileRef.current?.click(); return; }
                  try { const picked = await platform.pickAttachments(); setPending((current) => [...current, ...picked]); }
                  catch { notify('Allegato non leggibile.'); }
                }}><Icon name="plus" /></button>
              </>}
              <span className="hint" aria-hidden="true" />
              {caps.voiceInput && caps.voiceOutput && !generating && !recording && !offline && (
                <button type="button" className="icon-button small live-toggle" aria-label="Voce live (Ctrl+Maiusc+L)" title="Conversazione vocale continua" onClick={() => void startLive()}><VoiceWave /></button>
              )}
              {caps.voiceInput && !generating && (
                <button type="button" className="mic" data-active={Boolean(recording)} aria-pressed={Boolean(recording)} disabled={transcribing || (offline && !recording)}
                  aria-label={recording ? 'Termina e invia' : 'Parla con NexusNXS'} onClick={() => void toggleMic()}><Icon name="mic" /></button>
              )}
              {generating && <button type="button" className="send stop" aria-label="Interrompi" onClick={stop}><Icon name="stop" /></button>}
              {generating ? draft.trim() && <button type="submit" className="send" aria-label="Invia appena finisce" title="Parte appena finisce la risposta"><Icon name="arrow" /></button>
                : <button type="submit" className="send" aria-label={offline ? 'Invio non disponibile' : 'Invia'} title={offline ? STATUS_LABEL[status] : undefined} disabled={offline || (!draft.trim() && !pending.length) || Boolean(recording) || transcribing}><Icon name="arrow" /></button>}
            </div>
            <Suspense fallback={<div className="composer-context" aria-hidden="true" />}><ComposerContext code={workspace === 'code'} notify={notify} onEditProject={setProjectSheet} /></Suspense>
          </form>
          )}
        </main>

        <AnimatePresence>{panelDoc && <Suspense key="panel" fallback={null}><Panel /></Suspense>}</AnimatePresence>

        <AnimatePresence>
          {searchOpen && <Suspense fallback={null}><SearchDialog key="search" onClose={() => setSearchOpen(false)}
            onPick={(id) => transition(() => { setProjectsOpen(false); setSidebarOpen(false); setState((state) => ({ ...state, workspace: state.workspaceOf[id] === 'code' ? 'code' : 'chat', projectView: state.projectOf[id] ?? null, activeId: id })); })} /></Suspense>}
          {paletteOpen && <Suspense fallback={null}><CommandPalette onClose={() => setPaletteOpen(false)} actions={[
            { id: 'new', label: 'Nuova conversazione', hint: 'Ctrl+Maiusc+O', icon: 'plus', run: startNew },
            ...(caps.voiceInput && caps.voiceOutput ? [{ id: 'live', label: live ? 'Termina voce live' : 'Avvia voce live', hint: 'Ctrl+Maiusc+L', icon: 'wave' as const, run: () => { if (live) endLive(); else void startLive(); } }] : []),
            { id: 'project-new', label: 'Nuovo progetto', icon: 'folderPlus', run: () => setProjectSheet(createProject()) },
            ...(conversation?.messages.length ? [
              ...projects.filter((item) => item.id !== currentProject?.id).slice(0, 8).map((item) => ({ id: `move-${item.id}`, label: `Sposta nel progetto «${item.name}»`, icon: 'folder' as const, run: () => { assignProject(conversation.id, item.id); notify(`Spostata in «${item.name}»: da ora usa istruzioni e file del progetto.`); } })),
              ...(currentProject ? [{ id: 'move-out', label: `Togli dal progetto «${currentProject.name}»`, icon: 'folder' as const, run: () => assignProject(conversation.id, null) }] : [])
            ] : []),
            ...projects.slice(0, 8).map((item) => ({ id: `open-${item.id}`, label: `Apri progetto «${item.name}»`, hint: 'Progetto', icon: 'folder' as const, run: () => transition(() => openProject(item.id)) })),
            { id: 'mode', label: `Passa a ${mindName(mode === 'fast' ? 'deep' : 'fast')}`, icon: mode === 'fast' ? 'sparkles' : 'bolt', run: toggleMode },
            ...(conversation?.messages.length ? [
              { id: 'pin', label: fixed ? 'Rimuovi dalle fissate' : 'Fissa conversazione', icon: 'pin' as const, run: () => togglePin(conversation.id) },
              ...(branches > 1 ? [{ id: 'branches', label: 'Rami di questa conversazione', icon: 'branch' as const, run: () => setBranchMap(true) }] : []),
              { id: 'export-pdf', label: 'Esporta in PDF', icon: 'download' as const, run: () => void exportPdf(conversation, notify) },
              { id: 'export', label: 'Esporta conversazione (Markdown)', icon: 'download' as const, run: () => exportConversation(conversation) },
              { id: 'export-page', label: 'Esporta come pagina da condividere (HTML)', icon: 'globe' as const, run: () => { void import('./conversation-page').then(({ exportConversationPage }) => exportConversationPage(conversation)); notify('Pagina scaricata: si apre offline e si condivide come file.'); } }
            ] : []),
            ...(slashCommands?.SLASH_COMMANDS ?? []).map((item) => ({ id: `s-${item.command}`, label: `Comando rapido: ${item.label}`, hint: `/${item.command}`, icon: item.icon, run: () => applySlash(item) })),
            { id: 'sidebar', label: sidebarHidden ? 'Mostra elenco' : 'Nascondi elenco', hint: 'Ctrl+B', icon: 'sidebar', run: toggleSidebar },
            { id: 'board', label: 'Lavagna: note, chat, file e immagini collegati', icon: 'board', run: () => transition(() => { setPage('board'); setSidebarOpen(false); }) },
    { id: 'search', label: 'Cerca nelle conversazioni', hint: 'Ctrl+Maiusc+K', icon: 'search', run: () => setSearchOpen(true) },
            { id: 'prefs', label: 'Impostazioni e preferenze', hint: 'Ctrl+,', icon: 'sliders', run: () => setSettingsOpen('general') },
            { id: 'focus', label: focusMode ? 'Esci dalla modalità focus' : 'Modalità focus (solo nucleo e messaggio)', hint: 'Ctrl+Maiusc+F', icon: 'focus', run: () => setFocusMode((on) => !on) },
            { id: 'keys', label: 'Scorciatoie da tastiera', hint: 'Ctrl+.', icon: 'keyboard', run: () => setShortcutsOpen(true) },
            ...(desktopBridge ? [
              { id: 'models', label: 'Modelli e motore locale', icon: 'sparkles' as const, run: () => setSettingsOpen('models') },
              { id: 'memory', label: 'Memoria: cosa ricorda NexusNXS', icon: 'memory' as const, run: () => setSettingsOpen('memory') },
              { id: 'system', label: 'Sistema e aggiornamenti', icon: 'classic' as const, run: () => setSettingsOpen('system') }
            ] : []),
          ]} /></Suspense>}
          {branchMap && branches > 1 && <Suspense key="branches" fallback={null}><BranchMap onPick={(id) => switchBranch(id)} onMerge={mergeBranches} onClose={() => setBranchMap(false)}
            onRemove={(id) => { if (id === activeId) switchBranch(family(id, getState()).find((item) => item.id !== id)!.id); platform.removeConversation(id); deleteConversation(id); }} /></Suspense>}
          {translating && <Suspense key="translate" fallback={null}><TranslateSheet initial={translating === true ? null : translating} onClose={() => setTranslating(null)} /></Suspense>}
          {projectSheet && <Suspense fallback={null}><ProjectSheet key={projectSheet} projectId={projectSheet} onClose={closeProjectSheet} notify={notify} /></Suspense>}
          {shortcutsOpen && <Suspense fallback={null}><Shortcuts onClose={() => setShortcutsOpen(false)} /></Suspense>}
          {settingsOpen && <Suspense key="settings" fallback={null}><Settings initialSection={settingsOpen} notify={notify} preferences={preferences} onClose={() => setSettingsOpen(false)} onCleared={() => notify('Dati locali e risposte di ripresa cancellati.')} /></Suspense>}
          {!paired && <Suspense fallback={null}><PairingScreen onPaired={() => { setPaired(true); notify('Dispositivo collegato.'); }} /></Suspense>}
        </AnimatePresence>

        {access !== 'open' && <div className="access-scene" role="status">{access === 'shut' && <h1>Non disponibile</h1>}</div>}
        {typeof desktopBridge?.windowAction === 'function' && <Suspense fallback={null}><section className="window-layer" aria-label="Comandi della finestra"><WindowControls /></section></Suspense>}
        <GpuWarmup />
        <Suspense fallback={null}><Tooltips /></Suspense>
        <Confirmations />
        {update.state && <Suspense fallback={null}><UpdateCard update={update} hidden={Boolean(toast) && update.state?.status !== 'installing'} /></Suspense>}
        <AnimatePresence>{memoryReview > 0 && !update.visible && !toast && !settingsOpen && (
          <m.div className="update-pill glass" role="status" initial={{ opacity: 0, y: -10, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -6, scale: 0.98 }} transition={{ type: 'spring', stiffness: 420, damping: 32 }}>
            <Icon name="memory" size={16} /><span>{memoryReview === 1 ? '1 ricordo della settimana da rivedere' : `${memoryReview} ricordi della settimana da rivedere`}</span>
            <button type="button" className="update-now" onClick={() => { setMemoryReview(0); setSettingsOpen('memory'); }}>Rivedi</button>
            <button type="button" className="icon-button small" aria-label="Più tardi" title="Più tardi" onClick={() => { setMemoryReview(0); try { localStorage.setItem('nxs.memory.reviewedAt', String(Date.now() - 6 * 86_400_000)); } catch { /* ricompare domani */ } }}><Icon name="close" size={15} /></button>
          </m.div>
        )}</AnimatePresence>
        <AnimatePresence>{toast && <m.div className="toast glass" role="alert" initial={{ opacity: 0, y: -10, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -6, scale: 0.98 }} transition={{ type: 'spring', stiffness: 420, damping: 32 }}>{toast}</m.div>}</AnimatePresence>
      </div>
    </MotionConfig></LazyMotion>
  );
}

/**
 * Riscaldamento GPU all'avvio: per pochi fotogrammi disegna, in 2 px quasi trasparenti, gli effetti che compaiono
 * solo mentre NexusNXS genera (aura e alone del composer, scia del ragionamento, testo scintillante, cursore).
 * Senza, Skia li compilava al primo invio di ogni avvio (3 programmi, ~30 ms nel processo GPU, misurato) e in quel
 * tempo nessun fotogramma usciva, nucleo compreso. La cache degli shader su disco non li conserva tra gli avvii.
 */
function GpuWarmup() {
  const [on, setOn] = useState(true);
  useEffect(() => { const timer = window.setTimeout(() => setOn(false), 900); return () => window.clearTimeout(timer); }, []);
  if (!on) return null;
  return (
    <div className="gpu-warmup" aria-hidden="true" inert>
      <div className="agent-trail" data-live="true"><span className="trail-toggle"><span className="trail-light" /><span className="shimmer">NexusNXS</span></span></div>
      <p className="thinking"><span className="dots"><i /><i /><i /></span>NexusNXS</p>
      <div className="composer" data-generating="true"><span className="composer-flow"><i /><i /></span></div>
      <ol className="thread" aria-busy="true"><li className="message assistant"><div className="markdown"><p>NexusNXS</p></div></li></ol>
    </div>
  );
}

/** Domanda dell'utente: copia, e modifica in linea di qualsiasi turno (Invio reinvia, Esc annulla). */
function UserTurn({ message, disabled, onResend }: { message: Message; disabled: boolean; onResend: (text: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(message.content);
  const [copied, setCopied] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const element = area.current;
    if (!editing || !element) return;
    element.style.height = 'auto';
    element.style.height = `${Math.min(element.scrollHeight, 320)}px`;
  }, [editing, text]);
  const submit = () => { const value = text.trim(); if (!value) return; setEditing(false); onResend(value); };
  return (
    <div className="user-turn" data-editing={editing}>
      {message.attachments?.length ? <ul className="attachment-list sent">{message.attachments.map((item) => (
        <li key={item.name} className="attachment"><Icon name={item.mime.startsWith('image/') ? 'image' : 'file'} /><span>{item.name}</span><small>{formatSize(item.size)}</small></li>
      ))}</ul> : null}
      {editing ? (
        <div className="edit-box glass">
          <textarea ref={area} value={text} autoFocus aria-label="Modifica il messaggio" onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); submit(); }
              else if (event.key === 'Escape') { event.preventDefault(); setEditing(false); setText(message.content); }
            }} />
          <div className="edit-actions">
            <button type="button" className="ghost" onClick={() => { setEditing(false); setText(message.content); }}>Annulla</button>
            <button type="button" className="primary-small" disabled={!text.trim() || disabled} onClick={submit}>Invia</button>
          </div>
        </div>
      ) : (
        <p className="bubble" title={timeLabel(message.createdAt)}>{message.voice && <Icon name="mic" size={16} />}{message.content}</p>
      )}
      {/* Restano al loro posto anche mentre arriva la risposta: se sparissero la pagina scatterebbe. */}
      {!editing && (
        <div className="turn-actions" inert={disabled}>
          <button type="button" className="icon-button small" aria-label={copied ? 'Copiato' : 'Copia messaggio'} onClick={async () => {
            try { await navigator.clipboard.writeText(message.content); setCopied(true); window.setTimeout(() => setCopied(false), 1400); } catch { /* clipboard negata */ }
          }}><Icon name={copied ? 'check' : 'copy'} size={17} /></button>
          <button type="button" className="icon-button small" aria-label="Modifica e reinvia" title="Modifica e reinvia" onClick={() => { setText(message.content); setEditing(true); }}><Icon name="pencil" size={17} /></button>
        </div>
      )}
    </div>
  );
}

/** Titolo della conversazione: clic per rinominare, Invio salva, Esc annulla. */
function TitleEditor({ conversation, disabled }: { conversation: Conversation; disabled: boolean }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(conversation.title);
  if (!editing) return (
    <h1 className="title"><button type="button" className="title-button" disabled={disabled} title="Rinomina" onClick={() => { setValue(conversation.title); setEditing(true); }}>{conversation.title}</button></h1>
  );
  const save = () => { rename(conversation.id, value); setEditing(false); };
  return <input className="title-input" value={value} autoFocus maxLength={80} aria-label="Nuovo titolo" onChange={(event) => setValue(event.target.value)} onBlur={save}
    onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); save(); } else if (event.key === 'Escape') { event.preventDefault(); setEditing(false); } }} />;
}

function ConversationList({ onPick, onEditProject, disabled, workspace }: { onPick: (id: string) => void; onEditProject: (id: string) => void; disabled: boolean; workspace: Workspace }) {
  const allConversations = useStore((state) => state.conversations);
  const pinned = useStore((state) => state.pinned);
  const activeId = useStore((state) => state.activeId);
  const projectView = useStore((state) => state.projectView);
  const projectOf = useStore((state) => state.projectOf);
  const workspaceOf = useStore((state) => state.workspaceOf);
  const projects = useStore((state) => state.projects);
  const project = projects.find((item) => item.id === projectView) ?? null;
  // Dentro un progetto si vedono tutte le sue chat; fuori, solo quelle dello spazio attivo (Chat o Codice).
  // Una chat appena aperta e ancora vuota non compare: entra in elenco con il primo messaggio.
  const conversations = useMemo(() => allConversations.filter((item) => item.messages.length > 0 && (projectView ? projectOf[item.id] === projectView
    : (workspaceOf[item.id] === 'code') === (workspace === 'code'))), [allConversations, projectOf, projectView, workspace, workspaceOf]);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ id: string; anchor: HTMLElement } | null>(null);
  const closeMenu = useCallback((refocus: boolean) => setMenu((current) => { if (refocus) current?.anchor.focus(); return null; }), []);
  const familyOf = useStore((state) => state.familyOf);
  // Una riga per conversazione: i suoi rami si aprono dalla mappa.
  const rows = useMemo(() => onePerFamily(conversations, (item) => item.id, familyOf, activeId), [activeId, conversations, familyOf]);
  const fixed = useMemo(() => rows.filter((item) => isPinned(item.id, { pinned, familyOf })).map((item) => item.id), [familyOf, pinned, rows]);
  const groups = useMemo(() => groupConversations(rows, fixed), [fixed, rows]);
  return (
    <>
      {project && (
        <div className="project-banner">
          <button type="button" className="icon-button small" aria-label="Tutte le conversazioni" title="Tutte le conversazioni" onClick={() => transition(() => openProject(null))}><Icon name="back" size={17} /></button>
          <span title={project.name}><Icon name="folder" size={16} />{project.name}</span>
          <button type="button" className="icon-button small" aria-label={`Istruzioni e file di ${project.name}`} title="Istruzioni e file" onClick={() => onEditProject(project.id)}><Icon name="sliders" size={16} /></button>
        </div>
      )}
      {/* Su schermi bassi la lista scorre: deve restare raggiungibile da tastiera anche se vuota. */}
      <nav className="conversation-list" aria-label="Cronologia" tabIndex={0}>
        {conversations.length === 0 && <p className="muted empty-list">{project ? 'Le chat aperte qui useranno istruzioni e file del progetto.' : 'Le tue chat appariranno qui.'}</p>}
        {groups.map((group) => (
          <section key={group.label} className="conversation-group" aria-label={group.label}>
            <h3>{group.label === 'Fissate' && <Icon name="pin" size={13} />}{group.label}</h3>
            {group.items.map((item) => (
              <div key={item.id} className="conversation" data-id={item.id} data-active={item.id === activeId} data-menu={menu?.id === item.id}>
                {renaming === item.id ? (
                  <input className="rename" autoFocus defaultValue={item.title} maxLength={80} aria-label="Nuovo titolo"
                    onBlur={(event) => { rename(item.id, event.currentTarget.value); setRenaming(null); }}
                    onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); } else if (event.key === 'Escape') { event.preventDefault(); setRenaming(null); } }} />
                ) : (
                  <button type="button" disabled={disabled} onClick={() => onPick(item.id)} title={item.title}>{item.title}</button>
                )}
                {renaming !== item.id && (
                  <button type="button" className="icon-button small row-more" aria-label={`Opzioni per ${item.title}`} title="Opzioni"
                    aria-haspopup="menu" aria-expanded={menu?.id === item.id} data-pinned={fixed.includes(item.id) || undefined}
                    onClick={(event) => { const anchor = event.currentTarget; setMenu((current) => current?.id === item.id ? null : { id: item.id, anchor }); }}>
                    <Icon name={fixed.includes(item.id) ? 'pin' : 'more'} size={16} />
                  </button>
                )}
              </div>
            ))}
          </section>
        ))}
      </nav>
      <AnimatePresence>{menu && (() => {
        const item = conversations.find((entry) => entry.id === menu.id);
        return item ? <Suspense key={item.id} fallback={null}><RowMenu anchor={menu.anchor} title={item.title} pinned={fixed.includes(item.id)} disabled={disabled} onClose={closeMenu}
          onPin={() => togglePin(item.id)} onRename={() => setRenaming(item.id)} onDelete={() => void leave([menu.anchor.closest('.conversation')], () => { for (const branch of family(item.id, getState())) { platform.removeConversation(branch.id); deleteConversation(branch.id); } })} /></Suspense> : null;
      })()}</AnimatePresence>
    </>
  );
}






/** Profilo in fondo a Orbita: da dove usi NexusNXS, stato del servizio e un menu con le impostazioni. */
function ProfileMenu({ status, onSettings, onShortcuts }: { status: ServiceStatus; onSettings: () => void; onShortcuts: () => void }) {
  const [open, setOpen] = useState(false);
  const [near, setNear] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  // L'anello accelera e rallenta senza mai saltare di posto.
  useEffect(() => { easeSpeed(root.current, status === 'preparing' || status === 'unknown' ? 3 : near || open ? 2.2 : 1, (animation) => animation.animationName === 'avatar-orbit'); }, [near, open, status]);
  const who = platform.kind === 'desktop' ? 'Questo dispositivo' : platform.kind === 'paired' ? 'Dispositivo collegato' : 'Ospite';
  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.stopPropagation(); setOpen(false); } };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', key, true);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', key, true); };
  }, [open]);
  const run = (action: () => void) => { setOpen(false); action(); };
  return (
    <div className="profile" ref={root} onPointerEnter={() => setNear(true)} onPointerLeave={() => setNear(false)}>
      <button type="button" className="profile-button" aria-haspopup="menu" aria-expanded={open} aria-label={`Profilo: ${who}, ${STATUS_LABEL[status]}`} title={who} onClick={() => setOpen((value) => !value)}>
        {/* Avatar-orbita: l'anello gira con lo stato del servizio, l'icona dice da dove stai usando NexusNXS. */}
        <span className="avatar" data-status={status} aria-hidden="true"><i className="avatar-ring" /><Icon name={platform.kind === 'desktop' ? 'classic' : platform.kind === 'paired' ? 'phone' : 'user'} size={16} /></span><span className="orbit-label">Profilo</span>
      </button>
      <AnimatePresence>
        {open && (
          <m.div className="profile-menu glass" role="menu" {...MENU}>
            <button type="button" role="menuitem" autoFocus onClick={() => run(onSettings)}><Icon name="sliders" size={18} />Impostazioni<kbd>Ctrl+,</kbd></button>
            <button type="button" role="menuitem" onClick={() => run(onShortcuts)}><Icon name="keyboard" size={18} />Scorciatoie<kbd>Ctrl+.</kbd></button>
          </m.div>
        )}
      </AnimatePresence>
    </div>
  );
}
