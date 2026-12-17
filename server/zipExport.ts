import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const ALLOWED_ROOT_FILES = new Set([
  '.env.example',
  '.gitignore',
  'bun.lock',
  'index.html',
  'metadata.json',
  'package.json',
  'server.ts',
  'tsconfig.json',
  'vite.config.ts',
]);

const ALLOWED_DIRS = ['src', 'server'];

function toDosTimeDate(mtime: Date): { dosTime: number; dosDate: number } {
  const year = Math.max(1980, mtime.getFullYear());
  const month = mtime.getMonth() + 1;
  const day = mtime.getDate();
  const hours = mtime.getHours();
  const minutes = mtime.getMinutes();
  const seconds = Math.floor(mtime.getSeconds() / 2);

  const dosTime = (hours << 11) | (minutes << 5) | seconds;
  const dosDate = ((year - 1980) << 9) | (month << 5) | day;
  return { dosTime, dosDate };
}

function collectProjectFiles(rootDir: string): Array<{ relPath: string; absPath: string }> {
  const collected: Array<{ relPath: string; absPath: string }> = [];

  for (const fileName of Array.from(ALLOWED_ROOT_FILES).sort()) {
    const absPath = path.join(rootDir, fileName);
    if (fs.existsSync(absPath)) {
      const stat = fs.lstatSync(absPath);
      if (stat.isFile() && !stat.isSymbolicLink()) {
        collected.push({ relPath: fileName, absPath });
      }
    }
  }

  const walkDir = (dirAbs: string, dirRel: string) => {
    const entries = fs.readdirSync(dirAbs, { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name));

    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      if (
        entry.name === 'node_modules' ||
        entry.name === 'dist' ||
        entry.name === 'data' ||
        entry.name === '.git' ||
        entry.name.startsWith('.env') ||
        entry.name.endsWith('.db') ||
        entry.name.endsWith('.db-wal') ||
        entry.name.endsWith('.db-shm') ||
        entry.name.endsWith('.zip')
      ) {
        continue;
      }

      const nextAbs = path.join(dirAbs, entry.name);
      const nextRel = path.posix.join(dirRel, entry.name);
      if (entry.isDirectory()) {
        walkDir(nextAbs, nextRel);
      } else if (entry.isFile()) {
        collected.push({ relPath: nextRel, absPath: nextAbs });
      }
    }
  };

  for (const dirName of ALLOWED_DIRS) {
    const absDir = path.join(rootDir, dirName);
    if (fs.existsSync(absDir) && fs.lstatSync(absDir).isDirectory()) {
      walkDir(absDir, dirName);
    }
  }

  return collected;
}

export function buildProjectSourceZip(rootDir: string = process.cwd()): {
  buffer: Buffer;
  fileCount: number;
} {
  const files = collectProjectFiles(rootDir);
  const localChunks: Buffer[] = [];
  const centralChunks: Buffer[] = [];
  let offset = 0;

  for (const file of files) {
    const raw = fs.readFileSync(file.absPath);
    const stat = fs.statSync(file.absPath);
    const { dosTime, dosDate } = toDosTimeDate(stat.mtime);
    const crc = zlib.crc32(raw) >>> 0;
    const compressed = zlib.deflateRawSync(raw, { level: 6 });
    const nameBuf = Buffer.from(file.relPath, 'utf8');

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4); // version needed: 2.0
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    localHeader.writeUInt16LE(8, 8); // deflate compression
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(raw.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28); // extra len

    localChunks.push(localHeader, nameBuf, compressed);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4); // version made by
    centralHeader.writeUInt16LE(20, 6); // version needed
    centralHeader.writeUInt16LE(0x0800, 8); // UTF-8 flag
    centralHeader.writeUInt16LE(8, 10); // deflate
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(raw.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30); // extra len
    centralHeader.writeUInt16LE(0, 32); // comment len
    centralHeader.writeUInt16LE(0, 34); // disk number
    centralHeader.writeUInt16LE(0, 36); // internal attrs
    centralHeader.writeUInt32LE(0, 38); // external attrs
    centralHeader.writeUInt32LE(offset, 42); // relative offset of local header

    centralChunks.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + compressed.length;
  }

  const centralDirectory = Buffer.concat(centralChunks);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4); // disk number
  eocd.writeUInt16LE(0, 6); // start disk
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralDirectory.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20); // comment length

  return {
    buffer: Buffer.concat([...localChunks, centralDirectory, eocd]),
    fileCount: files.length,
  };
}
