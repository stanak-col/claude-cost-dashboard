#!/usr/bin/env bash
# Vérification du code d'un dépôt hors Swift : Python, shell, JavaScript, TypeScript.
# Modèle DevKit (modeles/github/verifier.sh), copié tel quel dans .github/ de chaque dépôt.
#
#   .github/verifier.sh           fichiers changés par rapport à la branche cible (PR)
#   .github/verifier.sh --tout    tout le dépôt (main, rattrapage)
#
# Lancé dans une copie jetable : `npm run build` réécrit des fichiers (main.js des plugins).
# Swift n'est pas vérifiable sous Linux : signalé, laissé à mac.yml ou au Mac.
set -uo pipefail
cd "$(git rev-parse --show-toplevel)"

if [[ "${1:-}" == "--tout" ]]; then
    FICHIERS="$(git ls-files)"
else
    # Branche cible : celle de la PR sur GitHub, sinon la branche par défaut du dépôt.
    BASE="${GITHUB_BASE_REF:-$(git symbolic-ref --short refs/remotes/origin/HEAD 2>/dev/null | sed 's#^origin/##')}"
    FICHIERS="$(git diff --name-only --diff-filter=d "origin/${BASE:-main}...HEAD")"
fi
FICHIERS="$(grep -v -E '(^|/)node_modules/' <<<"$FICHIERS" || true)"
# Dossiers tiers figés à ne pas vérifier : un préfixe de chemin par ligne.
if [[ -f .github/verifier-ignore ]]; then
    while IFS= read -r p; do
        [[ -n "$p" && "$p" != \#* ]] && FICHIERS="$(grep -v -F -e "$p" <<<"$FICHIERS" || true)"
    done < .github/verifier-ignore
fi
ECHECS=0
echec() { echo "✘ $*"; ECHECS=$((ECHECS + 1)); }

export PYTHONPYCACHEPREFIX="$(mktemp -d)"
while IFS= read -r f; do
    [[ -f "$f" ]] || continue
    case "$f" in
        *.py)  python3 -m py_compile "$f" 2>/dev/null || echec "Python : $f" ;;
        *.sh)  if head -1 "$f" | grep -q zsh; then
                   if command -v zsh >/dev/null; then zsh -n "$f" 2>/dev/null || echec "zsh : $f"; fi
               else bash -n "$f" 2>/dev/null || echec "shell : $f"; fi ;;
        *.js|*.mjs|*.cjs) node --check "$f" 2>/dev/null || echec "JavaScript : $f" ;;
    esac
done <<<"$FICHIERS"

# TypeScript : chaque dossier à package.json touché se construit comme son auteur le construit.
DOSSIERS="$(grep -E '\.(ts|tsx|json|mjs)$' <<<"$FICHIERS" | while IFS= read -r f; do
    d="$(dirname "$f")"
    while [[ "$d" != "." && ! -f "$d/package.json" ]]; do d="$(dirname "$d")"; done
    [[ -f "$d/package.json" ]] && echo "$d"
done | sort -u)"
while IFS= read -r d; do
    [[ -n "$d" ]] || continue
    ( cd "$d"
      if [[ -f package-lock.json ]]; then npm ci --silent --ignore-scripts --no-audit --no-fund >/dev/null 2>&1
      else npm install --silent --ignore-scripts --no-audit --no-fund >/dev/null 2>&1; fi || exit 2
      # « typecheck » d'abord s'il existe : contrôle pur, sans export ni écriture de fichiers.
      if grep -q '"typecheck"' package.json; then npm run -s typecheck >/dev/null 2>&1
      elif grep -q '"build"' package.json; then npm run -s build >/dev/null 2>&1
      elif [[ -f tsconfig.json ]]; then npx -y -p typescript tsc --noEmit -p . >/dev/null 2>&1
      fi ) || echec "construction : $d (relancer « cd $d && npm run build » pour le détail)"
done <<<"$DOSSIERS"

N_SWIFT="$(grep -c '\.swift$' <<<"$FICHIERS" || true)"
[[ "$N_SWIFT" -gt 0 ]] && echo "ⓘ $N_SWIFT fichier(s) Swift non vérifié(s) ici : mac.yml ou le Mac"

N="$(grep -c -E '\.(py|sh|js|mjs|cjs|ts|tsx)$' <<<"$FICHIERS" || true)"
if [[ "$ECHECS" -gt 0 ]]; then echo "✘ $ECHECS échec(s) sur $N fichier(s) vérifiable(s)"; exit 1; fi
echo "✔ $N fichier(s) vérifiable(s), aucun échec"
