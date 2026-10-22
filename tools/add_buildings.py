# Adds real buildings, car parks, named points of interest and each run's grooming to a freeroam layout JSON.
# Source: an OpenStreetMap API map download (api.openstreetmap.org/api/0.6/map.json?bbox=...), ODbL.
# usage: add_buildings.py <map.json> <layout.json> <resort name>
import sys, json, math
osm = json.load(open(sys.argv[1])); path, resort = sys.argv[2], sys.argv[3]
layout = json.load(open(path))
nodes = {e['id']: e for e in osm['elements'] if e['type'] == 'node'}
ways = [e for e in osm['elements'] if e['type'] == 'way']
latC = sum(n['lat'] for n in nodes.values()) / len(nodes)
mLon, mLat = 111320 * math.cos(math.radians(latC)), 110540

def ring(w):
    pts = [(nodes[i]['lat'], nodes[i]['lon']) for i in w['nodes'] if i in nodes]
    if len(pts) > 2 and pts[0] == pts[-1]: pts.pop()
    return pts
def xy(p): return (p[1] * mLon, p[0] * mLat)
def area(pts):
    q = [xy(p) for p in pts]; return abs(sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(q, q[1:] + q[:1]))) / 2
def inside(p, pts):
    x, y = xy(p); q = [xy(a) for a in pts]; c = False
    for (x1, y1), (x2, y2) in zip(q, q[-1:] + q[:-1]):
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1: c = not c
    return c

# amenity/shop/tourism points, used to name buildings that contain them and as signposts
RANK = ['cafe', 'restaurant', 'bar', 'fast_food', 'ski_rental', 'ticket', 'doctors', 'clinic', 'viewpoint']
LABEL = {'cafe': 'Café', 'restaurant': 'Restaurant', 'bar': 'Bar', 'fast_food': 'Food', 'ski_rental': 'Rental',
         'ticket': 'Tickets', 'doctors': 'Medical', 'clinic': 'Medical', 'viewpoint': 'Lookout'}
pois = []
for n in nodes.values():
    t = n.get('tags', {}); kind = t.get('amenity') or t.get('shop') or t.get('tourism')
    if kind in RANK: pois.append({'kind': kind, 'name': t.get('name', ''), 'p': (n['lat'], n['lon'])})

buildings, lots = [], []
for w in ways:
    t = w.get('tags', {}); pts = ring(w)
    if len(pts) < 3: continue
    if t.get('amenity') == 'parking':
        lots.append({'pts': [[round(a, 7), round(b, 7)] for a, b in pts]}); continue
    tower = t.get('man_made') == 'tower'
    if 'building' not in t and not tower and t.get('amenity') not in RANK: continue
    a = area(pts); inner = [p for p in pois if inside(p['p'], pts)]
    for p in inner: p['used'] = True
    inner.sort(key=lambda p: RANK.index(p['kind']))
    name = t.get('name', '')
    uses = sorted({LABEL[p['kind']] for p in inner} | ({LABEL[t['amenity']]} if t.get('amenity') in LABEL else set()))
    nm = name.lower()
    if tower and 'clock' in nm: kind = 'clocktower'
    elif t.get('building') == 'roof': kind = 'shelter'
    elif t.get('tourism') == 'wilderness_hut' or 'hut' in nm: kind = 'hut'
    elif 'patrol' in nm: kind = 'patrol'
    elif 'base' in nm or a > 900 or len(inner) >= 2: kind = 'base'
    elif uses or t.get('amenity'): kind = 'cafe'
    else: kind = 'shed'
    if not name: name = f'{resort} Base Building' if kind == 'base' else next((p['name'] for p in inner if p['name']), '')
    lv = t.get('building:levels'); h = t.get('height')
    try: h = float(h) if h else float(lv) * 3.2 + 1 if lv else None
    except ValueError: h = None
    if h is None:
        h = {'clocktower': 13, 'shelter': 3.4, 'hut': 3.6, 'patrol': 4.2}.get(kind) or (8.6 if a > 1500 else 7 if a > 400 else 5 if a > 90 else 3.4)
    buildings.append({'name': name, 'kind': kind, 'uses': uses, 'h': round(h, 1), 'area': round(a),
                      'pts': [[round(la, 7), round(lo, 7)] for la, lo in pts]})
