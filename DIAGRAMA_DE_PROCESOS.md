# Diagrama de Procesos del Agente de Búsqueda y Organización Documental

> **Convención Estricta de Figuras Estándar:**
> * ⬭ **Elipse `([ ... ])`:** Inicio del sistema y fin de proceso.
> * ▭ **Rectángulo `[ ... ]`:** Procesos internos del backend.
> * ▱ **Paralelogramo `[/ ... /]`:** Datos e interacciones ingresadas por el usuario (selección de menú, filtros, subidas, consultas y respaldos).
> * ◇ **Diamante `{ ... }`:** Puntos de decisión y bifurcación lógica.
>
> **Paleta Visual:** Minimalista en **Azul y Blanco** (`#2563eb`, `#1e40af`, `#eff6ff`, `#ffffff`).

---

## 1. Diagrama de Procesos Completo del Sistema

```mermaid
flowchart TD
    %% Definición de estilos Azul y Blanco
    classDef startEnd fill:#2563eb,stroke:#1d4ed8,stroke-width:2px,color:#ffffff,font-weight:bold;
    classDef backendProcess fill:#ffffff,stroke:#2563eb,stroke-width:2px,color:#0f172a;
    classDef userInput fill:#eff6ff,stroke:#3b82f6,stroke-width:2px,color:#1e40af,font-weight:600;
    classDef decisionNode fill:#dbeafe,stroke:#1d4ed8,stroke-width:2px,color:#1e3a8a,font-weight:bold;

    %% Inicio del Sistema
    Start([Inicio del Sistema]):::startEnd --> B0[Lanzador Nativo C#: Arrancar servidor local Node.js y abrir interfaz]:::backendProcess
    B0 --> B1[Backend: Inicializar almacenamiento persistente, caché O1 e índice invertido BM25]:::backendProcess
    B1 --> B2[Backend: Activar sincronización automática en segundo plano y motor IA Local offline]:::backendProcess
    B2 --> UMenu[/Usuario: Selecciona módulo del Menú Principal/]:::userInput

    %% Filtro del Menú Principal
    UMenu --> MenuCheck{¿Qué módulo selecciona el usuario?}:::decisionNode

    %% =========================================================================
    %% RAMA 1: BÚSQUEDA IA HÍBRIDA
    %% =========================================================================
    MenuCheck -->|1. Búsqueda IA| UQuery[/Usuario: Ingresa consulta en lenguaje natural y ámbito/]:::userInput
    UQuery --> BSearch[Backend: Ejecutar búsqueda BM25 + IA Local Semántica siempre activa]:::backendProcess
    BSearch --> DecFallback{¿IA Local encontró coincidencias suficientes?}:::decisionNode
    DecFallback -->|Sí| BSynthLocal[Backend: Sintetizar respuesta con citas y punto verde IA Local]:::backendProcess
    DecFallback -->|No y Gemini activo| BGemini[Backend: Consultar Gemini API con fragmentos acotados y registrar tokens]:::backendProcess
    BGemini --> BSynthGem[Backend: Sintetizar respuesta con citas y punto morado Gemini]:::backendProcess
    DecFallback -->|No y sin Gemini| BSynthLocal

    BSynthLocal --> DecAction{¿Qué acción elige sobre el resultado?}:::decisionNode
    BSynthGem --> DecAction

    DecAction -->|Ver doc / Carpeta| UOpen[/Usuario: Pulsa Ver doc o Carpeta/]:::userInput
    UOpen --> BExecShell[Backend: Ejecutar explorer.exe nativo en Windows]:::backendProcess
    BExecShell --> EndWait([Fin del Proceso / En espera de nueva acción]):::startEnd

    DecAction -->|Resumen ⋯| USum[/Usuario: Pulsa botón ⋯ de resumen/]:::userInput
    USum --> BSummary[Backend: Extraer texto hasta 45 MB y generar resumen local 0 tokens]:::backendProcess
    BSummary --> EndWait

    DecAction -->|Mover / Ver ruta| UMoveCard[/Usuario: Mueve documento o despliega ruta/]:::userInput
    UMoveCard --> BMoveFile[Backend: Mover archivo de forma segura y registrar en Audit Log]:::backendProcess
    BMoveFile --> EndWait

    DecAction -->|Solo lectura| EndWait

    %% =========================================================================
    %% RAMA 2: EXPLORADOR
    %% =========================================================================
    MenuCheck -->|2. Explorador| BScanFolders[Backend: Consultar carpetas reales existentes en el workspace]:::backendProcess
    BScanFolders --> CheckFolders{¿Existen carpetas en el agente?}:::decisionNode

    CheckFolders -->|No| UCreateFold[/Usuario: Crea carpeta o selecciona carpeta/archivos desde PC/]:::userInput
    UCreateFold --> BMakeDir[Backend: Crear carpeta real en disco, guardar archivos y reindexar]:::backendProcess
    BMakeDir --> BListDocs[Backend: Listar y filtrar documentos de la carpeta]:::backendProcess

    CheckFolders -->|Sí| UFilterFolder[/Usuario: Selecciona carpeta, búsqueda interna o gestiona carpetas/]:::userInput
    UFilterFolder --> BListDocs
    BListDocs --> UDocAction[/Usuario: Abre vista previa, sube archivos o mueve documentos/]:::userInput
    UDocAction --> BSaveDoc[Backend: Persistir cambios en disco y sincronizar índice]:::backendProcess
    BSaveDoc --> EndWait

    %% =========================================================================
    %% RAMA 3: INBOX (BANDEJA DE ENTRADA)
    %% =========================================================================
    MenuCheck -->|3. Inbox| BScanInbox[Backend: Listar archivos sin clasificar en Bandeja de Entrada]:::backendProcess
    BScanInbox --> BCompare[Backend: Comparar contenido con documentos ya clasificados en cada carpeta]:::backendProcess
    BCompare --> BSuggest[Backend: Sugerir carpeta afín y nombre AAAA-MM-DD_Carpeta_Titulo]:::backendProcess
    BSuggest --> DecInbox{¿Decisión del usuario sobre la sugerencia?}:::decisionNode

    DecInbox -->|Aceptar o Cambiar Carpeta| UAccept[/Usuario: Confirma carpeta destino y nombre/]:::userInput
    UAccept --> BMoveInbox[Backend: Mover archivo, registrar en Audit Log y quitar del Inbox]:::backendProcess
    BMoveInbox --> EndWait

    DecInbox -->|Ignorar| UIgnore[/Usuario: Pulsa Ignorar/]:::userInput
    UIgnore --> BKeepInbox[Backend: Retirar aviso de Inbox sin modificar el archivo físico]:::backendProcess
    BKeepInbox --> EndWait

    %% =========================================================================
    %% RAMA 4: CONFIGURACIÓN, RESPALDOS Y AUDITORÍA
    %% =========================================================================
    MenuCheck -->|4. Configuración| BLoadStatus[Backend: Cargar estado del sistema, rutas, tema, IA y Audit Log]:::backendProcess
    BLoadStatus --> DecConfig{¿Qué acción realiza el usuario?}:::decisionNode

    DecConfig -->|Carpetas / Archivos PC| UAddPC[/Usuario: Selecciona carpeta o archivos del PC para nueva o existente/]:::userInput
    UAddPC --> BMakeDir

    DecConfig -->|Respaldar .zip| UBackup[/Usuario: Solicita crear respaldo completo del sistema/]:::userInput
    UBackup --> BExport[Backend: Generar ZIP v2 con archivos, carpetas, JSON, vectores y SHA-256]:::backendProcess
    BExport --> EndWait

    DecConfig -->|Restaurar .zip| URestore[/Usuario: Carga archivo .zip de respaldo o migración/]:::userInput
    URestore --> BRestore[Backend: Validar SHA-256, recrear carpetas, restaurar datos y reindexar]:::backendProcess
    BRestore --> EndWait

    DecConfig -->|Deshacer Undo| UUndo[/Usuario: Pulsa Deshacer en un movimiento del historial/]:::userInput
    UUndo --> BRevert[Backend: Revertir transacción y devolver archivo a su ruta original]:::backendProcess
    BRevert --> EndWait

    DecConfig -->|Gemini / Tema| UPrefs[/Usuario: Ajusta tema Claro/Oscuro o configura API Key de Gemini/]:::userInput
    UPrefs --> BSavePrefs[Backend: Guardar preferencias manteniendo IA Local siempre activa]:::backendProcess
    BSavePrefs --> EndWait
```

