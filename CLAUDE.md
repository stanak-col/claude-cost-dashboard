

## Git : jamais sur main (règle de Stan, 03/12/2026)

- Toujours une branche (`evo-…`, `bug-…`) et une PR sur GitHub (`gh pr create`). Fusion par la skill `fusion-auto` quand tout est vérifié, sinon Stan arbitre. Jamais de commit ni d'envoi sur `main` : le crochet `.claude/hooks/garde-main.sh` bloque les tentatives.
- Pas de demande de fusion sur du code non vérifié : le code touché a été compilé ou lancé, par la session ou par un contrôle de la PR (`verification`, `serveur`, `mac`, Xcode Cloud), vert. Un contrôle absent n'est pas un contrôle vert. Session cloud : `bash .github/verifier.sh` avant de pousser.
- Si c'est impossible (Swift dans une session cloud, Mac éteint), la PR commence par « ⚠ Non vérifié : <quoi et pourquoi> », et la demande de fusion le répète.
- Exception : une PR qui reporte un changement déjà en service et vérifié sur le VPS (branches `maj-correctifs/AAAAMMJJ`) ; sa preuve est le relevé du VPS, cité dans la PR.