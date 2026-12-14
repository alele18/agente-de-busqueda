# Sistema de Gestión Documental con Agente IA

> **Aplicación de Escritorio Standalone (React + Node.js)** orientada a la organización, indexación y consulta documental local-first.
> **Diseño:** Paleta minimalista en **azul y blanco**, limpia, moderna y simplificada.

---

## 1. Características Principales

1. **Gestión Dinámica de Carpetas Reales (Sin Categorías Artificiales):**
   * **Crear Carpetas:** Permite crear carpetas reales en tu PC directamente desde la interfaz.
   * **Subir Carpetas Completas:** Puedes subir una carpeta entera existente desde tu equipo; el sistema la crea en la PC y preserva todos sus archivos.
   * **Subir Documentos:** Permite cargar archivos directamente en la carpeta seleccionada o en la Bandeja de Entrada.
   * **Cero Filtros Vacíos:** Si no existen carpetas en la PC, no se muestran filtros artificiales hasta que crees o subas una carpeta.

2. **Sugerencias de la IA Basadas Estrictamente en los Documentos Cargados:**
   * Cuando un archivo ingresa a la Bandeja de Entrada, el agente compara su contenido y vocabulario contra los **documentos que ya se encuentran clasificados en cada carpeta**.
   * Identifica la carpeta con mayor afinidad y te explica con qué documento existente coincide (ej. *"Sugerido para la carpeta 'Bases_de_Datos' en función del documento ya cargado 'manual_sql.md' (85% de afinidad)"*).
   * **El usuario siempre valida:** Tienes los botones para **Aceptar Sugerencia**, **Cambiar Ruta** (a otra carpeta existente o una nueva) o **Ignorar**.

3. **Bandeja de Entrada (Inbox) Exclusiva:**
   * Solo contiene archivos sueltos que **aún no han sido clasificados**.
   * Al aceptar la sugerencia o asignar una carpeta, el archivo se traslada a esa ubicación física y **sale automáticamente de la Bandeja de Entrada**.

4. **Búsqueda Híbrida y Citas Obligatorias:**
   * Búsqueda en lenguaje natural (*"¿Qué documentos tenemos sobre arquitectura?"*).
   * Respuestas fundamentadas con **citas obligatorias**: nombre del archivo, ruta local exacta, carpeta y fragmento relevante con su página estimada.
   * Botones de acción directa: **Abrir Documento** y **Ver en Carpeta** en Windows.

5. **Auditoría Reversible y Respaldos:**
   * Historial transaccional con botón **Deshacer (Undo)** para revertir cualquier movimiento o renombrado.
   * Respaldo en 1 clic (JSON) y exportación a CSV.

---

## 2. Cómo Instalar en Otra PC (Sin Requisitos Previos)

El proyecto genera instaladores autocontenidos para Windows (no requieren que la otra PC tenga Node.js ni dependencias instaladas):

### Generar los paquetes de instalación
```bash
npm run build:installer
```
Esto genera en la carpeta `release/`:
1. **`release/Gestor_Documental_IA_Setup.exe`** (Instalador completo de Windows):
   * Copia este archivo `.exe` a la otra PC y haz doble clic para instalar.
   * Instala la app en `%LOCALAPPDATA%\Programs\GestorDocumentalIA` (sin requerir permisos de administrador).
   * Guarda tus carpetas y documentos en `Documentos\GestorDocumentalIA`.
   * Crea accesos directos en el **Escritorio** y **Menú Inicio**, además de registro en **Aplicaciones instaladas** para desinstalar limpiamente.
2. **`release/Gestor_Documental_IA_Portable.zip`** (Versión Portable / USB):
   * Descomprime el `.zip` en cualquier carpeta o memoria USB y abre `Iniciar_Portable.vbs` (o `Iniciar_Portable.bat`).

---

## 3. Cómo Iniciar la Aplicación (Modo Desarrollo)

### Doble Clic en Windows
Haz doble clic sobre el archivo:
> [`Iniciar_Gestor_Documental.bat`](file:///c:/Users/maherrerar/Desktop/Agente%20de%20busqueda/Iniciar_Gestor_Documental.bat)

### Desde la Terminal
```bash
# Iniciar la aplicación de escritorio
npm start

# Ejecutar las pruebas automatizadas
npm test
```

---

## 4. Pruebas Automatizadas

Se ejecutan 6 suites de pruebas que validan el 100% de los flujos del sistema:
* `ai_agent.test.js`: ✅ Sugerencia de carpeta basada en similitud con documentos ya cargados y citas obligatorias.
* `e2e_integration.test.js`: ✅ Ciclo completo: creación de carpetas, clasificación desde Inbox, búsqueda y reversión (undo).
* `extractor_and_duplicates.test.js`: ✅ Extracción de texto y detección de duplicados SHA-256.
* `safe_fs_audit.test.js`: ✅ Movimientos no destructivos y reversión mediante audit log.
* `search_hybrid.test.js`: ✅ Índice léxico BM25 y semántico vectorial.
* `storage.test.js`: ✅ Persistencia de datos independiente y exportaciones.

---

## 5. Diagramas de Procesos
* 📊 **Draw.io Editable:** [`diagrama_de_procesos.drawio`](file:///c:/Users/maherrerar/Desktop/Agente%20de%20busqueda/diagrama_de_procesos.drawio) (Ábrelo directamente en Draw.io / Diagrams.net).
* 📄 **Documentación Markdown:** [`DIAGRAMA_DE_PROCESOS.md`](file:///c:/Users/maherrerar/Desktop/Agente%20de%20busqueda/DIAGRAMA_DE_PROCESOS.md) (Diagrama Mermaid con las figuras estandarizadas).
