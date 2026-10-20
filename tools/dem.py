# Elevation from AWS Terrain Tiles (terrarium encoding): decode PNG tiles and sample heights by lat/lon.
import struct, zlib, math, sys, glob, os
def read_png(path):
    data = open(path, 'rb').read()
    assert data[:8] == b'\x89PNG\r\n\x1a\n'
    pos = 8; idat = b''; w = h = None
    while pos < len(data):
        ln = struct.unpack('>I', data[pos:pos+4])[0]; typ = data[pos+4:pos+8]; chunk = data[pos+8:pos+8+ln]; pos += 12 + ln
        if typ == b'IHDR':
            w, h, bd, ct, _, _, il = struct.unpack('>IIBBBBB', chunk); assert bd == 8 and ct in (2, 6) and il == 0; bpp = 3 if ct == 2 else 4
        elif typ == b'IDAT': idat += chunk
        elif typ == b'IEND': break
    raw = zlib.decompress(idat); stride = w * bpp; out = bytearray(h * stride); prev = bytearray(stride); i = 0
    for y in range(h):
        f = raw[i]; i += 1; line = bytearray(raw[i:i+stride]); i += stride
        for x in range(stride):
            a = line[x-bpp] if x >= bpp else 0; b = prev[x]; c = prev[x-bpp] if x >= bpp else 0
            if f == 1: line[x] = (line[x] + a) & 255
            elif f == 2: line[x] = (line[x] + b) & 255
            elif f == 3: line[x] = (line[x] + ((a + b) >> 1)) & 255
            elif f == 4:
                p = a + b - c; pa, pb, pc = abs(p-a), abs(p-b), abs(p-c)
                line[x] = (line[x] + (a if pa <= pb and pa <= pc else b if pb <= pc else c)) & 255
        out[y*stride:(y+1)*stride] = line; prev = line
    return w, h, bpp, out
Z = 14; N = 2 ** Z
tiles = {}
def load(dirp):
    for p in glob.glob(os.path.join(dirp, 't_14_*.png')):
        _, z, x, y = os.path.basename(p)[:-4].split('_')
        w, h, bpp, px = read_png(p)
        el = [0.0] * (256 * 256)
        for k in range(256 * 256):
            r, g, b = px[k*bpp], px[k*bpp+1], px[k*bpp+2]
            el[k] = r * 256 + g + b / 256 - 32768
        tiles[(int(x), int(y))] = el
def px_of(lat, lon):
    r = math.radians(lat)
    return ((lon + 180) / 360 * N * 256, (1 - math.log(math.tan(r) + 1 / math.cos(r)) / math.pi) / 2 * N * 256)
def elev_px(X, Y):
    tx, ty = int(X // 256), int(Y // 256); t = tiles[(tx, ty)]
    return t[int(Y - ty*256) * 256 + int(X - tx*256)]
def elev(lat, lon):
    X, Y = px_of(lat, lon); X -= .5; Y -= .5
    x0, y0 = math.floor(X), math.floor(Y); fx, fy = X - x0, Y - y0
    e = lambda a, b: elev_px(a, b)
    return (e(x0, y0) * (1-fx) + e(x0+1, y0) * fx) * (1-fy) + (e(x0, y0+1) * (1-fx) + e(x0+1, y0+1) * fx) * fy
if __name__ == '__main__':
    load(sys.argv[1])
    for name, lat, lon in [('Mt Cardrona 1936', -44.8514257, 168.9394258), ('peak 1800', -44.8450304, 168.9332625), ("McDougall's bottom", -44.87217, 168.94850), ("McDougall's top", -44.86464, 168.94500), ('Soho top', -44.85665, 168.94479), ('Captain top', -44.85875, 168.94500), ('Valley View bottom', -44.87529, 168.96318), ('Willows bottom', -44.87923, 168.94341), ('Soho bottom', -44.86194, 168.93140)]:
        print(f'{name:22s} {elev(lat, lon):7.1f}')
