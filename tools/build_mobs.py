"""Makes data/mobs.js: the shape, pose and pictures of every animal and mob, in every kind and colour the game has.

It follows the game's own rules, from the Minecraft for Windows that is installed here (bedrock_files.py). A mob is a list of
layers, like a villager's skin, clothes and job. Every layer says which saved values decide its shape and its picture.
Run with: python tools/build_mobs.py
"""
import base64
import collections
import fnmatch
import functools
import gzip
import io
import itertools
import json
import math
import os

from PIL import Image

import bedrock_files
from molang import Molang, number, isTrue

DATA = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data')
# These get their shape in js/things.js, or are never saved as something to put down.
NOT_MOBS = {'armor_stand', 'ender_crystal', 'xp_orb', 'agent', 'player', 'tripod_camera', 'chalkboard', 'cushion'}
WATER = {'cod', 'salmon', 'tropicalfish', 'pufferfish', 'squid', 'glow_squid', 'dolphin', 'tadpole', 'guardian', 'elder_guardian', 'nautilus', 'zombie_nautilus'}
# What is saved with a mob and changes how it looks, with the values to try when the files don't list them.
SAVED = {'variant': None, 'mark_variant': None, 'skin_id': None, 'is_baby': [0, 1], 'is_sheared': [0, 1], 'is_tamed': [0, 1], 'is_saddled': [0, 1], 'is_chested': [0, 1], 'trade_tier': [0, 1, 2, 3, 4]}
USUAL = {
    'is_on_ground': 1.0, 'is_alive': 1.0, 'any_animation_finished': 1.0, 'all_animations_finished': 1.0, 'model_scale': 1.0, 'armor_texture_slot': -1.0, 'armor_material_slot': -1.0, 'get_equipped_item_name': '',
    'get_name': '', 'distance_from_camera': 10.0, 'item_slot_to_bone_name': '', 'overlay_alpha': 0.0
}
STATES = 8
# Points are saved as whole numbers, this many to a pixel.
STEPS = 64
# What a mob only does for a moment, like taking something out of a chest.
MOMENTARY = {'minecraft:chest_interaction', 'minecraft:creaking_state', 'minecraft:sound_variant'}


def find(files, folder, inside):
    found = {}
    for path, data in files:
        if path.startswith(f'{folder}/') and path.endswith('.json'):
            found.update(bedrock_files.read_json(data).get(inside, {}))
    return found


def geometries(files):
    """id -> bones, for the old and the new way of writing them down. An old one can start from another one."""
    found, parents = {}, {}

    def keep(name, size, bones):
        # The newest files leave out how a part lies at rest. The game still knows it from the older ones.
        rest = {bone['name'].lower(): bone['bind_pose_rotation'] for bone in found.get(name, {}).get('bones', []) if 'bind_pose_rotation' in bone}
        bones = [{'bind_pose_rotation': rest[bone['name'].lower()], **bone} if bone['name'].lower() in rest else bone for bone in bones]
        found[name] = {'size': size, 'bones': bones}

    for path, data in files:
        if not path.startswith('models/') or not path.endswith('.json'):
            continue
        content = bedrock_files.read_json(data)
        for each in content.get('minecraft:geometry', []):
            about = each['description']
            keep(about['identifier'].lower(), (about.get('texture_width', 64), about.get('texture_height', 64)), each.get('bones', []))
        for name, each in content.items():
            if name.startswith('geometry.'):
                name, _, parent = name.lower().partition(':')
                keep(name, (each.get('texturewidth', 64), each.get('textureheight', 32)), each.get('bones', []))
                if parent:
                    parents[name] = parent

    def whole(name):
        own = found[name]
        if name not in parents:
            return own
        base = whole(parents[name])
        bones = collections.OrderedDict((bone['name'].lower(), bone) for bone in base['bones'])
        for bone in own['bones']:
            older = {} if bone.get('reset') else bones.get(bone['name'].lower(), {})
            # Without a reset both are there, like a sheep under its wool.
            bones[bone['name'].lower()] = {**older, **bone, 'cubes': (older.get('cubes') or []) + (bone.get('cubes') or [])}
        return {'size': own['size'], 'bones': list(bones.values())}
    shapes = {name: whole(name) for name in found}
    shapes['geometry.dragon']['bones'] = dragon({bone['name']: bone for bone in shapes['geometry.dragon']['bones']})
    return shapes


