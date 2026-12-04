#!/usr/bin/env python3
"""Builds the single-page game: src/game.template.html with the sources inlined -> dist/index.html.
Also copies static binary assets (e.g. the host character model) into dist/ as-is."""
import os, shutil
ROOT = os.path.dirname(os.path.abspath(__file__))
SRC, DIST, ASSETS = os.path.join(ROOT, 'src'), os.path.join(ROOT, 'dist'), os.path.join(ROOT, 'assets')
read = lambda f: open(os.path.join(SRC, f), encoding='utf-8').read()
page = (read('game.template.html')
        .replace('%%ENGINE%%', read('engine.js'))
        .replace('%%QUESTIONS%%', read('questions.js')))
os.makedirs(DIST, exist_ok=True)
open(os.path.join(DIST, 'index.html'), 'w', encoding='utf-8').write(page)
print(f'dist/index.html written ({len(page) / 1e6:.2f} MB)')
if os.path.isdir(ASSETS):
    for name in os.listdir(ASSETS):
        src_path, dst_path = os.path.join(ASSETS, name), os.path.join(DIST, name)
        shutil.copyfile(src_path, dst_path)
        print(f'dist/{name} copied ({os.path.getsize(dst_path) / 1e6:.2f} MB)')
