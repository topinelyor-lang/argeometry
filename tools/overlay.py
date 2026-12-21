"""Учебные надписи для AR: табличка с формулами и подписи размеров.

Встроенный шрифт Sculta знает только A–Z и цифры, поэтому русский текст и формулы рисуются
через Pillow и добавляются в готовый GLB как плоские прямоугольники с текстурой.
Табличка и подписи лежат в одной картинке (атлас): сверху табличка 1024×512, ниже подписи 512×128.
"""
import io
import json
import math
import os
import struct

from PIL import Image, ImageDraw, ImageFont

FONTS = ['/System/Library/Fonts/SFNS.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf']
FONT = next((f for f in FONTS if os.path.exists(f)), None)

INK = (18, 21, 40)
BLUE = (36, 72, 214)
CORAL = (226, 64, 50)
MUTED = (70, 76, 100)
LINE = (201, 211, 245)

PLATE_PX = (1024, 512)
LABEL_PX = (512, 128)
PLATE_M = (0.24, 0.12)          # табличка в AR: 24 × 12 см
LABEL_M = (0.08, 0.02)          # подпись размера: 8 × 2 см


def font(size, weight='Regular'):
    f = ImageFont.truetype(FONT, size)
    try:
        f.set_variation_by_name(weight)
    except (OSError, ValueError, AttributeError):
        pass                    # не вариативный шрифт: остаётся обычное начертание
    return f


def fit(text, size, weight, width):
    """Шрифт, при котором строка помещается в ширину."""
    while size > 18:
        f = font(size, weight)
        if f.getlength(text) <= width:
            return f
        size -= 2
    return font(size, weight)


def wrap(text, f, width):
    words, lines, cur = text.split(), [], ''
    for w in words:
        t = (cur + ' ' + w).strip()
        if f.getlength(t) <= width or not cur:
            cur = t
        else:
            lines.append(cur)
            cur = w
    if cur:
        lines.append(cur)
    return lines


STYLE = {                       # размер, начертание, цвет
    'text': (40, 'Semibold', INK),
    'key': (42, 'Bold', INK),
    'accent': (50, 'Bold', CORAL),
    'muted': (32, 'Medium', MUTED),
}


def draw_plate(im, ox, oy, title, lines):
    W, H = PLATE_PX
    d = ImageDraw.Draw(im)
    d.rounded_rectangle((ox + 4, oy + 4, ox + W - 5, oy + H - 5), radius=44, fill=(255, 255, 255, 255), outline=LINE + (255,), width=6)
    d.rounded_rectangle((ox + 26, oy + 44, ox + 36, oy + H - 44), radius=5, fill=BLUE + (255,))
    pad, x, inner = 32, ox + 62, W - 62 - 40
    y = oy + pad
    tf = fit(title, 60, 'Bold', inner)
    d.text((x, y), title, font=tf, fill=BLUE + (255,))
    y += int(tf.size * 1.3)
    rows = []
    for text, kind in lines:
        size, weight, color = STYLE[kind]
        for part in wrap(text, font(size, weight), inner):
            rows.append((part, size, weight, color))
    # строки растягиваются на всю табличку (до ×1,25) или сжимаются, если их много
    room = oy + H - pad - y
    need = sum(r[1] * 1.3 for r in rows)
    k = min(1.25, room / need) if need else 1.0
    for text, size, weight, color in rows:
        f = fit(text, max(18, int(size * k)), weight, inner)
        d.text((x, y), text, font=f, fill=color + (255,))
        y += int(size * k * 1.3)


