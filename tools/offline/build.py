"""Turns published open models into the small files Octave downloads for use without internet.

    python build.py <folder with the originals> <folder for the results>

The originals, and where they come from, are listed in SOURCES. Results are named after their own SHA-256,
and ../../js/packs.js lists them. Needs: numpy, onnx, onnxruntime, sentencepiece."""
import gzip, hashlib, json, os, sys
import numpy as np, onnx
from onnx import numpy_helper as nh, TensorProto as T
from sentencepiece import sentencepiece_model_pb2 as spm
import convert

SOURCES = {
    'sense': 'SenseVoiceSmall by FunAudioLLM (Alibaba Group), FunASR Model License 1.1, as prepared for sherpa-onnx (int8)',
    'nemo': 'NVIDIA NeMo stt_multilingual_fastconformer_hybrid_large_pc_blend_eu, CC BY 4.0, https://huggingface.co/csukuangfj/sherpa-onnx-nemo-fast-conformer-ctc-en-de-es-fr-14288',
    'tha': 'Thai Zipformer trained on GigaSpeech 2 by yfyeung, Apache 2.0, https://huggingface.co/yfyeung/icefall-asr-gigaspeech2-th-zipformer-2024-06-20',
    'ind': 'Indonesian Zipformer by spacewave, MIT, https://huggingface.co/spacewave/sherpa-onnx-streaming-zipformer2-id',
    'mt': 'Firefox Translations models by Mozilla, MPL 2.0, https://github.com/mozilla/translations',
    'cc': 'OpenCC 1.1.9 dictionaries, Apache 2.0, https://github.com/BYVoid/OpenCC',
    'ort': 'ONNX Runtime Web 1.31.1 by Microsoft, MIT, https://www.npmjs.com/package/onnxruntime-web',
}
src, out = (os.path.abspath(p) for p in sys.argv[1:3])
os.makedirs(out, exist_ok=True)
PART = 32 * 1024 * 1024
packs = {}


def add(pack, name, data):
    """Store one file as compressed parts, each named after its SHA-256."""
    parts = []
    for at in range(0, len(data), PART):
        raw = data[at:at + PART]
        small = gzip.compress(raw, 9, mtime=0)
        name_ = hashlib.sha256(small).hexdigest()
        with open(f'{out}/{name_}', 'wb') as f: f.write(small)
        parts.append([name_, len(small), len(raw)])
    packs.setdefault(pack, {})[name] = parts


def slim(path):
    """The model without its weights, and the weights. They load with far less memory that way."""
    m = onnx.load(path) if isinstance(path, str) else path
    g, blob, at = m.graph, [], 0
    for n in list(g.node):
        if n.op_type == 'Constant' and n.attribute[0].type == 4 and len(n.attribute[0].t.raw_data) > 1024:
            t = g.initializer.add()
            t.CopyFrom(n.attribute[0].t)
            t.name = n.output[0]
            g.node.remove(n)
    for i in g.initializer:
        raw = i.raw_data or nh.to_array(i).tobytes()
        if len(raw) < 1024: continue
        pad = -at % 64
        blob.append(b'\0' * pad)
        at += pad
        for field in ('float_data', 'int32_data', 'int64_data', 'raw_data'): i.ClearField(field)
        i.data_location = T.EXTERNAL
        for k, v in (('location', 'weights'), ('offset', str(at)), ('length', str(len(raw)))):
            e = i.external_data.add()
            e.key, e.value = k, v
        blob.append(raw)
        at += len(raw)
    del m.metadata_props[:]
    g.ClearField('value_info')
    for n in g.node: n.doc_string = ''
    return m.SerializeToString(), b''.join(blob)


def model(pack, name, path):
    graph, weights = slim(path)
    add(pack, f'{name}.onnx', graph)
    add(pack, f'{name}.weights', weights)


def words(path):
    return [l[:l.rindex(' ')] or l for l in open(path, encoding='utf8').read().rstrip('\n').split('\n')]


def meta(pack, **more):
    add(pack, 'about.json', json.dumps(more, ensure_ascii=False, separators=(',', ':')).encode())


def info(path):
    import onnxruntime as ort
    s = ort.InferenceSession(path, providers=['CPUExecutionProvider'])
    return s, s.get_modelmeta().custom_metadata_map


def sense():
    path = f'{src}/asr/sense/model.int8.onnx'
    numbers = lambda k: [float(x) for x in info(path)[1][k].split(',')]
    model('sense', 'hear', path)
    meta('sense', tokens=words(f'{src}/asr/sense/tokens.txt'), mean=numbers('neg_mean'), spread=numbers('inv_stddev'))


def nemo():
    from onnxruntime.quantization import quantize_dynamic, QuantType
    path = f'{src}/nemo.int8.onnx'
    quantize_dynamic(f'{src}/asr/nemo/model.onnx', path, weight_type=QuantType.QUInt8, op_types_to_quantize=['MatMul'])
    m = onnx.load(path)
    # Its table of places in time covers 400 seconds. Eighty are plenty, and 16 MB less.
    for i in m.graph.initializer:
        if list(i.dims) == [1, 9999, 512]: i.CopyFrom(nh.from_array(nh.to_array(i)[:, 4000:5999], i.name)); done = i.name
    for n in m.graph.node:
        if n.op_type != 'Constant': continue
        a = nh.to_array(n.attribute[0].t)
        if a.shape == (1, 9999, 512): n.attribute[0].t.CopyFrom(nh.from_array(a[:, 4000:5999])); done = n.output[0]
        if '/pos_enc/' in n.output[0] and a.shape == () and a == 5000: n.attribute[0].t.CopyFrom(nh.from_array(np.array(1000, a.dtype)))
    assert done
    model('nemo', 'hear', m)
    meta('nemo', tokens=words(f'{src}/asr/nemo/tokens.txt'))


