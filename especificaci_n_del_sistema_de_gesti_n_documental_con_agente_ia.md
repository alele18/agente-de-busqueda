# Documentación Técnica y Especificación del Sistema: Gestor Documental con Agente IA

> **Versión:** 1.0.0 (Build standalone Windows x64 — Universal sin dependencias externas)  
> **Arquitectura:** Aplicación de escritorio Local-First (React + Vite + Node.js ESM + C# .NET Framework WinForms)  
> **Motor de IA:** Híbrido con **IA Local siempre activa (100% offline, 0 tokens)** + respaldo opcional con **Gemini API**

---

## 1. Visión General y Propósito

El **Sistema de Gestión Documental con Agente IA** es una aplicación de escritorio autocontenida para Windows diseñada para organizar, indexar, previsualizar, resumir y consultar documentos locales en lenguaje natural de forma rápida, segura y persistente en el tiempo.

### Objetivos clave
- **Cero fricción operativa (doble clic y listo):** se distribuye como un único ejecutable (`Gestor_Documental_IA.exe`) o instalador (`Gestor_Documental_IA_Setup.exe`) que funciona en cualquier laptop con Windows 10/11 **sin instalar Node.js, sin permisos de administrador, sin VC++ Redistributable adicional y sin ventanas de consola ni VBScript**.
- **Persistencia real y separación de datos:** los binarios de ejecución residen en el runtime del programa, mientras que las carpetas del usuario, la base de datos de metadatos, índices, vectores semánticos, auditoría y respaldos viven en directorios persistentes independientes.
- **Privacidad Local-First:** todos los documentos permanecen en la PC. La búsqueda léxica, la búsqueda semántica neuronal (`Xenova/multilingual-e5-small`) y los resúmenes de documentos (`⋯`) funcionan **100% offline sin consumir tokens**. Solo si el usuario configura una `GEMINI_API_KEY` y habilita el respaldo en la nube, la app consulta Gemini API cuando la búsqueda local no arroja coincidencias suficientes.
- **No destructividad y reversibilidad:** el agente nunca borra ni sobrescribe archivos originales sin confirmación. Todo movimiento o renombrado queda registrado en una bitácora transaccional (`audit_log.json`) con opción de **Deshacer (Undo)**.

---

## 2. Stack Tecnológico y Lenguajes Utilizados

### 2.1. Lenguajes de programación y scripting
| Lenguaje | Extensión | Rol en el sistema | Archivos principales |
| :--- | :--- | :--- | :--- |
| **JavaScript (ESM / Node.js)** | `.js` | Backend HTTP local, motor de búsqueda BM25, extractor multi-formato, IA local, cliente Gemini, almacenamiento, respaldos ZIP y pruebas | `server/*.js`, `test/*.js`, `vite.config.js`, `scripts/patch-onnx-fallback.js` |
| **JSX (React 18)** | `.jsx` | Interfaz gráfica de usuario (4 vistas principales, modales de vista previa y resumen, tema claro/oscuro) | `src/App.jsx`, `src/main.jsx`, `src/components/*.jsx` |
| **C# (.NET Framework)** | `.cs` | Ejecutables nativos de Windows sin consola: lanzador (`AppLauncher`), bootstrapper portable de archivo único (`PortableBootstrap`) e instalador gráfico WinForms (`SetupBootstrap`) | `installer/AppLauncher.cs`, `installer/PortableBootstrap.cs`, `installer/SetupBootstrap.cs` |
| **PowerShell** | `.ps1` | Empaquetado automatizado de los 3 entregables de Windows y script de desinstalación | `scripts/build-installer.ps1`, `installer/uninstall.ps1` |
| **Windows Batch** | `.bat` | Lanzador rápido en entorno de desarrollo local | `Iniciar_Gestor_Documental.bat` |

### 2.2. Lenguajes de marcado, estilos, datos y motores embebidos
| Tecnología | Extensión / Formato | Rol en el sistema |
| :--- | :--- | :--- |
| **HTML5** | `.html` | Punto de entrada de la SPA (`index.html`) |
| **CSS3** | `.css` | Sistema de diseño limpio (tema claro + modo oscuro gris neutro estilo Gemini/Antigravity, tooltips interactivos y tarjetas compactas) en `src/index.css` |
| **JSON** | `.json` | Configuración de paquetes (`package.json`) y base de datos local embebida (`.data/*.json`) |
| **Markdown** | `.md` | Especificación, guía de usuario y diagramas de procesos (`*.md`) |
| **WebAssembly (WASM) / C++** | `.wasm` / `.node` | Motor de inferencia ONNX Runtime (`onnxruntime-node` con respaldo automático a `onnxruntime-web` WASM en equipos sin `vcruntime140_1.dll`) |

### 2.3. Dependencias principales (`package.json`)
- **Frontend:** `react` (`^18.2.0`), `react-dom` (`^18.2.0`), `lucide-react` (`^0.344.0`), `vite` (`^5.1.4`).
- **IA Local:** `@xenova/transformers` (`^2.17.2`) + `onnxruntime-web` (fallback WASM empaquetado y parcheado automáticamente mediante `scripts/patch-onnx-fallback.js` en `postinstall`).
- **Backend y utilidades:** 100% módulos nativos de Node.js (`http`, `fs`, `path`, `os`, `crypto`, `zlib`, `child_process`, `url`), sin servidores externos ni bases de datos que instalar.

---

## 3. Arquitectura del Sistema

```mermaid
flowchart LR
    subgraph Desktop["Contenedor Nativo Windows (C# .NET)"]
        Launcher["Gestor_Documental_IA.exe<br/>(PortableBootstrap / AppLauncher)"]
    end

    subgraph Frontend["Interfaz React + Vite (Navegador App Mode)"]
        UI_Home["Búsqueda IA<br/>(HomeView)"]
        UI_Exp["Explorador<br/>(ExplorerView)"]
        UI_Inbox["Inbox<br/>(InboxView)"]
        UI_Set["Configuración<br/>(SettingsView)"]
    end

    subgraph Backend["Servidor Local Node.js (127.0.0.1:47891)"]
        HTTP["DesktopAppCore<br/>(desktop-main.js)"]
        Ext["DocumentExtractor<br/>(extractor.js)"]
        BM25["HybridSearchEngine<br/>(search-engine.js)"]
        Sem["LocalSemanticEngine<br/>(semantic-local.js)"]
        Agent["AiAgentAssistant<br/>(ai-agent.js)"]
        Gemini["GeminiSearchClient<br/>(gemini-client.js)"]
        SafeFS["SafeFileSystem<br/>(safe-fs.js)"]
        Store["StorageManager + ZIP v2<br/>(storage.js / zip-utils.js)"]
    end

    subgraph Storage["Persistencia Independiente en Disco"]
        Docs["Carpetas de Usuario<br/>(Workspace + PC)"]
        Data[".data / %APPDATA%<br/>(JSON + Vectores + Backups)"]
    end

    Launcher -->|Inicia Node + abre UI| HTTP
    Launcher --> Frontend
    Frontend <-->|REST JSON + Heartbeat| HTTP
    HTTP --> Ext
    HTTP --> BM25
    HTTP --> Sem
    HTTP --> Agent
    Agent --> BM25
    Agent --> Sem
    Agent -.->|Fallback opcional| Gemini
    HTTP --> SafeFS
    HTTP --> Store
    SafeFS <--> Docs
    Store <--> Data
```

### 3.1. Principios de robustez y ciclo de vida del servidor
- **Binding exclusivo en `127.0.0.1`:** el servidor nunca se expone a la red externa; si el puerto base (`47891`) está ocupado, escala automáticamente al siguiente disponible.
- **Heartbeat y protección contra cierre prematuro:** el frontend envía latidos cada 15 segundos y de forma inmediata al enfocar la ventana (`focus` / `visibilitychange`). Cualquier petición HTTP actualiza la actividad del servidor, el cierre por inactividad está configurado en **15 minutos** y queda bloqueado mientras haya indexación o vectorización en curso.
- **Tolerancia a fallos:** todas las peticiones HTTP se envuelven en manejo de errores centralizado (`.catch(...)`) más escuchadores globales `unhandledRejection` y `uncaughtException`, evitando caídas abruptas del proceso Node.
- **Sincronización automática en tiempo real:** `startAutoSyncMonitor()` combina observadores `fs.watch` sobre las carpetas del workspace con un escaneo ligero periódico cada 90 segundos y actualización automática al recuperar el foco de la ventana, eliminando la necesidad de botones manuales de "Actualizar".

---

## 4. Estructura de Carpetas y Módulos del Proyecto

### 4.1. Backend (`server/`)
| Archivo | Responsabilidad |
| :--- | :--- |
| `server/desktop-main.js` | Núcleo `DesktopAppCore`: servidor HTTP REST (35 endpoints), escaneo recursivo del workspace y carpetas del PC, caché en memoria con mapas O(1) (`_centralizedById`, `_centralizedByPath`), sincronización automática y servidor de archivos estáticos de `dist/`. |
| `server/extractor.js` | Extractor nativo multi-formato sin dependencias externas: texto plano (UTF-8/UTF-16/CP1252), `.pdf` (flujos `FlateDecode`, operadores `BT..ET`/`Tj`/`TJ`/`Tm`), `.docx` (ZIP + `word/document.xml`, encabezados, pies, comentarios), `.doc` (OLE2 Piece Table, RTF/HTML-como-DOC y respaldo binario), `.xlsx`/`.pptx`/`.odt`/`.ods`/`.odp`/`.epub`/`.vsdx`, `.rtf`, HTML/XML/SVG, metadatos institucionales extendidos y cálculo de hash SHA-256. |
| `server/search-engine.js` | Motor de búsqueda léxica y vectorial `HybridSearchEngine`: índice invertido precalculado, caché de documentos normalizados, filtrado rápido por prefijo de vocabulario, BM25 ponderado (nombre de archivo, carpeta, ruta y contenido) y extracción diferida de fragmentos (*snippets*) solo para el `topK` final (~3 ms en >3.000 documentos). |
| `server/semantic-local.js` | Motor neuronal offline `LocalSemanticEngine` con `Xenova/multilingual-e5-small` (384 dimensiones). Nunca bloquea las búsquedas esperando vectorizar archivos nuevos: consulta los vectores existentes y encola la indexación incremental en segundo plano con pausas cooperativas (`setImmediate`) para no saturar la CPU ni el bucle de eventos. Incluye detección automática de modelos locales y respaldo WASM. |
| `server/ai-agent.js` | Orquestador `AiAgentAssistant`: interpreta consultas en lenguaje natural, detecta intención de búsqueda de carpetas o formatos específicos (`.pdf`, `.docx`, `.xlsx`, etc.), aplica *fast-path* cuando BM25 ya logra coincidencia alta, combina señal neuronal local, escala a Gemini API solo si está habilitado y hace falta, genera síntesis con citas obligatorias, sugiere clasificación en Inbox y construye resúmenes locales estructurados (0 tokens). |
| `server/gemini-client.js` | Cliente HTTP directo para Google Gemini API (sin SDK externo): prueba de conexión, consulta de respaldo con fragmentos acotados y contabilización exacta de tokens consumidos. |
| `server/safe-fs.js` | Operaciones seguras del sistema de archivos (`SafeFileSystem`): mover/renombrar sin sobrescribir, reversión atómica (`undoOperation`) apoyada en `audit_log.json` y apertura nativa en Windows mediante `spawn('explorer.exe', ...)` (evitando errores de escape con espacios, tildes o símbolos especiales). |
| `server/storage.js` | Gestor `StorageManager`: resolución de ruta persistente (`APP_DATA_DIR` → `%APPDATA%\GestorDocumentalIA\data` → `~/.gestor_documental_data` → `.data`), lectura/escritura JSON (formateado y compacto), exportación CSV y sistema completo de **Respaldo y Restauración `.zip` v2.0.0**. |
| `server/zip-utils.js` | Lectura y escritura nativa de archivos ZIP estándar UTF-8 (`writeZipArchive`, `readZipArchive`) usando `zlib` y CRC-32 sin librerías de terceros. |

### 4.2. Frontend (`src/`)
| Archivo | Responsabilidad |
| :--- | :--- |
| `src/App.jsx` | Estado global de la aplicación, navegación entre las 4 vistas, gestión del tema Claro/Oscuro, *heartbeat* continuo + sincronización al enfocar la ventana y llamadas a la API REST. |
| `src/components/Navbar.jsx` | Barra de navegación superior minimalista con pestañas (*Búsqueda IA*, *Explorador*, *Inbox*, *Configuración*) e indicador de estado. |
| `src/components/HomeView.jsx` | Vista de **Búsqueda IA**: barra central en lenguaje natural, filtro de ámbito (Todo el sistema / Carpeta / Inbox), indicador discreto del motor activo (**punto verde** para IA Local, **punto morado** para Gemini), tarjetas de carpetas con botón `Ver ruta / Ocultar ruta`, tarjetas de documentos con vista previa rápida, fila única de botones (`Ver doc`, `Carpeta`, `Mover`, `⋯`), modal ampliado de vista previa y modal de **Resumen Local (`⋯`)**. |
| `src/components/ExplorerView.jsx` | Vista de **Explorador**: gestión de carpetas reales en disco (crear, renombrar, eliminar con rescate seguro al Inbox), subida de archivos o carpetas completas, búsqueda interna, vista previa y movimiento entre carpetas. |
| `src/components/InboxView.jsx` | Vista de **Bandeja de Entrada (Inbox)**: lista de archivos sin clasificar con sugerencia automática de carpeta destino y nombre normalizado (`AAAA-MM-DD_Carpeta_Titulo.ext`), con acciones de *Aceptar*, *Cambiar carpeta* o *Ignorar*. |
| `src/components/SettingsView.jsx` | Vista de **Configuración**: diseño limpio con descripciones contextuales mediante *tooltips* (`InfoHint`) al pasar el cursor, selector de tema Claro/Oscuro, gestión directa de carpetas desde el PC (*Seleccionar carpeta* / *Seleccionar archivos* para crear nueva carpeta o agregar a una existente + lista colapsable *Tus carpetas en el agente*), estado de **IA Local (siempre activa)**, configuración opcional de Gemini API y registro de tokens, **Respaldo y Restauración completa (`.zip`)** e historial reversible de movimientos (*Audit Log*). |
| `src/utils/fileUpload.js` | Utilidades de codificación Base64 para subida de archivos/carpetas y etiquetas visuales por formato. |
| `src/index.css` | Hoja de estilos global: modo claro estilo Apple en azul institucional y **modo oscuro gris neutro** (`#131314`, `#1e1f20`, `#262729`, `#2d2e30`, `#e3e3e3`) inspirado en Gemini/Antigravity. |

### 4.3. Empaquetado e Instaladores Windows (`installer/` y `scripts/`)
| Archivo | Responsabilidad |
| :--- | :--- |
| `installer/AppLauncher.cs` | Lanzador nativo en C# (WinExe sin consola): inicia `node.exe` oculto, espera `/api/heartbeat` y abre Edge/Chrome en modo aplicación (`--app=http://127.0.0.1:47891`). |
| `installer/PortableBootstrap.cs` | Ejecutable standalone de archivo único (`release/Gestor_Documental_IA.exe`): incrusta `app_payload.zip`, verifica firma de build, extrae a la primera ruta escribible disponible (`%LOCALAPPDATA%` → `%TEMP%` → carpeta del `.exe`), soporta `--extract-only --runtime-dir` y arranca la app en un doble clic. |
| `installer/SetupBootstrap.cs` | Instalador gráfico WinForms en C# puro (`release/Gestor_Documental_IA_Setup.exe`): instala en `%LOCALAPPDATA%\Programs\GestorDocumentalIA` sin privilegios de administrador, crea accesos directos en Escritorio y Menú Inicio, registra desinstalador en Windows y abre la app al finalizar. |
| `installer/uninstall.ps1` | Desinstalador limpio que elimina los binarios y accesos directos conservando los documentos personales del usuario. |
| `scripts/patch-onnx-fallback.js` | Parche automático sobre `@xenova/transformers/src/backends/onnx.js` para intentar `onnxruntime-node` y cambiar transparentemente a `onnxruntime-web` (WASM, `numThreads = 1`) en laptops sin `vcruntime140_1.dll`. |
| `scripts/build-installer.ps1` | Pipeline de compilación en 5 pasos que genera `Gestor_Documental_IA.exe`, `Gestor_Documental_IA_Setup.exe` y `Gestor_Documental_IA_Portable.zip` en `release/`. Incluso funciona si Node.js no está en el `PATH` global (reutiliza `node.exe` embebido). |

---

## 5. Motor de Búsqueda Híbrida e IA

### 5.1. Flujo de decisión de búsqueda
1. **Detección de intención:** identifica si el usuario busca una carpeta específica (mostrando tarjetas de carpetas con conteo y botón `Ver ruta`) o filtra por formato (`.pdf`, `.docx`, `.xlsx`, etc.).
2. **Capa 1 — Motor Léxico Optimizado (BM25 + Índice Invertido):**
   - Usa tokens normalizados (sin acentos, minúsculas) e índice invertido con coincidencia exacta y por prefijo.
   - Pondera coincidencias en nombre de archivo, carpeta, ruta y cuerpo del documento.
   - Extrae fragmentos (*snippets*) solo sobre los resultados finalistas, logrando tiempos de ~3 ms en más de 3.200 documentos.
3. **Capa 2 — IA Local Semántica (Siempre Activa, Offline, 0 tokens):**
   - Modelo neuronal `Xenova/multilingual-e5-small` ejecutado localmente vía ONNX/WASM.
   - Si BM25 ya encontró coincidencias de muy alta confianza (`score >= 0.68` con alta cobertura de términos o coincidencia directa de metadatos), aplica *fast-path* para responder al instante.
   - Cuando la consulta es conceptual o requiere comprensión semántica, combina la similitud coseno de los embeddings locales con el puntaje léxico.
   - La IA Local permanece **siempre activa** (no puede desactivarse desde la interfaz ni desde la API).
4. **Capa 3 — Respaldo Opcional con Gemini API:**
   - Solo se invoca si el usuario configuró una clave válida y activó el interruptor de respaldo, y únicamente cuando el motor local no obtiene resultados suficientes.
   - Registra el consumo exacto de tokens por consulta, diario y acumulado (`token_stats.json`).
   - En la interfaz, el resultado indica el motor usado mediante un discreto **punto verde** (IA Local) o **punto morado** (Gemini).

### 5.2. Resúmenes bajo demanda (`⋯`) y Vista Previa
- Al pulsar `⋯` en cualquier resultado, `POST /api/document/summary` genera un resumen estructurado **100% local (0 tokens)** y lo almacena en caché (`summary_cache.json`).
- Si el archivo superaba el límite de indexación rápida de contenido en PC (15 MB) y no tenía texto en caché, el endpoint extrae el texto directamente bajo demanda (hasta 45 MB; en `.docx` solo descomprime los XML de texto sin cargar las imágenes embebidas).
- La vista previa de tarjeta (`GET /api/file/preview`) evita descomprimir imágenes en archivos > 10 MB para mantener la interfaz fluida.

---

## 6. Almacenamiento Persistente y Sistema de Respaldo Completo (`.zip` v2)

### 6.1. Archivos de estado en el directorio de datos (`.data/`)
- `documents.json`: metadatos e índice textual de los documentos organizados en carpetas de la app.
- `inbox.json`: archivos pendientes de clasificación en la bandeja de entrada.
- `system_docs.json` y `system_index_cache.json`: caché compacto de documentos detectados en carpetas del PC (escritos en JSON compacto para arranque instantáneo).
- `audit_log.json`: registro transaccional de todos los movimientos y renombrados (permite `Deshacer / Undo`).
- `settings.json`: preferencias del usuario (tema claro/oscuro, carpetas monitoreadas, configuración de IA, último respaldo).
- `summary_cache.json`: caché de resúmenes locales generados.
- `semantic_vectors.json` / `gemini_vectors.json`: vectores semánticos persistidos.
- `token_stats.json`: telemetría de consumo de tokens de Gemini API.
- `backups/`: copias de seguridad `.zip` generadas.

### 6.2. Estructura del respaldo completo y migración (`backup_gestor_<fecha>.zip`)
El sistema implementa respaldo y restauración integral (`version: "2.0.0"`, `backupType: "full-system"`) pensado para respaldar o **migrar todo el sistema a otra laptop** de forma fiel:

```text
backup_gestor_AAAA-MM-DDTHH-MM-SS.zip
├── datos/
│   ├── manifest.json            # Metadatos v2, lista de carpetas (incluso vacías) y checksums SHA-256
│   ├── documents.json           # Índice de documentos clasificados
│   ├── inbox.json               # Estado de la Bandeja de Entrada
│   ├── audit_log.json           # Historial completo de movimientos
│   ├── settings.json            # Configuración de la app y preferencias visuales
│   ├── documentos.csv           # Inventario tabular exportable
│   ├── historial_movimientos.csv
│   ├── summary_cache.json       # (Si existe) Caché de resúmenes locales
│   ├── token_stats.json         # (Si existe) Estadísticas de tokens
│   ├── semantic_vectors.json    # (Si existe) Embeddings locales
│   └── gemini_vectors.json      # (Si existe) Embeddings Gemini
└── archivos/
    ├── Carpetas/<Carpeta>/<Subcarpeta>/<archivo>
    └── Inbox/<archivo>
```

Al restaurar mediante `POST /api/backup/restore` (o el botón **Restaurar (.zip)** en Configuración):
1. Verifica los checksums **SHA-256** de los archivos incluidos en el manifiesto.
2. Recrea todas las carpetas y subcarpetas del workspace (incluyendo carpetas vacías).
3. Restaura archivos físicos y remapea automáticamente las rutas absolutas al nuevo equipo/directorio destino.
4. Restaura el estado JSON, historial, cachés y reindexa todo el sistema automáticamente.

---

## 7. Referencia Completa de la API Local REST

Todas las rutas se sirven localmente en `http://127.0.0.1:<puerto>`:

### Ciclo de vida y estado
| Método | Ruta | Descripción |
| :--- | :--- | :--- |
| `GET` | `/api/heartbeat` | Mantiene activo el servidor y devuelve firma de compilación (`buildSignature`). |
| `POST` | `/api/shutdown` | Cierre controlado del servidor local. |
| `GET` | `/api/status` | Estado general: conteo de documentos, carpetas, rutas activas, tema, estado de indexación, configuración de IA y estadísticas de tokens. |
| `POST` | `/api/index/reindex` | Dispara reindexación manual o sincronización completa. |

### Gestión de carpetas y documentos
| Método | Ruta | Descripción |
| :--- | :--- | :--- |
| `GET` | `/api/folders` | Lista las carpetas reales del workspace con su ruta y cantidad de archivos. |
| `POST` | `/api/folders/create` | Crea una nueva carpeta física en el workspace. |
| `POST` | `/api/folders/rename` | Renombra una carpeta existente y actualiza el índice. |
| `POST` | `/api/folders/delete` | Elimina una carpeta (con opción segura de rescatar archivos al Inbox). |
| `POST` | `/api/folders/upload` | Sube una carpeta completa con múltiples archivos desde el PC. |
| `GET` | `/api/documents` | Lista documentos clasificados (con filtro opcional `?folder=`). |
| `GET` | `/api/system-documents` | Lista documentos indexados en ubicaciones del PC. |
| `POST` | `/api/documents/upload` | Sube uno o más archivos a una carpeta existente, nueva o al Inbox. |
| `POST` | `/api/documents/move` | Mueve o renombra un documento de forma segura y registra la operación en `audit_log.json`. |

### Bandeja de Entrada (Inbox)
| Método | Ruta | Descripción |
| :--- | :--- | :--- |
| `GET` | `/api/inbox` | Devuelve archivos sin clasificar enriquecidos con sugerencia de carpeta y nombre. |
| `POST` | `/api/inbox/accept` | Acepta o edita la clasificación y mueve el archivo a su carpeta destino. |
| `POST` | `/api/inbox/ignore` | Descarta el elemento de la bandeja sin borrar el archivo físico. |

### Búsqueda, Agente IA, Resúmenes y Archivos
| Método | Ruta | Descripción |
| :--- | :--- | :--- |
| `GET` | `/api/search` | Búsqueda directa sobre el índice centralizado (`?q=&folder=&includeInbox=&limit=`). |
| `POST` | `/api/agent/query` | Consulta completa al Agente IA Híbrido con síntesis, citas y métricas de motor/tokens. |
| `POST` | `/api/document/summary` | Genera o devuelve desde caché el resumen local offline (0 tokens) de un documento. |
| `GET` | `/api/file/preview` | Devuelve líneas de extracto, metadatos y posible imagen embebida para vista previa rápida. |
| `GET` | `/api/file/raw` | Sirve el archivo original (PDF, imagen o texto) para el visor embebido. |
| `POST` | `/api/file/open` | Abre el archivo con su aplicación predeterminada en Windows (`explorer.exe`). |
| `POST` | `/api/file/reveal` | Muestra y selecciona el archivo en el Explorador de Windows (`explorer.exe /select,`). |

### Configuración, IA, Auditoría y Respaldos
| Método | Ruta | Descripción |
| :--- | :--- | :--- |
| `POST` | `/api/settings/ui` | Persiste la preferencia de tema (`light` / `dark`). |
| `GET` / `POST` | `/api/settings/folders` | Consulta o actualiza el escaneo automático del PC y carpetas monitoreadas. |
| `GET` / `POST` | `/api/settings/ai` | Consulta o guarda configuración de Gemini API (mantiene `localSemanticEnabled: true` siempre). |
| `POST` | `/api/ai/test-gemini` | Prueba conectividad y validez de la `GEMINI_API_KEY`. |
| `POST` | `/api/ai/local-model/prepare` | Descarga o verifica en disco el modelo neuronal local `multilingual-e5-small`. |
| `GET` | `/api/audit-log` | Devuelve el historial de movimientos y operaciones reversibles. |
| `POST` | `/api/audit-log/undo` | Revierte atómicamente una operación previa por `operationId`. |
| `POST` | `/api/backup` | Genera un respaldo `.zip` v2 completo de todo el sistema. |
| `GET` | `/api/backup/download` | Descarga el archivo `.zip` del respaldo generado. |
| `POST` | `/api/backup/restore` | Restaura y migra un respaldo `.zip` verificando integridad SHA-256. |
| `GET` | `/api/export/csv` | Exporta el inventario documental en formato CSV. |

---

## 8. Entregables, Compilación y Pruebas

### 8.1. Entregables listos para cualquier laptop Windows (`release/`)
1. **`release/Gestor_Documental_IA.exe`** (~58.8 MB): ejecutable portable de un solo archivo. Doble clic para abrir directamente sin instalar nada.
2. **`release/Gestor_Documental_IA_Setup.exe`** (~58.8 MB): instalador nativo de Windows sin permisos de administrador (crea accesos directos en Escritorio y Menú Inicio + desinstalador).
3. **`release/Gestor_Documental_IA_Portable.zip`** (~59.0 MB): paquete portable listo para USB o copia directa.

### 8.2. Comandos de desarrollo y compilación
```bash
# Instalar dependencias y aplicar parche WASM universal
npm install

# Ejecutar todas las pruebas automatizadas (8 suites)
npm test

# Compilar interfaz React en dist/
npm run build

# Ejecutar aplicación desde código fuente
npm start

# Compilar los 3 entregables de Windows en release/
npm run build:installer
```

### 8.3. Suites de Pruebas Automatizadas (`test/run-all.js` — 8/8 suites)
| Suite | Cobertura verificada |
| :--- | :--- |
| `test/ai_agent.test.js` | Interpretación de consultas naturales, detección de carpetas/formatos, citas obligatorias y sugerencias de Inbox. |
| `test/e2e_integration.test.js` | Ciclo completo HTTP: carpetas, Inbox, búsqueda, tema claro/oscuro, respaldos y endpoints de estado. |
| `test/extractor_and_duplicates.test.js` | Extracción de texto (`.pdf`, `.docx`, `.doc`, `.xlsx`, texto plano) y detección de duplicados por hash SHA-256. |
| `test/folder_management.test.js` | Creación, renombrado, eliminación segura y subida de carpetas/archivos desde PC. |
| `test/hybrid_ai_fallback.test.js` | Prioridad de IA Local (siempre activa), escalado opcional a Gemini API, registro de tokens y resúmenes offline. |
| `test/safe_fs_audit.test.js` | Movimientos no destructivos, prevención de sobrescritura y reversión atómica (`Undo`). |
| `test/search_hybrid.test.js` | Índice invertido BM25, tolerancia a acentos/prefijos y fusión semántica. |
| `test/storage.test.js` | Persistencia JSON, exportación CSV y ciclo completo de respaldo `.zip` v2 + verificación SHA-256 + restauración/migración. |

---

## 9. Criterios de Aceptación Cumplidos

- [x] La aplicación inicia y funciona en cualquier laptop Windows con doble clic en `Gestor_Documental_IA.exe`, sin consola, sin Node.js previo y sin VC++ Redistributable adicional.
- [x] Los datos, índices, vectores, configuraciones e historial persisten tras cerrar la app o reiniciar el equipo y pueden migrarse completos a otro equipo mediante `.zip`.
- [x] Las consultas en lenguaje natural responden en milisegundos con síntesis clara, indicador discreto de motor (IA Local verde / Gemini morado), resumen bajo demanda (`⋯`) y apertura nativa directa de archivos y carpetas.
- [x] La sincronización de cambios es automática y la IA Local permanece siempre activa.
- [x] Ningún archivo personal es eliminado ni sobrescrito sin confirmación explícita del usuario; todo movimiento es reversible desde el historial de auditoría.
