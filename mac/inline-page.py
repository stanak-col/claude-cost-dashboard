#!/usr/bin/env python3
"""
Replie le build Vite en un seul index.html.

L'app macOS sert cette page via un schéma d'URL personnalisé : sans requête
réseau pour les assets, il n'y a ni CORS ni chargement de module à négocier.
"""
import re
import sys
from pathlib import Path

dist = Path(sys.argv[1])
out = Path(sys.argv[2])
html = (dist / 'index.html').read_text(encoding='utf-8')

def read_asset(href: str) -> str:
    path = dist / href.lstrip('/')
    if not path.exists():
        sys.exit(f"asset introuvable : {path}")
    return path.read_text(encoding='utf-8')

# Le CSS d'abord, pour qu'il soit appliqué avant l'exécution du script.
def inline_css(match: re.Match) -> str:
    return f"<style>{read_asset(match.group(1))}</style>"

html, css_count = re.subn(
    r'<link[^>]+rel="stylesheet"[^>]+href="([^"]+)"[^>]*>', inline_css, html
)

def inline_js(match: re.Match) -> str:
    code = read_asset(match.group(1))
    # Une balise fermante dans une chaîne du bundle terminerait le script.
    code = code.replace('</script', '<\\/script')
    return f'<script type="module">{code}</script>'

html, js_count = re.subn(
    r'<script[^>]*src="([^"]+)"[^>]*></script>', inline_js, html
)

# Les préchargements de module pointeraient vers des fichiers absents.
html = re.sub(r'<link[^>]+rel="modulepreload"[^>]*>', '', html)

if css_count == 0 or js_count == 0:
    sys.exit(f"rien à replier (css={css_count}, js={js_count}) — le build a changé de forme")

out.write_text(html, encoding='utf-8')
print(f"index.html replié : {css_count} feuille(s), {js_count} script(s), {len(html) / 1024:.0f} Ko")
