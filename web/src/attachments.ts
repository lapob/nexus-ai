/**
 * @module web/attachments
 * @description Validazione locale degli allegati. Ospiti pubblici: gli stessi limiti del gateway (2 file da 1,5 MB).
 * Telefono collegato al PC del proprietario: nessun limite di numero, solo il tetto tecnico della richiesta.
 */
import type { Attachment } from './api';

export interface AttachmentLimits { maxCount: number; maxBytes: number }

/** Ospiti pubblici: protezione del servizio condiviso. */
export const GUEST_LIMITS: AttachmentLimits = { maxCount: 2, maxBytes: 1_500_000 };
/** Proprietario dal telefono collegato: il corpo della richiesta privata arriva a 256 MiB (base64 ≈ +33%). */
export const OWNER_LIMITS: AttachmentLimits = { maxCount: Number.POSITIVE_INFINITY, maxBytes: 190 * 1024 * 1024 };

export const limitsFor = (kind: string): AttachmentLimits => kind === 'paired' ? OWNER_LIMITS : GUEST_LIMITS;

/** Documenti d'ufficio: in chat ne arriva il testo, letto qui; tradotti conservano l'impaginazione. */
export const OFFICE = /\.(?:docx|pptx|xlsx|odt|odp|ods)$/i;

export const ACCEPT = 'image/jpeg,image/png,image/webp,application/pdf,text/*,.docx,.pptx,.xlsx,.odt,.odp,.ods,.md,.csv,.tsv,.log,.json,.xml,.yaml,.yml,.js,.ts,.tsx,.py,.java,.c,.cpp,.cs,.go,.rs,.sql,.sh,.ps1,.toml,.srt,.vtt,.tex';

/** `original`: il documento d'ufficio da cui viene il testo, per tradurlo com'è. */
export interface Pending extends Attachment { id: string; preview?: string; original?: File }

export function formatSize(bytes: number): string {
  return bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
