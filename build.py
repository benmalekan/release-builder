"""Builds index.html, the Release Master tool, from the files in src/ and vendor/.

Run:  python3 build.py
Output: index.html (a single self-contained page; nothing it does leaves the user's computer).
"""
import json, pathlib

ROOT = pathlib.Path(__file__).resolve().parent
read = lambda p: (ROOT / p).read_text(encoding='utf-8')

state = json.loads(read('src/state.json'))
reset, css, js = read('src/reset.css').strip(), read('src/style.css'), read('src/builder.js')
pdflib, docxlib = read('vendor/pdfmake.min.js'), read('vendor/docx.iife.js')
for name, text in (('pdfmake', pdflib), ('docx', docxlib), ('builder', js)):
    assert '</script' not in text, f'{name} contains a closing script tag'

fonts = ('<link id="fonts" rel="stylesheet" href="https://fonts.googleapis.com/css2?'
         'family=EB+Garamond:ital,wght@0,400;0,500;0,600;1,400&display=swap">')
st = json.dumps(state, ensure_ascii=False).replace('<', '\\u003c')
html = ('<!doctype html><html><head><meta charset=utf8>'
        '<meta name=viewport content="width=device-width,initial-scale=1,viewport-fit=cover">'
        f'<style>{reset}</style></head><body>'
        f'<title>Release Master</title><meta name="claude:viewport-fit-sides" content="cover">{fonts}'
        f'<style id="css">{css}</style><div id="root"></div>'
        '<div id="note" role="tooltip" hidden><button type="button" class="x" aria-label="Close explanation">Close</button>'
        '<span class="nk"></span><span class="nb"></span></div>'
        f'<script type="application/json" id="state">{st}</script>'
        f'<script id="pdflib">{pdflib}</script><script id="docxlib">{docxlib}</script>'
        f'<template id="skel-reset">{reset}</template><script id="main">{js}</script></body></html>')
(ROOT / 'index.html').write_text(html, encoding='utf-8')
print(f'Built index.html ({len(html) // 1024} KB)')