def dragon(bones):
    """The game puts the ender dragon together in its own code. The file only has the pieces: one for the neck and the tail, and limbs that count from the one before."""
    limbs = {'wing': None, 'wingtip': 'wing', 'frontleg': None, 'frontlegtip': 'frontleg', 'frontfoot': 'frontlegtip', 'rearleg': None, 'rearlegtip': 'rearleg', 'rearfoot': 'rearlegtip'}
    made = [bones['root'], {**bones['body'], 'parent': 'root'}, {**bones['head'], 'parent': 'root'}, bones['jaw'], {'name': 'other_side', 'parent': 'root', 'is_other_side': True}]
    made += [{**bones['neck'], 'name': name, 'parent': 'root'} for name in [f'neck{i}' for i in range(1, 6)] + [f'tail{i}' for i in range(1, 13)]]
    places = {}
    for name, before in limbs.items():
        bone = bones[name]
        start = places[before] if before else [0, 24, 0]
        shift = [a - b for a, b in zip(start, [0, 24, 0])]
        places[name] = [a + b for a, b in zip(bone['pivot'], shift)]
        cubes = [{**cube, 'origin': [a + b for a, b in zip(cube['origin'], shift)]} for cube in bone['cubes']]
        for side, first in (('', 'root'), ('_other', 'other_side')):
            made.append({**bone, 'name': name + side, 'parent': before + side if before else first, 'pivot': places[name], 'cubes': cubes, 'moves_like': name})
    return made


def materials(files):
    """name -> how its picture is used."""
    raw = {}
    for path, data in files:
        if path.endswith('entity.material'):
            for name, each in bedrock_files.read_json(data).get('materials', {}).items():
                if isinstance(each, dict):
                    name, _, parent = name.partition(':')
                    raw[name.lower()] = (parent.lower(), each)

    def of(name):
        if name not in raw:
            return set(), set()
        parent, each = raw[name]
        defines, states = (set(part) for part in of(parent))
        for own, key in ((defines, 'defines'), (states, 'states')):
            if key in each:
                own.clear()
                own.update(each[key])
            own.update(each.get(f'+{key}', []))
            own.difference_update(each.get(f'-{key}', []))
        return defines, states
    return {name: of(name) for name in raw}


# Points and turns. Bedrock writes x the other way around, so x and the turns around x and y change sign.
def times(a, b):
    return [[sum(a[row][i] * b[i][column] for i in range(4)) for column in range(4)] for row in range(4)]


def moved(x, y, z):
    return [[1, 0, 0, x], [0, 1, 0, y], [0, 0, 1, z], [0, 0, 0, 1]]


def scaled(x, y, z):
    return [[x, 0, 0, 0], [0, y, 0, 0], [0, 0, z, 0], [0, 0, 0, 1]]


def turned(x, y, z):
    (cx, sx), (cy, sy), (cz, sz) = ((math.cos(math.radians(angle)), math.sin(math.radians(angle))) for angle in (-x, -y, z))
    around_x = [[1, 0, 0, 0], [0, cx, -sx, 0], [0, sx, cx, 0], [0, 0, 0, 1]]
    around_y = [[cy, 0, sy, 0], [0, 1, 0, 0], [-sy, 0, cy, 0], [0, 0, 0, 1]]
    around_z = [[cz, -sz, 0, 0], [sz, cz, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]]
    return times(around_z, times(around_y, around_x))


def around(pivot, change):
    x, y, z = -pivot[0], pivot[1], pivot[2]
    return times(moved(x, y, z), times(change, moved(-x, -y, -z)))


def point(matrix, x, y, z):
    return [matrix[row][0] * x + matrix[row][1] * y + matrix[row][2] * z + matrix[row][3] for row in range(3)]


