# Turns an OpenStreetMap API map download (api.openstreetmap.org/api/0.6/map.json?bbox=...) into the Overpass
# "out geom" shape build_mountain.py reads: lifts, runs, the ski-area boundary and peaks, each way carrying its points.
# Used when the Overpass API is down. usage: osm_api_to_overpass.py <map.json> <out.json>
import sys, json
d = json.load(open(sys.argv[1]))
nodes = {e['id']: e for e in d['elements'] if e['type'] == 'node'}
ways = {e['id']: e for e in d['elements'] if e['type'] == 'way'}
geom = lambda w: [{'lat': nodes[i]['lat'], 'lon': nodes[i]['lon']} for i in w['nodes'] if i in nodes]
out = []
for e in d['elements']:
    t = e.get('tags', {})
    if e['type'] == 'node' and t.get('natural') == 'peak':
        out.append(e)
    elif e['type'] == 'way' and ('aerialway' in t or 'piste:type' in t or t.get('landuse') == 'winter_sports'):
        out.append({'type': 'way', 'id': e['id'], 'tags': t, 'geometry': geom(e)})
    elif e['type'] == 'relation' and t.get('landuse') == 'winter_sports':
        members = [{'type': 'way', 'ref': m['ref'], 'role': m.get('role', ''), 'geometry': geom(ways[m['ref']])}
                   for m in e.get('members', []) if m['type'] == 'way' and m['ref'] in ways]
        out.append({'type': 'relation', 'id': e['id'], 'tags': t, 'members': members})
json.dump({'elements': out}, open(sys.argv[2], 'w'))
print('converted', len(out), 'elements')
