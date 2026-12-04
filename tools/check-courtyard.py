"""Protect the approved source pixels and the exported native-sized composition."""
import hashlib
import json
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
ART = ROOT / 'src/assets/plaza-art'
SOURCE = ROOT / 'tools/courtyard-art'
sheet = ART / 'walker-approved.png'
assert hashlib.sha256(sheet.read_bytes()).hexdigest() == '34f470a1c13cb25bde2c46ab8f7dc3ce5757460dfeadc8b6dbde2e60bbc7214d'
walker = Image.open(sheet)
assert walker.size == (256, 256)
for row in range(4):
    for column in range(4):
        frame = walker.crop((column * 64, row * 64, (column + 1) * 64, (row + 1) * 64))
        assert frame.getbbox()[3] == 61
        assert set(frame.getchannel('A').tobytes()) <= {0, 255}
run_sheet = ART / 'walker-approved-run.png'
assert hashlib.sha256(run_sheet.read_bytes()).hexdigest() == '9d0981fc96a2d5a3166515bfb89caa0c40578b07e0e8fc00053d500d2cb8a460'
running = Image.open(run_sheet)
assert running.size == (512, 256)
for row in range(4):
    for column in range(8):
        frame = running.crop((column * 64, row * 64, (column + 1) * 64, (row + 1) * 64))
        assert frame.getbbox()[3] <= 61
        assert set(frame.getchannel('A').tobytes()) <= {0, 255}
assert (ART / 'courtyard-ground.png').read_bytes() == (SOURCE / 'ground.png').read_bytes()
assert hashlib.sha256((SOURCE / 'ground.png').read_bytes()).hexdigest() == 'e641446b364d353406ecb7f5a1ef548521a6f50a61f3bfa58c2b61cee003bdd4'
art = json.loads((ART / 'courtyard.tmj').read_text())
terrain = art['tilesets'][0]
assert terrain['columns'] == 24 and terrain['tilecount'] == 384
assert art['layers'][0]['data'] == list(range(1, 385))
for name, size in [('door', (48, 47)), ('bench', (23, 13)), ('plate', (15, 21)), ('lamp', (17, 80))]:
    image = Image.open(ART / f'courtyard-{name}.png').convert('RGBA')
    source = Image.open(SOURCE / f'{name}-source.png').convert('RGBA')
    assert image.size == size
    colors = {color for _, color in image.getcolors(image.width * image.height)}
    source_colors = {color for _, color in source.getcolors(source.width * source.height)}
    assert colors <= source_colors, name
    assert set(image.getchannel('A').tobytes()) <= {0, 255}, name
print('ok: approved walking and running bytes, ground anchors and airborne poses, unchanged R1 plate, native-sized props without interpolated colors')
