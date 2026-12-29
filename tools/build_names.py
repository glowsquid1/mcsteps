"""Writes data/names/<language>.js: what Minecraft itself calls every item, block and animal in the site's other languages.

Run with: python -B tools/build_names.py
"""
import json
import os
import re
import subprocess
from collections import Counter

from bedrock_files import packs

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
LANGUAGES = {'es': 'es_ES', 'pt-BR': 'pt_BR', 'fr': 'fr_FR', 'de': 'de_DE', 'ru': 'ru_RU', 'ja': 'ja_JP', 'zh-CN': 'zh_CN'}
KINDS = ('tile.', 'item.', 'entity.', 'potion.', 'tipped_arrow.', 'enchantment.', 'trim_')
ALWAYS = re.compile(r'(trim_\w+\.\w+|item\.record)\.name')
# The site's own name, and what the game calls it.
SAME_AS = {
    'Splash Potion': 'potion.mundane.splash.name', 'Trip Wire': 'item.string.name', 'Smooth Quartz': 'tile.quartz_block.smooth.name',
    'Petrified Oak Slab': 'tile.wooden_slab.oak.name', 'Zombie Pigman Spawn Egg': 'item.spawn_egg.entity.zombie_pigman.name',
}


def read(folder, language):
    texts = {}
    path = os.path.join(folder, 'texts', f'{language}.lang')
    if os.path.exists(path):
        for line in open(path, encoding='utf-8-sig'):
            key, equals, value = line.partition('=')
            if equals and key.startswith(KINDS):
                texts[key] = value.split('\t')[0].split('##')[0].strip()
    return texts


def all_texts(language):
    texts = {}
    for folder in packs('resource_packs'):
        texts.update(read(folder, language))
    return texts


def keys_of(name, by_name):
    """Where the game has this name. The shorter ones are about the same thing in other words."""
    boat = re.fullmatch(r'(.+) Chest (Boat|Raft)', name)
    other = SAME_AS.get(name)
    return [other] if other else by_name.get((f'{boat[1]} {boat[2]} with Chest' if boat else name).lower(), [])


def main():
    english = all_texts('en_US')
    by_name = {}
    for key, text in english.items():
        by_name.setdefault(text.lower(), []).append(key)
    listed = subprocess.run(['node', os.path.join(ROOT, 'tools', 'names_used.js')], capture_output=True, check=True, encoding='utf8').stdout
    names = set(json.loads(listed)) | {text for key, text in english.items() if ALWAYS.fullmatch(key)}
    missing = sorted(name for name in names if not keys_of(name, by_name) and not re.match(r'Element \d|Hard |Music Disc \(|Light Block \d', name))
    print(len(names), 'names. Only in English:', ', '.join(missing))
    os.makedirs(os.path.join(ROOT, 'data', 'names'), exist_ok=True)
    for code, language in LANGUAGES.items():
        texts = all_texts(language)
        found = {}
        for name in sorted(names):
            candidates = [texts[key] for key in keys_of(name, by_name) if texts.get(key)]
            if candidates:
                found[name] = Counter(candidates).most_common(1)[0][0]
        for level in range(16):
            if 'Light Block' in found:
                found[f'Light Block {level}'] = f"{found['Light Block']} {level}"
        different = {name: text for name, text in found.items() if text != name}
        with open(os.path.join(ROOT, 'data', 'names', f'{code}.js'), 'w', encoding='utf8', newline='\n') as file:
            file.write(f'App.addLanguage({json.dumps(code)}, {{ names: {json.dumps(different, ensure_ascii=False, separators=(",", ":"))} }});\n')
        print(code, len(different), 'names')


main()
