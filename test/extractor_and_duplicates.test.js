import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import os from 'os';
import zlib from 'zlib';
import { DocumentExtractor } from '../server/extractor.js';

function createMinimalZip(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const { name, content } of entries) {
    const nameBuf = Buffer.from(name, 'utf-8');
    const rawBuf = Buffer.from(content, 'utf-8');
    const compBuf = zlib.deflateRawSync(rawBuf);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(8, 8); // Deflate
    localHeader.writeUInt32LE(compBuf.length, 18);
    localHeader.writeUInt32LE(rawBuf.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);

    localParts.push(localHeader, nameBuf, compBuf);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(8, 10); // Deflate
    centralHeader.writeUInt32LE(compBuf.length, 20);
    centralHeader.writeUInt32LE(rawBuf.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + compBuf.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localParts, centralDir, eocd]);
}

test('DocumentExtractor: Detección de duplicados mediante Hash SHA-256', () => {
  const tempDir = path.join(os.tmpdir(), `test_hash_${Date.now()}`);
  fs.mkdirSync(tempDir, { recursive: true });

  const file1 = path.join(tempDir, 'original.txt');
  const file2 = path.join(tempDir, 'copia_renombrada.txt');
  const file3 = path.join(tempDir, 'distinto.txt');

  const content = 'Contenido importante sobre arquitectura de computadoras en la USM.';
  fs.writeFileSync(file1, content);
  fs.writeFileSync(file2, content);
  fs.writeFileSync(file3, 'Otro contenido diferente.');

  const hash1 = DocumentExtractor.computeFileHash(file1);
  const hash2 = DocumentExtractor.computeFileHash(file2);
  const hash3 = DocumentExtractor.computeFileHash(file3);

  assert.equal(hash1, hash2, 'Archivos con idéntico contenido deben tener el mismo hash SHA-256');
  assert.notEqual(hash1, hash3, 'Archivos con distinto contenido deben tener hash diferente');

  // Cleanup
  fs.rmSync(tempDir, { recursive: true, force: true });
});

test('DocumentExtractor: Extracción de metadatos institucionales extendidos', () => {
  const sampleMemo = `
UNIVERSIDAD SANTA MARÍA
MEMORANDO OFICIAL N° USM-ING-2026-042
De: Decanato de Ingeniería
Para: Coordinación Académica
Asunto: Aprobación de Plan de Estudio 2026
Estatus: Emitido
El presente oficio confirma la actualización de la cátedra de sistemas.
`;

  const meta = DocumentExtractor.extractExtendedMetadata(sampleMemo, 'Memorando_Decanato.txt');
  assert.equal(meta.correlativeCode, 'USM-ING-2026-042');
  assert.equal(meta.sender, 'Decanato de Ingeniería');
  assert.equal(meta.recipient, 'Coordinación Académica');
  assert.equal(meta.status, 'Emitido');
  assert.ok(meta.department.includes('Ingeniería'));
});