def zipformer(pack, folder, tail, lang):
    at = f'{src}/asr/{folder}'
    for part, end in (('encoder', '.int8'), ('decoder', ''), ('joiner', '.int8')): model(pack, part, f'{at}/{part}-{tail}{end}.onnx')
    s, more = info(f'{at}/encoder-{tail}.int8.onnx')
    states = 'decode_chunk_len' in more and {'size': s.get_inputs()[0].shape[1], 'step': int(more['decode_chunk_len']), 'list': [
        [i.name, 'int64' if 'int64' in i.type else 'float32', [1 if isinstance(d, str) else d for d in i.shape]] for i in s.get_inputs()[1:]]}
    meta(pack, lang=lang, tokens=words(f'{at}/tokens.txt'), states=states or None)


def translation(lang):
    for pair in (f'{lang}-en', f'en-{lang}'):
        tmp = f'{src}/on/{pair}'
        about = convert.convert(f'{src}/mt/{pair}.model', tmp)
        for f in ('enc.onnx', 'dec.onnx', *(('emb',) if about['tied'] else ('emb-src', 'emb-trg'))): add(lang, f'{pair}/{f}', open(f'{tmp}/{f}', 'rb').read())
        for name, f in ([('words', 'vocab')] if about['tied'] and os.path.exists(f'{src}/mt/{pair}.vocab') else [('words-src', 'srcVocab'), ('words-trg', 'trgVocab')]):
            m = spm.ModelProto()
            m.ParseFromString(open(f'{src}/mt/{pair}.{f}', 'rb').read())
            assert m.trainer_spec.model_type == 1 and m.normalizer_spec.name == 'nmt_nfkc'
            add(lang, f'{pair}/{name}', '\n'.join(f'{p.piece}\t{p.score:.4f}' for p in m.pieces).encode())


def han():
    """Simplified and Traditional characters, the Hong Kong way: single ones, and the words where those are not enough."""
    read = lambda f: {a: b.split(' ')[0] for a, b in (l.rstrip('\n').split('\t') for l in open(f'{src}/cc/{f}.txt', encoding='utf8') if '\t' in l)}
    one, many, back, hk = (read(f) for f in ('STCharacters', 'STPhrases', 'TSCharacters', 'HKVariants'))
    usual = str.maketrans('羣衞麪', '群衛麵')  # what people in Hong Kong really type
    here = lambda s: ''.join(hk.get(c, c) for c in s).translate(usual)
    to = {a: here(b) for a, b in one.items()}
    for c in hk: to.setdefault(c, here(c))
    to = {a: b for a, b in to.items() if a != b}
    keep = {}

    def turn(s):
        o, i = '', 0
        while i < len(s):
            for k in range(min(8, len(s) - i), 1, -1):
                if s[i:i + k] in keep: o += keep[s[i:i + k]]; i += k; break
            else: o += to.get(s[i], s[i]); i += 1
        return o
    for a in sorted(many, key=len):
        if turn(a) != here(many[a]): keep[a] = here(many[a])
    simple = {a: b for a, b in back.items() if a != b}
    for a, b in hk.items():
        if a != b: simple.setdefault(b, back.get(a, a))
    flat = lambda d: ''.join(a + b for a, b in d.items() if len(a) == len(b) == 1)
    add('han', 'han', '\n'.join(['to\t' + flat(to), 'words\t' + ' '.join(f'{a}={b}' for a, b in keep.items()), 'back\t' + flat(simple)]).encode())


if __name__ == '__main__':
    only = sys.argv[3:]
    jobs = {'engine': lambda: add('engine', 'ort.wasm', open(f'{src}/ort/ort-wasm-simd-threaded.wasm', 'rb').read()), 'sense': sense, 'nemo': nemo, 'han': han,
            'hear-th': lambda: zipformer('hear-th', 'tha', 'epoch-12-avg-5', 'th'), 'hear-id': lambda: zipformer('hear-id', 'ind', 'iter-100000-avg-15-chunk-32-left-256', 'id'),
            **{l: (lambda l=l: translation(l)) for l in ('zh', 'fr', 'es', 'id', 'ko', 'ja', 'th')}}
    for name in only or jobs: jobs[name]()
    for name, files in packs.items():
        json.dump(files, open(f'{src}/list-{name}.json', 'w'))
        print(name, round(sum(p[1] for f in files.values() for p in f) / 1e6, 1), 'MB to download,', round(sum(p[2] for f in files.values() for p in f) / 1e6, 1), 'MB kept')
    if all(os.path.exists(f'{src}/list-{n}.json') for n in jobs):
        lines = [f"  '{n}': {json.dumps(json.load(open(f'{src}/list-{n}.json')), separators=(',', ':'))}," for n in jobs]
        with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../js/packs.js'), 'w') as f:
            f.write('// Written by tools/offline/build.py. What can be downloaded for use without internet.\n// Each file is a list of parts: [SHA-256, bytes to download, bytes kept].\nexport const PACKS = {\n' + '\n'.join(lines) + '\n};\n')
