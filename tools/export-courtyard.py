"""Package the approved round-six plate and props as a Tiled composition."""
import json
from math import floor
from pathlib import Path
from shutil import copyfile
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / 'tools/courtyard-art'
OUT = ROOT / 'src/assets/plaza-art'
scene = json.loads((SOURCE / 'scene.json').read_text())
perspective = scene['perspective']


def rounded(value):
    return floor(value + .5)


def prop(name, value):
    return {'name': name, 'type': 'float', 'value': value}


def nearest(image, size):
    # Match the approved Chrome study's lower source pixel at exact sampling ties.
    columns = [max(0, ((2 * x + 1) * image.width - 1) // (2 * size[0])) for x in range(size[0])]
    rows = [max(0, ((2 * y + 1) * image.height - 1) // (2 * size[1])) for y in range(size[1])]
    result = Image.new(image.mode, size)
    result.putdata([image.getpixel((x, y)) for y in rows for x in columns])
    return result


def group(number, name, objects):
    return dict(id=number, name=name, type='objectgroup', opacity=1, visible=True,
                x=0, y=0, draworder='index', objects=objects)


tiles, objects = [], []
for index, obj in enumerate(scene['objects']):
    image = Image.open(SOURCE / obj['source'])
    filename = 'courtyard-' + obj['name'] + '.png'
    scale = perspective['referenceScale'] * (obj['feet'] - perspective['horizon']) / (perspective['referenceRow'] - perspective['horizon'])
    width, height = rounded(obj['width'] * scale), rounded(obj['height'] * scale)
    nearest(image, (width, height)).save(OUT / filename)
    tiles.append(dict(id=index, image=filename, imagewidth=width, imageheight=height))
    objects.append(dict(id=index + 1, name=obj['name'], gid=385 + index,
                        x=rounded(obj['x'] - width / 2), y=obj['feet'] - height,
                        width=width, height=height, rotation=0, visible=True,
                        properties=[prop('feetX', obj['x']), prop('feetY', obj['feet'])]))

lamp = next(obj for obj in scene['objects'] if obj['name'] == 'lamp')
shadow = Image.new('RGBA', (384, 256))
draw = ImageDraw.Draw(shadow)
draw.rectangle((lamp['x'] - 6, lamp['feet'] - 1, lamp['x'] + 10, lamp['feet'] + 1), fill=(42, 27, 24, 61))
draw.rectangle((lamp['x'] + 5, lamp['feet'] + 2, lamp['x'] + 16, lamp['feet'] + 3), fill=(42, 27, 24, 61))
shadow.save(OUT / 'courtyard-shadow.png')
tiles.append(dict(id=4, image='courtyard-shadow.png', imagewidth=384, imageheight=256))
copyfile(SOURCE / 'ground.png', OUT / 'courtyard-ground.png')
objects.append(dict(id=6, name='walker', x=160, y=171, width=64, height=64,
                    properties=[prop('feetY', 232)]))
art = dict(compressionlevel=-1, height=16, width=24, infinite=False,
           orientation='orthogonal', renderorder='right-down', tileheight=16, tilewidth=16,
           type='map', version='1.10', nextlayerid=4, nextobjectid=7,
           properties=[{'name': 'generatedBy', 'type': 'string', 'value': 'python3 tools/export-courtyard.py'},
                       *[prop('depth' + name[0].upper() + name[1:], perspective[name])
                         for name in ['horizon', 'referenceRow', 'referenceScale']]],
           layers=[dict(id=1, name='ground', type='tilelayer', width=24, height=16,
                        x=0, y=0, opacity=1, visible=True, data=list(range(1, 385))),
                   group(2, 'shadow', [dict(id=5, name='lamp-shadow', gid=389, x=0, y=0,
                                          width=384, height=256, rotation=0, visible=True)]),
                   group(3, 'sorted', objects)],
           tilesets=[dict(columns=24, firstgid=1, image='courtyard-ground.png', imageheight=256,
                          imagewidth=384, margin=0, name='courtyard-ground', spacing=0,
                          tilecount=384, tileheight=16, tilewidth=16),
                     dict(columns=0, firstgid=385, name='courtyard-objects', objectalignment='topleft',
                          tilecount=5, tileheight=256, tilewidth=384, tiles=tiles)])
(OUT / 'courtyard.tmj').write_text(json.dumps(art, indent=2) + '\n')
print('Exported round-six ground, four props, lamp shadow, depth rule and spawn.')
