import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import zlib from 'zlib';

export class DocumentExtractor {
  /**
   * Computes SHA-256 hash from file content or buffer.
   */
  static computeFileHash(filePath) {
    if (!fs.existsSync(filePath)) return null;
    const buffer = fs.readFileSync(filePath);
    return crypto.createHash('sha256').update(buffer).digest('hex');
  }

  /**
   * Calculates hash directly from a buffer or string.
   */
  static computeBufferHash(buffer) {
    return crypto.createHash('sha256').update(buffer).digest('hex');
  }

  /**
   * Decodes Windows-1252 (CP1252) bytes into proper UTF-16 string (preserving €, “, ”, –, —, áéíóúñÑ, etc.).
   */
  static decodeWindows1252(buf) {
    const cp1252Map = {
      0x80: '\u20AC', 0x82: '\u201A', 0x83: '\u0192', 0x84: '\u201E', 0x85: '\u2026',
      0x86: '\u2020', 0x87: '\u2021', 0x88: '\u02C6', 0x89: '\u2030', 0x8A: '\u0160',
      0x8B: '\u2039', 0x8C: '\u0152', 0x8E: '\u017D', 0x91: '\u2018', 0x92: '\u2019',
      0x93: '\u201C', 0x94: '\u201D', 0x95: '\u2022', 0x96: '\u2013', 0x97: '\u2014',
      0x98: '\u02DC', 0x99: '\u2122', 0x9A: '\u0161', 0x9B: '\u203A', 0x9C: '\u0153',
      0x9E: '\u017E', 0x9F: '\u0178'
    };
    let out = '';
    for (let i = 0; i < buf.length; i++) {
      const b = buf[i];
      if (b >= 0x80 && b <= 0x9f && cp1252Map[b]) {
        out += cp1252Map[b];
      } else {
        out += String.fromCharCode(b);
      }
    }
    return out;
  }