---

## 2. Descripción de Convenciones de Figuras y Componentes

| Figura | Sintaxis Mermaid | Significado en el Sistema | Ejemplo en el Flujo |
| :--- | :--- | :--- | :--- |
| **Elipse** | `([ ... ])` | **Inicio y Fin del Sistema** | `([Inicio del Sistema])`, `([Fin del Proceso])` |
| **Rectángulo** | `[ ... ]` | **Procesos Internos del Backend** | `[Backend: Ejecutar búsqueda BM25 + IA Local]`, `[Backend: Generar ZIP v2]` |
| **Paralelogramo** | `[/ ... /]` | **Datos ingresados por el Usuario** | `[/Usuario: Ingresa consulta/]`, `[/Usuario: Carga archivo .zip/]` |
| **Diamante** | `{ ... }` | **Decisiones y Bifurcaciones** | `{¿IA Local encontró coincidencias suficientes?}`, `{¿Qué acción realiza?}` |

---

## 3. Desglose de los Módulos del Menú Principal

### 1. Módulo de Búsqueda IA Híbrida
* **Entrada del Usuario:** consulta en lenguaje natural y selección de ámbito (*Todo el sistema*, carpeta específica o *Inbox*).
* **Proceso Backend:**
  * Ejecuta primero el índice invertido **BM25** (~3 ms) y el motor **IA Local Semántica (`Xenova/multilingual-e5-small`)**, siempre activo y 100% offline.
  * Solo si el usuario configuró **Gemini API** y la búsqueda local no obtuvo suficientes resultados, consulta Gemini con fragmentos acotados y contabiliza los tokens usados.
