# Sistema de Gestión Documental con Agente IA

> **Aplicación de Escritorio Standalone (React + Node.js)** orientada a la organización, indexación y consulta documental híbrida (IA Local offline + respaldo opcional con Gemini API).
> **Diseño:** Estilo Apple en **azul oscuro institucional**, con selector de **Modo Claro** y **Modo Oscuro**.

---

## Descargar Instaladores (Windows)

No necesitas instalar Node.js ni dependencias técnicas en el equipo destino:

1. **Instalador completo de Windows (`.exe` · 66.2 MB)**  
   [Descargar `Gestor_Documental_IA_Setup.exe`](https://github.com/alele18/agente-de-busqueda/raw/main/release/Gestor_Documental_IA_Setup.exe)
   * Doble clic para instalar en `%LOCALAPPDATA%\Programs\GestorDocumentalIA` (sin permisos de administrador).
   * Guarda tus carpetas y documentos en `Documentos\GestorDocumentalIA`.
   * Crea accesos directos en **Escritorio** y **Menú Inicio**, además de entrada de desinstalación en Windows.

2. **Versión Portable / USB (`.zip` · 66.4 MB)**  
   [Descargar `Gestor_Documental_IA_Portable.zip`](https://github.com/alele18/agente-de-busqueda/raw/main/release/Gestor_Documental_IA_Portable.zip)
   * Descomprime en cualquier carpeta o memoria USB y abre `Iniciar_Portable.vbs` (o `Iniciar_Portable.bat`).

---

## 1. Características Principales

1. **Búsqueda Inteligente Híbrida (Prioridad Local + Respaldo Gemini):**
   * **Capa 1 — IA Local (Offline, 0 tokens):** índice léxico BM25 + embeddings semánticos locales (`Xenova/multilingual-e5-small`). Detecta carpetas solicitadas (mostrando tarjeta de carpeta con sus archivos) y formatos específicos (`.docx`, `.pdf`, `.xlsx`, etc.).
   * **Capa 2 — Respaldo Gemini API (Opcional):** solo se consulta si el motor local no obtiene resultados suficientes; incluye registro exacto de tokens por búsqueda y acumulado diario.
   * **Resúmenes bajo demanda (`⋯`):** generados 100% localmente offline (`0 tokens`).
   * **Vistas previas rápidas:** tarjetas con vista previa del documento y visor modal ampliado.

2. **Gestión Dinámica de Carpetas Reales:**
   * **Crear Carpetas**, **Subir Carpetas Completas** y **Subir/Mover Documentos** en la PC directamente desde el Explorador.
   * **Búsqueda en tu PC:** indexa automáticamente tus carpetas de usuario o ubicaciones personalizadas.

3. **Bandeja de Entrada (Inbox) y Sugerencias IA:**
   * Los archivos sin clasificar reciben sugerencias de carpeta y nombre basadas en el contenido de tus documentos existentes.

4. **Configuración Estilo Apple, Modo Oscuro y Respaldo `.zip`:**
   * Selector **Modo Claro / Modo Oscuro** persistente.
   * **Crear respaldo comprimido (`.zip`):** empaqueta todos tus documentos organizados, Inbox e historial completo de movimientos (`audit_log.json`, CSV y manifiesto).
   * **Deshacer (Undo):** revierte movimientos recientes de forma segura.

---

## 2. Cómo Compilar o Ejecutar desde Código Fuente

```bash
# Instalar dependencias
npm install

# Ejecutar las 7 suites de pruebas
npm test

# Iniciar aplicación de escritorio
npm start

# Generar instalador .exe y paquete portable .zip en release/
npm run build:installer
```

También puedes iniciar en Windows haciendo doble clic en [`Iniciar_Gestor_Documental.bat`](./Iniciar_Gestor_Documental.bat).

---

## 3. Pruebas Automatizadas

Se ejecutan **7 suites** en `npm test`:
* `ai_agent.test.js`: Sugerencias de clasificación, detección de carpetas/formatos y citas.
* `e2e_integration.test.js`: Ciclo completo de carpetas, Inbox, búsqueda, tema claro/oscuro y respaldo `.zip`.
* `extractor_and_duplicates.test.js`: Extracción de texto (`.pdf`, `.docx`, `.doc`, `.xlsx`, etc.) y duplicados SHA-256.
* `hybrid_ai_fallback.test.js`: Prioridad local vs escalado a Gemini, telemetría de tokens y resúmenes offline.
* `safe_fs_audit.test.js`: Movimientos seguros y reversión mediante audit log.
* `search_hybrid.test.js`: Búsqueda léxica BM25 y calibración semántica.
* `storage.test.js`: Persistencia, exportación CSV y respaldo comprimido `.zip`.

---

## 4. Documentación de Procesos
* [`DIAGRAMA_DE_PROCESOS.md`](./DIAGRAMA_DE_PROCESOS.md)
