# Especificación de Proyecto: Sistema de Gestión Documental Personal/Universitario con Agente IA

## 1. Visión General y Propósito
Desarrollar una **aplicación de escritorio nativa/empaquetada para PC** construida con **React** en su capa de interfaz, diseñada para organizar, indexar y consultar documentos locales de forma autónoma y persistente en el tiempo.

* **Modo de ejecución:** Aplicación de escritorio autocontenida (doble clic para abrir). **No requiere levantar servidores manuales, terminales ni servicios externos por separado.**
* **Persistencia:** Diseñada para quedar instalada en la PC y operar de manera continua durante meses o años, acumulando documentos sin degradar la experiencia de uso.
* **Contexto de uso:** Optimizada para organización documental personal y académica (apuntes, investigaciones, entregas universitarias en la USM), con una arquitectura de metadatos adaptable a flujos institucionales formales (como el control de memorandos y correspondencia).

---

## 2. Principios Arquitectónicos Obligatorios

1. **Cero fricción operativa (Standalone):**
   * Al abrir la aplicación, el entorno de escritorio inicializa internamente el acceso al sistema de archivos, la base de datos local y el motor de búsqueda/IA. Al cerrar la ventana, los procesos de la app finalizan limpiamente.
2. **Separación estricta entre Programa y Datos:**
   * Los binarios de la aplicación (interfaz React + núcleo de escritorio) deben residir en la ruta de instalación del sistema.
   * Los documentos gestionados, la base de datos de metadatos, el índice de búsqueda vectorial/textual y los logs deben almacenarse en un **directorio de datos persistente** independiente, permitiendo actualizar o reinstalar la app sin pérdida de información.
3. **No destructividad por defecto:**
   * El sistema y el agente de IA **nunca** deben eliminar ni sobrescribir archivos originales automáticamente. Toda reorganización o renombrado masivo debe pasar por confirmación del usuario y quedar registrado en un historial reversible.
4. **Local-First y Privacidad:**
   * Los archivos permanecen en el almacenamiento local de la PC. El procesamiento e indexación ocurren localmente; si se integra un modelo de IA externo opcional, solo se envían fragmentos acotados bajo consentimiento explícito.

---

## 3. Estructura Funcional del Sistema

### 3.1. Módulo de Ingesta y Bandeja de Entrada ("Inbox")
* **Vinculación de carpetas:** Capacidad de seleccionar una o varias carpetas raíz del equipo para monitorear o importar documentos (PDF, DOCX, XLSX, TXT, MD, imágenes escaneadas).
* **Bandeja de entrada (Inbox):** Zona de aterrizaje para archivos recién descargados o sin clasificar.
* **Detección de duplicados:** Identificación de archivos idénticos (mediante firma/hash del contenido) antes de duplicar registros en el repositorio.

### 3.2. Módulo de Clasificación, Nomenclatura y Metadatos
* **Taxonomía jerárquica + Etiquetas (Tags):**
  * Organización por categorías principales (ej. *Materias / Semestre*, *Proyectos*, *Trámites*, *Personal*) combinada con etiquetas transversales.
* **Estandarización de nombres:**
  * Sugerencia automática de nombres limpios y ordenables (ej. `AAAA-MM-DD_Categoria_TituloDescriptivo.ext`).
* **Esquema de metadatos extensible:**
  * *Nivel Base (Personal/Académico):* ID único, nombre original, nombre normalizado, ruta física, fecha de creación/modificación, categoría, etiquetas, resumen breve.
  * *Nivel Extendido (Adaptable a gestión institucional/memorandos):* Código correlativo, remitente, destinatario, dependencia/cátedra, asunto y estatus del ciclo de vida (*Emitido, Recibido, En proceso, Respondido, Archivado*).

### 3.3. Módulo de Extracción e Indexación Documental
* **Extracción de texto:** Lectura automática del contenido textual de documentos digitales.
* **Soporte OCR (Reconocimiento Óptico de Caracteres):** Capacidad de extraer texto de PDFs escaneados o imágenes para hacerlos buscables.
* **Índice híbrido:**
  * *Índice estructurado/textual:* Para búsquedas exactas por nombre, fecha, etiqueta o palabra clave.
  * *Índice semántico (embeddings):* Para búsquedas por significado y contexto a través del agente de IA.

