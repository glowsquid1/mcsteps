"""Makes the files in data/ from other folders on this PC. The site itself never runs this.

Usage: python tools/build_data.py
Run it again only when Minecraft adds blocks. It reads:
- the Construct add-on by ForestOfLight (MIT): baked block shapes and the block texture atlas
- Mojang's bedrock-samples: the lists of blocks and items, and their English names
- a Minecraft Java .jar: the item pictures, and the pictures of minecarts, boats, armor stands and end crystals
"""
import base64, gzip, io, json, os, re, zipfile
from PIL import Image

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DOWNLOADS = os.path.dirname(HERE)
CONSTRUCT = os.path.join(DOWNLOADS, 'construct-pull-request', 'packs')
SAMPLES = os.path.join(DOWNLOADS, 'bedrock-samples-v1.27.0.22-preview-min')
JAR = os.path.join(os.environ['APPDATA'], '.minecraft', 'versions', '26.2', '26.2.jar')
ITEM_FOLDER = 'assets/minecraft/textures/item/'

NAMES = {
    'normal_stone_slab': 'Stone Slab', 'silver_glazed_terracotta': 'Light Gray Glazed Terracotta', 'banner': 'Banner',
    'empty_map': 'Empty Map', 'filled_map': 'Map', 'potion': 'Potion', 'skeleton_skull': 'Skeleton Skull', 'cod': 'Raw Cod',
    'mutton': 'Raw Mutton', 'undyed_shulker_box': 'Shulker Box', 'oak_sign': 'Oak Sign', 'sugar_cane': 'Sugar Cane',
    'popped_chorus_fruit': 'Popped Chorus Fruit', 'turtle_scute': 'Turtle Scute', 'tropical_fish_bucket': 'Bucket of Tropical Fish',
    'cod_bucket': 'Bucket of Cod', 'salmon_bucket': 'Bucket of Salmon', 'pufferfish_bucket': 'Bucket of Pufferfish',
    'axolotl_bucket': 'Bucket of Axolotl', 'tadpole_bucket': 'Bucket of Tadpole', 'pink_petals': 'Pink Petals',
}
SMALL_WORDS = {'of', 'on', 'a', 'the', 'with', 'and'}
ICON_OF = {
    'clock': 'clock_00', 'compass': 'compass_16', 'lodestone_compass': 'compass_16', 'recovery_compass': 'recovery_compass_16',
    'crossbow': 'crossbow_standby', 'empty_map': 'map', 'enchanted_golden_apple': 'golden_apple', 'netherbrick': 'nether_brick',
    'ice_ball': 'snowball', 'zombie_pigman_spawn_egg': 'zombified_piglin_spawn_egg', 'frame': 'item_frame', 'glow_frame': 'glow_item_frame',
    'wooden_door': 'oak_door', 'written_book': 'written_book', 'poplar_sign': 'oak_sign', 'poplar_boat': 'oak_boat', 'poplar_chest_boat': 'oak_chest_boat',
}
NOT_FLAT = {'nether_brick', 'barrier', 'structure_void'}
POTION_COLORS = {
    'water': 0x385DC6, 'night_vision': 0xC2FF66, 'invisibility': 0xF6F6F6, 'leaping': 0xFDFF84, 'fire_resistance': 0xFF9900,
    'swiftness': 0x33EBFF, 'slowness': 0x8BAFE0, 'water_breathing': 0x98DAC0, 'healing': 0xF82423, 'harming': 0xA9656A,
    'poison': 0x87A363, 'regeneration': 0xCD5CAB, 'strength': 0xFFC700, 'weakness': 0x484D48, 'decay': 0x736156,
    'turtle_master': 0x8D82E6, 'slow_falling': 0xF3CFB9, 'wind_charging': 0xBDC9FF, 'weaving': 0x78695A, 'oozing': 0x99FFA3, 'infestation': 0x8C9B8C,
}


def js_value(text, name):
    start = text.index(f'export const {name} = ') + len(f'export const {name} = ')
    end = text.find('\nexport', start)
    body = text[start:end if end > 0 else len(text)].strip().rstrip(';')
    return json.loads(re.sub(r',\s*([\]}])', r'\1', body))


def read_names():
    names = {}
    for line in open(os.path.join(SAMPLES, 'resource_pack', 'texts', 'en_US.lang'), encoding='utf-8-sig'):
        key, equals, value = line.partition('=')
        if equals and not key.startswith('#'):
            names[key] = value.split('\t')[0].split('##')[0].strip()
    return names


def name_list(kind):
    path = os.path.join(SAMPLES, 'metadata', 'vanilladata_modules', f'mojang-{kind}.json')
    return [entry['name'].removeprefix('minecraft:') for entry in json.load(open(path, encoding='utf8'))['data_items']]


def title(item_id):
    return ' '.join(word if word in SMALL_WORDS else word.capitalize() for word in item_id.split('_'))


def names_that_differ(ids, lang):
    """Only names that can't be worked out from the id."""
    result = {}
    for item_id in ids:
        name = NAMES.get(item_id) or lang.get(f'item.{item_id}.name') or lang.get(f'tile.{item_id}.name')
        if item_id.startswith('music_disc_'):
            song = lang.get(f"item.record_{item_id[11:]}.desc")
            name = f'Music Disc ({song})' if song else name
        if name and name != title(item_id):
            result[item_id] = name
    return result