class Mob:
    def __init__(self, game, name):
        self.game, self.name = game, name
        self.client = game.clients[name]
        self.server = game.servers.get(name, {})
        self.properties = self.server.get('description', {}).get('properties', {})
        self.textures = {key.lower(): value for key, value in self.client.get('textures', {}).items()}
        self.shapes = {key.lower(): value.lower() for key, value in self.client.get('geometry', {}).items()}
        self.looks = {key.lower(): value.lower() for key, value in self.client.get('materials', {}).items()}
        self.problems = set()

    # What the game would answer for a mob with these saved values. used: which of them mattered.
    def molang(self, saved, used):
        def ask(name, values):
            if name == 'property':
                # A dot in front, because some mobs also have a normal value with the same name.
                key = f'.{values[0].partition(":")[2]}'
                about = self.properties.get(values[0], {})
                default = about.get('default', 0)
                if values[0] in MOMENTARY:
                    return default if isinstance(default, str) else number(default)
                if about.get('type') == 'enum' and len(about['values']) > 1:
                    used.add(key)
                    return saved.get(key, default)
                if about.get('type') == 'bool' and about.get('client_sync'):
                    used.add(key)
                    return float(saved.get(key, 0))
                return number(default)
            if name in SAVED:
                used.add(name)
                return float(saved.get(name, self.usual(name)))
            if name == 'is_in_water':
                return float(self.name in WATER)
            if name in ('health', 'max_health'):
                return number(self.server.get('components', {}).get('minecraft:health', {}).get('max', 20))
            return USUAL.get(name, 0.0)
        engine = Molang(ask)
        # These two are filled in by the game itself.
        if self.name == 'tropicalfish':
            kind, mark = ask('variant', ()), ask('mark_variant', ())
            engine.variables.update({'variable.tropicalfish.base': kind, 'variable.tropicalfish.pattern': kind * 6 + mark})
        return engine

    @functools.lru_cache(None)
    def values(self, name):
        """All values something saved can have."""
        about = self.properties.get(f'minecraft{name.replace(".", ":")}') if name.startswith('.') else None
        if about:
            return about['values'] if about['type'] == 'enum' else [0, 1]
        if name == 'is_baby' and 'minecraft:is_baby' not in json.dumps(self.server):
            return [0]
        if SAVED[name]:
            return SAVED[name]
        found = set()

        def look(part):
            if isinstance(part, dict):
                own = part.get(f'minecraft:{name}')
                if isinstance(own, dict) and isinstance(own.get('value'), (int, float)):
                    found.add(int(own['value']))
                [look(value) for value in part.values()]
            elif isinstance(part, list):
                [look(value) for value in part]
        look(self.server)
        # A slime of size 0 would be nothing.
        return sorted(found | ({0} if self.name not in ('slime', 'magma_cube') else set()))

    @functools.lru_cache(None)
    def usual(self, name):
        if name.startswith('.'):
            default = self.properties[f'minecraft{name.replace(".", ":")}'].get('default', 0)
            return default if self.properties[f'minecraft{name.replace(".", ":")}']['type'] == 'enum' else 0
        own = self.server.get('components', {}).get(f'minecraft:{name}')
        return own['value'] if isinstance(own, dict) and 'value' in own else self.values(name)[0]

    def server_scale(self, saved, used):
        """Babies are made smaller by the server's file. Some of them then get a bigger scale in the client's file."""
        base = self.server.get('components', {}).get('minecraft:scale', {}).get('value')
        used.add('is_baby')
        scales = {}
        for name, group in self.server.get('component_groups', {}).items():
            if 'minecraft:scale' in group:
                scales['minecraft:is_baby' in group or 'baby' in name] = group['minecraft:scale']['value']
        if saved.get('is_baby'):
            return scales.get(True, base or 1)
        return base or (scales.get(False, 1) if self.name not in ('salmon',) else 1)

    # The turns, moves and scales of the bones when it stands still.
    def pose(self, engine, bones):
        scripts = {key.lower(): value for key, value in self.client.get('scripts', {}).items()}
        for key in ('initialize', 'pre_animation'):
            engine.run(' '.join(scripts.get(key, [])))
        animations = {key.lower(): value for key, value in self.client.get('animations', {}).items()}
        controllers = self.client.get('animation_controllers', [])
        # The old way: a list of controllers that all run. The new way: a list of what to run.
        for each in controllers:
            for key, value in (each.items() if isinstance(each, dict) else [(each, each)]):
                animations[f'old.{key}'.lower()] = value
        run = list(scripts.get('animate', [])) + [f'old.{key}' for each in controllers for key in (each if isinstance(each, dict) else [each])]
        pose = {}
        # Where every part is before it moves. The game counts from its parent, or from 24 pixels high.
        self.rest = {}
        for name, bone in bones.items():
            parent = bones.get(str(bone.get('parent', '')).lower(), {'pivot': [0, 24, 0]})
            place = [a - b for a, b in zip(bone.get('pivot', [0, 0, 0]), parent.get('pivot', [0, 0, 0]))]
            self.rest[name] = {'rotation': bone.get('rotation', [0, 0, 0]), 'position': place, 'scale': [0, 0, 0]}
        for each in run:
            for name, weight in (each.items() if isinstance(each, dict) else [(each, 1)]):
                weight = number(engine.run(weight))
                if weight:
                    self.play(engine, animations, animations.get(name.lower()), weight, pose)
        return pose

    def play(self, engine, animations, name, weight, pose, depth=0):
        if not name or depth > 5:
            return
        if name.startswith('controller.'):
            about = self.game.controllers.get(name)
            if not about:
                self.problems.add(f'no controller {name}')
                return
            state = about.get('initial_state', 'default')
            for _ in range(STATES):
                goes = next((to for change in about['states'][state].get('transitions', []) for to, when in change.items() if isTrue(engine.run(when))), None)
                if not goes or goes == state:
                    break
                state = goes
            for each in about['states'][state].get('animations', []):
                for key, part in (each.items() if isinstance(each, dict) else [(each, 1)]):
                    part = number(engine.run(part))
                    if part:
                        self.play(engine, animations, animations.get(key.lower()), weight * part, pose, depth + 1)
            return
        about = self.game.animations.get(name)
        if not about:
            self.problems.add(f'no animation {name}')
            return
        weight *= number(engine.run(about.get('blend_weight', 1)))
        stays = about.get('loop') == 'hold_on_last_frame'
        for time, lines in about.get('timeline', {}).items():
            if stays or float(time) == 0:
                for line in lines if isinstance(lines, list) else [lines]:
                    if not line.startswith('/'):
                        engine.run(line)
        for bone, channels in about.get('bones', {}).items():
            own = pose.setdefault(bone.lower(), {'rotation': [0, 0, 0], 'position': [0, 0, 0], 'scale': [1, 1, 1]})
            for channel in ('rotation', 'position', 'scale'):
                if channel not in channels:
                    continue
                for axis, value in enumerate(self.still(channels[channel], stays)):
                    rest = self.rest[bone.lower()][channel][axis] if bone.lower() in self.rest else 0
                    value = number(engine.run(value, own[channel][axis] + rest))
                    if channel == 'scale':
                        own[channel][axis] *= 1 + (value - 1) * weight
                    else:
                        own[channel][axis] += value * weight

    @staticmethod
    def still(value, stays):
        """The first moment of an animation, or the last one when it stays like that."""
        if isinstance(value, dict):
            if 'vector' in value:
                value = value['vector']
            else:
                first = value[(max if stays else min)(value, key=float)]
                value = first.get('post', first.get('pre')) if isinstance(first, dict) else first
                if isinstance(value, dict):
                    value = value['vector']
        return [part.get('value', 0) if isinstance(part, dict) else part for part in value] if isinstance(value, list) else [value] * 3

    def painters(self):
        for each in self.client.get('render_controllers', []):
            for name, when in (each.items() if isinstance(each, dict) else [(each, 1)]):
                about = self.game.painters.get(name)
                if about is None:
                    self.problems.add(f'no render controller {name}')
                elif 'uv_anim' not in about:
                    yield about, when

    def ready(self, about, saved, used):
        engine = self.molang(saved, used)
        engine.arrays = {name.lower(): items for kind in about.get('arrays', {}).values() for name, items in kind.items()}
        return engine

    # The boxes of one layer, or None when it isn't there.
    def shape(self, about, when, saved, used):
        engine = self.ready(about, saved, used)
        # The rules can only choose a shape after they ran once.
        self.pose(engine, {})
        if not isTrue(engine.run(when)):
            return None
        chosen = engine.run(about['geometry'])
        geometry = self.game.geometries.get(self.shapes.get(str(chosen).partition('.')[2], str(chosen)))
        if not geometry:
            self.problems.add(f'no geometry {chosen}')
            return None
        scripts = {key.lower(): value for key, value in self.client.get('scripts', {}).items()}
        scale = self.server_scale(saved, used) * number(engine.run(scripts.get('scale', 1)))
        whole = scaled(*(scale * number(engine.run(scripts.get(f'scale{axis}', 1))) for axis in 'xyz'))
        bones = {bone['name'].lower(): bone for bone in geometry['bones']}
        # Once more for this shape, from the start.
        engine = self.ready(about, saved, used)
        pose = self.pose(engine, bones)
        places = {}

        def place(name):
            if name in places:
                return places[name]
            bone = bones[name]
            change = pose.get(bone.get('moves_like', name), {'rotation': [0, 0, 0], 'position': [0, 0, 0], 'scale': [1, 1, 1]})
            if bone.get('is_other_side'):
                places[name] = times(place(bone['parent']), scaled(-1, 1, 1))
                return places[name]
            pivot = bone.get('pivot', [0, 0, 0])
            turn = [a + b for a, b in zip(bone.get('rotation', [0, 0, 0]), change['rotation'])]
            x, y, z = change['position']
            parent = str(bone.get('parent', '')).lower()
            own = times(moved(-x, y, z), around(pivot, times(turned(*turn), scaled(*change['scale']))))
            places[name] = times(place(parent) if parent in bones else whole, own)
            return places[name]

        def is_shown(name):
            shown = not bones[name].get('neverRender')
            for rule in about.get('part_visibility', []):
                for pattern, value in rule.items():
                    if fnmatch.fnmatch(name, pattern.lower()):
                        shown = isTrue(engine.run(value)) if isinstance(value, str) else bool(value)
            return shown

        boxes = []
        for name, bone in bones.items():
            if not bone.get('cubes') or not is_shown(name) or 0 in pose.get(name, {}).get('scale', [1]):
                continue
            matrix = place(name)
            if 'bind_pose_rotation' in bone:
                matrix = times(matrix, around(bone.get('pivot', [0, 0, 0]), turned(*bone['bind_pose_rotation'])))
            for cube in bone['cubes']:
                box = self.box(cube, bone, matrix)
                if box:
                    boxes.append((self.material(about, engine, name), box))
        return {'boxes': boxes, 'size': geometry['size']}

    def material(self, about, engine, bone):
        chosen = None
        for rule in about.get('materials', []):
            for pattern, value in rule.items():
                if fnmatch.fnmatch(bone, pattern.lower()):
                    chosen = str(engine.run(value))
        return self.looks.get((chosen or '').partition('.')[2], '')

    @staticmethod
    def box(cube, bone, matrix):
        """A corner, its three edges, its size in the picture and where in the picture it is. Across, down, deep."""
        size = cube.get('size', [0, 0, 0])
        x, y, z = cube.get('origin', [0, 0, 0])
        width, height, depth = size
        grow = cube.get('inflate', bone.get('inflate', 0))
        if 'rotation' in cube:
            middle = cube.get('pivot', [x + width / 2, y + height / 2, z + depth / 2])
            matrix = times(matrix, around(middle, turned(*cube['rotation'])))
        low = [x - grow, y - grow, z - grow]
        high = [x + width + grow, y + height + grow, z + depth + grow]
        is_mirrored = cube.get('mirror', bone.get('mirror', False))
        is_other_side = '_other' in bone['name']
        # In the picture down is positive, and x runs the other way in the world.
        near, far = (high[0], low[0]) if is_mirrored else (low[0], high[0])
        start = point(matrix, -near, high[1], low[2])
        edges = [[a - b for a, b in zip(point(matrix, *corner), start)] for corner in ((-far, high[1], low[2]), (-near, low[1], low[2]), (-near, high[1], high[2]))]
        uv = cube.get('uv', [0, 0])
        if isinstance(uv, dict):
            rects = []
            for side in ('up', 'down', 'east', 'north', 'west', 'south'):
                rects.append([*uv[side]['uv'], *uv[side].get('uv_size', {'up': [width, depth], 'down': [width, depth], 'east': [depth, height], 'west': [depth, height]}.get(side, [width, height]))] if side in uv else 0)
            uv = rects
        else:
            # The game rounds the size in the picture down.
            uv = [*uv, math.floor(width), math.floor(height), math.floor(depth)]
        return [round(value * STEPS) for part in (start, *edges) for value in part], uv, int(is_mirrored != is_other_side)

    def pictures(self, about, saved, used):
        engine = self.ready(about, saved, used)
        self.pose(engine, {})
        found = []
        for text in about.get('textures', []):
            chosen = str(engine.run(text))
            path = self.textures.get(chosen.partition('.')[2])
            if not path:
                self.problems.add(f'no picture {text} -> {chosen}')
            found.append(path)
        self.problems.update(f'unset {name}' for name in engine.unknown)
        return found

    def by_saved(self, work):
        """Tries every combination of the saved values that matter. Gives those names, and the answer for each combination."""
        names = set()
        while True:
            order = sorted(names)
            answers = {}
            for values in itertools.product(*(self.values(name) for name in order)):
                used = set()
                answers[values] = work(dict(zip(order, values)), used)
                if used - names:
                    names |= used
                    break
            else:
                return self.shorter(order, answers)

    @staticmethod
    def shorter(order, answers):
        """Leaves out the saved values that turn out to change nothing."""
        for name in list(order):
            at = order.index(name)
            groups = {}
            for values, answer in answers.items():
                groups.setdefault(values[:at] + values[at + 1:], []).append(answer)
            if all(answer == group[0] for group in groups.values() for answer in group):
                order = order[:at] + order[at + 1:]
                answers = {values: group[0] for values, group in groups.items()}
        return order, answers


