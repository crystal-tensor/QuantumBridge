"""Restore exact snapshot JSON from a recipe and bounded, hash-checked shards."""
import argparse
import gzip
import hashlib
import io
import json
import math
from pathlib import Path
import re
from urllib.parse import urljoin, urlsplit
from urllib.request import urlopen

MAX_RAW = 4 * 1024**3
MAX_COMPRESSED = 100 * 1024**2 - 1
MAX_INDEX = 16 * 1024**2
FORMAT = "quantumbridge.public-snapshot-recipe.v1"


def sha(value):
    return hashlib.sha256(value).hexdigest()


def size(value, limit, zero=False):
    return type(value) is int and (0 if zero else 1) <= value <= limit


def digest(value):
    return type(value) is str and re.fullmatch("[0-9a-f]{64}", value) is not None


def pairs(rows):
    result = {}
    for key, value in rows:
        if key in result:
            raise ValueError("Duplicate JSON key")
        result[key] = value
    return result


def read_json(raw):
    def number(value):
        result = float(value)
        if not math.isfinite(result):
            raise ValueError("Nonfinite JSON number")
        return result
    return json.loads(raw, object_pairs_hook=pairs, parse_float=number,
        parse_constant=lambda value: fail("Nonfinite JSON constant"))


def fail(message):
    raise ValueError(message)


def inflate(raw, maximum):
    with gzip.GzipFile(fileobj=io.BytesIO(raw)) as stream:
        result = stream.read(maximum + 1)
    if len(result) > maximum:
        raise ValueError("Gzip expansion exceeds its bound")
    return result


def fetch(source, maximum):
    if isinstance(source, str) and urlsplit(source).scheme:
        parsed = urlsplit(source)
        if parsed.scheme not in {"https", "http"} or parsed.username or parsed.password or parsed.fragment:
            raise ValueError("Invalid public snapshot URL")
        if parsed.scheme == "http" and parsed.hostname not in {"localhost", "127.0.0.1", "::1"}:
            raise ValueError("Nonlocal snapshots require HTTPS")
        with urlopen(source, timeout=60) as response:
            final = urlsplit(response.url)
            if (final.scheme, final.netloc, final.path) != (parsed.scheme, parsed.netloc, parsed.path):
                raise ValueError("Snapshot fetch redirected outside the requested artifact")
            result = response.read(maximum + 1)
    else:
        source = Path(source)
        if source.is_symlink() or source.parent.is_symlink() or not source.is_file():
            raise ValueError("Snapshot source must be a regular sibling file")
        with source.open("rb") as stream:
            result = stream.read(maximum + 1)
    if len(result) > maximum:
        raise ValueError("Snapshot artifact exceeds its bound")
    return result


def restore(recipe_source):
    compressed = fetch(recipe_source, MAX_INDEX)
    name = urlsplit(recipe_source).path.rsplit("/", 1)[-1] if isinstance(recipe_source, str) else Path(recipe_source).name
    if name != "snapshot-recipe-" + sha(compressed) + ".json.gz":
        raise ValueError("Snapshot recipe filename/hash differs")
    recipe = read_json(inflate(compressed, MAX_INDEX))
    if (type(recipe) is not dict or set(recipe) != {"format", "purpose", "new_function_acceptances", "index"}
            or recipe["format"] != FORMAT or recipe["purpose"] != "TRANSPORT_REPLAY_NOT_NEW_VERIFICATION"
            or type(recipe["new_function_acceptances"]) is not int or recipe["new_function_acceptances"] != 0):
        raise ValueError("Invalid snapshot recipe")
    index = recipe["index"]
    if (type(index) is not dict or index.get("byte_view_format") != "quantumbridge.json-byte-views.v2"
            or index.get("kind") != "full_snapshot" or index.get("encoding") != "gzip-byte-spans"
            or not size(index.get("bytes"), MAX_RAW) or not digest(index.get("sha256"))
            or type(index.get("sources")) is not list or not 1 <= len(index["sources"]) <= 4096
            or type(index.get("pieces")) is not list or not 1 <= len(index["pieces"]) <= 500_000):
        raise ValueError("Invalid snapshot index")
    sources, used, total, buffers, names = index["sources"], set(), 0, [], set()
    for row in sources:
        if (type(row) is not dict or not size(row.get("bytes"), MAX_RAW)
                or not size(row.get("compressed_bytes"), MAX_COMPRESSED) or not digest(row.get("sha256"))
                or not digest(row.get("compressed_sha256"))
                or row.get("file") != "json-piece-" + row["compressed_sha256"] + ".bin.gz"
                or row["file"] in names):
            raise ValueError("Invalid or duplicate snapshot shard")
        names.add(row["file"])
    if sum(row["bytes"] for row in sources) > MAX_RAW:
        raise ValueError("Cumulative snapshot source bound exceeded")
    for piece in index["pieces"]:
        if (type(piece) is not list or len(piece) != 3 or not size(piece[0], len(sources)-1, True)
                or not size(piece[1], sources[piece[0]]["bytes"], True)
                or not size(piece[2], sources[piece[0]]["bytes"])
                or piece[1] + piece[2] > sources[piece[0]]["bytes"]):
            raise ValueError("Invalid snapshot span")
        total += piece[2]
        used.add(piece[0])
    if total != index["bytes"] or len(used) != len(sources):
        raise ValueError("Snapshot span coverage differs")
    remote = isinstance(recipe_source, str) and bool(urlsplit(recipe_source).scheme)
    for row in sources:
        sibling = urljoin(recipe_source, row["file"]) if remote else Path(recipe_source).with_name(row["file"])
        body = fetch(sibling, row["compressed_bytes"])
        if len(body) != row["compressed_bytes"] or sha(body) != row["compressed_sha256"]:
            raise ValueError("Snapshot compressed shard hash/size differs")
        raw = inflate(body, row["bytes"])
        if len(raw) != row["bytes"] or sha(raw) != row["sha256"]:
            raise ValueError("Snapshot raw shard hash/size differs")
        buffers.append(raw)
    raw = b"".join(buffers[number][start:start+length] for number, start, length in index["pieces"])
    if sha(raw) != index["sha256"]:
        raise ValueError("Restored snapshot hash differs")
    value = read_json(raw)
    if (type(value) is not dict or any(key in value for key in ("public_snapshot_format", "byte_view_format", "deferred_evidence"))
            or type(value.get("source")) is not dict or not digest(value["source"].get("fingerprint"))
            or not isinstance(value.get("generated_at"), str) or not value["generated_at"]
            or index.get("snapshot_identity") != dict(generated_at=value["generated_at"], source_fingerprint=value["source"]["fingerprint"])):
        raise ValueError("Restored snapshot source/date identity differs")
    return raw