def tinted(image, color):
    red, green, blue = color >> 16, color >> 8 & 255, color & 255
    pixels = [(r * red // 255, g * green // 255, b * blue // 255, a) for r, g, b, a in image.getdata()]
    result = Image.new('RGBA', image.size)
    result.putdata(pixels)
    return result


def item_icons(ids):
    jar = zipfile.ZipFile(JAR)
    have = {name[len(ITEM_FOLDER):-4] for name in jar.namelist() if name.startswith(ITEM_FOLDER) and name.endswith('.png')}

    def picture(name):
        image = Image.open(io.BytesIO(jar.read(f'{ITEM_FOLDER}{name}.png'))).convert('RGBA')
        size = image.width
        return image.crop((0, 0, size, size)).resize((16, 16), Image.NEAREST)

    icons = {}
    for item_id in ids:
        source = ICON_OF.get(item_id, item_id)
        if source in have and item_id not in NOT_FLAT:
            icons[item_id] = picture(source)
    for part, bottle, overlay in (('potion', 'potion', 'potion_overlay'), ('splash_potion', 'splash_potion', 'potion_overlay'),
                                  ('lingering_potion', 'lingering_potion', 'potion_overlay'), ('arrow', 'tipped_arrow_base', 'tipped_arrow_head')):
        for effect, color in POTION_COLORS.items():
            image = tinted(picture(overlay), color)
            image.alpha_composite(picture(bottle)) if part != 'arrow' else None
            if part == 'arrow':
                base = picture(bottle)
                base.alpha_composite(image)
                image = base
            icons[f'{part}:{effect}'] = image
    columns = 32
    atlas = Image.new('RGBA', (columns * 16, (len(icons) + columns - 1) // columns * 16))
    places = {}
    for index, (item_id, image) in enumerate(sorted(icons.items())):
        atlas.paste(image, (index % columns * 16, index // columns * 16))
        places[item_id] = index
    return atlas, places


ENTITIES = 'assets/minecraft/textures/entity/'
WOODS = ['oak', 'spruce', 'birch', 'jungle', 'acacia', 'dark_oak', 'mangrove', 'bamboo', 'cherry', 'pale_oak']


def things_data(lang):
    """Pictures of what isn't a block, and how big and what every animal and mob is. js/things.js has the shapes."""
    jar = zipfile.ZipFile(JAR)
    picture = lambda name: Image.open(io.BytesIO(jar.read(f'{ENTITIES}{name}.png'))).convert('RGBA')
    # Below this row, all boats with a chest have the same chest.
    chest_top = 59
    parts = [(wood, picture(f'boat/{wood}')) for wood in WOODS] + [('ender_crystal', picture('end_crystal/end_crystal'))]
    atlas = Image.new('RGBA', (512, 272))
    places = {}
    for index, (name, image) in enumerate(parts):
        places[name] = [index % 4 * 128, index // 4 * 64]
        atlas.paste(image, tuple(places[name]))
    for name, image, place in (('armor_stand', picture('armorstand/armorstand'), [384, 128]), ('minecart', picture('minecart/minecart'), [448, 128]),
                               ('boat_chest', picture('chest_boat/oak').crop((0, chest_top, 64, 128)), [0, 192])):
        places[name] = place
        atlas.paste(image, tuple(place))
    sizes, names = {}, {}
    folder = os.path.join(SAMPLES, 'behavior_pack', 'entities')
    for file in sorted(os.listdir(folder)):
        text = re.sub(r'(?m)(^|\s)//.*$', '', open(os.path.join(folder, file), encoding='utf-8-sig').read())
        entity = json.loads(text)['minecraft:entity']
        name = entity['description']['identifier'].removeprefix('minecraft:')
        box = entity['components'].get('minecraft:collision_box')
        if box and 'minecraft:health' in entity['components']:
            sizes[name] = [box['width'], box['height']]
            if lang.get(f'entity.{name}.name', title(name)) != title(name):
                names[name] = lang[f'entity.{name}.name']
    buffer = io.BytesIO()
    atlas.save(buffer, 'PNG', optimize=True)
    return {'atlas': data_uri(buffer.getvalue()), 'places': places, 'sizes': sizes, 'names': names}


def data_uri(data):
    return 'data:image/png;base64,' + base64.b64encode(data).decode()


def write(name, text):
    with open(os.path.join(HERE, 'data', name), 'w', encoding='utf8', newline='\n') as file:
        file.write(text)
    print(name, len(text) // 1024, 'KB')


if __name__ == '__main__':
    models = open(os.path.join(CONSTRUCT, 'BP', 'scripts', 'blockModels.js'), encoding='utf8').read()
    blocks, items = name_list('blocks'), name_list('items')
    everything = sorted(set(blocks) | set(items) | {'written_book', 'frame', 'glow_frame'})
    atlas, places = item_icons(everything)
    game = {
        'faces': js_value(models, 'blockFaceData'),
        'models': js_value(models, 'blockModels'),
        'specs': {block: spec['props'] for block, spec in js_value(models, 'blockKeySpecs').items()},
        'names': names_that_differ(everything, read_names()),
        'blocks': blocks, 'items': items, 'icons': places,
    }
    packed = gzip.compress(json.dumps(game, separators=(',', ':'), ensure_ascii=False).encode(), 9, mtime=0)
    write('game-data.js', f'window.GAME_DATA="{base64.b64encode(packed).decode()}";\n')
    buffer = io.BytesIO()
    atlas.save(buffer, 'PNG', optimize=True)
    block_atlas = open(os.path.join(CONSTRUCT, 'RP', 'textures', 'particle', 'vanilla_block_atlas.png'), 'rb').read()
    write('things.js', f'window.THINGS={json.dumps(things_data(read_names()), separators=(",", ":"))};\n')
    write('pictures.js', f'window.BLOCK_ATLAS="{data_uri(block_atlas)}";\nwindow.ITEM_ATLAS="{data_uri(buffer.getvalue())}";\n')