def draw_label(im, ox, oy, text):
    W, H = LABEL_PX
    d = ImageDraw.Draw(im)
    d.rounded_rectangle((ox + 4, oy + 4, ox + W - 5, oy + H - 5), radius=(H - 8) // 2, fill=(255, 255, 255, 255), outline=CORAL + (255,), width=7)
    f = fit(text, 72, 'Semibold', W - 70)
    tw = f.getlength(text)
    asc, desc = f.getmetrics()
    d.text((ox + (W - tw) / 2, oy + (H - asc - desc) / 2 + 2), text, font=f, fill=INK + (255,))


def atlas(plate, labels):
    """plate: (title, [(text, kind)]) или None; labels: [text]. Возвращает PNG и UV-прямоугольники."""
    W = PLATE_PX[0]
    top = PLATE_PX[1] if plate else 0
    rows = (len(labels) + 1) // 2
    H = top + rows * LABEL_PX[1]
    im = Image.new('RGBA', (W, max(H, 4)), (255, 255, 255, 0))
    uvs = {}
    if plate:
        draw_plate(im, 0, 0, *plate)
        uvs['plate'] = (0, 0, PLATE_PX[0] / W, top / H)
    for i, t in enumerate(labels):
        ox, oy = (i % 2) * LABEL_PX[0], top + (i // 2) * LABEL_PX[1]
        draw_label(im, ox, oy, t)
        uvs[i] = (ox / W, oy / H, (ox + LABEL_PX[0]) / W, (oy + LABEL_PX[1]) / H)
    buf = io.BytesIO()
    im.quantize(colors=48, method=Image.Quantize.FASTOCTREE).save(buf, 'PNG', optimize=True)
    return buf.getvalue(), uvs, im

# ---------- геометрия прямоугольников ----------


def card(center, size, elevation_deg):
    """Прямоугольник, повёрнутый лицом к зрителю (−y) и откинутый назад: 0° — лежит, 90° — стоит.
    Возвращает углы в порядке: левый нижний, правый нижний, правый верхний, левый верхний."""
    e = math.radians(elevation_deg)
    w, h = size[0] / 2, size[1] / 2
    ux, uy, uz = 0.0, math.cos(e), math.sin(e)        # «вверх» по плоскости карточки
    c = center
    return [(c[0] + sx * w, c[1] + sy * h * uy, c[2] + sy * h * uz)
            for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]


def plate_corners(points, gap):
    """Табличка стоит справа от сцены, у её переднего края, откинувшись назад на 20°,
    как подпись к экспонату: так она не закрывает ни тело, ни размеры перед ним."""
    xmax = max(p[0] for p in points)
    ymin = min(p[1] for p in points)
    e = math.radians(70)
    w, h = PLATE_M
    c = (xmax + gap + w / 2, ymin + 0.01 + h / 2 * math.cos(e), 0.004 + h / 2 * math.sin(e))
    return card(c, PLATE_M, 70)

# ---------- запись в GLB ----------


def to_gltf(p):
    return (p[0], p[2], -p[1])


def _pad(b, fill=b'\x00'):
    return b + fill * ((4 - len(b) % 4) % 4)


def add_overlay(glb_path, png, groups):
    """groups: [(имя материала, [(углы, (u0, v0, u1, v1))])]. Все группы используют одну текстуру."""
    with open(glb_path, 'rb') as fh:
        data = fh.read()
    jlen = struct.unpack_from('<I', data, 12)[0]
    j = json.loads(data[20:20 + jlen])
    boff = 20 + jlen
    blen = struct.unpack_from('<I', data, boff)[0]
    binb = bytearray(data[boff + 8:boff + 8 + blen])

    def view(raw, target=None):
        while len(binb) % 4:
            binb.append(0)
        v = {'buffer': 0, 'byteOffset': len(binb), 'byteLength': len(raw)}
        if target:
            v['target'] = target
        binb.extend(raw)
        j['bufferViews'].append(v)
        return len(j['bufferViews']) - 1

    def accessor(raw, ctype, count, typ, target, mm=None):
        a = {'bufferView': view(raw, target), 'componentType': ctype, 'count': count, 'type': typ}
        if mm:
            a['min'], a['max'] = mm
        j['accessors'].append(a)
        return len(j['accessors']) - 1

    img = view(png)
    j.setdefault('images', []).append({'bufferView': img, 'mimeType': 'image/png'})
    j.setdefault('samplers', []).append({'magFilter': 9729, 'minFilter': 9987, 'wrapS': 33071, 'wrapT': 33071})
    j.setdefault('textures', []).append({'sampler': len(j['samplers']) - 1, 'source': len(j['images']) - 1})
    tex = len(j['textures']) - 1
    scene = j['scenes'][j.get('scene', 0)]
    for name, quads in groups:
        if not quads:
            continue
        pos, nor, uv, idx = [], [], [], []
        for corners, (u0, v0, u1, v1) in quads:
            P = [to_gltf(p) for p in corners]
            a, b, c = P[0], P[1], P[3]
            n = (
                (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]),
                (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]),
                (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]),
            )
            ln = math.sqrt(sum(x * x for x in n)) or 1
            n = tuple(x / ln for x in n)
            base = len(pos)
            pos += P
            nor += [n] * 4
            uv += [(u0, v1), (u1, v1), (u1, v0), (u0, v0)]
            idx += [base, base + 1, base + 2, base, base + 2, base + 3]
        mm = ([min(p[i] for p in pos) for i in range(3)], [max(p[i] for p in pos) for i in range(3)])
        prim = {
            'attributes': {
                'POSITION': accessor(struct.pack(f'<{len(pos) * 3}f', *[x for p in pos for x in p]), 5126, len(pos), 'VEC3', 34962, mm),
                'NORMAL': accessor(struct.pack(f'<{len(nor) * 3}f', *[x for p in nor for x in p]), 5126, len(nor), 'VEC3', 34962),
                'TEXCOORD_0': accessor(struct.pack(f'<{len(uv) * 2}f', *[x for p in uv for x in p]), 5126, len(uv), 'VEC2', 34962),
            },
            'indices': accessor(_pad(struct.pack(f'<{len(idx)}H', *idx)), 5123, len(idx), 'SCALAR', 34963),
            'material': len(j['materials']),
            'mode': 4,
        }
        j['materials'].append({
            'name': name,
            'pbrMetallicRoughness': {'baseColorTexture': {'index': tex}, 'metallicFactor': 0.0, 'roughnessFactor': 0.9},
            'emissiveTexture': {'index': tex}, 'emissiveFactor': [0.55, 0.55, 0.55],
            'alphaMode': 'MASK', 'alphaCutoff': 0.5,
        })
        j['meshes'].append({'name': name, 'primitives': [prim]})
        j['nodes'].append({'name': name, 'mesh': len(j['meshes']) - 1})
        scene['nodes'].append(len(j['nodes']) - 1)
    while len(binb) % 4:
        binb.append(0)
    j['buffers'][0]['byteLength'] = len(binb)
    jb = _pad(json.dumps(j, separators=(',', ':'), ensure_ascii=False).encode('utf-8'), b' ')
    out = struct.pack('<4sII', b'glTF', 2, 12 + 8 + len(jb) + 8 + len(binb))
    out += struct.pack('<I4s', len(jb), b'JSON') + jb + struct.pack('<I4s', len(binb), b'BIN\x00') + bytes(binb)
    with open(glb_path, 'wb') as fh:
        fh.write(out)
