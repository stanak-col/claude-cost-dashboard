#!/bin/bash
# Garde de main (lot 3, 03/12/2026) : bloque tout « git push » vers main depuis une session Claude Code,
# sur le Mac comme dans les sessions cloud. Déterministe : lit la commande, refuse si elle vise main.
cmd=$(python3 -c 'import sys,json;print(json.load(sys.stdin).get("tool_input",{}).get("command",""))' 2>/dev/null)
printf '%s' "$cmd" | grep -qE 'git( -C [^ ]+)? push' || exit 0
br=$(git rev-parse --abbrev-ref HEAD 2>/dev/null)
if printf '%s' "$cmd" | grep -qE '(:| )(refs/heads/)?main( |$)' || { [ "$br" = main ] && ! printf '%s' "$cmd" | grep -qE 'push( -[a-z-]+)* [^ -][^ ]* [^ -]'; }; then
  echo "Bloqué par la garde de main : jamais d'envoi sur main. Créer une branche, la pousser, puis ouvrir une PR ; fusion par la skill fusion-auto ou par Stan." >&2
  exit 2
fi
exit 0