signs = [{'name': p['name'], 'kind': p['kind'], 'pt': [round(p['p'][0], 7), round(p['p'][1], 7)]}
         for p in pois if p['name'] and not p.get('used')]
layout['buildings'], layout['lots'], layout['signs'] = buildings, lots, signs

# how each run is looked after, from the piste's own grooming tag (classic = groomed, mogul, backcountry = left natural);
# runs are matched to their OpenStreetMap way by name and by where they start and end
pistes = []
for w in ways:
    t = w.get('tags', {})
    if t.get('piste:type') != 'downhill' or not t.get('piste:grooming'): continue
    pts = [(nodes[i]['lat'], nodes[i]['lon']) for i in w['nodes'] if i in nodes]
    if len(pts) > 1: pistes.append((t.get('name', ''), xy(pts[0]), xy(pts[-1]), t['piste:grooming']))

# everything else on the hill from the map: fences, backcountry gates, roads, power lines, lakes, boulders, snow guns
def geo(w): return [[round(nodes[i]['lat'], 7), round(nodes[i]['lon'], 7)] for i in w['nodes'] if i in nodes]
ROAD_W = {'tertiary': 7, 'unclassified': 6.5, 'residential': 6, 'service': 4.5}
fences, roads, power, water = [], [], [], []
for w in ways:
    t = w.get('tags', {}); g = geo(w)
    if len(g) < 2: continue
    if t.get('barrier') == 'fence': fences.append({'name': t.get('name', ''), 'pts': g})
    elif t.get('highway') in ROAD_W: roads.append({'name': t.get('name', ''), 'w': ROAD_W[t['highway']], 'pts': g})
    elif t.get('power') in ('line', 'minor_line'): power.append({'pts': g})
    elif (t.get('natural') == 'water' or t.get('water') in ('pond', 'lake', 'reservoir', 'basin')) and len(g) > 3 and g[0] == g[-1]:
        water.append({'name': t.get('name', ''), 'pts': g[:-1]})
pt = lambda n: [round(n['lat'], 7), round(n['lon'], 7)]
gates = [{'name': n['tags'].get('name', ''), 'pt': pt(n)} for n in nodes.values() if n.get('tags', {}).get('barrier') == 'gate']
poles = [pt(n) for n in nodes.values() if n.get('tags', {}).get('power') == 'pole']
rocks = [pt(n) for n in nodes.values() if n.get('tags', {}).get('natural') == 'rock']
guns = [pt(n) for n in nodes.values() if n.get('tags', {}).get('man_made') == 'snow_cannon']
layout['features'] = {'fences': fences, 'gates': gates, 'roads': roads, 'power': power, 'poles': poles, 'water': water, 'rocks': rocks, 'snowguns': guns}
print(resort, 'features', {k: len(v) for k, v in layout['features'].items()})

tagged = 0
for r in layout['runs']:
    r.pop('groom', None)
    a, b = xy(r['pts'][0]), xy(r['pts'][-1]); best = None
    for name, p, q, g in pistes:
        if r['name'] and name and name != r['name']: continue
        d = min(math.dist(a, p) + math.dist(b, q), math.dist(a, q) + math.dist(b, p))
        if d < 40 and (best is None or d < best[0]): best = (d, g)
    if best: r['groom'] = best[1]; tagged += 1
att = layout['attribution'].replace(' buildings, car parks ©', ' ©')  # (undo an earlier wording)
if 'buildings' not in att: att = att.replace(' © OpenStreetMap', ', buildings and car parks © OpenStreetMap', 1)
att = att.replace(', buildings and car parks ©', ', buildings, car parks, fences, roads and lakes ©')
layout['attribution'] = att
json.dump(layout, open(path, 'w'), separators=(',', ':'))
print(resort, 'buildings', [(b['name'] or b['kind'], b['kind'], b['h']) for b in buildings], 'lots', len(lots), 'signs', [s['name'] for s in signs])
print(resort, 'runs with a grooming tag', tagged, 'of', len(layout['runs']))
