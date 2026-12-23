/**
 * @module web/CodeEnvironment
 * @description Dove lavora lo spazio Codice, come in Claude Code. Sul desktop: «Locale» su una cartella del computer
 * autorizzata (l'agente legge e modifica i file solo lì, sempre con anteprima e conferma) oppure «Cloud» sui soli
 * file del progetto. Sul web e sui dispositivi collegati: solo Cloud, con la cartella locale indicata come
 * funzione dell'app desktop. Caricato solo nello spazio Codice.
 */
import { AnimatePresence, m } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';
import { Icon } from './Icon';
import { useMenuPlacement } from './menu-placement';
import { desktopBridge } from './platform';

interface Folder { path: string; name: string; active: boolean }
type Bridge = { getWorkspace: () => Promise<Folder>; selectWorkspace: () => Promise<Folder>; clearWorkspace: () => Promise<Folder> };

const DESKTOP_URL = 'https://nexusnxs.com/desktop';

export function CodeEnvironment({ projectName, notify }: { projectName?: string | null; notify: (text: string) => void }) {
  const bridge = (desktopBridge && typeof (desktopBridge as Partial<Bridge>).getWorkspace === 'function') ? desktopBridge as unknown as Bridge : null;
  const [folder, setFolder] = useState<Folder | null>(null);
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => { if (bridge) void bridge.getWorkspace().then(setFolder).catch(() => setFolder(null)); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useMenuPlacement(open, root, '.code-env-menu');
  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.stopPropagation(); setOpen(false); } };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', key, true);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', key, true); };
  }, [open]);

  const local = Boolean(bridge && folder?.active);
  const label = local ? folder!.name : 'Cloud';
  const choose = async () => {
    if (!bridge) return;
    try { const next = await bridge.selectWorkspace(); setFolder(next); if (next.active) notify(`Lavoro in locale su «${next.name}».`); }
    catch (error) { notify(String((error as Error)?.message || 'Cartella non disponibile.')); }
    setOpen(false);
  };
  const toCloud = async () => {
    if (!bridge) return;
    try { setFolder(await bridge.clearWorkspace()); notify(projectName ? `Lavoro in cloud sui file di «${projectName}».` : 'Lavoro in cloud: nessuna cartella del computer è collegata.'); }
    catch { notify('Impossibile scollegare la cartella.'); }
    setOpen(false);
  };

  return (
    <div className="code-env" ref={root}>
      <button type="button" className="code-env-chip" data-local={local} aria-haspopup="menu" aria-expanded={open}
        aria-label={`Ambiente di lavoro: ${local ? `locale, cartella ${folder!.name}` : 'cloud'}`} onClick={() => setOpen((value) => !value)}>
        <Icon name={local ? 'folder' : 'cloud'} size={15} /><span>{label}</span><Icon name="chevron" size={13} />
      </button>
      <AnimatePresence>
        {open && (
          <m.div className="code-env-menu" role="menu" initial={{ opacity: 0, y: 6, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.98, transition: { duration: 0.12 } }} transition={{ type: 'spring', stiffness: 520, damping: 38 }}>
            <p className="code-env-title">Dove lavora Codice</p>
            <button type="button" role="menuitemradio" aria-checked={local} disabled={!bridge} onClick={choose}>
              <span className="code-env-icon"><Icon name="folder" size={17} /></span>
              <span className="code-env-text"><strong>Locale{local ? ` · ${folder!.name}` : ''}</strong>
                <small>{bridge ? (local ? 'Cambia cartella. L’agente legge e modifica solo qui, con anteprima e conferma.' : 'Scegli una cartella del computer: i file restano sul tuo PC.') : 'Disponibile nell’app desktop: lavora sui file del tuo computer.'}</small></span>
              {local && <Icon name="check" size={16} />}
            </button>
            <button type="button" role="menuitemradio" aria-checked={!local} onClick={bridge ? toCloud : () => setOpen(false)}>
              <span className="code-env-icon"><Icon name="cloud" size={17} /></span>
              <span className="code-env-text"><strong>Cloud</strong><small>{projectName ? `Usa istruzioni e file del progetto «${projectName}».` : 'Usa istruzioni e file del progetto aperto, sincronizzati ovunque.'}</small></span>
              {!local && <Icon name="check" size={16} />}
            </button>
            {!bridge && <a className="code-env-link" href={DESKTOP_URL} target="_blank" rel="noopener noreferrer"><Icon name="download" size={15} />Scarica l’app desktop</a>}
          </m.div>
        )}
      </AnimatePresence>
    </div>
  );
}
