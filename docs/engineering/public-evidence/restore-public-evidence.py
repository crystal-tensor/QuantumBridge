"""Bounded, exact JSON evidence transport; restoration is not new verification."""
import argparse
import gzip
import hashlib
import json
import math
from pathlib import Path
from urllib.parse import urlsplit
from urllib.request import urlopen

FORMAT = 'quantumbridge.public-evidence-dag.v1'
MAX_RAW = 256 * 1024**2
MAX_PACKED = 64 * 1024**2
MAX_NODES = 2_000_000
MAX_EDGES = 4_000_000
MAX_DEPTH = 128


def encoded(value):
    return json.dumps(value, ensure_ascii=True, separators=(',', ':'), allow_nan=False).encode()


def pairs(items):
    result = {}
    for key, value in items:
        if key in result:
            raise ValueError('Duplicate JSON key')
        result[key] = value
    return result


def invalid(value):
    raise ValueError('Nonfinite JSON number')


def finite(value):
    result = float(value)
    if not math.isfinite(result):
        invalid(value)
    return result


def load(raw):
    return json.loads(raw, object_pairs_hook=pairs, parse_constant=invalid, parse_float=finite)


def pack(raw):
    if not 0 < len(raw) <= MAX_RAW:
        raise ValueError('Original evidence exceeds its bound')
    value = load(raw)
    if encoded(value) + b'\n' != raw:
        raise ValueError('Packing requires the declared canonical JSON bytes; preserve other originals separately')
    nodes, positions, edges = [], {}, 0

    def visit(item, depth=0):
        nonlocal edges
        if depth > MAX_DEPTH:
            raise ValueError('Evidence depth exceeds its bound')
        if type(item) is dict:
            node = ['o', [[key, visit(child, depth + 1)] for key, child in item.items()]]
            edges += len(item)
        elif type(item) is list:
            node = ['a', [visit(child, depth + 1) for child in item]]
            edges += len(item)
        elif type(item) is str:
            node = ['s', item]
        elif item is None or type(item) in (bool, int, float):
            node = ['v', item]
        else:
            raise ValueError('Unsupported JSON value')
        if edges > MAX_EDGES:
            raise ValueError('Evidence edges exceed their bound')
        key = encoded(node)
        if key not in positions:
            if len(nodes) >= MAX_NODES:
                raise ValueError('Evidence nodes exceed their bound')
            positions[key] = len(nodes)
            nodes.append(node)
        return positions[key]

    root = visit(value)
    document = dict(format=FORMAT, original_bytes=len(raw), original_sha256=hashlib.sha256(raw).hexdigest(),
                    nodes=nodes, root=root, replay_is_not_scientific_verification=True)
    zipped = gzip.compress(encoded(document) + b'\n', compresslevel=9, mtime=0)
    if len(zipped) > MAX_PACKED:
        raise ValueError('Compressed evidence exceeds its bound; split the scientific batch')
    if restore(zipped) != raw:
        raise ValueError('Evidence archive changed its original bytes')
    return zipped


def restore(zipped):
    if not 0 < len(zipped) <= MAX_PACKED:
        raise ValueError('Compressed evidence exceeds its bound')
    import io
    with gzip.GzipFile(fileobj=io.BytesIO(zipped)) as stream:
        body = stream.read(MAX_RAW + 1)
    if len(body) > MAX_RAW:
        raise ValueError('Archive index exceeds its bound')
    index = load(body)
    if (type(index) is not dict or set(index) != {'format', 'original_bytes', 'original_sha256', 'nodes', 'root',
            'replay_is_not_scientific_verification'} or index['format'] != FORMAT
            or index['replay_is_not_scientific_verification'] is not True
            or type(index['original_bytes']) is not int or not 0 < index['original_bytes'] <= MAX_RAW
            or type(index['original_sha256']) is not str or len(index['original_sha256']) != 64
            or any(char not in '0123456789abcdef' for char in index['original_sha256'])
            or type(index['nodes']) is not list or not 0 < len(index['nodes']) <= MAX_NODES
            or type(index['root']) is not int or index['root'] != len(index['nodes']) - 1):
        raise ValueError('Invalid evidence archive identity')
    values, sizes, depths, references, edges = [], [], [], [], 0
    for number, node in enumerate(index['nodes']):
        if type(node) is not list or len(node) != 2 or type(node[0]) is not str:
            raise ValueError('Invalid evidence node')
        kind, data = node
        if kind in ('o', 'a'):
            if type(data) is not list:
                raise ValueError('Invalid evidence container')
            if kind == 'o' and (any(type(pair) is not list or len(pair) != 2 or type(pair[0]) is not str for pair in data)
                    or len({pair[0] for pair in data}) != len(data)):
                raise ValueError('Invalid evidence object fields')
            refs = [pair[1] for pair in data] if kind == 'o' else data
            edges += len(refs)
            if edges > MAX_EDGES or any(type(ref) is not int or not 0 <= ref < number for ref in refs):
                raise ValueError('Invalid, forward or cyclic evidence reference')
            size = 2 + max(0, len(refs) - 1) + sum(sizes[ref] for ref in refs)
            if kind == 'o':
                size += sum(len(encoded(pair[0])) + 1 for pair in data)
            depth = 1 + max((depths[ref] for ref in refs), default=-1)
            if size + 1 > index['original_bytes'] or depth > MAX_DEPTH:
                raise ValueError('Evidence expansion exceeds its declared bound')
            value = {key: values[ref] for key, ref in data} if kind == 'o' else [values[ref] for ref in refs]
        else:
            if not (kind == 's' and type(data) is str or kind == 'v' and (data is None or type(data) in (bool, int, float))):
                raise ValueError('Invalid evidence scalar')
            value, size, depth, refs = data, len(encoded(data)), 0, []
            if size + 1 > index['original_bytes']:
                raise ValueError('Evidence scalar exceeds its declared bound')
        values.append(value); sizes.append(size); depths.append(depth); references.append(refs)
    seen, pending = set(), [index['root']]
    while pending:
        number = pending.pop()
        if number in seen:
            continue
        seen.add(number); pending.extend(references[number])
    if len(seen) != len(values) or sizes[-1] + 1 != index['original_bytes']:
        raise ValueError('Surplus or incomplete evidence nodes')
    raw = encoded(values[-1]) + b'\n'
    if len(raw) != index['original_bytes'] or hashlib.sha256(raw).hexdigest() != index['original_sha256']:
        raise ValueError('Restored evidence bytes/hash differ')
    return raw


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('input', help='Local path or public HTTPS archive URL')
    parser.add_argument('--output', required=True, type=Path)
    parser.add_argument('--pack', action='store_true', help='Local canonical JSON only; default is restoration')
    args = parser.parse_args()
    if urlsplit(args.input).scheme:
        if args.pack or urlsplit(args.input).scheme != 'https':
            parser.error('Remote input must be an HTTPS archive, not packing input')
        with urlopen(args.input, timeout=60) as response:
            body = response.read(MAX_PACKED + 1)
    else:
        path = Path(args.input)
        if path.is_symlink() or path.stat().st_size > (MAX_RAW if args.pack else MAX_PACKED):
            parser.error('Input path exceeds its bound or is a symlink')
        body = path.read_bytes()
    with args.output.open('xb') as destination:
        destination.write(pack(body) if args.pack else restore(body))