class Game:
    def __init__(self):
        rules = list(bedrock_files.every_file('resource_packs', ['entity', 'models', 'render_controllers', 'animations', 'animation_controllers', 'materials']))
        self.files = dict(bedrock_files.every_file('resource_packs', ['textures/entity']))
        self.clients, self.versions = {}, {}
        for path, data in rules:
            if not path.startswith('entity/'):
                continue
            about = bedrock_files.read_json(data)['minecraft:client_entity']['description']
            name = about['identifier'].partition(':')[2]
            version = [int(part) for part in about.get('min_engine_version', '0').split('.')]
            if name not in self.clients or version >= self.versions[name]:
                self.clients[name], self.versions[name] = about, version
        self.servers = {}
        for path, data in bedrock_files.every_file('behavior_packs', ['entities']):
            entity = bedrock_files.read_json(data)['minecraft:entity']
            # A few newer files only add something to an older one.
            if 'description' not in entity:
                continue
            self.servers[entity['description']['identifier'].partition(':')[2]] = entity
        self.geometries = geometries(rules)
        self.materials = materials(rules)
        self.painters = find(rules, 'render_controllers', 'render_controllers')
        self.animations = find(rules, 'animations', 'animations')
        self.controllers = find(rules, 'animation_controllers', 'animation_controllers')

    def picture(self, path):
        data = next((self.files[path + end] for end in ('.tga', '.png') if path + end in self.files), None)
        return Image.open(io.BytesIO(data)).convert('RGBA') if data else None

    def mobs(self):
        return sorted(name for name, server in self.servers.items() if name in self.clients and name not in NOT_MOBS and (name == 'npc' or 'minecraft:health' in json.dumps(server)))


