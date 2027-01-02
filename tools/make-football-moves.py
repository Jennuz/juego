"""Adapta a nuestros futbolistas movimientos de Gameplay Football (dominio público).

Uso: python3 -I tools/make-football-moves.py CARPETA_ANIMATIONS SALIDA.json [nombre=archivo ...]
CARPETA_ANIMATIONS es third_party/gfootball_engine/data/media/animations de
https://github.com/google-research/football. Sin lista, usa los de MOVES.

Allá: x izquierda, y atrás, z arriba, 100 cuadros por segundo, piernas de 0,86 m.
Acá:  x izquierda, y arriba, z adelante, 30 cuadros por segundo.
"""
import base64
import json
import math
import os
import sys

BONES = ['hips', 'spine', 'chest', 'neck', 'head', 'armL', 'foreL', 'handL', 'armR', 'foreR', 'handR',
         'legL', 'shinL', 'footL', 'legR', 'shinR', 'footR']
FROM = {'hips': ('body', 1), 'spine': ('middle', 0.5), 'chest': ('middle', 0.5), 'neck': ('neck', 0.5), 'head': ('neck', 0.5)}
for s, o in (('L', 'left_'), ('R', 'right_')):
    FROM.update({'arm' + s: (o + 'shoulder', 1), 'fore' + s: (o + 'elbow', 1), 'leg' + s: (o + 'thigh', 1),
                 'shin' + s: (o + 'knee', 1), 'foot' + s: (o + 'ankle', 1)})
FPS = 30
LEG = 0.86
HIP = 0.96
STAND = 1.1295  # altura de la cadera de pie en moves.json

# nombre: (archivo, pierna con que toca el balón)
MOVES = {
    'shoot': ('shot/walk/010_short', 'L'),
    'drive': ('shot/sprint/030', 'L'),
    'pass': ('pass/walk/000', 'L'),
    'touch': ('pass/walk/000_short', 'R'),
    'long': ('highpass/walk/000', 'R'),
    'volley': ('highpass/walk/045_air_left', 'L'),
    'bicycle': ('shot/idle/180_bicycle', 'L'),
    'dive': ('shot/sprint/000_headerdive', 'L'),
    'slide': ('sliding/sprint/000_ballside', 'R'),
    'crash': ('trip/trip_t3/sprint/000', 'L'),
    'knees': ('trip/trip_t2/sprint/side_behind', 'L'),
    'stumble': ('trip/trip_t2/dribble/000_accel', 'L'),
    'upback': ('movement_special/idle/special/000_stand_up_from_back', 'L'),
    'throw': ('pass/idle/special/000_throw', 'L'),
    'trap': ('trap/idle/000_IB000', 'R'),
    'knee': ('trap/walk/highballs/000_knee', 'R'),
    'pickup': ('deflect/idle/000_ground_holdball', 'L'),
    'grief': ('celebration/sad_normal/000', 'L'),
}


def read(path):
    """Cuadros clave de cada hueso, y el cuadro en que se toca el balón."""
    tracks, touch = {}, 0
    for line in open(path, encoding='ascii', errors='ignore'):
        p = [x.strip() for x in line.split(',') if x.strip()]
        if not p:
            continue
        if p[0] == 'extension':
            touch = int(p[2])
            continue
        size = 4 if p[0] == 'player' else 5
        if p[0] != 'player' and p[0] not in {v[0] for v in FROM.values()}:
            continue
        v = [float(x) for x in p[1:]]
        tracks[p[0]] = [(v[i], v[i + 1:i + size]) for i in range(0, len(v) - size + 1, size)]
    return tracks, touch


def slerp(a, b, u):
    c = sum(x * y for x, y in zip(a, b))
    if c < 0:
        b, c = [-x for x in b], -c
    if c > 0.9999:
        r = [x + (y - x) * u for x, y in zip(a, b)]
    else:
        t = math.acos(c)
        r = [(math.sin((1 - u) * t) * x + math.sin(u * t) * y) / math.sin(t) for x, y in zip(a, b)]
    n = math.sqrt(sum(x * x for x in r))
    return [x / n for x in r]


def at(track, t, mix):
    if not track:
        return [0, 0, 0, 1]
    if t <= track[0][0]:
        return track[0][1]
    for (t0, a), (t1, b) in zip(track, track[1:]):
        if t <= t1:
            return mix(a, b, (t - t0) / (t1 - t0))
    return track[-1][1]


def convert(path):
    tracks, touch = read(path)
    end = tracks['body'][-1][0]
    n = int(end / 100 * FPS) + 1
    raw, h, last = [], [], {}
    lerp = lambda a, b, u: [x + (y - x) * u for x, y in zip(a, b)]
    for i in range(n):
        t = i * 100 / FPS
        h.append(round((at(tracks['player'], t, lerp)[2]) / LEG + STAND, 4))
        for bone in BONES:
            q = [0, 0, 0, 1]
            if bone in FROM:
                name, part = FROM[bone]
                # El giro del tronco y del cuello se reparte entre dos huesos
                q = slerp([0, 0, 0, 1], at(tracks[name], t, slerp), part)
            x, y, z, w = q
            q = [w, x, z, -y]
            if bone in last and sum(a * b for a, b in zip(q, last[bone])) < 0:
                q = [-a for a in q]
            last[bone] = q
            raw += [max(-32767, min(32767, round(a * 32767))) for a in q]
    data = b''.join(v.to_bytes(2, 'little', signed=True) for v in raw)
    return {'n': n, 'q': base64.b64encode(data).decode(), 'h': h, 'fps': FPS, 'hit': round(touch / 100 * FPS, 2)}


if __name__ == '__main__':
    root, out, *extra = sys.argv[1:]
    moves = {k: (f, 'L') for k, f in (e.split('=', 1) for e in extra)} or MOVES
    clips = {name: {**convert(os.path.join(root, f'{file}.anim')), 'foot': foot} for name, (file, foot) in moves.items()}
    json.dump({'clips': clips}, open(out, 'w'), separators=(',', ':'))
    print(os.path.getsize(out), 'bytes', {k: (v['n'], v['hit']) for k, v in clips.items()})