def restore_original_gzip(recovery_source):
    body = fetch(recovery_source, MAX_INDEX)
    name = urlsplit(recovery_source).path.rsplit("/", 1)[-1] if isinstance(recovery_source, str) else Path(recovery_source).name
    if name != "snapshot-recovery-" + sha(body) + ".json":
        raise ValueError("Recovery descriptor filename/hash differs")
    value = read_json(body)
    if (type(value) is not dict or value.get("format") != "quantumbridge.snapshot-gzip-recovery.v1"
            or value.get("purpose") != "TRANSPORT_REPLAY_NOT_NEW_VERIFICATION"
            or type(value.get("new_function_acceptances")) is not int or value["new_function_acceptances"] != 0):
        raise ValueError("Invalid original-gzip recovery descriptor")
    original, recipe = value.get("original"), value.get("recipe")
    if (type(original) is not dict or original.get("file") != "manifest.json.gz"
            or not size(original.get("bytes"), MAX_COMPRESSED) or not digest(original.get("sha256"))
            or original.get("level") != 9 or original.get("mtime") != 0
            or type(original.get("gzip_header_hex")) is not str or not re.fullmatch("[0-9a-f]{20}", original["gzip_header_hex"])
            or type(recipe) is not dict or not digest(recipe.get("sha256"))
            or recipe.get("file") != "snapshot-recipe-" + recipe["sha256"] + ".json.gz"
            or not size(recipe.get("bytes"), MAX_INDEX) or not size(recipe.get("original_bytes"), MAX_INDEX)
            or not digest(recipe.get("original_sha256"))):
        raise ValueError("Invalid original-gzip or recipe identity")
    header = bytes.fromhex(original["gzip_header_hex"])
    if header[:4] != b"\x1f\x8b\x08\x00" or header[4:8] != b"\0" * 4:
        raise ValueError("Unsupported original gzip header")
    remote = isinstance(recovery_source, str) and bool(urlsplit(recovery_source).scheme)
    sibling = urljoin(recovery_source, recipe["file"]) if remote else Path(recovery_source).with_name(recipe["file"])
    compressed = fetch(sibling, recipe["bytes"])
    if len(compressed) != recipe["bytes"] or sha(compressed) != recipe["sha256"]:
        raise ValueError("Recovery recipe compressed bytes differ")
    recipe_raw = inflate(compressed, recipe["original_bytes"])
    if len(recipe_raw) != recipe["original_bytes"] or sha(recipe_raw) != recipe["original_sha256"]:
        raise ValueError("Recovery recipe original bytes differ")
    if read_json(recipe_raw).get("index", {}).get("snapshot_identity") != value.get("snapshot_identity"):
        raise ValueError("Recovery snapshot source/date identity differs")
    raw = restore(sibling)
    zipped = gzip.compress(raw, compresslevel=9, mtime=0)
    result = header + zipped[10:]
    if len(result) != original["bytes"] or sha(result) != original["sha256"]:
        raise ValueError("This runtime did not reproduce the original gzip bytes")
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("recipe", help="Local recipe path or public HTTPS URL")
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--gzip-original", action="store_true", help="Restore a hash-bound former gzip from its recovery descriptor")
    args = parser.parse_args()
    raw = restore_original_gzip(args.recipe) if args.gzip_original else restore(args.recipe)
    with args.output.open("xb") as stream:
        stream.write(raw)
    print(json.dumps(dict(bytes=len(raw), sha256=sha(raw), exact_original_bytes_restored=True,
        replay_is_not_new_verification=True)))