class Baker:
    """Puts every different shape and picture in the file once."""

    def __init__(self, game):
        self.game, self.shapes, self.shape_at, self.pictures, self.picture_at = game, [], {}, [], {}

    def shape(self, size, is_two_sided, boxes):
        if not boxes:
            return -1
        made = [size[0], int(is_two_sided), [[*numbers, uv, mirrored] for numbers, uv, mirrored in boxes]]
        key = json.dumps(made)
        if key not in self.shape_at:
            self.shape_at[key] = len(self.shapes)
            self.shapes.append(made)
        return self.shape_at[key]

    def picture(self, image):
        if image is None or not image.getchannel('A').getbbox():
            return -1
        key = (image.size, image.tobytes())
        if key not in self.picture_at:
            self.picture_at[key] = len(self.pictures)
            self.pictures.append(image)
        return self.picture_at[key]

    # The way the game uses a picture: which pixels it leaves out, and which ones get a dye colour.
    def ways(self, material):
        defines, states = self.game.materials.get(material, ({'ALPHA_TEST'}, set()))
        return {
            'isTested': 'ALPHA_TEST' in defines, 'isGlowing': 'USE_EMISSIVE' in defines, 'isBlended': 'Blending' in states and 'ALPHA_TEST' not in defines,
            'isStacked': 'USE_MULTITEXTURE' in defines, 'isMasked': 'MASKED_MULTITEXTURE' in defines,
            'isTwoSided': 'DisableCulling' in states
        }

    def shown(self, path, ways):
        image = self.game.picture(path) if path else None
        if image is None:
            return None
        red, green, blue, alpha = image.split()
        if ways['isBlended']:
            return image
        if ways['isGlowing']:
            # Here a low alpha means that it glows. Only what has no colour either is left out.
            colour = [Image.eval(part, lambda value: 255 if value else 0) for part in image.split()]
            alpha = Image.merge('RGB', colour[:3]).convert('L').point(lambda value: 255 if value else 0)
            alpha.paste(255, mask=colour[3])
            if not ways['isTested']:
                alpha = Image.new('L', image.size, 255)
        else:
            alpha = alpha.point(lambda value: 255 if value > 127 else 0) if ways['isTested'] else Image.new('L', image.size, 255)
        shown = Image.merge('RGBA', (red, green, blue, alpha))
        # What nobody sees doesn't have to be in the file.
        shown.paste((0, 0, 0, 0), mask=alpha.point(lambda value: 0 if value else 255))
        return shown

    def layers(self, mob):
        for about, when in mob.painters():
            order, shapes = mob.by_saved(lambda saved, used: mob.shape(about, when, saved, used))
            seen_order, seen = mob.by_saved(lambda saved, used: mob.pictures(about, saved, used))
            strength = number(mob.ready(about, {}, set()).run(about.get('color', {}).get('a', 1)))
            for material in sorted({name for shape in shapes.values() if shape for name, _ in shape['boxes']}):
                ways = self.ways(material)
                # A horse's colour is that of its leather armor. Everywhere else a low alpha hides the layer, like the glow of a warden.
                if strength < 0.5 and not ways['isStacked']:
                    continue
                forms = {values: self.shape(shape['size'], ways['isTwoSided'], [box for name, box in shape['boxes'] if name == material]) if shape else -1 for values, shape in shapes.items()}
                for tint, look in self.looks(mob, material, ways, max(len(paths) for paths in seen.values())):
                    images = {values: self.picture(look(paths)) for values, paths in seen.items()}
                    by, chosen = mob.shorter(seen_order, images)
                    if set(chosen.values()) != {-1}:
                        yield [order, listed(forms), by, listed(chosen), tint]

    # What to draw one after the other: pairs of the dye (0 none, 1 and 2 the saved ones) and how to get the picture.
    def looks(self, mob, material, ways, count):
        if mob.name == 'tropicalfish':
            return [(1, lambda paths: self.shown(paths[0], ways)), (2, lambda paths: self.shown(paths[1], ways))]
        if material == 'sheep' or material in ('cat', 'wolf'):
            # Nearly clear pixels are drawn as they are. When there are any, the others get the dye: wool or a collar.
            def part(is_dyed):
                def look(paths):
                    image = self.game.picture(paths[0])
                    alpha = image.getchannel('A')
                    has_dye = any(alpha.histogram()[1:128])
                    mask = alpha.point(lambda value: 255 if (value or not ways['isTested']) and (has_dye and value > 127) == is_dyed else 0)
                    shown = Image.new('RGBA', image.size, (0, 0, 0, 0))
                    image.putalpha(255)
                    shown.paste(image, mask=mask)
                    return shown
                return look
            return [(0, part(False)), (1, part(True))]
        if ways['isMasked']:
            def clothes(paths):
                first, job = self.game.picture(paths[0]), self.game.picture(paths[1])
                if job is None:
                    return self.shown(paths[0], {**ways, 'isTested': True})
                # Where the picture of the job has a colour but no alpha, the clothes below show.
                shows = Image.new('L', job.size, 0)
                shows.putdata([255 if sum(pixel[:3]) and pixel[3] < 255 else 0 for pixel in job.getdata()])
                mixed = Image.composite(first, job, shows)
                alpha = mixed.getchannel('A').point(lambda value: 255 if value > 127 else 0)
                mixed.putalpha(alpha)
                mixed.paste((0, 0, 0, 0), mask=alpha.point(lambda value: 0 if value else 255))
                return mixed
            return [(0, clothes)]
        if ways['isStacked']:
            return [(0, lambda paths, at=at: self.shown(paths[at], {**ways, 'isTested': at > 0 or ways['isTested']})) for at in range(count)]
        return [(0, lambda paths: self.shown(paths[0], ways))]

    def atlas(self, width=1024):
        """All pictures on one sheet, the tallest first, in rows."""
        places, x, y, row = {}, 0, 0, 0
        for index, image in sorted(enumerate(self.pictures), key=lambda each: (-each[1].height, -each[1].width)):
            if x + image.width > width:
                x, y, row = 0, y + row, 0
            places[index] = [x, y, *image.size]
            x, row = x + image.width, max(row, image.height)
        sheet = Image.new('RGBA', (width, y + row), (0, 0, 0, 0))
        for index, place in places.items():
            sheet.paste(self.pictures[index], place[:2])
        return sheet, [places[index] for index in range(len(places))]


