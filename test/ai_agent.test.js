import test from 'node:test';
import assert from 'node:assert/strict';
import { HybridSearchEngine } from '../server/search-engine.js';
import { AiAgentAssistant } from '../server/ai-agent.js';

test('AiAgentAssistant: Respuestas con Citas Obligatorias y Enlaces de Acción', () => {
  const engine = new HybridSearchEngine();
  const docs = [
    {
      id: 'doc_usm_1',
      originalName: 'Guia_Arquitectura_Sistemas_USM.md',
      normalizedName: '2026-03-10_Materias_Guia_Arquitectura.md',
      path: 'C:\\Docs\\Guia_Arquitectura_Sistemas_USM.md',
      folder: 'Apuntes_Sistemas',
      summary: 'Arquitectura en capas y desacoplamiento.',
      content: 'La arquitectura de sistemas de información define la separación estricta entre lógica de presentación y persistencia de datos.'
    }
  ];

  engine.indexDocuments(docs);

  const query = '¿Qué principios de arquitectura de sistemas de información debo considerar?';
  const response = AiAgentAssistant.processNaturalLanguageQuery(query, engine, docs);

  assert.ok(response.synthesis.length > 20, 'Debe generar una síntesis clara');
  assert.equal(response.citations.length, 1, 'Debe incluir al menos una cita obligatoria');

  const citation = response.citations[0];
  assert.equal(citation.name, 'Guia_Arquitectura_Sistemas_USM.md');
  assert.equal(citation.localPath, 'C:\\Docs\\Guia_Arquitectura_Sistemas_USM.md');
  assert.equal(citation.folder, 'Apuntes_Sistemas');
  assert.ok(citation.snippet.length > 10, 'Debe incluir fragmento relevante');
  assert.ok(citation.page >= 1, 'Debe indicar página o sección');
  assert.equal(citation.actions.openFile, true, 'Debe tener habilitada la acción de abrir archivo');
  assert.equal(citation.actions.revealFolder, true, 'Debe tener habilitada la acción de ver carpeta');
});

test('AiAgentAssistant: Sugerencia de Carpeta en función de los Documentos Ya Cargados', () => {
  // Documentos ya cargados en carpetas de la PC
  const classifiedDocs = [
    {
      id: 'doc_base_datos',
      originalName: 'manual_bases_datos_relacionales.md',
      folder: 'Bases_de_Datos',
      content: 'Explicación del modelo relacional, tablas, normalización 1FN, 2FN, 3FN e integridad referencial SQL.'
    },
    {
      id: 'doc_finanzas',
      originalName: 'reporte_contabilidad_marzo.txt',
      folder: 'Administracion_Finanzas',
      content: 'Balance contable, pagos de nómina, conciliación bancaria y facturas fiscales.'
    }
  ];

  // Nuevo archivo que entra a la bandeja de entrada
  const newIncomingFile = {
    originalName: 'apuntes_sql_consultas.txt',
    path: 'C:\\Users\\User\\Downloads\\apuntes_sql_consultas.txt',
    content: 'Guía práctica de consultas SQL, claves primarias y diseño del modelo relacional.',
    modifiedAt: '2026-06-10T12:00:00.000Z'
  };

  const existingFolders = ['Bases_de_Datos', 'Administracion_Finanzas'];
  const suggestion = AiAgentAssistant.suggestClassification(newIncomingFile, classifiedDocs, existingFolders);

  // La IA DEBE sugerir la carpeta 'Bases_de_Datos' porque coincide con el documento cargado
  assert.equal(suggestion.suggestedFolder, 'Bases_de_Datos');
  assert.equal(suggestion.basedOnDoc, 'manual_bases_datos_relacionales.md');
  assert.ok(suggestion.reasoning.includes('manual_bases_datos_relacionales.md'));
  assert.ok(suggestion.proposedName.startsWith('2026-06-10_'));
});

test('AiAgentAssistant: Consulta de conteo total no muestra 1% relevancia', () => {
  const engine = new HybridSearchEngine();
  const docs = [
    { id: 'd1', originalName: 'a.pdf', path: 'C:\\a.pdf', folder: 'Carpeta1', summary: 'Resumen A', content: 'Texto A' }
  ];
  engine.indexDocuments(docs);
  const res = AiAgentAssistant.processNaturalLanguageQuery('¿Cuántos documentos tengo en total?', engine, docs);
  assert.equal(res.totalFound, 1);
  assert.equal(res.citations[0].confidence, null);
});
