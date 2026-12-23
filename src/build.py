"""Packs the drawing and the code into desktop/plugin.js. To draw the scene anew first: python scene.py (needs numpy, scipy and Pillow)."""
import base64, pathlib, re
here = pathlib.Path(__file__).parent; VERSION = '0.2.0'
read = lambda n: (here / n).read_text(encoding='utf-8').replace('\r\n', '\n').strip('\n')
parts = '\n\n'.join(read(n) for n in ('data.js', 'ramps.js', 'shaders.js', 'life.js', 'banks.js', 'cords.js', 'stories.js', 'core.js'))
sky = 'function winterSky() {\n' + parts + '\n\nreturn { RAMPS, CORDS, PLACE, FOX, OWL, FINCH, CAT, cellsOf, skyCore }\n}'
art = "// the drawing: tones, warm light, material and relief, as one small PNG\nconst ART = '" + base64.b64encode((here / 'art.png').read_bytes()).decode() + "'"
fill = lambda text, **k: re.sub('@@(\\w+)@@', lambda m: k[m[1]], text)
out = here.parent / 'desktop' / 'plugin.js'
out.write_text(fill(read('plugin.src.js'), VERSION=VERSION, SKY=sky + '\n\n' + art, STAGE=read('stage.js')) + '\n', encoding='utf-8', newline='\n'); print(out.name, out.stat().st_size // 1024, 'KB')
