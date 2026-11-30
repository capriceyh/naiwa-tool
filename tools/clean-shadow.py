#!/usr/bin/env python3
# 清掉条带里残留的"地面投影"：AI 生成的帧常在脚底留一块浅灰色地面反光。
#
# 判定逻辑（比按 alpha 阈值粗暴清除稳得多）：
#   1. 找出所有「中性浅白」像素：色相不偏（max-min 小）+ 亮度高。角色的肚皮是暖奶油色
#      （max-min > 25），因此不会被算进来 —— 这是区分影子和肚皮的关键。
#   2. 对它们做连通域分析。
#   3. 只清除「整块都贴在画面底部」且「面积不大」的连通域。角色头顶的高光也在底部之外。
#   4. 顺手把紧贴清除区的半透明雾边一起收掉，避免留一圈毛刺。
#
# 用法: clean-shadow.py <strip.png> [--dry] [--bottom 0.80]
import sys
import zlib
import struct

BOTTOM_RATIO = 0.85
PALE_MIN = 190         # 三通道最小值高于它才算"浅"
PALE_SPREAD = 50       # max-min 小于它才算"不偏色"（放宽，靠几何兜底）
MAX_AREA = 3000
MAX_HEIGHT = 14        # 地面投影一定又宽又扁；脚、腿都比这高


def load_png(path):
    data = open(path, 'rb').read()
    assert data[:8] == b'\x89PNG\r\n\x1a\n', 'not a png'
    i = 8
    w = h = None
    ctype = None
    idat = b''
    while i < len(data):
        ln = struct.unpack('>I', data[i:i + 4])[0]
        typ = data[i + 4:i + 8]
        chunk_data = data[i + 8:i + 8 + ln]
        i += 12 + ln
        if typ == b'IHDR':
            w, h, _bd, ctype = struct.unpack('>IIBB', chunk_data[:10])
        elif typ == b'IDAT':
            idat += chunk_data
    bpp = {0: 1, 2: 3, 4: 2, 6: 4}[ctype]
    stride = w * bpp
    raw = zlib.decompress(idat)
    out = bytearray()
    prev = bytearray(stride)
    pos = 0
    for _y in range(h):
        f = raw[pos]
        pos += 1
        line = bytearray(raw[pos:pos + stride])
        pos += stride
        for x in range(stride):
            a = line[x - bpp] if x >= bpp else 0
            b = prev[x]
            c = prev[x - bpp] if x >= bpp else 0
            if f == 1:
                line[x] = (line[x] + a) & 255
            elif f == 2:
                line[x] = (line[x] + b) & 255
            elif f == 3:
                line[x] = (line[x] + (a + b) // 2) & 255
            elif f == 4:
                p = a + b - c
                pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
                pr = a if (pa <= pb and pa <= pc) else (b if pb <= pc else c)
                line[x] = (line[x] + pr) & 255
        out += line
        prev = line
    return w, h, bpp, out


def chunk(tag, payload):
    return (struct.pack('>I', len(payload)) + tag + payload
            + struct.pack('>I', zlib.crc32(tag + payload) & 0xffffffff))


def save_png(path, w, h, bpp, px):
    ctype = {1: 0, 2: 4, 3: 2, 4: 6}[bpp]
    raw = bytearray()
    for y in range(h):
        raw.append(0)
        raw += px[y * w * bpp:(y + 1) * w * bpp]
    body = b'\x89PNG\r\n\x1a\n'
    body += chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, ctype, 0, 0, 0))
    body += chunk(b'IDAT', zlib.compress(bytes(raw), 9))
    body += chunk(b'IEND', b'')
    open(path, 'wb').write(body)