def listed(answers):
    """Combination of saved values -> answer, as text the browser can look up."""
    return {','.join(str(value) for value in values): answer for values, answer in answers.items()}


def main():
    game = Game()
    baker = Baker(game)
    mobs = {}
    for name in game.mobs():
        mob = Mob(game, name)
        layers = list(baker.layers(mob))
        usual = {key: mob.usual(key) for layer in layers for key in layer[0] + layer[2]}
        mobs[name] = [layers, usual]
    sheet, places = baker.atlas()
    picture = io.BytesIO()
    sheet.save(picture, 'PNG', optimize=True)
    packed = gzip.compress(json.dumps({'mobs': mobs, 'shapes': baker.shapes, 'pictures': places, 'steps': STEPS}, separators=(',', ':')).encode(), 9, mtime=0)
    text = lambda data: base64.b64encode(data).decode()
    with open(os.path.join(DATA, 'mobs.js'), 'w', encoding='utf-8', newline='\n') as file:
        file.write(f'window.MOBS={{"atlas":"data:image/png;base64,{text(picture.getvalue())}","data":"{text(packed)}"}};\n')
    print(f'{len(mobs)} mobs, {len(baker.shapes)} shapes, {len(places)} pictures on {sheet.size}, picture {len(picture.getvalue()) // 1024} KB, shapes {len(packed) // 1024} KB')
    empty = [name for name, (layers, _) in mobs.items() if not layers]
    if empty:
        print('nothing to draw for:', ', '.join(empty))


if __name__ == '__main__':
    main()
