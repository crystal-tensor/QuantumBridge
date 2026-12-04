import { validDeferredManifestFields } from "./model.js";
import { snapshotDownload } from "./snapshot-download.js";

const object = value => value !== null && typeof value === "object" && !Array.isArray(value);
const hash = value => typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
const keys = (value, expected) => Object.keys(value).sort().join(",") === [...expected].sort().join(",");

// Equal evidence records share immutable storage, never scientific identities.
function restorePool(payload, sequenced = false) {
  if (!object(payload) ||
      !keys(payload, ["schema", "encoding", "generated_at", "source_fingerprint", "snapshot", "fields", "pools"]) ||
      typeof payload.generated_at !== "string" || !payload.generated_at || !hash(payload.source_fingerprint) ||
      !object(payload.fields) || !validDeferredManifestFields(Object.keys(payload.fields)) ||
      !object(payload.pools) || !keys(payload.pools, sequenced ?
        ["cases", "observations", "case_sequences", "observation_sequences"] : ["cases", "observations"])) throw Error("Invalid pooled evidence identity");
  let references = 0;
  const restore = (rows, field, pool, sequences) => {
    if (!Array.isArray(rows) || rows.length > 100_000 || !Array.isArray(pool) || pool.length > 1_000_000 || !pool.every(object)) {
      throw Error("Invalid evidence pool bounds");
    }
    const used = new Set();
    for (const item of pool) Object.freeze(item);
    const indexes = values => {
      if (!Array.isArray(values)) throw Error("Missing pooled record array");
      references += values.length;
      if (references > 10_000_000) throw Error("Evidence reference bound exceeded");
      return values.map(index => {
        if (!Number.isSafeInteger(index) || index < 0 || index >= pool.length) throw Error("Invalid evidence pool reference");
        used.add(index);
        return pool[index];
      });
    };
    if (sequenced) {
      if (!Array.isArray(sequences) || sequences.length > 100_000) throw Error("Invalid evidence sequence bounds");
      const shared = sequences.map(values => Object.freeze(indexes(values)));
      const usedSequences = new Set();
      references += rows.length;
      if (references > 10_000_000) throw Error("Evidence reference bound exceeded");
      const result = rows.map(row => {
        const index = row?.[field];
        if (!object(row) || !Number.isSafeInteger(index) || index < 0 || index >= shared.length) throw Error("Invalid evidence sequence reference");
        usedSequences.add(index);
        return {...row,[field]:shared[index]};
      });
      if (usedSequences.size !== sequences.length || used.size !== pool.length) throw Error("Unused evidence sequence or pool record");
      return result;
    }
    const result = rows.map(row => {
      if (!object(row) || !Array.isArray(row[field])) throw Error("Missing pooled record array");
      return { ...row, [field]: indexes(row[field]) };
    });
    if (used.size !== pool.length) throw Error("Unused evidence pool record");
    return result;
  };
  const fields = { ...payload.fields,
    verification: restore(payload.fields.verification, "cases", payload.pools.cases, payload.pools.case_sequences),
    strict_backlog: restore(payload.fields.strict_backlog, "observations", payload.pools.observations, payload.pools.observation_sequences) };
  return { schema: 1, encoding: "deferred-manifest-v1", generated_at: payload.generated_at,
    source_fingerprint: payload.source_fingerprint, fields };
}

export function restoreEvidencePool(payload) {
  if (payload?.schema !== 3 || payload.encoding !== "deferred-manifest-pooled-v3" ||
      !object(payload.snapshot) || payload.snapshot.file !== "manifest.json.gz" ||
      !hash(payload.snapshot.sha256) || !hash(payload.snapshot.original_sha256) ||
      !Number.isSafeInteger(payload.snapshot.bytes) || payload.snapshot.bytes < 1 || payload.snapshot.bytes >= 100 * 1024 ** 2 ||
      !Number.isSafeInteger(payload.snapshot.original_bytes) || payload.snapshot.original_bytes < 1 || payload.snapshot.original_bytes > 4 * 1024 ** 3) {
    throw Error("Invalid pooled evidence identity");
  }
  return restorePool(payload);
}

export function restoreShardedEvidencePool(payload) {
  if (payload?.schema !== 4 || payload.encoding !== "deferred-manifest-pooled-bundle-v4") throw Error("Invalid sharded evidence identity");
  snapshotDownload(payload.snapshot);
  return restorePool(payload,true);
}
