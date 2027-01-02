# How the code is organized

The apps show, the service thinks. The Windows app and the web app share one interface.

| Folder | What it holds |
| --- | --- |
| `web/src` | the interface shared by the Windows app and the web app |
| `web/i18n` | the translations and the build step that applies them |
| `src/application` | use cases, and the contracts between interface and services |
| `src/ai` | language and image models, interchangeable |
| `src/research` | when fresh information is needed, and from which sources |
| `src/voice` | listening and speaking |
| `src/agents` | actions on the computer: proposed, shown, approved |
| `src/remote` | requests from the apps |
| `src/infrastructure` | operating system, storage, windows |
| `android` | the owner's companion for phone and watch |
| `tests` | automated tests |

## Principles

- The model proposes, the person decides.
- What is public never meets what is private.
- One source for each thing: one interface, one core, one set of motion rules.
- Interface texts are written in Italian in the source and translated at build time. To add or fix a language, edit its
  file in `web/i18n/lang`; the tests check that nothing is missing.
