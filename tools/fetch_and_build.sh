#!/bin/sh
# Rebuilds src/data/<mountain>_real.csv and <mountain>_layout.json for the freeroam mountains.
#   - elevation: AWS Terrain Tiles (terrarium PNGs, zoom 14), public, no key
#   - lifts, runs, ski-area boundary: OpenStreetMap via the Overpass API (ODbL)
#   - buildings, car parks, cafés: OpenStreetMap API map download (ODbL)
# Usage: sh tools/fetch_and_build.sh [cardrona|treble|remarks|coronet ...]   (all four by default)
# To add a mountain: add a case below with its bounding box (lat0 lat1 lon0 lon1),
# then a MOUNTAINS entry and park specs in src/game.html.
set -e
cd "$(dirname "$0")/.."
WORK=$(mktemp -d); trap 'rm -rf "$WORK"' EXIT
for KEY in ${@:-cardrona treble remarks coronet}; do
  case $KEY in
    cardrona) B="-44.883 -44.847 168.919 168.971"; NAME="Cardrona" ;;
    treble)   B="-44.652 -44.616 168.858 168.910"; NAME="Treble Cone" ;;
    remarks)  B="-45.075 -45.040 168.790 168.843"; NAME="The Remarkables" ;;
    coronet)  B="-44.941 -44.905 168.712 168.764"; NAME="Coronet Peak" ;;
    *) echo "unknown mountain $KEY"; exit 1 ;;
  esac
  set -- $B; LAT0=$1; LAT1=$2; LON0=$3; LON1=$4
  mkdir -p "$WORK/$KEY"
  python3 -I - "$LAT0" "$LAT1" "$LON0" "$LON1" > "$WORK/$KEY/tiles.txt" <<'PY'
import math, sys
lat0, lat1, lon0, lon1 = map(float, sys.argv[1:5]); n = 2 ** 14
tx = lambda lon: int((lon + 180) / 360 * n)
ty = lambda lat: int((1 - math.log(math.tan(math.radians(lat)) + 1 / math.cos(math.radians(lat))) / math.pi) / 2 * n)
for x in range(tx(lon0 - .002), tx(lon1 + .002) + 1):
    for y in range(ty(lat1 + .002), ty(lat0 - .002) + 1): print(x, y)
PY
  while read X Y; do
    curl -sSf --max-time 30 -A "park-laps-game data build" -o "$WORK/$KEY/t_14_${X}_${Y}.png" "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/14/$X/$Y.png"
  done < "$WORK/$KEY/tiles.txt"
  curl -sSf --max-time 120 -A "park-laps-game data build" -o "$WORK/$KEY/map.json" "https://api.openstreetmap.org/api/0.6/map.json?bbox=$LON0,$LAT0,$LON1,$LAT1"
  BB="$LAT0,$LON0,$LAT1,$LON1"
  Q="[out:json][timeout:90];(way[\"aerialway\"]($BB);way[\"piste:type\"]($BB);way[\"landuse\"=\"winter_sports\"]($BB);relation[\"landuse\"=\"winter_sports\"]($BB);node[\"natural\"=\"peak\"]($BB););out geom;"
  for TRY in 1 2 3 4; do
    curl -sS --max-time 120 -A "park-laps-game data build" --data-urlencode "data=$Q" https://overpass-api.de/api/interpreter -o "$WORK/$KEY/osm.json" || true
    head -c 1 "$WORK/$KEY/osm.json" | grep -q '{' && break
    echo "Overpass busy, retrying..."; sleep $((TRY * 15))
  done
  # Overpass down: build the same lifts, runs and boundary from the OpenStreetMap API download instead
  head -c 1 "$WORK/$KEY/osm.json" 2>/dev/null | grep -q '{' || python3 -I tools/osm_api_to_overpass.py "$WORK/$KEY/map.json" "$WORK/$KEY/osm.json"
  python3 -I tools/build_mountain.py tools "$WORK/$KEY" "$WORK/$KEY/osm.json" src/data "$KEY" $LAT0 $LAT1 $LON0 $LON1
  python3 -I tools/add_buildings.py "$WORK/$KEY/map.json" "src/data/${KEY}_layout.json" "$NAME"
done