* **Indicador visual:** **punto verde** para IA Local y **punto morado** para Gemini.
* **Acciones rápidas en una sola línea:** `Ver doc` (abre el archivo con `explorer.exe`), `Carpeta` (ubica el archivo en Windows Explorer), `Mover` (organiza en una carpeta del agente) y `⋯` (genera resumen estructurado 100% offline hasta 45 MB). En tarjetas de carpetas, `Ver ruta` muestra u oculta la ruta física bajo demanda.

### 2. Módulo del Explorador
* **Proceso Backend:** detecta carpetas reales del workspace y sincroniza automáticamente los cambios en disco mediante observadores (`fs.watch`), barrido periódico y foco de ventana.
* **Acciones del Usuario:** crear, renombrar o eliminar carpetas (rescatando archivos al Inbox de forma segura), subir documentos o carpetas completas desde el PC, previsualizar contenido y mover archivos entre carpetas.

### 3. Módulo de Bandeja de Entrada (Inbox)
* **Proceso Backend:** identifica archivos sin clasificar, analiza su texto y lo compara con los documentos existentes en las carpetas del agente para proponer la carpeta más afín y un nombre normalizado (`AAAA-MM-DD_Carpeta_Titulo.ext`).
* **Decisión del Usuario:** *Aceptar*, *Cambiar carpeta* o *Ignorar*. Todo movimiento queda registrado en `audit_log.json` y es reversible.

### 4. Módulo de Configuración, Respaldos y Auditoría
* **Gestión directa de carpetas desde el PC:** botones para seleccionar carpetas o archivos del disco y agregarlos a una carpeta nueva o existente, más vista colapsable de carpetas del agente.
* **Motor de IA Híbrida:** IA Local siempre activa (offline con soporte WASM automático) + configuración colapsable opcional de Gemini API con registro de tokens.
* **Respaldo completo y migración (`.zip` v2):** empaqueta carpetas (incluyendo vacías), documentos, Inbox, metadatos JSON, historial, cachés, vectores y checksums **SHA-256**; permite restaurar o migrar el sistema completo a otra laptop desde **Restaurar (`.zip`)**.
* **Auditoría y Reversión (`Undo`):** historial completo de movimientos con reversión atómica.
* **Tema visual:** selector persistente entre **Modo Claro** y **Modo Oscuro** en gris neutro (estilo Gemini/Antigravity) con *tooltips* explicativos al pasar el cursor.
