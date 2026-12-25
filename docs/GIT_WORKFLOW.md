# Git workflow

## Repository scope

Il repository Git dell'applicazione è esclusivamente la directory `.AI`. Le
cartelle accanto (dati, modelli, toolchain) non gli appartengono e non devono
essere aggiunte tramite percorsi esterni, symlink o copie accidentali.

## Ciclo di lavoro sicuro

All'inizio di una sessione, dalla directory `.AI`:

```powershell
git pull --ff-only
git status --short --branch
```

`--ff-only` evita merge commit automatici inattesi. Prima di creare un commit:

```powershell
git status
git diff
git add <FILE_1> <FILE_2>
git diff --cached
git commit -m "<MESSAGGIO>"
git push
```

Preferire `git add` selettivo a `git add .`. Non aggiungere `.env`, credenziali,
modelli, cache, database, log, dati personali o documenti.

## Primo collegamento a GitHub privato

Dopo aver creato manualmente un repository GitHub privato vuoto:

```powershell
git remote add origin <PRIVATE_REPOSITORY_URL>
git branch -M main
git push -u origin main
```

Verificare sempre l'URL con `git remote -v` prima del push. Usare Git Credential
Manager o autenticazione SSH; non salvare token nei file del progetto.

## Conflitti

1. Non usare `reset --hard` o force push come prima risposta.
2. Salvare o committare il lavoro locale prima di integrare modifiche remote.
3. Eseguire `git fetch` e ispezionare la divergenza.
4. Risolvere ogni file mantenendo intenzionalmente il contenuto corretto.
5. Eseguire test e `git diff --check` prima del commit di risoluzione.
6. Chiedere una review se il conflitto riguarda sicurezza o configurazione.
