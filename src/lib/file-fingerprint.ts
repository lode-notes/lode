const chunkBytes = 512 * 1024;
const digestBytes = 32;

export async function fingerprintFile(size: number, read: (buffer: Uint8Array) => Promise<number | null>, signal: AbortSignal) {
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