test('DocumentExtractor: Extracción universal (.doc, .docx comprimido, .rtf, .html, .odt)', () => {
  const tempDir = path.join(os.tmpdir(), `test_formats_${Date.now()}`);
  fs.mkdirSync(tempDir, { recursive: true });

  try {
    // 1. Archivo .doc binario (simulación OLE2 con UTF-16LE y texto)
    const docFile = path.join(tempDir, 'contrato_servicio.doc');
    const docBinary = Buffer.concat([
      Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
      Buffer.from('Root Entry\0', 'utf16le'),
      Buffer.from('Contrato de prestacion de servicios profesionales 2026', 'utf16le'),
      Buffer.from([0x00, 0x00, 0xff, 0xff])
    ]);
    fs.writeFileSync(docFile, docBinary);
    const extractedDoc = DocumentExtractor.extractContent(docFile);
    assert.ok(extractedDoc.includes('Contrato de prestacion de servicios profesionales 2026'));

    // 2. Archivo .docx real comprimido (ZIP + Deflate word/document.xml)
    const docxFile = path.join(tempDir, 'informe.docx');
    const docxZip = createMinimalZip([
      {
        name: 'word/document.xml',
        content: '<w:document><w:body><w:p><w:r><w:t>Informe anual de auditoria financiera</w:t></w:r></w:p></w:body></w:document>'
      }
    ]);
    fs.writeFileSync(docxFile, docxZip);
    const extractedDocx = DocumentExtractor.extractContent(docxFile);
    assert.ok(extractedDocx.includes('Informe anual de auditoria financiera'));

    // 3. Archivo .rtf
    const rtfFile = path.join(tempDir, 'nota.rtf');
    fs.writeFileSync(rtfFile, '{\\rtf1\\ansi{\\fonttbl{\\f0 Arial;}}\\pard Acta de reunion extraordinaria\\par}');
    const extractedRtf = DocumentExtractor.extractContent(rtfFile);
    assert.ok(extractedRtf.includes('Acta de reunion extraordinaria'));

    // 4. Archivo .html
    const htmlFile = path.join(tempDir, 'reporte.html');
    fs.writeFileSync(htmlFile, '<html><style>body{color:blue}</style><body><h1>Presupuesto &amp; Gastos</h1></body></html>');
    const extractedHtml = DocumentExtractor.extractContent(htmlFile);
    assert.ok(extractedHtml.includes('Presupuesto & Gastos'));

    // 5. Archivo .odt
    const odtFile = path.join(tempDir, 'manual.odt');
    const odtZip = createMinimalZip([
      {
        name: 'content.xml',
        content: '<office:document-content><office:body><text:p>Manual de procedimientos operativos</text:p></office:body></office:document-content>'
      }
    ]);
    fs.writeFileSync(odtFile, odtZip);
    const extractedOdt = DocumentExtractor.extractContent(odtFile);
    assert.ok(extractedOdt.includes('Manual de procedimientos operativos'));

    // 6. Archivo .docx con palabra dividida en múltiples <w:t> runs (como hace Word al guardar)
    const splitDocxFile = path.join(tempDir, 'split_runs.docx');
    const splitDocxZip = createMinimalZip([
      {
        name: 'word/document.xml',
        content: '<w:document><w:body><w:p><w:r><w:t>Código </w:t></w:r><w:r><w:t>USM-</w:t></w:r><w:r><w:t>ING-2026</w:t></w:r><w:r><w:t> Total: $1,500 (15%)</w:t></w:r></w:p></w:body></w:document>'
      }
    ]);
    fs.writeFileSync(splitDocxFile, splitDocxZip);
    const extractedSplit = DocumentExtractor.extractContent(splitDocxFile);
    assert.ok(extractedSplit.includes('USM-ING-2026'), 'No debe partir palabras/códigos entre <w:t>');
    assert.ok(extractedSplit.includes('$1,500 (15%)'), 'Debe preservar símbolos especiales');

    // 7. Archivo .doc OLE2 real con FIB + 1Table Piece Table (Windows-1252 + UTF-16LE)
    const oleDocFile = path.join(tempDir, 'real_ole2.doc');
    const part1 = 'Contrato N° 042 - Pago $500€ '; // Windows-1252 (with € = 0x80)
    const part1Bytes = Buffer.from(part1.split('').map(ch => ch === '€' ? 0x80 : ch.charCodeAt(0)));
    const part2 = 'Sección C++ & correo@empresa.com (25%)'; // UTF-16LE
    const part2Bytes = Buffer.from(part2, 'utf16le');

    const wordDocStream = Buffer.alloc(1024);
    wordDocStream.writeUInt16LE(0x0200, 0x0a); // fWhichTblStm = 1Table
    const textOffset1 = 512;
    part1Bytes.copy(wordDocStream, textOffset1);
    const textOffset2 = 512 + part1Bytes.length + 16;
    part2Bytes.copy(wordDocStream, textOffset2);

    // Build Clx (Pcdt 0x02 + lcb + 3 CPs + 2 PCDs)
    const cpLen = 3 * 4;
    const pcdLen = 2 * 8;
    const plcLen = cpLen + pcdLen;
    const tableStream = Buffer.alloc(512);
    tableStream[0] = 0x02;
    tableStream.writeUInt32LE(plcLen, 1);
    tableStream.writeUInt32LE(0, 5);
    tableStream.writeUInt32LE(part1.length, 9);
    tableStream.writeUInt32LE(part1.length + part2.length, 13);
    // PCD 0: compressed (bit 30 set, fc = textOffset1 * 2)
    tableStream.writeUInt32LE((textOffset1 * 2) | 0x40000000, 17 + 2);
    // PCD 1: UTF-16LE (bit 30 clear, fc = textOffset2)
    tableStream.writeUInt32LE(textOffset2, 17 + 8 + 2);

    wordDocStream.writeUInt32LE(0, 0x01a2); // fcClx
    wordDocStream.writeUInt32LE(5 + plcLen, 0x01a6); // lcbClx

    // Construct minimal 512-byte sector OLE2 container:
    // Sec 0: FAT, Sec 1: Directory, Sec 2..3: WordDocument (1024B), Sec 4: 1Table (512B)
    const oleBuf = Buffer.alloc(512 * 6);
    Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]).copy(oleBuf, 0);
    oleBuf.writeUInt16LE(9, 30); // sectorSize = 512
    oleBuf.writeUInt16LE(6, 32); // miniSectorSize = 64
    oleBuf.writeUInt32LE(1, 44); // numFatSectors = 1
    oleBuf.writeUInt32LE(1, 48); // firstDirSector = 1
    oleBuf.writeUInt32LE(256, 56); // miniStreamCutoff = 256 so 512B streams go to FAT
    oleBuf.writeUInt32LE(0xfffffffe, 60);
    oleBuf.writeUInt32LE(0xfffffffe, 68);
    oleBuf.fill(0xff, 76, 512);
    oleBuf.writeUInt32LE(0, 76); // DIFAT[0] = sector 0

    // Sector 0: FAT
    const fatOff = 512;
    oleBuf.fill(0xff, fatOff, fatOff + 512);
    oleBuf.writeUInt32LE(0xfffffffd, fatOff + 0 * 4); // FATSEC
    oleBuf.writeUInt32LE(0xfffffffe, fatOff + 1 * 4); // Dir end
    oleBuf.writeUInt32LE(3, fatOff + 2 * 4); // WordDocument sec 2 -> sec 3
    oleBuf.writeUInt32LE(0xfffffffe, fatOff + 3 * 4); // WordDocument end
    oleBuf.writeUInt32LE(0xfffffffe, fatOff + 4 * 4); // 1Table end

    // Sector 1: Directory entries (Root Entry, WordDocument, 1Table)
    const dirOff = 512 * 2;
    const writeDirEntry = (idx, name, type, startSec, size) => {
      const e = dirOff + idx * 128;
      const nameBuf = Buffer.from(name + '\0', 'utf16le');
      nameBuf.copy(oleBuf, e);
      oleBuf.writeUInt16LE(nameBuf.length, e + 64);
      oleBuf[e + 66] = type;
      oleBuf.writeUInt32LE(startSec, e + 116);
      oleBuf.writeUInt32LE(size, e + 120);
    };
    writeDirEntry(0, 'Root Entry', 5, 0xfffffffe, 0);
    writeDirEntry(1, 'WordDocument', 2, 2, 1024);
    writeDirEntry(2, '1Table', 2, 4, 512);

    wordDocStream.copy(oleBuf, 512 * 3);
    tableStream.copy(oleBuf, 512 * 5);

    fs.writeFileSync(oleDocFile, oleBuf);
    const extractedOle = DocumentExtractor.extractContent(oleDocFile);
    assert.ok(extractedOle.includes('Contrato N° 042 - Pago $500€'), 'Debe extraer texto Windows-1252 del Piece Table');
    assert.ok(extractedOle.includes('Sección C++ & correo@empresa.com (25%)'), 'Debe extraer texto UTF-16LE y símbolos del Piece Table');

    // 8. Archivo PDF con kerning dividido en múltiples BT..ET en la misma línea Y
    const pdfFile = path.join(tempDir, 'kerning.pdf');
    const pdfStream = [
      'BT /F1 14 Tf 1 0 0 1 100 700 Tm [(UNIVERSIDAD SANTA MAR)-3(Í)] TJ ET',
      'BT /F1 14 Tf 1 0 0 1 280 700 Tm [(A)] TJ ET',
      'BT /F1 14 Tf 1 0 0 1 290 700 Tm [( )] TJ ET',
      'BT /F1 14 Tf 1 0 0 1 100 680 Tm [(C)-3(A)4(T)] TJ ET',
      'BT /F1 14 Tf 1 0 0 1 122 680 Tm [(EDRA)] TJ ET'
    ].join('\n');
    const compressedPdfStream = zlib.deflateSync(Buffer.from(pdfStream, 'latin1'));
    const pdfContent = Buffer.concat([
      Buffer.from('%PDF-1.4\n1 0 obj << /Length ' + compressedPdfStream.length + ' >>\nstream\n', 'latin1'),
      compressedPdfStream,
      Buffer.from('\nendstream\nendobj\n%%EOF', 'latin1')
    ]);
    fs.writeFileSync(pdfFile, pdfContent);
    const extractedPdf = DocumentExtractor.extractContent(pdfFile);
    assert.ok(extractedPdf.includes('UNIVERSIDAD SANTA MARÍA'), 'Debe reconstruir palabras divididas en PDF BT..ET');
    assert.ok(extractedPdf.includes('CATEDRA'), 'Debe reconstruir palabras divididas por kerning en misma línea Y');
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
