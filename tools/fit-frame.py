import struct
import sys
import zlib
from collections import deque

# 把新生成的大笑帧归一化到与 previews 素材完全一致的规格：
# 192x208 画布，角色高 198，脚底落在 y=202，水平居中。
# 这样 CSS 里不需要给这张单独写尺寸。

TARGET_W, TARGET_H = 192, 208
TARGET_ROLE_H = 198
TARGET_FEET_Y = 202


def read_png(path):
    d = open(path, 'rb').read()
    pos = 8
    idat = b''
    while pos < len(d):
        ln = struct.unpack('>I', d[pos:pos + 4])[0]
        typ = d[pos + 4:pos + 8]
        data = d[pos + 8:pos + 8 + ln]
        if typ == b'IHDR':
            w, h, bd, ct = struct.unpack('>IIBB', data[:10])
        elif typ == b'IDAT':
            idat += data
        pos += 12 + ln
    if bd != 8 or ct != 6:
        raise SystemExit(f'only RGBA8 supported, got bit={bd} type={ct}')
    raw = zlib.decompress(idat)
    bpp, stride = 4, w * 4
    out = bytearray(w * h * bpp)
    prev = bytearray(stride)
    p = 0
    for y in range(h):
        ft = raw[p]
        p += 1
        line = bytearray(raw[p:p + stride])
        p += stride
        if ft == 1:
            for i in range(bpp, stride):
                line[i] = (line[i] + line[i - bpp]) & 255
        elif ft == 2:
            for i in range(stride):
                line[i] = (line[i] + prev[i]) & 255
        elif ft == 3:
            for i in range(stride):
                a = line[i - bpp] if i >= bpp else 0
                line[i] = (line[i] + ((a + prev[i]) >> 1)) & 255
        elif ft == 4:
            for i in range(stride):
                a = line[i - bpp] if i >= bpp else 0
                b = prev[i]
                c = prev[i - bpp] if i >= bpp else 0
                pa, pb, pc = abs(b - c), abs(a - c), abs(a + b - 2 * c)
                pr = a if (pa <= pb and pa <= pc) else (b if pb <= pc else c)
                line[i] = (line[i] + pr) & 255
        out[y * stride:(y + 1) * stride] = line
        prev = line
    return w, h, out


def write_png(path, w, h, px):
    raw = bytearray()
    stride = w * 4
    for y in range(h):
        raw.append(0)
        raw += px[y * stride:(y + 1) * stride]
    def chunk(tag, data):
        return (struct.pack('>I', len(data)) + tag + data
                + struct.pack('>I', zlib.crc32(tag + data) & 0xffffffff))
    out = b'\x89PNG\r\n\x1a\n'
    out += chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0))
    out += chunk(b'IDAT', zlib.compress(bytes(raw), 9))
    out += chunk(b'IEND', b'')
    open(path, 'wb').write(out)


def is_bgish(r, g, b):
    # 中性灰（白底 + 地面投影）都算背景；角色是黄/褐色，饱和度差得远
    mx, mn = max(r, g, b), min(r, g, b)
    return mx - mn < 20 and mn > 148


def flood_residual(w, h, px):
    """从所有透明像素出发，把连通的浅灰地面反光也清掉。
       牙齿、肚皮被角色包围，扩散不到，不会被误删。"""
    seen = bytearray(w * h)
    dq = deque()
    for i in range(w * h):
        if px[i * 4 + 3] == 0:
            seen[i] = 1
            dq.append(i)
    removed = 0
    while dq:
        i = dq.popleft()
        y, x = divmod(i, w)
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nx, ny = x + dx, y + dy
            if 0 <= nx < w and 0 <= ny < h:
                j = ny * w + nx
                if seen[j]:
                    continue
                o = j * 4
                r, g, b, a = px[o], px[o + 1], px[o + 2], px[o + 3]
                if a == 0 or is_bgish(r, g, b):
                    if a != 0:
                        px[o + 3] = 0
                        removed += 1
                    seen[j] = 1
                    dq.append(j)
    return removed


def bbox(w, h, px, thresh=12):
    minx, maxx, miny, maxy = w, -1, h, -1
    for y in range(h):
        base = y * w * 4
        for x in range(w):
            if px[base + x * 4 + 3] > thresh:
                if x < minx:
                    minx = x
                if x > maxx:
                    maxx = x
                if y < miny:
                    miny = y
                if y > maxy:
                    maxy = y
    return minx, miny, maxx, maxy


def resize(px, w, h, nw, nh):
    """预乘 alpha 的双线性缩放，避免边缘泛出黑边"""
    out = bytearray(nw * nh * 4)
    for y in range(nh):
        sy = (y + 0.5) * h / nh - 0.5
        y0 = int(sy)
        fy = sy - y0
        if y0 < 0:
            y0, fy = 0, 0.0
        y1 = min(h - 1, y0 + 1)
        for x in range(nw):
            sx = (x + 0.5) * w / nw - 0.5
            x0 = int(sx)
            fx = sx - x0
            if x0 < 0:
                x0, fx = 0, 0.0
            x1 = min(w - 1, x0 + 1)

            acc = [0.0, 0.0, 0.0, 0.0]
            for (cx, cy, wt) in ((x0, y0, (1 - fx) * (1 - fy)), (x1, y0, fx * (1 - fy)),
                                 (x0, y1, (1 - fx) * fy), (x1, y1, fx * fy)):
                o = (cy * w + cx) * 4
                a = px[o + 3] / 255.0
                acc[0] += px[o] * a * wt
                acc[1] += px[o + 1] * a * wt
                acc[2] += px[o + 2] * a * wt
                acc[3] += a * wt
            o = (y * nw + x) * 4
            if acc[3] <= 0.0005:
                continue
            a = acc[3]
            out[o] = min(255, int(acc[0] / a + 0.5))
            out[o + 1] = min(255, int(acc[1] / a + 0.5))
            out[o + 2] = min(255, int(acc[2] / a + 0.5))
            out[o + 3] = min(255, int(a * 255 + 0.5))
    return out


def main():
    src, dst = sys.argv[1], sys.argv[2]
    w, h, px = read_png(src)
    removed = flood_residual(w, h, px)
    minx, miny, maxx, maxy = bbox(w, h, px)
    rw, rh = maxx - minx + 1, maxy - miny + 1
    print(f'source {w}x{h}, residual removed {removed}, role bbox {rw}x{rh}')

    scale = TARGET_ROLE_H / rh
    nw = max(1, round(rw * scale))
    nh = TARGET_ROLE_H
    # 先裁到角色范围再缩放
    crop = bytearray(rw * rh * 4)
    for y in range(rh):
        s = ((miny + y) * w + minx) * 4
        crop[y * rw * 4:(y + 1) * rw * 4] = px[s:s + rw * 4]
    small = resize(crop, rw, rh, nw, nh)

    canvas = bytearray(TARGET_W * TARGET_H * 4)
    ox = round((TARGET_W - nw) / 2)
    oy = TARGET_FEET_Y - nh
    for y in range(nh):
        ty = oy + y
        if not (0 <= ty < TARGET_H):
            continue
        for x in range(nw):
            tx = ox + x
            if not (0 <= tx < TARGET_W):
                continue
            s = (y * nw + x) * 4
            if small[s + 3] == 0:
                continue
            d = (ty * TARGET_W + tx) * 4
            canvas[d:d + 4] = small[s:s + 4]

    write_png(dst, TARGET_W, TARGET_H, canvas)
    print(f'wrote {dst} {TARGET_W}x{TARGET_H}, role {nw}x{nh}, feet y={TARGET_FEET_Y}')


main()
