# Builds a freeroam mountain: a 12 m elevation grid CSV and an OpenStreetMap layout JSON.
# usage: build_mountain.py <tools dir> <dem dir> <osm json> <out dir> <key> <lat0> <lat1> <lon0> <lon1>
import sys, json, math
sys.path.insert(0, sys.argv[1]); import dem
dem.load(sys.argv[2]); osm = json.load(open(sys.argv[3])); out, key = sys.argv[4], sys.argv[5]
lat0, lat1, lon0, lon1 = map(float, sys.argv[6:10])
latC = (lat0 + lat1) / 2; mLon = 111320 * math.cos(math.radians(latC)); mLat = 110540; step = 12.0
ny = int(round((lat1 - lat0) * mLat / step)) + 1; nx = int(round((lon1 - lon0) * mLon / step)) + 1
rows = [(lat0 + (lat1 - lat0) * j / (ny - 1), lon0 + (lon1 - lon0) * i / (nx - 1)) for j in range(ny) for i in range(nx)]
es = [dem.elev(la, lo) for la, lo in rows]; mn, mx = min(es), max(es)
with open(f'{out}/{key}_real.csv', 'w') as f:
    f.write('Latitude,Longitude,Elevation_m,Normalized_Height\n')
    for (la, lo), e in zip(rows, es): f.write(f'{la:.7f},{lo:.7f},{e:.2f},{(e - mn) / (mx - mn):.6f}\n')
print(key, 'grid', nx, 'x', ny, 'elev', round(mn), round(mx))
lifts, runs, area, peaks = [], [], None, []
for e in osm['elements']:
    t = e.get('tags', {})
    if e['type'] == 'node':
        if t.get('natural') == 'peak': peaks.append({'name': t.get('name') or '', 'ele': float(t.get('ele', 0) or 0), 'lat': e['lat'], 'lon': e['lon']})
        continue
    if e['type'] == 'relation' and t.get('landuse') == 'winter_sports':
        ways = [m['geometry'] for m in e.get('members', []) if m.get('role') in ('outer', '') and m.get('geometry')]
        segs = [[(round(p['lat'], 7), round(p['lon'], 7)) for p in wy] for wy in ways]
        if segs:  # stitch the outer ways into one ring
            ring = segs.pop(0)
            while segs:
                end = ring[-1]; k = min(range(len(segs)), key=lambda i: min(math.dist(end, segs[i][0]), math.dist(end, segs[i][-1])))
                sg = segs.pop(k); ring += sg if math.dist(end, sg[0]) <= math.dist(end, sg[-1]) else sg[::-1]
            area = [list(p) for p in ring]
        continue
    g = [[round(p['lat'], 7), round(p['lon'], 7)] for p in e.get('geometry') or []]
    if len(g) < 2: continue
    if 'aerialway' in t:
        if t['aerialway'] == 'magic_carpet': continue
        if dem.elev(*g[0]) > dem.elev(*g[-1]): g.reverse()
        lifts.append({'name': t.get('name') or t['aerialway'], 'type': t['aerialway'], 'pts': g})
    elif 'piste:type' in t:
        if t['piste:type'] != 'downhill': continue
        if dem.elev(*g[0]) < dem.elev(*g[-1]): g.reverse()
        runs.append({'name': t.get('name') or '', 'diff': t.get('piste:difficulty', 'intermediate'), 'pts': g})
    elif t.get('landuse') == 'winter_sports':
        area = g
# ---- park lines the map doesn't have, placed from each resort's trail map ----
def ll(x, z): return [round(latC - z / mLat, 7), round(lonC + x / mLon, 7)]
lonC = (lon0 + lon1) / 2
def w(la, lo): return ((lo - lonC) * mLon, -(la - latC) * mLat)
def H(x, z): la, lo = ll(x, z); return dem.elev(la, lo)
def fall_walk(x, z, length, stepm=4):
    pts = [ll(x, z)]
    for _ in range(int(length / stepm)):
        e = 6; gx = (H(x + e, z) - H(x - e, z)) / (2 * e); gz = (H(x, z + e) - H(x, z - e)) / (2 * e); n = math.hypot(gx, gz) or 1
        x -= gx / n * stepm; z -= gz / n * stepm; pts.append(ll(x, z))
    return pts
