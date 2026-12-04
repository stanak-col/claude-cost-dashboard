

## Git : jamais sur main (règle de Stan, 03/12/2026)

- Toujours une branche (`evo-…`, `bug-…`) et une PR sur GitHub (`gh pr create`). Stan fusionne. Jamais de commit ni d'envoi sur `main` : le crochet `.claude/hooks/garde-main.sh` bloque les tentatives.
- La CI doit être verte avant de demander la fusion : tests serveur sur GitHub Actions, tests de l'app sur l'exécuteur du Mac (seulement Mac allumé).
