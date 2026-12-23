/**
 * @module web/main
 * @description Ingresso della nuova web app: font locale, stile e montaggio React.
 */
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/geist';
import '@fontsource-variable/geist-mono';
import './styles.css';
import './print.css';
import { App } from './App';
import { applyAppearance, getAppearance } from './appearance';

// Aspetto scelto (accento, movimento, testo, densità) applicato prima del primo disegno: nessun lampo.
applyAppearance(getAppearance());

// Feedback al tocco caricato a parte: non pesa sull'avvio, arriva prima del primo tocco.
void import('./press').then(({ installPressFeedback }) => installPressFeedback()).catch(() => {});
void import('./icon-motion').then(({ installIconMotion }) => installIconMotion()).catch(() => {});
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
