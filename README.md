# Dashboard de coût des conversations Claude

Outil local qui chiffre les conversations Claude Code et Cowork à partir des
transcripts déjà présents sur la machine, et les présente dans un dashboard web.

Les transcripts journalisent, pour chaque réponse d'assistant, le bloc `usage`
renvoyé par l'API : les compteurs sont donc exacts, pas estimés. Sur les données
actuelles, ~1,25 Go de transcripts se réduisent à un agrégat de 340 Ko.

## Mise en route

### App macOS

```bash
./build-app.sh
```

Fabrique « Coût Claude.app » et l'installe dans `/Applications` : double-clic,
fenêtre native, données rescannées à chaque lancement (⌘R pour rafraîchir).
L'app embarque le dashboard replié en un seul fichier et le scanner empaqueté en
un module ; elle a besoin d'un Node 20+ sur la machine, qu'elle localise
elle-même — une app lancée depuis le Finder n'héritant pas du `PATH` du shell,
Homebrew et nvm sont cherchés explicitement.

Données et configuration vivent dans
`~/Library/Application Support/Coût Claude/` (menu « Ouvrir le dossier de
données », ⌘D).

### En développement

```bash
npm install
npm run scan
npm run dev
```

Le dashboard s'ouvre sur `http://localhost:5180`.

| Commande | Effet |
|---|---|
| `npm run scan` | Lit les transcripts et écrit `data/usage.json`. Incrémental. |
| `npm run scan -- --full` | Ignore le cache et repart de zéro. |
| `npm run watch` | Rescanne à chaque écriture dans un transcript. |
| `npm run validate` | Calibre la tarification contre l'oracle du SDK (voir plus bas). |
| `npm run stats` | Le résumé, dans le terminal. |
| `npm run export` | Exporte les agrégats en CSV dans `data/`. |
| `npm run dev` | Sert le dashboard. |
| `./build-app.sh` | Construit et installe l'app macOS. |

`npm run scan` calcule toujours la calibration : la vue Validation n'est jamais
vide, et `validate` ne fait qu'en rapporter le détail avec un code de sortie.

## Sources

| Source | Chemin |
|---|---|
| Claude Code | `~/.claude/projects/<projet>/<sessionId>.jsonl` |
| Cowork | `~/Library/Application Support/Claude/local-agent-mode-sessions/<compte>/<workspace>/local_<agent>/audit.jsonl` |

Les transcripts sont ouverts **en lecture seule** et ne sont jamais modifiés.

## Les écrans

**Aujourd'hui** ouvre l'app : coût du jour, écart à hier et à la moyenne des sept
derniers jours, rang de la journée dans l'historique, puis le coût heure par
heure et une courbe de cumul comparée à hier et à la moyenne récente — pour
savoir, à 16 h, si on est au-dessus de son rythme habituel.

Les autres écrans — vue d'ensemble, projets, sessions, cache, modèles,
validation — partagent un **sélecteur de période** en haut à droite :
préréglages à un clic, et un mini calendrier derrière « Période
personnalisée… », qui signale d'un point les jours porteurs d'activité. Le
scanner produit une maille journalière ventilée selon toutes les dimensions ;
le dashboard la recombine pour la période choisie, donc changer de période ne
relance aucun scan.

Tous les tableaux sont **triables par colonne, filtrables par facette et
cherchables** (recherche insensible à la casse et aux accents), avec en-tête
collant et pagination.

Chaque coût est donné **en dollars et en tokens** — dans les tuiles, les
tableaux, les barres et les infobulles. Les tokens sont en notation compacte :
`847`, `45k`, `1,1M`, `6,57Md` (une décimale seulement quand la mantisse est
inférieure à dix).

## Comparatif avec l'abonnement

`config.json`, créé au premier scan, accepte le coût mensuel de l'abonnement :

```json
{ "subscriptionMonthlyUsd": 200 }
```

La vue d'ensemble affiche alors le multiplicateur de valeur, mois par mois.

## Comment le coût est calculé

Trois pièges, tous vérifiés sur les données réelles.

**Le dédoublonnage.** Une même réponse est journalisée une fois par bloc de
contenu — jusqu'à sept fois — avec un `usage` cumulatif à chaque ligne. Sommer
les lignes brutes double la facture : 2,09× sur les données actuelles. Le
dédoublonnage se fait par `message.id`, en gardant l'occurrence la plus lourde,
sur l'union de tous les fichiers (une reprise de session recopie des lignes d'un
transcript à l'autre). Attention : la clé `(message.id, uuid)` ne dédoublonne
rien, l'`uuid` étant unique par ligne.

**Le TTL du cache.** Une écriture de cache en TTL 1 h coûte 2× le prix d'entrée,
contre 1,25× en TTL 5 min. Ici, ~100 % des écritures sont en TTL 1 h. On lit donc
toujours `usage.cache_creation.ephemeral_{5m,1h}_input_tokens` plutôt que le
total agrégé.

**La table tarifaire.** Dans `src/pricing/models.json`, éditable sans recompiler.
Multiplicateurs sur le prix d'entrée : lecture 0,1× (0,025× pour Fable 5.1, 0,05× pour Opus 5.5),
écriture 1,25× / 2× selon le TTL. Le mode fast (Opus 5.5 / 5 / 4.8, tarif doublé) est
câblé et détecté via `usage.speed`.

## La calibration, et sa limite

Cowork publie dans ses enregistrements `result` le coût que le SDK s'attribue
(`total_cost_usd`) : c'est la seule référence externe disponible — Claude Code
n'en fournit aucune. `npm run validate` en tire deux mesures :

- **Reproduction exacte.** Sur les 97 enregistrements dont les écritures sont en
  TTL 5 min seul, la table tarifaire reproduit le coût du SDK à **0,0000 %**.
  C'est la preuve que les tarifs de base sont justes.
- **Périmètre Cowork complet.** Le calcul par message, lui conscient du TTL,
  arrive **17,8 % en dessous** du total de l'oracle. L'écart est négatif : des
  requêtes facturées manquent aux transcripts — tours délégués à des sous-agents
  consignés ailleurs, requêtes de compaction, modèles `<synthetic>`. La vue
  Validation affiche cet écart et les sessions qui y contribuent le plus, plutôt
  que de le masquer.

Autrement dit : les tarifs sont certifiés, la couverture des transcripts ne l'est
pas entièrement. Le total affiché est un plancher.

## Confidentialité

`data/` et `config.json` ne sortent pas de la machine, et `data/` est ignoré par
git. L'agrégat ne contient que des compteurs, des chemins de projet, des
identifiants et des **libellés de session** — le titre attribué par Claude Code,
ou les 100 premiers caractères du premier prompt pour Cowork. Aucun autre contenu
de conversation n'y figure. Les transcripts couvrant des dossiers clients, ne
pas commiter `data/`.

## Découpage des journées

Les horodatages des transcripts sont en UTC. Ils sont convertis en **heure
locale** avant d'être découpés en journées : sans cela, une session d'une heure
du matin serait comptée la veille — ce qui se voit immédiatement sur une vue
« Aujourd'hui ».

## Structure

```
src/pricing/      table tarifaire et calcul du coût
src/derive.ts     recombinaison des journées sur une période (partagé CLI / web)
src/scan/         lecture des transcripts, dédoublonnage, agrégation, CLI
src/scan/sources/ un dialecte par source
web/              dashboard Vite + React + Recharts
mac/              coquille AppKit + WKWebView, icône, repliage de la page
build-app.sh      fabrique et installe l'app macOS
data/             agrégats et cache de scan (hors git)
```