def main():
    path = sys.argv[1]
    dry = '--dry' in sys.argv
    ratio = BOTTOM_RATIO
    if '--bottom' in sys.argv:
        ratio = float(sys.argv[sys.argv.index('--bottom') + 1])
    force_band = None
    if '--force-band' in sys.argv:
        force_band = int(sys.argv[sys.argv.index('--force-band') + 1])

    w, h, bpp, px = load_png(path)
    assert bpp == 4, 'need RGBA'
    y_cut = int(h * ratio)

    def neutral_light(x, y):
        o = (y * w + x) * 4
        r, g, b, a = px[o], px[o + 1], px[o + 2], px[o + 3]
        if a == 0:
            return False
        mn, mx = min(r, g, b), max(r, g, b)
        return mn > PALE_MIN and mx - mn < PALE_SPREAD

    seen = bytearray(w * h)
    kill = bytearray(w * h)
    comps = []

    for sy in range(y_cut, h):
        for sx in range(w):
            if seen[sy * w + sx] or not neutral_light(sx, sy):
                continue
            stack = [(sx, sy)]
            seen[sy * w + sx] = 1
            pts = []
            while stack:
                x, y = stack.pop()
                pts.append((x, y))
                for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    nx, ny = x + dx, y + dy
                    if nx < 0 or ny < 0 or nx >= w or ny >= h:
                        continue
                    if seen[ny * w + nx] or not neutral_light(nx, ny):
                        continue
                    seen[ny * w + nx] = 1
                    stack.append((nx, ny))
            xs = [p[0] for p in pts]
            ys = [p[1] for p in pts]
            comps.append({
                'n': len(pts),
                'x': (min(xs), max(xs)),
                'y': (min(ys), max(ys)),
                'pts': pts,
            })

    targets = [
        c for c in comps
        if c['n'] <= MAX_AREA
        and c['y'][0] >= y_cut
        and (c['y'][1] - c['y'][0] + 1) <= MAX_HEIGHT
    ]
    print(f'{path}: {w}x{h}, 底部连通域 {len(comps)} 个, 判定为投影 {len(targets)} 个')
    for c in targets:
        print(f"  面积 {c['n']:4d}  x {c['x'][0]}-{c['x'][1]}  y {c['y'][0]}-{c['y'][1]}")
    big = [c for c in comps if c not in targets]
    if big:
        print(f'  另有 {len(big)} 块被判为角色本体（最大一块面积 {max(c["n"] for c in big)}），未动')

    if dry or not targets:
        return

    for c in targets:
        for x, y in c['pts']:
            kill[y * w + x] = 1

    # 补第二刀：逐列定位"脚底"，脚下方的一切浅色像素都是地面投影。
    # 脚是深褐色（三通道都低），投影是浅灰白；逐列取最下方的深色像素当基准线，
    # 基准线以下只清浅色像素，所以不会啃掉脚本身。没有脚的那几列（两脚之间）直接清。
    def dark_bottom(x):
        yb = -1
        for y in range(max(0, y_cut - 12), h):
            o = (y * w + x) * 4
            if px[o + 3] > 200 and min(px[o], px[o + 1], px[o + 2]) < 170:
                yb = y
        return yb

    base = [dark_bottom(x) for x in range(w)]
    for y in range(y_cut, h):
        for x in range(w):
            if kill[y * w + x]:
                continue
            o = (y * w + x) * 4
            if px[o + 3] == 0:
                continue
            r, g, b = px[o], px[o + 1], px[o + 2]
            mn, mx = min(r, g, b), max(r, g, b)
            if mn <= PALE_MIN or mx - mn >= PALE_SPREAD:
                continue
            yb = base[x]
            if yb < 0 or y > yb:
                kill[y * w + x] = 1

    # 第三刀（可选）：--force-band N 把 N 以下的所有浅色像素一律清掉。
    # 这个高度上角色的脚是深橄榄色（三通道都很低），浅色的只可能是地面残影，
    # 所以阈值放得比上面宽，避免残影因为偏暖而漏网。
    if force_band is not None:
        for y in range(max(0, force_band), h):
            for x in range(w):
                if kill[y * w + x]:
                    continue
                o = (y * w + x) * 4
                if px[o + 3] == 0:
                    continue
                r, g, b = px[o], px[o + 1], px[o + 2]
                mn, mx = min(r, g, b), max(r, g, b)
                if mn > 150 and mx - mn < 70:
                    kill[y * w + x] = 1

    removed = 0
    for y in range(h):
        for x in range(w):
            if kill[y * w + x]:
                px[(y * w + x) * 4 + 3] = 0
                removed += 1

    save_png(path, w, h, bpp, px)
    print(f'已清除 {removed} 像素并写回')


if __name__ == '__main__':
    main()
