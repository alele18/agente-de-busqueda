# Diagrama de Procesos del Agente de Búsqueda y Organización Documental

> **Convención Estricta de Figuras Estándar:**
> * ⬭ **Elipse `([ ... ])`:** Inicio del sistema y fin de proceso.
> * ▭ **Rectángulo `[ ... ]`:** Procesos internos del lado del backend.
> * ▱ **Paralelogramo `[/ ... /]`:** Datos e interacciones que debe ingresar el usuario (selección de opciones de menú, filtros, subidas y consultas).
> * ◇ **Diamante `{ ... }`:** Puntos de decisión y bifurcación lógica.
> 
> **Paleta Visual:** Minimalista en **Azul y Blanco** (#2563eb, #1e40af, #eff6ff, #ffffff).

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
    Start([Inicio del Sistema]):::startEnd --> B1[Backend: Inicializar almacenamiento y escanear carpetas reales en la PC]:::backendProcess
    B1 --> B2[Backend: Indexar documentos clasificados y detectar archivos sueltos en Inbox]:::backendProcess
    B2 --> UMenu[/Usuario: Selecciona opción del Menú Principal/]:::userInput

    %% Filtro del Menú Principal (Diamante de Decisión)
    UMenu --> MenuCheck{¿Qué módulo del Menú selecciona el usuario?}:::decisionNode

    %% =========================================================================
    %% RAMA 1: BÚSQUEDA IA
    %% =========================================================================
    MenuCheck -->|1. Búsqueda IA| UQuery[/Usuario: Ingresa consulta en lenguaje natural en barra central/]:::userInput
    UQuery --> BSearch[Backend: Ejecutar Búsqueda Híbrida BM25 + Vector Semántico]:::backendProcess
    BSearch --> BFilter[Backend: Ponderar documentos y extraer fragmentos relevantes con página estimada]:::backendProcess
    BFilter --> BSynth[Backend: Generar respuesta sintetizada con Citas Obligatorias]:::backendProcess
    BSynth --> DecAction{¿Usuario desea abrir archivo o ver carpeta?}:::decisionNode
    DecAction -->|Sí| UOpen[/Usuario: Selecciona Abrir Documento o Ver en Carpeta/]:::userInput
    UOpen --> BExecShell[Backend: Invocar llamada nativa del SO Shell en Windows]:::backendProcess
    BExecShell --> EndWait([Fin del Proceso / En espera de nueva acción]):::startEnd
    DecAction -->|No| EndWait

    %% =========================================================================
    %% RAMA 2: EXPLORADOR
    %% =========================================================================
    MenuCheck -->|2. Explorador| BScanFolders[Backend: Consultar carpetas reales existentes en la PC]:::backendProcess
    BScanFolders --> CheckFolders{¿Existen carpetas en la PC?}:::decisionNode
    
    CheckFolders -->|No| BNoFilter[Backend: Desactivar filtros automáticos y mostrar panel de creación]:::backendProcess
    BNoFilter --> UCreateFold[/Usuario: Selecciona Crear Carpeta o Subir Carpeta desde la PC/]:::userInput
    UCreateFold --> BMakeDir[Backend: Crear carpeta real en la PC e indexar archivos]:::backendProcess
    BMakeDir --> BListDocs[Backend: Filtrar y listar documentos de la carpeta]:::backendProcess

    CheckFolders -->|Sí| UFilterFolder[/Usuario: Selecciona opción de filtrado por carpeta o escribe término/]:::userInput
    UFilterFolder --> BListDocs
    BListDocs --> UDocAction[/Usuario: Selecciona Vista Previa o Subir Documentos/]:::userInput
    UDocAction --> BSaveDoc[Backend: Guardar nuevos documentos e indexar en el motor]:::backendProcess
    BSaveDoc --> EndWait

    %% =========================================================================
    %% RAMA 3: INBOX (BANDEJA DE ENTRADA)
    %% =========================================================================
    MenuCheck -->|3. Inbox| BScanInbox[Backend: Filtrar archivos sueltos que aún no se han clasificado]:::backendProcess
    BScanInbox --> BCompare[Backend: Comparar vocabulario del archivo con los documentos ya cargados en cada carpeta]:::backendProcess
    BCompare --> BSuggest[Backend: Generar sugerencia de carpeta afín y nombre AAAA-MM-DD_Carpeta_Titulo]:::backendProcess
    BSuggest --> DecInbox{¿Usuario valida y acepta la sugerencia de la IA?}:::decisionNode

    DecInbox -->|Aceptar Sugerencia| UAccept[/Usuario: Valida y hace clic en Aceptar Sugerencia/]:::userInput
    UAccept --> BMoveFile[Backend: Mover archivo a la carpeta destino y registrar en Audit Log]:::backendProcess
    BMoveFile --> BLeaveInbox[Backend: Extraer archivo de Inbox e incorporarlo al Explorador]:::backendProcess
    BLeaveInbox --> EndWait

    DecInbox -->|Cambiar Ruta| UChangePath[/Usuario: Selecciona otra carpeta existente o ingresa nueva carpeta/]:::userInput
    UChangePath --> BMoveFile

    DecInbox -->|Ignorar| UIgnore[/Usuario: Hace clic en Ignorar/]:::userInput
    UIgnore --> BKeepInbox[Backend: Mantener archivo sin clasificar en Inbox sin cambios físicos]:::backendProcess
    BKeepInbox --> EndWait

    %% =========================================================================
    %% RAMA 4: CONFIGURACIÓN
    %% =========================================================================
    MenuCheck -->|4. Configuración| BLoadStatus[Backend: Cargar estado del directorio persistente, carpetas y Audit Log]:::backendProcess
    BLoadStatus --> DecConfig{¿Qué acción solicita el usuario?}:::decisionNode

    DecConfig -->|Deshacer Operación| UUndo[/Usuario: Selecciona Deshacer sobre una operación de movimiento previa/]:::userInput
    UUndo --> BRevert[Backend: Revertir transacción y restaurar archivo a su ubicación original]:::backendProcess
    BRevert --> EndWait

    DecConfig -->|Exportar Respaldo| UBackup[/Usuario: Solicita Descargar Respaldo JSON o Exportar CSV/]:::userInput
    UBackup --> BExport[Backend: Generar volcado de datos o archivo CSV de inventario]:::backendProcess
    BExport --> EndWait
```

---

## 2. Descripción de Convenciones de Figuras y Componentes

| Figura | Sintaxis Mermaid | Significado en el Sistema | Ejemplo en el Flujo |
| :--- | :--- | :--- | :--- |
| **Elipse** | `([ ... ])` | **Inicio y Fin del Sistema** | `([Inicio del Sistema])`, `([Fin del Proceso])` |
| **Rectángulo** | `[ ... ]` | **Procesos Internos del Backend** | `[Backend: Búsqueda Híbrida BM25 + Vectorial]`, `[Backend: Mover archivo]` |
| **Paralelogramo** | `[/ ... /]` | **Datos ingresados por el Usuario** | `[/Usuario: Selecciona opción de filtrado/]`, `[/Usuario: Ingresa consulta/]` |
| **Diamante** | `{ ... }` | **Decisiones y Bifurcaciones** | `{¿Qué módulo del Menú selecciona?}`, `{¿Usuario valida sugerencia?}` |

---

## 3. Desglose de los Módulos del Menú Principal

### 🔍 1. Módulo de Búsqueda IA
* **Entrada del Usuario (Paralelogramo):** Pregunta en lenguaje natural o palabras clave en la barra central híbrida.
* **Proceso Backend (Rectángulo):** Ejecución simultánea de búsqueda exacta (BM25) y búsqueda semántica (vectorial), extracción de fragmentos con páginas aproximadas y ensamblado de síntesis.
* **Decisión (Diamante):** ¿El usuario desea interactuar con las fuentes citadas?
* **Acción del Usuario (Paralelogramo):** Clic en *Abrir Documento* o *Ver en Carpeta*.
* **Proceso Backend (Rectángulo):** Invocación de la API nativa del sistema operativo para abrir el lector predeterminado o Windows Explorer.

### 📁 2. Módulo del Explorador
* **Proceso Backend (Rectángulo):** Detección de carpetas reales en la PC (sin categorías artificiales).
* **Decisión (Diamante):** ¿Existen carpetas en la PC?
  * *No:* El backend desactiva los filtros automáticos y solicita crear o subir una carpeta.
  * *Sí:* Permite filtrar y visualizar los documentos clasificados dentro de cada carpeta.
* **Entrada del Usuario (Paralelogramo):** Selección de carpeta, creación de nuevas carpetas o subida de carpetas/documentos desde el equipo.

### 📥 3. Módulo de Bandeja de Entrada (Inbox)
* **Proceso Backend (Rectángulo):** Identifica únicamente archivos sueltos no asignados a carpetas. Analiza su contenido y lo compara con los documentos ya cargados en cada carpeta para calcular afinidad temática.
* **Proceso Backend (Rectángulo):** Propone la carpeta con mayor coincidencia de vocabulario y el nombre estandarizado `AAAA-MM-DD_Carpeta_Titulo.ext`.
* **Decisión (Diamante):** Validación del usuario (*Aceptar*, *Cambiar Ruta* o *Ignorar*).
* **Entrada del Usuario (Paralelogramo):** Aprobación o reasignación manual de carpeta.
* **Proceso Backend (Rectángulo):** Movimiento físico no destructivo, registro reversible en Audit Log y salida del archivo del Inbox.

### ⚙️ 4. Módulo de Configuración y Auditoría
* **Proceso Backend (Rectángulo):** Lectura del directorio persistente, estadísticas de carpetas y bitácora de auditoría transaccional.
* **Decisión (Diamante):** ¿Deshacer operación o exportar respaldos?
* **Entrada del Usuario (Paralelogramo):** Clic en botón *Deshacer* o en *Descargar Respaldo JSON/CSV*.
* **Proceso Backend (Rectángulo):** Reversión atómica restaurando el archivo a su posición previa o generación del archivo descargable.
