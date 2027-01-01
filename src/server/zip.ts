import "server-only";

import fs from "node:fs";
import { crc32 } from "node:zlib";

/**
 * Writes a zip as it is read, without keeping it in memory and without a package. Files are
 * stored, not squeezed: pictures, video and sound do not get smaller.
 *
 * Each file is read twice, first for its checksum, so that the header in front of it is
 * complete and every unzip program can open the result. Past 4 GB or 65,535 files the zip64
 * fields take over.
 */

export type ZipEntry = { name: string; at: number } & ({ text: string } | { file: string });

const MAX32 = 0xffffffff;
const MAX16 = 0xffff;

function dosTime(ms: number): [number, number] {
  const d = new Date(ms);
  const year = Math.min(2107, Math.max(1980, d.getUTCFullYear()));
  return [(d.getUTCHours() << 11) | (d.getUTCMinutes() << 5) | (d.getUTCSeconds() >> 1), ((year - 1980) << 9) | ((d.getUTCMonth() + 1) << 5) | d.getUTCDate()];
}

const u64 = (n: number) => {
  const b = Buffer.alloc(8);
  b.writeBigUInt64LE(BigInt(n));
  return b;
};

/** The part that the header before a file and the list at the end have in common. */
function common(name: Buffer, at: number, crc: number, size: number, extra: number): Buffer {
  const b = Buffer.alloc(26);
  const [time, date] = dosTime(at);
  b.writeUInt16LE(45, 0); // needs zip 4.5 (zip64) to open the largest ones
  b.writeUInt16LE(0x0800, 2); // names are UTF-8
  b.writeUInt16LE(0, 4); // stored
  b.writeUInt16LE(time, 6);
  b.writeUInt16LE(date, 8);
  b.writeUInt32LE(crc, 10);
  b.writeUInt32LE(size, 14);
  b.writeUInt32LE(size, 18);
  b.writeUInt16LE(name.length, 22);
  b.writeUInt16LE(extra, 24);
  return b;
}

export async function* zip(entries: Iterable<ZipEntry>): AsyncGenerator<Buffer> {
  const list: Buffer[] = [];
  let offset = 0;
  let count = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name);
    const text = "text" in entry ? Buffer.from(entry.text) : null;
    let crc = 0;
    let size = 0;
    try {
      const parts = text ? [text] : (fs.createReadStream((entry as { file: string }).file) as AsyncIterable<Buffer>);
      for await (const part of parts) {
        crc = crc32(part, crc);
        size += part.length;
      }
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") continue; // deleted while the zip was being written
      throw err;
    }
    if (size >= MAX32) throw new Error(`${entry.name} is too large to put in a zip.`);

    const start = offset;
    const local = Buffer.concat([Buffer.from("PK\x03\x04", "latin1"), common(name, entry.at, crc, size, 0), name]);
    yield local;
    let sent = 0;
    const parts = text ? [text] : (fs.createReadStream((entry as { file: string }).file) as AsyncIterable<Buffer>);
    for await (const part of parts) {
      sent += part.length;
      yield part;
    }
    // The header has promised a length. Break the download off rather than hand over a bad zip.
    if (sent !== size) throw new Error(`${entry.name} changed while it was being read.`);
    offset += local.length + size;
    count++;

    const far = start >= MAX32 ? Buffer.concat([Buffer.from([1, 0, 8, 0]), u64(start)]) : Buffer.alloc(0);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(Math.min(start, MAX32), 10);
    list.push(Buffer.concat([Buffer.from("PK\x01\x02", "latin1"), Buffer.from([45, 0]), common(name, entry.at, crc, size, far.length), tail, name, far]));
  }

  const directory = Buffer.concat(list);
  yield directory;
  if (offset >= MAX32 || directory.length >= MAX32 || count >= MAX16) {
    const end = offset + directory.length;
    yield Buffer.concat([
      Buffer.from("PK\x06\x06", "latin1"), u64(44), Buffer.from([45, 0, 45, 0]), Buffer.alloc(8),
      u64(count), u64(count), u64(directory.length), u64(offset),
      Buffer.from("PK\x06\x07", "latin1"), Buffer.alloc(4), u64(end), Buffer.from([1, 0, 0, 0]),
    ]);
  }
  const last = Buffer.alloc(22);
  last.write("PK\x05\x06", 0, "latin1");
  last.writeUInt16LE(Math.min(count, MAX16), 8);
  last.writeUInt16LE(Math.min(count, MAX16), 10);
  last.writeUInt32LE(Math.min(directory.length, MAX32), 12);
  last.writeUInt32LE(Math.min(offset, MAX32), 16);
  yield last;
}
