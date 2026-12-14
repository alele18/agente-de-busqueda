import test from 'node:test';
import assert from 'node:assert/strict';
import { HybridSearchEngine } from '../server/search-engine.js';

test('HybridSearchEngine: Búsqueda Híbrida y Reranking con Citas de Pasajes', () => {
  const engine = new HybridSearchEngine();

  const docs = [
    {
      id: 'doc_1',
      originalName: 'Guia_Arquitectura_Sistemas.md',
      category: 'Materias y Semestre',
      tags: ['arquitectura', 'sistemas', 'usm'],
      summary: 'Principios de diseño de software y separación de datos.',
      content: 'La arquitectura de sistemas de información define la estructura fundamental. Principio Local-First y resiliencia ante fallos.'
    },
    {
      id: 'doc_2',
      originalName: 'Manual_Modelo_Relacional.md',
      category: 'Materias y Semestre',
      tags: ['bases-de-datos', 'relacional', 'tablas'],
      summary: 'Guía sobre formas normales y álgebra relacional.',
      content: 'El modelo relacional propuesto por Codd organiza datos en relaciones y tuplas. La integridad referencial asegura claves foráneas válidas.'
    },
    {
      id: 'doc_3',
      originalName: 'Memorando_Catedra_USM.txt',
      category: 'Institucional y Memorandos',
      tags: ['memorando', 'oficial'],
      summary: 'Reunión de profesores de sistemas.',
      content: 'Convocatoria a docentes para revisión de proyectos de grado en la Facultad de Ingeniería.'
    }
  ];

  engine.indexDocuments(docs);

  // Search for relacional
  const resultsRel = engine.search('modelo relacional integridad referencial', 5);
  assert.ok(resultsRel.length >= 1);
  assert.equal(resultsRel[0].document.id, 'doc_2');
  assert.ok(resultsRel[0].bestSnippet.snippet.includes('relacional'));
  assert.ok(resultsRel[0].score > 0);

  // Search for arquitectura
  const resultsArq = engine.search('arquitectura de sistemas de informacion', 5);
  assert.ok(resultsArq.length >= 1);
  assert.equal(resultsArq[0].document.id, 'doc_1');
  assert.ok(resultsArq[0].bestSnippet.snippet.includes('arquitectura'));
});

test('HybridSearchEngine: Búsqueda con mayúsculas, minúsculas, acentos y caracteres especiales', () => {
  const engine = new HybridSearchEngine();

  const docs = [
    {
      id: 'doc_special_1',
      originalName: 'Factura_N°042.doc',
      folder: 'Finanzas',
      summary: 'Presupuesto $1,500 y descuento 15%.',
      content: 'FACTURA N°042\nMonto total: $1,500 (15% IVA)\nContacto: facturacion@empresa.com\nCódigo: USM-ING-2026'
    },
    {
      id: 'doc_special_2',
      originalName: 'Guia_C++.docx',
      folder: 'Programacion',
      summary: 'Manual de C++ y C#',
      content: 'Introducción a C++ y C# para ingeniería.\nUso de punteros & referencias.'
    }
  ];

  engine.indexDocuments(docs);

  // 1. Mayúsculas / Minúsculas / Acentos
  const upperRes = engine.search('FACTURACION CODIGO', 5);
  assert.ok(upperRes.length >= 1);
  assert.equal(upperRes[0].document.id, 'doc_special_1');

  const lowerRes = engine.search('codigo usm-ing-2026', 5);
  assert.ok(lowerRes.length >= 1);
  assert.equal(lowerRes[0].document.id, 'doc_special_1');

  // 2. Caracteres especiales ($, %, @, °, ++, #)
  const dollarRes = engine.search('$1,500', 5);
  assert.ok(dollarRes.length >= 1 && dollarRes[0].document.id === 'doc_special_1');

  const pctRes = engine.search('15%', 5);
  assert.ok(pctRes.length >= 1 && pctRes[0].document.id === 'doc_special_1');

  const emailRes = engine.search('facturacion@empresa.com', 5);
  assert.ok(emailRes.length >= 1 && emailRes[0].document.id === 'doc_special_1');

  const nRes = engine.search('N°042', 5);
  assert.ok(nRes.length >= 1 && nRes[0].document.id === 'doc_special_1');

  const cppRes = engine.search('C++', 5);
  assert.ok(cppRes.length >= 1 && cppRes[0].document.id === 'doc_special_2');

  const csharpRes = engine.search('C#', 5);
  assert.ok(csharpRes.length >= 1 && csharpRes[0].document.id === 'doc_special_2');

  // 3. Pregunta en lenguaje natural con signos y stop-words + continuación multilínea
  engine.indexDocuments([
    {
      id: 'doc_proyecto',
      originalName: 'sistema_tarea.pdf',
      folder: 'Carpeta prueba',
      summary: 'Proyecto USM',
      content: 'ESCUELA DE INGENIERIA DE SISTEMAS\nINTEGRANTES:\nHerrera. María, ci:30.723.358\nPerez. Vanesys, ci:31.117.635\nObjetivo general:\nDesarrollar un sistema automatizado para memorandos.\nDOCENTE: ING. ANGEL CEPEDA'
    }
  ]);

  const docenteRes = engine.search('¿Quién es el docente?', 5);
  assert.ok(docenteRes.length >= 1);
  assert.ok(docenteRes[0].bestSnippet.snippet.includes('ING. ANGEL CEPEDA'), 'Debe devolver el dato real del docente');

  const integrantesRes = engine.search('integrantes', 5);
  assert.ok(integrantesRes.length >= 1);
  assert.ok(integrantesRes[0].bestSnippet.snippet.includes('Herrera. María'), 'Debe incluir los nombres bajo el encabezado INTEGRANTES:');
});
