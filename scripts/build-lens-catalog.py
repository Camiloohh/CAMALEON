"""Regenerate the offline Lensfun subset from a local checkout's data/db directory."""
import json
import sys
from pathlib import Path
from xml.etree import ElementTree as ET

# Original measurements and this adapted dataset are CC BY-SA 3.0.
SOURCE = 'https://github.com/lensfun/lensfun/tree/f6becae1fff2016dd4efeaef9373b4d43b995a4c/data/db'
OUTPUT = Path(__file__).resolve().parents[1] / 'src/components/Modals/CameraRaw/catalog'
MAKERS = ('canon', 'fujifilm', 'nikon', 'olympus', 'panasonic', 'sigma', 'sony', 'tamron')
cameras, lenses = {}, {}
for maker in MAKERS:
    for mount in ['mil', 'slr']:
        path = Path(sys.argv[1]) / f'{mount}-{maker}.xml'
        if not path.exists():
            continue
        root = ET.parse(path).getroot()
        for camera in root.findall('camera'):
            name = camera.findtext('model')
            if name and camera.findtext('cropfactor'):
                cameras[name] = float(camera.findtext('cropfactor'))
        for lens in root.findall('lens'):
            if lens.findtext('type', 'rectilinear') != 'rectilinear' or lens.find('center') is not None:
                continue
            name = lens.findtext('model')
            crop = float(lens.findtext('cropfactor', '1'))
            aspect = lens.findtext('aspect-ratio', '3:2')
            a, _, b = aspect.partition(':')
            ratio = round(float(a) / float(b or 1), 4)
            rows = {}
            for d in lens.findall('calibration/distortion'):
                if d.get('model') not in ('ptlens', 'poly3'):
                    continue
                abc = [float(d.get(k, 0)) for k in ('a', 'b', 'c')]
                if d.get('model') == 'poly3':
                    abc = [0, float(d.get('k1')), 0]
                if max(map(abs, abc)) <= 1:
                    rows[float(d.get('focal'))] = abc
            if name and rows:
                lenses[(name, crop)] = [ratio, [[f, *rows[f]] for f in sorted(rows)]]

def save(name, items):
    records = [json.dumps(row, ensure_ascii=False, separators=(',', ':')) for row in items]
    (OUTPUT / name).write_text('[\n' + ',\n'.join(records) + '\n]\n', encoding='utf-8')

save('cameras.json', sorted(cameras.items()))
for family, start, end in [('a', ' ', 'N'), ('n', 'N', '\U0010ffff')]:
    save('lenses-' + family + '.json', [
        [name, crop, *data] for (name, crop), data in sorted(lenses.items()) if start <= name < end
    ])
print(len(cameras), len(lenses))