def run_named(n): return next(r for r in runs if r['name'] == n)
def along(r, frac):
    pts = [w(*p) for p in r['pts']]; seg = [math.dist(a, b) for a, b in zip(pts, pts[1:])]; s = sum(seg) * frac
    for (a, b), l in zip(zip(pts, pts[1:]), seg):
        if s <= l: t = s / l if l else 0; return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)
        s -= l
    return pts[-1]
extra = []
if key == 'treble':
    # Jazz Park sits between the Super Pipe gully and the Bullet run in Saddle Basin
    sp, bu = run_named('Superpipe'), run_named('Bullet')
    jp = []
    for k in range(12):
        f = .42 + .5 * k / 11; a, b = along(sp, f), along(bu, f); jp.append(ll((a[0] + b[0]) / 2, (a[1] + b[1]) / 2))
    extra.append({'name': 'Jazz Park', 'diff': 'freeride', 'pts': jp})
    for r in runs:
        if r['name'] == 'Superpipe': r['name'] = 'Super Pipe'; r['diff'] = 'freeride'
elif key == 'remarks':
    sb = next(l for l in lifts if l['name'].startswith('Sugar Bowl')); cv = next(l for l in lifts if l['name'].startswith('Curvey')); al = next(l for l in lifts if l['name'] == 'Alta')
    cast = run_named('Casterway')
    # Sugar Bowl park: two fall-line lines starting just below Casterway near the top of Sugar Bowl
    for nm, f in (('Sugar Bowl Park', .14), ('Sugar Bowl Big Line', .3)):
        x, z = along(cast, f); extra.append({'name': nm, 'diff': 'freeride', 'pts': fall_walk(x, z, 330)})
    # G-West park: beside the Curvey Basin chair on its western side
    b, t = w(*cv['pts'][0]), w(*cv['pts'][-1]); dx, dz = t[0] - b[0], t[1] - b[1]; L = math.hypot(dx, dz); px, pz = dz / L, -dx / L
    gt = w(*run_named('Gotham City')['pts'][-1]); side = 1 if (gt[0] - b[0]) * px + (gt[1] - b[1]) * pz > 0 else -1
    x, z = b[0] + dx * .72 + px * side * 55, b[1] + dz * .72 + pz * side * 55
    extra.append({'name': 'G-West Park', 'diff': 'freeride', 'pts': fall_walk(x, z, 240)})
    # The Stash: natural features down upper Serpentine from the top of Sugar Bowl Express
    se = run_named('Serpentline'); se['name'] = 'Serpentine'
    extra.append({'name': 'The Stash', 'diff': 'freeride', 'pts': [ll(*along(se, f)) for f in [k / 14 * .55 + .04 for k in range(15)]]})
    # beginner park beside the Alta chair
    ab, at = w(*al['pts'][0]), w(*al['pts'][-1])
    x, z = ab[0] + (at[0] - ab[0]) * .55 + 30, ab[1] + (at[1] - ab[1]) * .55
    extra.append({'name': 'Beginner Park', 'diff': 'freeride', 'pts': fall_walk(x, z, 140)})
runs += extra
layout = {'attribution': 'Lifts, runs and ski-area boundary © OpenStreetMap contributors, ODbL (openstreetmap.org/copyright). Park lines added from the resort trail map. Elevation: AWS Terrain Tiles.', 'lifts': lifts, 'runs': runs, 'boundary': area, 'peaks': peaks}
json.dump(layout, open(f'{out}/{key}_layout.json', 'w'), separators=(',', ':'))
print(key, 'lifts', [l['name'] for l in lifts], 'runs', len(runs), 'parks', [r['name'] for r in runs if r['diff'] == 'freeride'], 'boundary', bool(area))
