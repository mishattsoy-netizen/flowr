# Sync (git)

Status: to be implemented in Slice 7 of `docs/plan-v0.1.md`.

- Engine: `src/lib/sync/git.ts` shells out to the system `git` binary (`GIT_TERMINAL_PROMPT=0`, no prompts).
- Scope: the whole vault except `.flowr/` (gitignored by `initVault`) and OS junk. `.gitignore` is written on vault init.
- Operations: `ensureRepo`, `setRemote`, `commitAll` (only when dirty, message `vault backup: YYYY-MM-DD HH:mm`), `pull` (`git pull --rebase --autostash`), `push` (`git push -u origin <branch>`, retry once after pull on non-fast-forward).
- Conflicts: never auto-resolved. `pull` aborts the rebase and returns the conflicting paths; the UI offers Keep local (`git checkout --ours` + continue) or Discard (abort).
- Auto mode: debounce on watcher events touching synced dirs + interval timer from `flowr.yaml sync.interval_min`; a mutex ensures one git operation at a time; one log line per operation in `.flowr/logs/sync.log`.
- State exposed to UI: `synced | pending | syncing | error | no-remote` plus ahead/behind/dirty/lastCommit.
