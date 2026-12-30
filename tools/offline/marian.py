"""Reads a Marian model file with 8-bit weights, as Firefox Translations publishes them."""
import struct
import numpy as np


def load(path):
    b = open(path, 'rb').read()
    _, n = struct.unpack('<QQ', b[:16])
    at = 16
    heads = [struct.unpack('<QQQQ', b[at + i * 32:at + i * 32 + 32]) for i in range(n)]
    at += n * 32
    names, shapes, out = [], [], {}
    for h in heads:
        names.append(b[at:at + h[0] - 1].decode())
        at += h[0]
    for h in heads:
        shapes.append(struct.unpack('<%di' % h[2], b[at:at + 4 * h[2]]))
        at += 4 * h[2]
    at += 8 + struct.unpack('<Q', b[at:at + 8])[0]
    for (_, kind, _, size), name, shape in zip(heads, names, shapes):
        raw, k = b[at:at + size], int(np.prod(shape))
        at += size
        if kind == 0x4101:  # 8-bit weights, then their scale. All but the word table are stored on their side.
            w = np.frombuffer(raw[:k], np.int8)
            out[name] = (w.reshape(shape) if 'Wemb' in name else w.reshape(shape[1], shape[0]).T, struct.unpack('<f', raw[k:k + 4])[0])
        elif kind == 0x404:
            out[name] = np.frombuffer(raw[:4 * k], np.float32).reshape(shape)
    return out
