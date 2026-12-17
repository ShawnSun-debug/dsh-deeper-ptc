// Reader for Electron asar archives: [uint32 4][pickleSize][uint32 jsonLength][json header][data].
export function parseAsar(buf) {
  const headerPickleSize = buf.readUInt32LE(4);
  const jsonLength = buf.readUInt32LE(12);
  const header = JSON.parse(buf.toString('utf8', 16, 16 + jsonLength));
  return { header, dataBase: 8 + headerPickleSize };
}

/** Depth-first walk over the header tree. */
export function* walkAsar(node, prefix = '') {
  for (const [name, entry] of Object.entries(node.files ?? {})) {
    const path = prefix ? `${prefix}/${name}` : name;
    if (entry.files) yield* walkAsar(entry, path);
    else yield { path, entry };
  }
}

/** Resolve one header path to its entry (directory or file), or null. */
export function asarEntry(header, path) {
  let node = header;
  for (const part of path.split('/')) {
    node = node?.files?.[part];
    if (!node) return null;
  }
  return node;
}