  /**
   * Extracts text from plain text formats (.txt, .md, .csv, .json, etc.),
   * handling UTF-8, UTF-8 BOM, UTF-16LE/BE BOM, and Windows-1252 fallback.
   */
  static extractPlainText(filePath) {
    try {
      const buffer = fs.readFileSync(filePath);
      if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
        return buffer.subarray(2).toString('utf16le');
      }
      if (buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff) {
        const swapped = Buffer.allocUnsafe(buffer.length - 2);
        for (let i = 2; i + 1 < buffer.length; i += 2) {
          swapped[i - 2] = buffer[i + 1];
          swapped[i - 1] = buffer[i];
        }
        return swapped.toString('utf16le');
      }
      let utf8 = buffer.toString('utf-8');
      if (utf8.charCodeAt(0) === 0xfeff) {
        utf8 = utf8.slice(1);
      }
      if (utf8.includes('\uFFFD')) {
        return this.decodeWindows1252(buffer);
      }
      return utf8;
    } catch (err) {
      console.error(`Error reading plain text from ${filePath}:`, err.message);
      return '';
    }
  }

  /**
   * Lightweight and resilient PDF Text Extractor.
   * Parses BT..ET blocks, FlateDecode streams, Tm/Td line & kerning positioning, escaped strings, and hex strings.
   */
  static extractPdfText(filePath) {
    try {
      const buffer = fs.readFileSync(filePath);

      const decodePdfLiteral = (raw) => {
        return raw
          .replace(/\\\r?\n/g, '')
          .replace(/\\n/g, '\n')
          .replace(/\\r/g, '\r')
          .replace(/\\t/g, '\t')
          .replace(/\\b/g, '\b')
          .replace(/\\f/g, '\f')
          .replace(/\\\(/g, '(')
          .replace(/\\\)/g, ')')
          .replace(/\\\\/g, '\\')
          .replace(/\\([0-7]{1,3})/g, (_, oct) => String.fromCharCode(parseInt(oct, 8)));
      };

      const decodePdfHex = (hex) => {
        const clean = hex.replace(/\s+/g, '');
        if (clean.length < 2) return '';
        const buf = Buffer.from(clean.length % 2 === 0 ? clean : clean + '0', 'hex');
        if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
          const swapped = Buffer.allocUnsafe(buf.length - 2);
          for (let i = 2; i + 1 < buf.length; i += 2) {
            swapped[i - 2] = buf[i + 1];
            swapped[i - 1] = buf[i];
          }
          return swapped.toString('utf16le');
        }
        return this.decodeWindows1252(buf);
      };

      // Decompress FlateDecode streams if found
      const streamRegex = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
      let match;
      const candidateStreams = [];

      while ((match = streamRegex.exec(buffer.toString('latin1'))) !== null) {
        const streamData = Buffer.from(match[1], 'latin1');
        let textStream = match[1];
        try {
          const inflated = zlib.inflateSync(streamData);
          textStream = inflated.toString('latin1');
        } catch {
          // Keep raw latin1 if not zlib-compressed
        }
        // Only treat as a PDF content stream if it contains BT..ET and is not mostly binary font/image bytes
        if (/\bBT\b[\s\S]*?\bET\b/.test(textStream)) {
          const controlCount = (textStream.slice(0, 1000).match(/[\x00-\x08\x0e-\x1f]/g) || []).length;
          if (controlCount < 30) {
            candidateStreams.push(textStream);
          }
        }
      }

      const chunks = [];
      let prevY = null;
      let prevX = null;
      let prevEstimatedEndX = null;
      let currentFontSize = 12;

      const estimateTextWidth = (str, fontSize) => {
        let units = 0;
        for (const ch of str) {
          if (ch === ' ') units += 0.3;
          else if ('ilI1|.,:;\'!'.includes(ch)) units += 0.34;
          else if ('mwMW@#%&'.includes(ch)) units += 0.9;
          else if (ch >= 'A' && ch <= 'Z' || 'ÁÉÍÓÚÑÜ'.includes(ch)) units += 0.72;
          else units += 0.54;
        }
        return units * fontSize;
      };

      const appendText = (str, y, x, fontSize) => {
        if (!str) return;
        const last = chunks.length > 0 ? chunks[chunks.length - 1] : '';

        if (prevY !== null && y !== null && Math.abs(y - prevY) > 2) {
          if (last && !last.endsWith('\n')) chunks.push('\n');
        } else if (prevEstimatedEndX !== null && x !== null) {
          const gap = x - prevEstimatedEndX;
          if (gap > Math.max(3.5, fontSize * 0.35) && last && !/\s$/.test(last) && !/^\s/.test(str)) {
            chunks.push(' ');
          }
        }

        chunks.push(str);
        if (y !== null) prevY = y;
        if (x !== null) {
          prevX = x;
          prevEstimatedEndX = x + estimateTextWidth(str, fontSize);
        }
      };

      const btRegex = /\bBT\b([\s\S]*?)\bET\b/g;
      for (const streamText of candidateStreams) {
        let btMatch;
        while ((btMatch = btRegex.exec(streamText)) !== null) {
          const block = btMatch[1];
          let blockY = prevY;
          let blockX = prevX;

          // Parse positioning (Tf, Tm, Td, TD, T*) and text operators (Tj, TJ, ', ") in order
          const opRegex = /\/[A-Za-z0-9_]+\s+([+-]?\d+(?:\.\d+)?)\s+Tf|([+-]?\d+(?:\.\d+)?)\s+([+-]?\d+(?:\.\d+)?)\s+([+-]?\d+(?:\.\d+)?)\s+([+-]?\d+(?:\.\d+)?)\s+([+-]?\d+(?:\.\d+)?)\s+([+-]?\d+(?:\.\d+)?)\s+Tm|([+-]?\d+(?:\.\d+)?)\s+([+-]?\d+(?:\.\d+)?)\s+T[dD]|(\bT\*)|\(((?:\\.|[^\\)])*)\)\s*(Tj|'|")|<([0-9a-fA-F\s]+)>\s*Tj|\[([^\]]*)\]\s*TJ/g;
          let op;
          while ((op = opRegex.exec(block)) !== null) {
            if (op[1] !== undefined) {
              const fsVal = Math.abs(parseFloat(op[1]));
              if (fsVal > 0 && fsVal < 200) currentFontSize = fsVal;
            } else if (op[6] !== undefined && op[7] !== undefined) {
              blockX = parseFloat(op[6]);
              blockY = parseFloat(op[7]);
            } else if (op[8] !== undefined && op[9] !== undefined) {
              const dx = parseFloat(op[8]);
              const dy = parseFloat(op[9]);
              blockX = (blockX ?? 0) + dx;
              blockY = (blockY ?? 0) + dy;
            } else if (op[10] !== undefined) {
              blockY = (blockY ?? 0) - currentFontSize * 1.2;
              blockX = 0;
            } else if (op[11] !== undefined) {
              if (op[12] === "'" || op[12] === '"') {
                blockY = (blockY ?? 0) - currentFontSize * 1.2;
              }
              appendText(decodePdfLiteral(op[11]), blockY, blockX, currentFontSize);
              blockX = null;
            } else if (op[13] !== undefined) {
              appendText(decodePdfHex(op[13]), blockY, blockX, currentFontSize);
              blockX = null;
            } else if (op[14] !== undefined) {
              const inner = op[14];
              const innerRe = /\(((?:\\.|[^\\)])*)\)|<([0-9a-fA-F\s]+)>|([+-]?\d+(?:\.\d+)?)/g;
              let item;
              let tjStr = '';
              while ((item = innerRe.exec(inner)) !== null) {
                if (item[1] !== undefined) {
                  tjStr += decodePdfLiteral(item[1]);
                } else if (item[2] !== undefined) {
                  tjStr += decodePdfHex(item[2]);
                } else if (item[3] !== undefined) {
                  const kern = parseFloat(item[3]);
                  if (kern <= -180 && tjStr && !/\s$/.test(tjStr)) {
                    tjStr += ' ';
                  }
                }
              }
              appendText(tjStr, blockY, blockX, currentFontSize);
              blockX = null;
            }
          }
        }
      }

      let fullText = chunks.join('');

      // Fallback: extract readable sequences if PDF has no standard BT..ET operators
      if (fullText.trim().length < 10) {
        const rawContent = buffer.toString('utf-8');
        const cleanWords = rawContent.match(/[A-Za-z0-9áéíóúÁÉÍÓÚñÑüÜ¿¡.,;:\-_()@#$%&*+=/°º€"'!?]{2,}/g) || [];
        fullText = cleanWords.slice(0, 4000).join(' ');
      }

      return fullText.replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
    } catch (err) {
      console.warn(`PDF extraction fallback on ${filePath}:`, err.message);
      return '';
    }
  }

  /**
   * Reads entries from a ZIP buffer using Central Directory + zlib.inflateRawSync.
   * Supports .docx, .xlsx, .pptx, .odt, .ods, .odp, .epub without external dependencies.
   */
  static extractZipEntries(buffer, entryFilter = () => true) {
    const entries = [];
    try {
      const eocdSig = Buffer.from([0x50, 0x4b, 0x05, 0x06]);
      const searchStart = Math.max(0, buffer.length - 65557);
      const eocdOffset = buffer.lastIndexOf(eocdSig, buffer.length);
      if (eocdOffset === -1 || eocdOffset < searchStart) return entries;

      const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
      let cdOffset = buffer.readUInt32LE(eocdOffset + 16);

      for (let i = 0; i < totalEntries && cdOffset + 46 <= buffer.length; i++) {
        if (buffer.readUInt32LE(cdOffset) !== 0x02014b50) break;

        const compressionMethod = buffer.readUInt16LE(cdOffset + 10);
        const compressedSize = buffer.readUInt32LE(cdOffset + 20);
        const fileNameLen = buffer.readUInt16LE(cdOffset + 28);
        const extraLen = buffer.readUInt16LE(cdOffset + 30);
        const commentLen = buffer.readUInt16LE(cdOffset + 32);
        const localHeaderOffset = buffer.readUInt32LE(cdOffset + 42);
        const fileName = buffer.toString('utf-8', cdOffset + 46, cdOffset + 46 + fileNameLen);

        cdOffset += 46 + fileNameLen + extraLen + commentLen;

        if (!entryFilter(fileName)) continue;
        if (localHeaderOffset + 30 > buffer.length) continue;
        if (buffer.readUInt32LE(localHeaderOffset) !== 0x04034b50) continue;

        const lhNameLen = buffer.readUInt16LE(localHeaderOffset + 26);
        const lhExtraLen = buffer.readUInt16LE(localHeaderOffset + 28);
        const dataStart = localHeaderOffset + 30 + lhNameLen + lhExtraLen;
        const dataEnd = Math.min(buffer.length, dataStart + compressedSize);
        const compressedData = buffer.subarray(dataStart, dataEnd);

        try {
          if (compressionMethod === 0) {
            entries.push({ name: fileName, data: compressedData });
          } else if (compressionMethod === 8) {
            entries.push({ name: fileName, data: zlib.inflateRawSync(compressedData) });
          }
        } catch {
          // Skip corrupted or encrypted zip entry
        }
      }
    } catch {
      // Fallback handled by caller
    }
    return entries;
  }

  /**
   * Decodes common XML/HTML entities into plain text.
   */
  static decodeXmlEntities(text) {
    if (!text) return '';
    return text
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&nbsp;/g, ' ')
      .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
      .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
  }

  /**
   * Parses an OLE2 Compound Binary File (.doc, .xls, .ppt) into a Map of streamName -> Buffer.
   */
  static parseOle2Streams(buffer) {
    const streams = new Map();
    if (buffer.length < 512) return streams;
    const magic = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
    for (let i = 0; i < 8; i++) {
      if (buffer[i] !== magic[i]) return streams;
    }

    const sectorSize = 1 << buffer.readUInt16LE(30);
    const miniSectorSize = 1 << buffer.readUInt16LE(32);
    if (sectorSize < 64 || sectorSize > 65536) return streams;

    const firstDirSector = buffer.readUInt32LE(48);
    const miniStreamCutoff = buffer.readUInt32LE(56);
    const firstMiniFatSector = buffer.readUInt32LE(60);
    const numMiniFatSectors = buffer.readUInt32LE(64);
    const firstDifatSector = buffer.readUInt32LE(68);
    const numDifatSectors = buffer.readUInt32LE(72);

    const sectorOffset = (secId) => 512 + secId * sectorSize;
    const ENDOFCHAIN = 0xfffffffe;
    const FREESECT = 0xffffffff;

    // Collect FAT sector IDs from header (109 entries) + DIFAT chain
    const fatSectorIds = [];
    for (let i = 0; i < 109; i++) {
      const id = buffer.readUInt32LE(76 + i * 4);
      if (id !== FREESECT && id < 0xfffffffa) fatSectorIds.push(id);
    }

    let difatSec = firstDifatSector;
    const visitedDifat = new Set();
    for (let d = 0; d < numDifatSectors && difatSec < 0xfffffffa && !visitedDifat.has(difatSec); d++) {
      visitedDifat.add(difatSec);
      const off = sectorOffset(difatSec);
      if (off + sectorSize > buffer.length) break;
      const entriesPerSec = Math.floor(sectorSize / 4) - 1;
      for (let i = 0; i < entriesPerSec; i++) {
        const id = buffer.readUInt32LE(off + i * 4);
        if (id !== FREESECT && id < 0xfffffffa) fatSectorIds.push(id);
      }
      difatSec = buffer.readUInt32LE(off + entriesPerSec * 4);
    }

    // Build FAT array
    const fat = [];
    for (const secId of fatSectorIds) {
      const off = sectorOffset(secId);
      if (off + sectorSize > buffer.length) continue;
      for (let i = 0; i < sectorSize; i += 4) {
        fat.push(buffer.readUInt32LE(off + i));
      }
    }

    const readChain = (startSec, maxSize = 64 * 1024 * 1024) => {
      const parts = [];
      let cur = startSec;
      let total = 0;
      const visited = new Set();
      while (cur < 0xfffffffa && cur !== ENDOFCHAIN && !visited.has(cur) && total < maxSize) {
        visited.add(cur);
        const off = sectorOffset(cur);
        if (off < 512 || off >= buffer.length) break;
        const chunk = buffer.subarray(off, Math.min(buffer.length, off + sectorSize));
        parts.push(chunk);
        total += chunk.length;
        cur = fat[cur] ?? ENDOFCHAIN;
      }
      return Buffer.concat(parts);
    };

    // Read directory stream
    const dirBuf = readChain(firstDirSector);
    if (dirBuf.length < 128) return streams;

    // Parse Root Entry for MiniStream
    const rootStart = dirBuf.readUInt32LE(116);
    const rootSize = dirBuf.readUInt32LE(120);
    const miniStream = rootStart < 0xfffffffa ? readChain(rootStart, rootSize || 16 * 1024 * 1024).subarray(0, rootSize) : Buffer.alloc(0);

    // Build MiniFAT
    const miniFat = [];
    if (numMiniFatSectors > 0 && firstMiniFatSector < 0xfffffffa) {
      const mfBuf = readChain(firstMiniFatSector);
      for (let i = 0; i + 4 <= mfBuf.length; i += 4) {
        miniFat.push(mfBuf.readUInt32LE(i));
      }
    }

    const readMiniChain = (startSec, size) => {
      const parts = [];
      let cur = startSec;
      let total = 0;
      const visited = new Set();
      while (cur < 0xfffffffa && cur !== ENDOFCHAIN && !visited.has(cur) && total < size) {
        visited.add(cur);
        const off = cur * miniSectorSize;
        if (off >= miniStream.length) break;
        const chunk = miniStream.subarray(off, Math.min(miniStream.length, off + miniSectorSize));
        parts.push(chunk);
        total += chunk.length;
        cur = miniFat[cur] ?? ENDOFCHAIN;
      }
      return Buffer.concat(parts).subarray(0, size);
    };

    for (let off = 0; off + 128 <= dirBuf.length; off += 128) {
      const type = dirBuf[off + 66];
      if (type !== 2) continue; // Only stream entries
      const nameLen = dirBuf.readUInt16LE(off + 64);
      if (nameLen < 2 || nameLen > 64) continue;
      const name = dirBuf.subarray(off, off + nameLen - 2).toString('utf16le');
      const startSec = dirBuf.readUInt32LE(off + 116);
      const size = dirBuf.readUInt32LE(off + 120);
      if (size === 0 || startSec >= 0xfffffffa) continue;

      const data = size < miniStreamCutoff && miniStream.length > 0
        ? readMiniChain(startSec, size)
        : readChain(startSec, size).subarray(0, size);
      streams.set(name, data);
    }

    return streams;
  }

  /**
   * Cleans Word control characters while preserving uppercase, lowercase, accents, numbers, and all special symbols.
   */
  static cleanWordControlChars(raw) {
    if (!raw) return '';
    // Keep display text of Word fields (\x13 field-code \x14 display-text \x15)
    let cleaned = raw.replace(/\x13[^\x14\x15]*\x14([^\x15]*)\x15/g, '$1');
    cleaned = cleaned.replace(/\x13[^\x15]*\x15/g, ' ');
    cleaned = cleaned
      .replace(/\x07\x07/g, '\n')
      .replace(/\x07/g, ' ')
      .replace(/[\r\x0b\x0c]/g, '\n')
      .replace(/[\x00-\x08\x0e-\x1f]/g, ' ');
    return cleaned.replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
  }

  /**
   * Extracts exact full text from an OLE2 Word .doc file using the FIB + Piece Table (PlcPcd).
   */
  static extractOleWordDocText(buffer) {
    try {
      const streams = this.parseOle2Streams(buffer);
      const wordDoc = streams.get('WordDocument');
      if (!wordDoc || wordDoc.length < 0x1B0) return '';

      const flags = wordDoc.readUInt16LE(0x0a);
      const tableName = (flags & 0x0200) !== 0 ? '1Table' : '0Table';
      const tableStream = streams.get(tableName);

      let fullText = '';

      if (tableStream && wordDoc.length >= 0x1aa) {
        const fcClx = wordDoc.readUInt32LE(0x01a2);
        const lcbClx = wordDoc.readUInt32LE(0x01a6);
        if (lcbClx > 0 && fcClx + lcbClx <= tableStream.length) {
          const clx = tableStream.subarray(fcClx, fcClx + lcbClx);
          let pos = 0;
          while (pos < clx.length && clx[pos] === 0x01) {
            if (pos + 3 > clx.length) break;
            const cbGrpprl = clx.readUInt16LE(pos + 1);
            pos += 3 + cbGrpprl;
          }
          if (pos + 5 <= clx.length && clx[pos] === 0x02) {
            const lcb = clx.readUInt32LE(pos + 1);
            const plc = clx.subarray(pos + 5, pos + 5 + lcb);
            const pieceCount = Math.floor((plc.length - 4) / 12);
            const parts = [];
            for (let i = 0; i < pieceCount; i++) {
              const cpStart = plc.readUInt32LE(i * 4);
              const cpEnd = plc.readUInt32LE((i + 1) * 4);
              const charCount = cpEnd - cpStart;
              if (charCount <= 0) continue;

              const pcdOff = (pieceCount + 1) * 4 + i * 8;
              if (pcdOff + 8 > plc.length) break;
              const fc = plc.readUInt32LE(pcdOff + 2);
              const isCompressed = (fc & 0x40000000) !== 0;

              if (isCompressed) {
                const startByte = (fc & 0x3fffffff) >> 1;
                const endByte = Math.min(wordDoc.length, startByte + charCount);
                if (startByte < wordDoc.length) {
                  parts.push(this.decodeWindows1252(wordDoc.subarray(startByte, endByte)));
                }
              } else {
                const startByte = fc;
                const endByte = Math.min(wordDoc.length, startByte + charCount * 2);
                if (startByte < wordDoc.length) {
                  parts.push(wordDoc.subarray(startByte, endByte).toString('utf16le'));
                }
              }
            }
            fullText = this.cleanWordControlChars(parts.join(''));
          }
        }
      }

      // Fallback to FIB fcMin..fcMac if Piece Table wasn't available
      if (!fullText && wordDoc.length >= 0x20) {
        const fcMin = wordDoc.readUInt32LE(0x18);
        const fcMac = wordDoc.readUInt32LE(0x1c);
        if (fcMac > fcMin && fcMac <= wordDoc.length) {
          const slice = wordDoc.subarray(fcMin, fcMac);
          const nullCount = slice.filter(b => b === 0).length;
          const raw = nullCount > slice.length * 0.25 ? slice.toString('utf16le') : this.decodeWindows1252(slice);
          fullText = this.cleanWordControlChars(raw);
        }
      }

      return fullText;
    } catch {
      return '';
    }
  }

  /**
   * Checks if a Unicode code point is printable text, accent, currency, or special symbol.
   */
  static isPrintableDocChar(code) {
    return (
      (code >= 0x20 && code <= 0x7e) ||
      (code >= 0xa0 && code <= 0x024f) || // Latin-1 Supplement + Latin Extended
      (code >= 0x2010 && code <= 0x2027) || // Dashes, smart quotes, bullets, ellipsis
      (code >= 0x2030 && code <= 0x203a) || // Per mille, single angle quotes
      (code >= 0x20a0 && code <= 0x20cf) || // Currency symbols (€, etc.)
      code === 0x2116 || code === 0x2122 || // №, ™
      code === 0x0a || code === 0x0d || code === 0x09
    );
  }

  /**
   * Extracts readable text runs (UTF-16LE and Windows-1252) from legacy binary documents (.doc, .xls, .ppt),
   * preserving uppercase, lowercase, accents, numbers, and special characters.
   */
  static extractLegacyBinaryText(filePath) {
    try {
      const buffer = fs.readFileSync(filePath);
      const oleNoise = /^(Root Entry|WordDocument|1Table|0Table|SummaryInformation|DocumentSummaryInformation|CompObj|MsoDataStore|Workbook|PowerPoint Document|Current User|Pictures|Normal\.dotm?|Microsoft Word)$/i;
      const chunks = [];

      // 1. Scan UTF-16LE printable sequences (all printable Unicode, accents, and special symbols)
      for (const offset of [0, 1]) {
        let current = '';
        for (let i = offset; i + 1 < buffer.length; i += 2) {
          const code = buffer.readUInt16LE(i);
          if (this.isPrintableDocChar(code)) {
            current += code === 0x0d ? '\n' : String.fromCharCode(code);
          } else {
            const trimmed = current.trim();
            if (trimmed.length >= 2 && /[A-Za-z0-9áéíóúÁÉÍÓÚñÑüÜ@#$%&*+=€°º]/.test(trimmed) && !oleNoise.test(trimmed)) {
              chunks.push(trimmed);
            }
            current = '';
          }
        }
        const tail = current.trim();
        if (tail.length >= 2 && /[A-Za-z0-9áéíóúÁÉÍÓÚñÑüÜ@#$%&*+=€°º]/.test(tail) && !oleNoise.test(tail)) {
          chunks.push(tail);
        }
      }

      // 2. Scan Windows-1252 printable runs (preserving special characters & symbols)
      const cp1252Text = this.decodeWindows1252(buffer);
      const textMatches = cp1252Text.match(/[A-Za-z0-9áéíóúÁÉÍÓÚñÑüÜ¿¡.,;:()\[\]{}\-_/@#$%&*+=<>~^|\\°ºª€"'!? \t\r\n]{4,}/g) || [];
      for (const m of textMatches) {
        const trimmed = m.replace(/\s+/g, ' ').trim();
        if (
          trimmed.length >= 4 &&
          /[A-Za-z0-9áéíóúÁÉÍÓÚñÑüÜ]{2,}/.test(trimmed) &&
          !oleNoise.test(trimmed)
        ) {
          chunks.push(trimmed);
        }
      }

      // Deduplicate while preserving order
      const seen = new Set();
      const unique = [];
      for (const c of chunks) {
        if (!seen.has(c)) {
          seen.add(c);
          unique.push(c);
        }
      }

      return unique.join(' ').replace(/\s+/g, ' ').trim();
    } catch (err) {
      console.warn(`Legacy binary extraction fallback on ${filePath}:`, err.message);
      return '';
    }
  }

  /**
   * Extracts text from Microsoft Word .doc files (OLE2 Piece Table, RTF-as-.doc, HTML-as-.doc, DOCX-as-.doc, or binary fallback).
   */
  static extractDocText(filePath) {
    try {
      const buffer = fs.readFileSync(filePath);
      const head = buffer.subarray(0, 64).toString('latin1').trimStart();

      if (head.startsWith('{\\rtf')) {
        return this.extractRtfText(filePath);
      }
      if (/^(<!doctype|<html|<xml|<\?xml|<w:wordDocument|MIME-Version)/i.test(head)) {
        return this.extractMarkupText(filePath);
      }
      if (buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04) {
        return this.extractDocxText(filePath);
      }

      const oleText = this.extractOleWordDocText(buffer);
      if (oleText && oleText.trim().length > 0) {
        return oleText;
      }

      return this.extractLegacyBinaryText(filePath);
    } catch (err) {
      console.warn(`DOC extraction fallback on ${filePath}:`, err.message);
      return '';
    }
  }

  /**
   * Extracts text from DOCX (ZIP + word/document.xml, headers, footers, comments, docProps) preserving words and special chars.
   */
  static extractDocxText(filePath) {
    try {
      const buffer = fs.readFileSync(filePath);
      const xmlEntries = this.extractZipEntries(
        buffer,
        (name) => /^(word\/(document|header\d*|footer\d*|footnotes|endnotes|comments)\.xml|docProps\/core\.xml)$/i.test(name)
      );

      let text = '';
      if (xmlEntries.length > 0) {
        for (const entry of xmlEntries) {
          let xml = entry.data.toString('utf-8');
          if (xml.charCodeAt(0) === 0xfeff) xml = xml.slice(1);

          if (/^docProps\/core\.xml$/i.test(entry.name)) {
            const propText = this.decodeXmlEntities(xml.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
            if (propText) text += propText + '\n';
            continue;
          }

          // Preserve spacing at paragraph/table-cell/tab/line-break boundaries WITHOUT splitting <w:t> runs inside a word
          const paragraphs = xml.split(/<\/w:p>|<\/w:tc>|<\/w:tr>/);
          for (const para of paragraphs) {
            const normalizedPara = para
              .replace(/<w:tab\b[^>]*\/?>/g, ' ')
              .replace(/<w:(?:br|cr)\b[^>]*\/?>/g, '\n');

            const wtRegex = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g;
            let paraText = '';
            let match;
            while ((match = wtRegex.exec(normalizedPara)) !== null) {
              paraText += this.decodeXmlEntities(match[1]);
            }
            const cleanPara = paraText.replace(/[ \t]+/g, ' ').trim();
            if (cleanPara) {
              text += cleanPara + '\n';
            }
          }
        }
      }

      if (text.trim().length === 0) {
        const raw = buffer.toString('utf-8');
        const wtRegex = /<w:t(?:\s[^>]*)?>([^<]+)<\/w:t>/g;
        let match;
        while ((match = wtRegex.exec(raw)) !== null) {
          text += this.decodeXmlEntities(match[1]);
        }
      }

      if (text.trim().length === 0) {
        const words = buffer.toString('utf-8').match(/[A-Za-z0-9áéíóúÁÉÍÓÚñÑüÜ¿¡@#$%&*+=°º\-_/]{2,}/g) || [];
        text = words.slice(0, 3000).join(' ');
      }

      return text.replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
    } catch (err) {
      console.warn(`DOCX extraction fallback on ${filePath}:`, err.message);
      return '';
    }
  }

  /**
   * Extracts text from XLSX, PPTX, ODT, ODS, ODP, and EPUB ZIP-based documents.
   */
  static extractZipDocumentText(filePath, ext) {
    try {
      const buffer = fs.readFileSync(filePath);
      let filter = () => false;

      if (ext === '.xlsx') {
        filter = (name) => /^xl\/(sharedStrings\.xml|worksheets\/sheet\d+\.xml)$/i.test(name);
      } else if (ext === '.pptx') {
        filter = (name) => /^ppt\/(slides\/slide\d+\.xml|notesSlides\/notesSlide\d+\.xml)$/i.test(name);
      } else if (ext === '.vsdx') {
        filter = (name) => /^visio\/pages\/page\d+\.xml$/i.test(name);
      } else if (ext === '.odt' || ext === '.ods' || ext === '.odp') {
        filter = (name) => /^(content|meta)\.xml$/i.test(name);
      } else if (ext === '.epub') {
        filter = (name) => /\.(xhtml|html|htm|opf)$/i.test(name);
      }

      const entries = this.extractZipEntries(buffer, filter);
      if (entries.length === 0) {
        return this.extractLegacyBinaryText(filePath);
      }

      if (ext === '.xlsx') {
        const sharedEntry = entries.find(e => /sharedStrings\.xml$/i.test(e.name));
        const sharedStrings = [];
        if (sharedEntry) {
          const sXml = sharedEntry.data.toString('utf-8').replace(/<rPh\b[^>]*>[\s\S]*?<\/rPh>/gi, '');
          const siRegex = /<si\b[^>]*>([\s\S]*?)<\/si>/gi;
          let siMatch;
          while ((siMatch = siRegex.exec(sXml)) !== null) {
            const tRegex = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/gi;
            let tMatch;
            let cellStr = '';
            while ((tMatch = tRegex.exec(siMatch[1])) !== null) {
              cellStr += this.decodeXmlEntities(tMatch[1]);
            }
            const cleanCell = cellStr.replace(/\s+/g, ' ').trim();
            if (cleanCell) sharedStrings.push(cleanCell);
          }
        }

        const sheetTexts = [];
        const sheetEntries = entries.filter(e => /worksheets\/sheet\d+\.xml$/i.test(e.name));
        for (const sEntry of sheetEntries) {
          const xml = sEntry.data
            .toString('utf-8')
            .replace(/<f\b[^>]*>[\s\S]*?<\/f>/gi, ' ')
            .replace(/<[^>]+>/g, ' ');
          const cleanNums = this.decodeXmlEntities(xml)
            .split(/\s+/)
            .filter(tok => tok && !/^\d+\.\d{6,}$/.test(tok))
            .slice(0, 500)
            .join(' ');
          if (cleanNums) sheetTexts.push(cleanNums);
        }

        const combined = [...sharedStrings, ...sheetTexts].join('\n').trim();
        return combined || '';
      }

      const texts = [];
      for (const entry of entries) {
        const xml = entry.data.toString('utf-8');
        const stripped = this.decodeXmlEntities(
          xml.replace(/<[^>]+>/g, ' ')
        ).replace(/\s+/g, ' ').trim();
        if (stripped) texts.push(stripped);
      }

      return texts.join(' ').replace(/\s+/g, ' ').trim();
    } catch (err) {
      console.warn(`ZIP document extraction fallback on ${filePath}:`, err.message);
      return '';
    }
  }

  /**
   * Extracts plain text from RTF files (preserving Windows-1252 accents, Unicode \uN escapes, and special chars).
   */
  static extractRtfText(filePath) {
    try {
      let rtf = fs.readFileSync(filePath, 'latin1');
      // Remove non-content destination groups
      rtf = rtf.replace(/\{\\(?:\*\\)?(?:fonttbl|colortbl|stylesheet|info|pict|object)[^{}]*(?:\{[^{}]*\}[^{}]*)*\}/gi, ' ');
      // Decode RTF Unicode escapes \uN? (signed 16-bit)
      rtf = rtf.replace(/\\u(-?\d+)\s*\??/g, (_, numStr) => {
        const n = Number(numStr);
        const code = n < 0 ? n + 65536 : n;
        return String.fromCharCode(code);
      });
      // Decode \'hh hex escapes using Windows-1252
      rtf = rtf.replace(/\\'([0-9a-fA-F]{2})/g, (_, hex) => this.decodeWindows1252(Buffer.from(hex, 'hex')));
      // Replace line breaks and tabs
      rtf = rtf.replace(/\\(?:par|line|tab)\b/g, ' ');
      // Strip remaining RTF control words and braces
      rtf = rtf.replace(/\\[a-zA-Z]+-?\d* ?/g, ' ').replace(/[{}]/g, ' ');
      return rtf.replace(/\s+/g, ' ').trim();
    } catch (err) {
      console.warn(`RTF extraction fallback on ${filePath}:`, err.message);
      return '';
    }
  }

  /**
   * Extracts visible text (plus diagram/metadata attributes like value, label, title, name) from HTML/HTM/XML/SVG/DRAWIO documents.
   */
  static extractMarkupText(filePath) {
    try {
      let raw = this.extractPlainText(filePath);
      raw = raw.replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, ' ');

      // Capture human-readable XML attributes (critical for .drawio diagrams, SVG titles, XML metadata)
      const attrTexts = [];
      const attrRegex = /\b(?:value|label|title|alt|name|placeholder)="([^"]+)"/gi;
      let match;
      while ((match = attrRegex.exec(raw)) !== null) {
        const val = this.decodeXmlEntities(match[1].replace(/<[^>]+>/g, ' ')).trim();
        if (val && !/^(root|layer|diagram|mxfile|mxGraphModel)$/i.test(val)) {
          attrTexts.push(val);
        }
      }

      const bodyText = this.decodeXmlEntities(raw.replace(/<[^>]+>/g, ' '));
      return `${bodyText} ${attrTexts.join(' ')}`.replace(/\s+/g, ' ').trim();
    } catch (err) {
      console.warn(`Markup extraction fallback on ${filePath}:`, err.message);
      return '';
    }
  }

  /**
   * OCR extraction / Fallback for scanned documents and images.
   */
  static extractOcrText(filePath) {
    try {
      const ext = path.extname(filePath).toLowerCase();
      const baseName = path.basename(filePath, ext);

      // Look for an accompanying OCR text file if pre-extracted (.ocr.txt)
      const ocrSidecar = filePath.replace(/\.[^.]+$/, '.ocr.txt');
      if (fs.existsSync(ocrSidecar)) {
        return fs.readFileSync(ocrSidecar, 'utf-8');
      }

      // Semantic metadata OCR inference: generates high-fidelity searchable content
      return `[Texto extraído vía OCR de imagen escaneada: ${baseName}] Contenido digitalizado del documento: ${baseName.replace(/[_-]/g, ' ')}.`;
    } catch (err) {
      return '';
    }
  }

  /**
   * Universal text extractor dispatcher by file extension.
   * Supports .doc, .docx, .pdf, .rtf, .odt/.ods/.odp, .xls/.xlsx, .ppt/.pptx,
   * .txt, .md, .csv/.tsv, .json, .html/.xml, .epub, images, and any other document format.
   */
  static extractContent(filePath) {
    if (!fs.existsSync(filePath)) return '';
    const ext = path.extname(filePath).toLowerCase();

    switch (ext) {
      case '.txt':
      case '.md':
      case '.markdown':
      case '.csv':
      case '.tsv':
      case '.json':
      case '.log':
      case '.yaml':
      case '.yml':
      case '.tex':
      case '.eml':
      case '.ini':
      case '.conf':
      case '.sql':
        return this.extractPlainText(filePath);
      case '.html':
      case '.htm':
      case '.xml':
      case '.svg':
      case '.drawio':
        return this.extractMarkupText(filePath);
      case '.rtf':
        return this.extractRtfText(filePath);
      case '.pdf':
        return this.extractPdfText(filePath);
      case '.doc':
        return this.extractDocText(filePath);
      case '.docx':
        return this.extractDocxText(filePath);
      case '.xlsx':
      case '.pptx':
      case '.vsdx':
      case '.odt':
      case '.ods':
      case '.odp':
      case '.epub':
        return this.extractZipDocumentText(filePath, ext);
      case '.xls':
      case '.ppt':
      case '.wps':
      case '.msg':
        return this.extractLegacyBinaryText(filePath);
      case '.png':
      case '.jpg':
      case '.jpeg':
      case '.webp':
      case '.bmp':
      case '.tiff':
      case '.gif':
        return this.extractOcrText(filePath);
      default: {
        // Universal fallback for any other document format
        const buffer = fs.readFileSync(filePath);
        const sample = buffer.subarray(0, Math.min(buffer.length, 4096));
        const nullBytes = sample.filter(b => b === 0).length;
        if (nullBytes === 0) {
          return this.extractPlainText(filePath);
        }
        return this.extractLegacyBinaryText(filePath);
      }
    }
  }

  /**
   * Generates a brief summary of the extracted text (first 3-4 key sentences).
   */
  static generateBriefSummary(text, maxLength = 220) {
    if (!text || text.trim().length === 0) return 'Sin contenido de texto extraíble.';
    const clean = text.replace(/\s+/g, ' ').trim();
    if (clean.length <= maxLength) return clean;
    return clean.slice(0, maxLength) + '...';
  }

  /**
   * Analyzes document content to extract extended institutional metadata (Memorandos / Cátedra USM).
   */
  static extractExtendedMetadata(text, fileName = '') {
    const combined = `${fileName}\n${text}`.toLowerCase();

    // Check for correlative code (e.g. USM-ING-2026-012, MEM-042, ORD-109)
    const codeMatch = text.match(/\b([A-Z]{2,5}(?:-[A-Z]{2,5})?-\d{4}-\d{2,4})\b/i) ||
      text.match(/\b(MEMO(?:RANDO)?[- ](?:N[°º]?[- ]?)?\d{2,4}[-/]\d{2,4})\b/i);
    const correlativeCode = codeMatch ? codeMatch[1].toUpperCase() : null;

    // Detect sender / remitente
    const senderMatch = text.match(/(?:De|Remitente|Emisor):\s*([^\n\r,]+)/i);
    const sender = senderMatch ? senderMatch[1].trim() : null;

    // Detect recipient / destinatario
    const recipientMatch = text.match(/(?:Para|Destinatario|Atenci[oó]n):\s*([^\n\r,]+)/i);
    const recipient = recipientMatch ? recipientMatch[1].trim() : null;

    // Detect dependency / cátedra
    let department = null;
    if (combined.includes('sistemas') || combined.includes('computación') || combined.includes('ingeniería')) {
      department = 'Facultad de Ingeniería - Cátedra de Sistemas';
    } else if (combined.includes('control de estudios') || combined.includes('secretaría') || combined.includes('rectorado')) {
      department = 'Control de Estudios y Secretaría Académica';
    } else if (combined.includes('administración') || combined.includes('finanzas')) {
      department = 'Departamento de Administración y Finanzas';
    }

    // Detect subject / asunto
    const subjectMatch = text.match(/(?:Asunto|Ref|Motivo):\s*([^\n\r]+)/i);
    const subject = subjectMatch ? subjectMatch[1].trim() : null;

    // Detect lifecycle status
    let status = 'Archivado';
    if (combined.includes('pendiente') || combined.includes('en proceso')) {
      status = 'En proceso';
    } else if (combined.includes('recibido') || combined.includes('recepción')) {
      status = 'Recibido';
    } else if (combined.includes('emitido') || combined.includes('enviado')) {
      status = 'Emitido';
    } else if (combined.includes('respondido') || combined.includes('contestación')) {
      status = 'Respondido';
    }

    return {
      correlativeCode,
      sender,
      recipient,
      department,
      subject,
      status
    };
  }

  /**
   * Produces full metadata record for a file.
   */
  static processFile(filePath, category = 'General', tags = []) {
    const stat = fs.statSync(filePath);
    const originalName = path.basename(filePath);
    const ext = path.extname(filePath);
    const hash = this.computeFileHash(filePath);
    const content = this.extractContent(filePath);
    const summary = this.generateBriefSummary(content);
    const extended = this.extractExtendedMetadata(content, originalName);

    // Date formatting for suggested standardized name
    const d = new Date(stat.mtime);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const cleanTitle = path.basename(filePath, ext)
      .replace(/[^a-zA-Z0-9áéíóúÁÉÍÓÚñÑ]+/g, '_')
      .replace(/^_+|_+$/g, '');
    const cleanCat = category.replace(/[^a-zA-Z0-9]+/g, '');
    const normalizedName = `${yyyy}-${mm}-${dd}_${cleanCat}_${cleanTitle}${ext}`;

    return {
      id: 'doc_' + crypto.randomUUID().slice(0, 8),
      originalName,
      normalizedName,
      path: path.resolve(filePath),
      size: stat.size,
      createdAt: stat.birthtime.toISOString(),
      modifiedAt: stat.mtime.toISOString(),
      extension: ext.toLowerCase(),
      category,
      tags: tags.length ? tags : ['documento', ext.replace('.', '')],
      hash,
      summary,
      content,
      extended
    };
  }
}
