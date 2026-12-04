#!/usr/bin/env python3
"""Builds the single-page game: src/game.template.html with the sources inlined -> dist/index.html."""
import os
ROOT = os.path.dirname(os.path.abspath(__file__))
SRC, DIST = os.path.join(ROOT, 'src'), os.path.join(ROOT, 'dist')
read = lambda f: open(os.path.join(SRC, f), encoding='utf-8').read()
page = (read('game.template.html')
        .replace('%%ENGINE%%', read('engine.js'))
        .replace('%%QUESTIONS%%', read('questions.js')))
os.makedirs(DIST, exist_ok=True)
open(os.path.join(DIST, 'index.html'), 'w', encoding='utf-8').write(page)
print(f'dist/index.html written ({len(page) / 1e6:.2f} MB)')
