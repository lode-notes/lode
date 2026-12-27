const chunkBytes = 512 * 1024;
const digestBytes = 32;
type ReadChunk = (buffer: Uint8Array) => Promise<number | null>;

export async function fingerprintFile(size: number, read: ReadChunk, signal: AbortSignal) {
  // Fixed-size chained SHA-256 keeps memory bounded and compares content independently of the file name.
  const buffer = new Uint8Array(digestBytes + Math.min(size, chunkBytes));
  for (let offset = 0; offset < size; offset += chunkBytes) {
    const end = digestBytes + Math.min(size - offset, chunkBytes);
    for (let filled = digestBytes; filled < end;) {
      signal.throwIfAborted();
      const count = await read(buffer.subarray(filled, end));
      if (!count) throw new Error('The file ended while calculating its fingerprint.');
      filled += count;
    }
    signal.throwIfAborted();
    buffer.set(new Uint8Array(await crypto.subtle.digest('SHA-256', buffer.subarray(0, end))));
  }
  signal.throwIfAborted();
  return Array.from(buffer.subarray(0, digestBytes), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function checksumFile(size: number, read: ReadChunk, signal: AbortSignal) {
  const { sha256 } = await import('@noble/hashes/sha2.js');
  const hash = sha256.create();
  const buffer = new Uint8Array(Math.min(size, chunkBytes));
  let remaining = size;
  while (remaining > 0) {
    signal.throwIfAborted();
    const count = await read(buffer.subarray(0, remaining));
    if (!count) throw new Error('The file ended while calculating its checksum.');
    hash.update(buffer.subarray(0, count));
    remaining -= count;
  }
  signal.throwIfAborted();
  return Array.from(hash.digest(), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