### 3.4. Agente de IA Asistente de Búsqueda y Organización
* **Búsqueda en lenguaje natural:** El usuario formula preguntas abiertas (ej. *"¿Qué documentos tengo sobre arquitectura de sistemas de información?"* o *"Busca la guía donde se explica el modelo relacional"*).
* **Respuestas fundamentadas con citas obligatorias:**
  * Cada respuesta del agente debe incluir:
    1. Síntesis clara de lo encontrado.
    2. Lista de documentos fuente con su **nombre**, **ruta local** y **fragmento/página relevante**.
    3. Acción directa para abrir el archivo o abrir su carpeta contenedora desde la interfaz en React.
* **Asistente de clasificación:** Al analizar un archivo nuevo en el Inbox, el agente propone categoría, etiquetas y nombre estandarizado basándose en el contenido del documento.
* **Límites de seguridad del agente:** Solo lectura sobre el repositorio; cualquier movimiento o renombrado requiere aprobación explícita del usuario en la interfaz.

### 3.5. Módulo de Búsqueda Avanzada, Vista Previa y Auditoría
* **Filtros combinados:** Filtrar simultáneamente por rango de fechas, tipo de archivo, categoría, etiquetas y texto libre.
* **Visor integrado:** Vista previa rápida de PDFs, textos y metadatos sin necesidad de abrir programas externos.
* **Registro de actividad (Log):** Historial de movimientos, renombrados e indexaciones realizadas, con opción de deshacer cambios recientes.
* **Exportación y Respaldo:** Función de respaldo en un clic de la base de datos de metadatos/índices y exportación de listados documentales (CSV/Excel/PDF).

---

## 4. Diseño de la Interfaz de Usuario (React)

La interfaz debe ser limpia, rápida y orientada a la productividad diaria, organizada en **4 vistas principales**:

1. **Panel Principal / Buscador IA (Home):**
   * Barra central híbrida (búsqueda rápida + consulta conversacional al agente de IA).
   * Resultados divididos en respuesta sintetizada del agente y tarjetas de documentos fuente con vista previa rápida.
2. **Explorador Organizado:**
   * Árbol de categorías y filtros laterales (etiquetas, fechas, formatos) + tabla o cuadrícula de documentos con sus metadatos.
3. **Bandeja de Clasificación (Inbox):**
   * Lista de archivos pendientes por ordenar con panel lateral de sugerencias de la IA (carpeta destino, nombre propuesto, etiquetas) y botones de *Aceptar*, *Editar* o *Ignorar*.
4. **Configuración, Mantenimiento y Respaldos:**
   * Gestión de carpetas vigiladas, estado de indexación, ruta del directorio de datos persistente, historial de movimientos y exportación de copias de seguridad.

---

## 5. Estrategia de Implementación por Fases (Roadmap para Desarrollo)

### Fase 1: Esqueleto de App de Escritorio + Persistencia Base
* Configurar el contenedor de escritorio con React como interfaz única.
* Definir la carpeta de datos persistente en la PC y la base de datos local embebida.
* Implementar selección de carpetas locales y listado básico de archivos sin servicios externos.

### Fase 2: Motor de Clasificación, Metadatos y Reglas
* Implementar el esquema de metadatos, categorías, etiquetas y detección de duplicados por hash.
* Construir la Bandeja de Entrada (Inbox), el renombrado asistido y el log de movimientos reversibles.

### Fase 3: Extracción de Texto e Indexación Híbrida
* Incorporar lectores de texto (PDF, Office, texto plano) y pipeline OCR para documentos escaneados.
* Construir el índice local (búsqueda textual + indexación semántica).

### Fase 4: Integración del Agente de IA y Pulido Visual
* Conectar el flujo de consulta del agente de IA sobre el índice local con citas verificables y apertura directa de archivos.
* Incorporar sugerencias automáticas de clasificación en el Inbox y herramientas de respaldo/exportación.

---

## 6. Criterios de Aceptación del Producto Final
* La aplicación inicia y funciona completamente al abrir su ejecutable en la PC, sin consola ni pasos manuales previos.
* Tras cerrar y volver a abrir la app (o reiniciar la PC), todos los documentos indexados, etiquetas e historial siguen disponibles inmediatamente.
* Una consulta en lenguaje natural al agente devuelve la respuesta correcta junto con el enlace directo al documento local en menos de pocos segundos.
* Ningún archivo es modificado o eliminado sin confirmación previa del usuario.