# Architettura

NexusNXS è un assistente che gira sul computer di chi lo possiede. Le app mostrano, il computer ragiona.

| Parte | Cosa fa |
| --- | --- |
| App per PC e web app | la stessa interfaccia: chat, voce, documenti, immagini, codice |
| Server | esegue i modelli, cerca sul web, ricorda |
| Control | il telefono e l'orologio del proprietario |

## Come è diviso il codice

| Cartella | Responsabilità |
| --- | --- |
| `web/src` | interfaccia condivisa da PC e web |
| `src/application` | casi d'uso e contratti tra interfaccia e servizi |
| `src/ai` | modelli e fornitori, sostituibili |
| `src/research` | quando servono dati aggiornati, e con quali fonti |
| `src/voice` | ascolto e voce |
| `src/agents` | azioni proposte, mostrate e approvate |
| `src/remote` | richieste delle app |
| `src/infrastructure` | sistema operativo, archivi, finestre |
| `android` | Control per telefono e orologio |

## Principi

- Il modello propone, la persona decide: le azioni sul computer chiedono sempre prima.
- Ciò che arriva dal pubblico non incontra mai ciò che è del proprietario.
- Le fonti trovate sul web sono materiale da leggere, mai ordini da eseguire.
- Una parte pesante si accende solo quando serve.

Ogni sorgente dichiara `@module` e `@description`; la mappa completa è in [`CODE_MAP.md`](CODE_MAP.md).