const object = value => value !== null && typeof value === "object" && !Array.isArray(value);
const hash = value => typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
const size = (value, limit) => Number.isSafeInteger(value) && value > 0 && value <= limit;
export const snapshotDownloadFormat = "quantumbridge.public-snapshot-download.v1";

export function snapshotDownload(value) {
  if (!object(value) || value.format !== snapshotDownloadFormat ||
      !hash(value.sha256) || value.file !== `snapshot-recipe-${value.sha256}.json.gz` ||
      !size(value.bytes, 16 * 1024 ** 2) || !size(value.original_bytes, 16 * 1024 ** 2) || !hash(value.original_sha256) ||
      !size(value.snapshot_bytes, 4 * 1024 ** 3) || !hash(value.snapshot_sha256)) throw Error("Invalid sharded snapshot download");
  return value;
}

export function snapshotRecipe(value, download, identity) {
  snapshotDownload(download);
  const index = value?.index;
  if (!object(value) || Object.keys(value).sort().join(",") !== "format,index,new_function_acceptances,purpose" ||
      value.format !== "quantumbridge.public-snapshot-recipe.v1" || value.purpose !== "TRANSPORT_REPLAY_NOT_NEW_VERIFICATION" ||
      value.new_function_acceptances !== 0 || !object(index) ||
      index.byte_view_format !== "quantumbridge.json-byte-views.v2" || index.encoding !== "gzip-byte-spans" || index.kind !== "full_snapshot" ||
      index.bytes !== download.snapshot_bytes || index.sha256 !== download.snapshot_sha256 ||
      index.snapshot_identity?.generated_at !== identity.generated_at || index.snapshot_identity?.source_fingerprint !== identity.source_fingerprint ||
      !Array.isArray(index.sources) || index.sources.length < 1 || index.sources.length > 4096 ||
      !Array.isArray(index.pieces) || index.pieces.length < 1 || index.pieces.length > 500_000) throw Error("Invalid snapshot recipe identity");
  const names = new Set();
  let sourceBytes = 0, covered = 0;
  for (const source of index.sources) {
    if (!object(source) || !hash(source.sha256) || !hash(source.compressed_sha256) ||
        source.file !== `json-piece-${source.compressed_sha256}.bin.gz` || names.has(source.file) ||
        !size(source.bytes, 4 * 1024 ** 3) || !size(source.compressed_bytes, 100 * 1024 ** 2 - 1)) throw Error("Invalid snapshot shard identity");
    names.add(source.file);
    sourceBytes += source.bytes;
  }
  if (sourceBytes > 4 * 1024 ** 3) throw Error("Cumulative snapshot source bound exceeded");
  const used = new Set();
  for (const piece of index.pieces) {
    if (!Array.isArray(piece) || piece.length !== 3 || !piece.every(Number.isSafeInteger) ||
        piece[0] < 0 || piece[0] >= index.sources.length || piece[1] < 0 || piece[2] < 1 ||
        piece[1] + piece[2] > index.sources[piece[0]].bytes) throw Error("Invalid snapshot span bounds");
    covered += piece[2]; used.add(piece[0]);
    if (covered > index.bytes) throw Error("Snapshot span coverage exceeded");
  }
  if (covered !== index.bytes || used.size !== index.sources.length) throw Error("Snapshot span coverage differs");
  return index;
}
