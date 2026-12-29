"""Reads the files of the Minecraft for Windows that is installed on this computer. Only reads, never changes them."""
import json
import os
import re
import struct

GAME = r'C:\XboxGames\Minecraft for Windows\Content\data'
ENTRY = 256


def unpacked(path):
    """The files in one of the game's .brarchive containers, as name -> bytes."""
    data = open(path, 'rb').read()
    count = struct.unpack_from('<I', data, 8)[0]
    start = 16 + count * ENTRY
    files = {}
    for at in range(16, start, ENTRY):
        name = data[at + 1:at + 1 + data[at]].decode()
        offset, length = struct.unpack_from('<II', data, at + ENTRY - 8)
        files[name] = data[start + offset:start + offset + length]
    return files


def packs(kind):
    """The vanilla packs in the order the game stacks them, the newest last."""
    folder = os.path.join(GAME, kind)
    names = [name for name in os.listdir(folder) if re.fullmatch(r'vanilla(_[\d.]+)?', name)]
    return [os.path.join(folder, name) for name in sorted(names, key=lambda name: [int(part) for part in re.findall(r'\d+', name)])]


def every_file(kind, wanted):
    """Gives (path, bytes) for everything in the wanted folders, the newest packs last. The game adds the content of newer files to that of older ones."""
    for pack in packs(kind):
        for base, _, names in os.walk(pack):
            inside = re.sub(r'^\.?/?(__brarchive)?/?', '', os.path.relpath(base, pack).replace('\\', '/'))
            for name in sorted(names):
                is_packed = name.endswith('.brarchive')
                folder = f'{inside}/{name[:-len(".brarchive")]}'.lstrip('/') if is_packed else inside
                if not any(f'{folder}/'.startswith(f'{start}/') for start in wanted):
                    continue
                path = os.path.join(base, name)
                for inner, data in (unpacked(path) if is_packed else {name: open(path, 'rb').read()}).items():
                    if data:
                        yield f'{folder}/{inner}', data


def read_json(data):
    text = data.decode('utf-8-sig')
    text = re.sub(r'("(?:\\.|[^"\\])*")|//[^\n]*|/\*.*?\*/', lambda match: match.group(1) or '', text, flags=re.S)
    return json.loads(re.sub(r',(\s*[}\]])', r'\1', text), strict=False)
