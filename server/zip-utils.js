import fs from 'fs';
import zlib from 'zlib';

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xFFFFFFFF;
  for (let i = 0; i < buffer.length; i++) {
    crc = CRC_TABLE[(crc ^ buffer[i]) & 0xFF] ^ (crc >>> 8);
  }
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

function toDosDateTime(date = new Date()) {
  const d = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
  const year = Math.max(1980, d.getFullYear());
  const dosTime = ((d.getHours() & 0x1F) << 11) | ((d.getMinutes() & 0x3F) << 5) | ((d.getSeconds() >> 1) & 0x1F);
  const dosDate = (((year - 1980) & 0x7F) << 9) | (((d.getMonth() + 1) & 0x0F) << 5) | (d.getDate() & 0x1F);
  return { dosTime, dosDate };
}

/**
 * Writes a standard UTF-8 ZIP archive containing buffers/files to targetZipPath.
 * Entries: Array<{ name: string, data: Buffer, mtime?: Date }>
 */
export function writeZipArchive(targetZipPath, entries = []) {
  const fd = fs.openSync(targetZipPath, 'w');
  const centralRecords = [];
  let offset = 0;

  try {
    for (const entry of entries) {
      const normalizedName = String(entry.name || 'archivo')
        .replace(/\\/g, '/')
        .replace(/^\/+/, '');
      const nameBuf = Buffer.from(normalizedName, 'utf8');
      const rawBuf = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(String(entry.data || ''), 'utf8');
      const crc = crc32(rawBuf);
      const { dosTime, dosDate } = toDosDateTime(entry.mtime);

      let method = 0;
      let compBuf = rawBuf;
      if (rawBuf.length > 0) {
        const deflated = zlib.deflateRawSync(rawBuf, { level: 6 });
        if (deflated.length < rawBuf.length) {
          method = 8;
          compBuf = deflated;
        }
      }

      const localHeader = Buffer.alloc(30);
      localHeader.writeUInt32LE(0x04034B50, 0);
      localHeader.writeUInt16LE(20, 4);
      localHeader.writeUInt16LE(0x0800, 6);
      localHeader.writeUInt16LE(method, 8);
      localHeader.writeUInt16LE(dosTime, 10);
      localHeader.writeUInt16LE(dosDate, 12);
      localHeader.writeUInt32LE(crc, 14);
      localHeader.writeUInt32LE(compBuf.length, 18);
      localHeader.writeUInt32LE(rawBuf.length, 22);
      localHeader.writeUInt16LE(nameBuf.length, 26);
      localHeader.writeUInt16LE(0, 28);

      fs.writeSync(fd, localHeader);
      fs.writeSync(fd, nameBuf);
      if (compBuf.length > 0) {
        fs.writeSync(fd, compBuf);
      }

      centralRecords.push({
        nameBuf,
        method,
        dosTime,
        dosDate,
        crc,
        compSize: compBuf.length,
        rawSize: rawBuf.length,
        localOffset: offset
      });

      offset += 30 + nameBuf.length + compBuf.length;
    }

    const cdOffset = offset;
    let cdSize = 0;

    for (const rec of centralRecords) {
      const cdHeader = Buffer.alloc(46);
      cdHeader.writeUInt32LE(0x02014B50, 0);
      cdHeader.writeUInt16LE(20, 4);
      cdHeader.writeUInt16LE(20, 6);
      cdHeader.writeUInt16LE(0x0800, 8);
      cdHeader.writeUInt16LE(rec.method, 10);
      cdHeader.writeUInt16LE(rec.dosTime, 12);
      cdHeader.writeUInt16LE(rec.dosDate, 14);
      cdHeader.writeUInt32LE(rec.crc, 16);
      cdHeader.writeUInt32LE(rec.compSize, 20);
      cdHeader.writeUInt32LE(rec.rawSize, 24);
      cdHeader.writeUInt16LE(rec.nameBuf.length, 28);
      cdHeader.writeUInt16LE(0, 30);
      cdHeader.writeUInt16LE(0, 32);
      cdHeader.writeUInt16LE(0, 34);
      cdHeader.writeUInt16LE(0, 36);
      cdHeader.writeUInt32LE(0, 38);
      cdHeader.writeUInt32LE(rec.localOffset, 42);

      fs.writeSync(fd, cdHeader);
      fs.writeSync(fd, rec.nameBuf);
      cdSize += 46 + rec.nameBuf.length;
    }

    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054B50, 0);
    eocd.writeUInt16LE(0, 4);
    eocd.writeUInt16LE(0, 6);
    eocd.writeUInt16LE(centralRecords.length, 8);
    eocd.writeUInt16LE(centralRecords.length, 10);
    eocd.writeUInt32LE(cdSize, 12);
    eocd.writeUInt32LE(cdOffset, 16);
    eocd.writeUInt16LE(0, 20);
    fs.writeSync(fd, eocd);
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * Reads a standard UTF-8 ZIP archive (Store method 0 or Deflate method 8)
 * from a Buffer or file path, verifying CRC-32 for every entry.
 * Returns Array<{ name: string, data: Buffer, isDirectory: boolean }>
 */
export function readZipArchive(zipInput) {
  const buf = Buffer.isBuffer(zipInput) ? zipInput : fs.readFileSync(zipInput);
  if (!buf || buf.length < 22) {
    throw new Error('Archivo ZIP inválido o demasiado pequeño.');
  }

  // Locate End of Central Directory (EOCD) signature 0x06054B50 from end
  const minOffset = Math.max(0, buf.length - 65557);
  let eocdOffset = -1;
  for (let i = buf.length - 22; i >= minOffset; i--) {
    if (buf.readUInt32LE(i) === 0x06054B50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('No se encontró la cabecera ZIP (EOCD). Asegúrate de seleccionar un archivo .zip válido.');
  }

  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  const cdSize = buf.readUInt32LE(eocdOffset + 12);
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);

  if (cdOffset + cdSize > buf.length) {
    throw new Error('El directorio central del archivo ZIP está truncado o corrupto.');
  }

  const entries = [];
  let cursor = cdOffset;

  for (let i = 0; i < totalEntries; i++) {
    if (cursor + 46 > buf.length || buf.readUInt32LE(cursor) !== 0x02014B50) {
      throw new Error('Entrada corrupta en el directorio central del ZIP.');
    }

    const method = buf.readUInt16LE(cursor + 10);
    const expectedCrc = buf.readUInt32LE(cursor + 16);
    const compSize = buf.readUInt32LE(cursor + 20);
    const rawSize = buf.readUInt32LE(cursor + 24);
    const nameLen = buf.readUInt16LE(cursor + 28);
    const extraLen = buf.readUInt16LE(cursor + 30);
    const commentLen = buf.readUInt16LE(cursor + 32);
    const localHeaderOffset = buf.readUInt32LE(cursor + 42);

    const name = buf.subarray(cursor + 46, cursor + 46 + nameLen).toString('utf8');
    cursor += 46 + nameLen + extraLen + commentLen;

    const isDirectory = name.endsWith('/');
    if (isDirectory) {
      entries.push({ name, data: Buffer.alloc(0), isDirectory: true });
      continue;
    }

    if (localHeaderOffset + 30 > buf.length || buf.readUInt32LE(localHeaderOffset) !== 0x04034B50) {
      throw new Error(`Cabecera local inválida para "${name}".`);
    }

    const localNameLen = buf.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compSize;

    if (dataEnd > buf.length) {
      throw new Error(`Datos truncados para "${name}".`);
    }

    const compSlice = buf.subarray(dataStart, dataEnd);
    let data;
    if (method === 0) {
      data = Buffer.from(compSlice);
    } else if (method === 8) {
      data = zlib.inflateRawSync(compSlice);
    } else {
      throw new Error(`Método de compresión ZIP no soportado (${method}) en "${name}".`);
    }

    if (data.length !== rawSize) {
      throw new Error(`Tamaño inconsistente al descomprimir "${name}".`);
    }
    const actualCrc = crc32(data);
    if (actualCrc !== expectedCrc) {
      throw new Error(`Checksum CRC-32 inválido en "${name}" (archivo dañado).`);
    }

    entries.push({ name, data, isDirectory: false });
  }

  return entries;
}
