# Sistema de Gestión Documental con Agente IA

> **Aplicación de Escritorio Standalone para Windows (React + Node.js + C# .NET)** orientada a la organización, indexación automática y consulta documental híbrida (**IA Local siempre activa offline** + respaldo opcional con **Gemini API**).  
> **Diseño:** Interfaz limpia estilo Apple en modo claro y **modo oscuro gris neutro** (inspirado en Gemini/Antigravity).

---

## Ejecutables Listos para Cualquier Laptop (Windows)

No necesitas instalar Node.js, VC++ Redistributable ni dependencias técnicas en el equipo destino:

1. **Ejecutable directo de un solo archivo (`.exe` · ~58.8 MB)**  
   [`release/Gestor_Documental_IA.exe`](./release/Gestor_Documental_IA.exe)
   * Doble clic y funciona directamente sin instalar nada ni mostrar consola.
   * Incluye runtime Node.js, IA local con fallback WASM universal y persistencia automática.

2. **Instalador completo de Windows (`.exe` · ~58.8 MB)**  
   [`release/Gestor_Documental_IA_Setup.exe`](./release/Gestor_Documental_IA_Setup.exe)
   * Instala en `%LOCALAPPDATA%\Programs\GestorDocumentalIA` sin permisos de administrador.
   * Guarda tus carpetas y documentos en `Documentos\GestorDocumentalIA`.
   * Crea accesos directos en **Escritorio** y **Menú Inicio**, además de desinstalador en Windows.

3. **Versión Portable / USB (`.zip` · ~59.0 MB)**  
   [`release/Gestor_Documental_IA_Portable.zip`](./release/Gestor_Documental_IA_Portable.zip)
   * Descomprime en cualquier carpeta o memoria USB y ejecuta `Gestor_Documental_IA.exe`.

---

## 1. Características Principales

1. **Búsqueda Rápida e Híbrida (IA Local Siempre Activa + Respaldo Gemini):**
   * **IA Local (siempre activa, 100% offline, 0 tokens):** índice invertido BM25 optimizado (~3 ms en >3.000 documentos) + embeddings semánticos locales (`Xenova/multilingual-e5-small` con soporte automático WASM). Indicador discreto de **punto verde**.
   * **Respaldo Gemini API (opcional):** solo se consulta si la búsqueda local no encuentra coincidencias suficientes; incluye telemetría exacta de tokens e indicador de **punto morado**.
   * **Resúmenes bajo demanda (`⋯`):** generados 100% localmente offline (`0 tokens`), incluso para documentos grandes (`.docx` hasta 45 MB).
   * **Tarjetas limpias y apertura directa:** botones en una sola fila (`Ver doc`, `Carpeta`, `Mover`, `⋯`), vista previa ampliable y botón `Ver ruta / Ocultar ruta` en resultados de carpetas.

2. **Gestión de Carpetas Reales y Sincronización Automática:**
   * Crea carpetas, sube archivos o carpetas completas desde la PC y agrégalos a carpetas nuevas o existentes.
   * **Sincronización automática:** detecta cambios en segundo plano y al enfocar la ventana, sin botones manuales de actualización.

3. **Bandeja de Entrada (Inbox) con Sugerencias IA:**
   * Los archivos sin clasificar reciben sugerencias de carpeta y nombre estandarizado basadas en el contenido real de tus carpetas.

4. **Respaldo Completo `.zip` v2 y Migración entre Laptops:**
   * Exporta una copia fiel de todo el sistema: carpetas (incluso vacías), documentos, Inbox, historial (`audit_log.json`), configuración, cachés, vectores y verificación de integridad **SHA-256**.
   * **Restaurar (`.zip`):** permite recuperar o migrar el sistema completo a otra computadora en un clic.
   * **Deshacer (`Undo`):** revierte movimientos recientes de forma atómica desde el historial de auditoría.

---

## 2. Compilar o Ejecutar desde Código Fuente

```bash
# Instalar dependencias y aplicar parche WASM universal
npm install

# Ejecutar las 8 suites de pruebas
npm test

# Compilar interfaz web en dist/
npm run build

# Iniciar aplicación de escritorio
npm start

# Generar los 3 entregables (.exe directo, Setup .exe y Portable .zip) en release/
npm run build:installer
```

También puedes iniciar en Windows en modo desarrollo haciendo doble clic en [`Iniciar_Gestor_Documental.bat`](./Iniciar_Gestor_Documental.bat).

---

## 3. Pruebas Automatizadas (8 suites)

Se ejecutan **8 suites** mediante `npm test` ([`test/run-all.js`](./test/run-all.js)):
* `ai_agent.test.js`: Sugerencias de clasificación, detección de carpetas/formatos y citas obligatorias.
* `e2e_integration.test.js`: Ciclo completo de carpetas, Inbox, búsqueda, tema claro/oscuro y respaldo `.zip`.
* `extractor_and_duplicates.test.js`: Extracción de texto (`.pdf`, `.docx`, `.doc`, `.xlsx`, etc.) y duplicados SHA-256.
* `folder_management.test.js`: Creación, renombrado, eliminación segura y carga de carpetas/archivos desde PC.
* `hybrid_ai_fallback.test.js`: IA Local siempre activa vs escalado opcional a Gemini, telemetría de tokens y resúmenes offline.
* `safe_fs_audit.test.js`: Movimientos seguros y reversión mediante audit log.
* `search_hybrid.test.js`: Índice invertido BM25 y calibración semántica.
* `storage.test.js`: Persistencia JSON, exportación CSV y ciclo completo de respaldo/restauración `.zip` v2 con SHA-256.

---

## 4. Documentación Completa

* **Especificación técnica detallada y referencia de API:** [`especificaci_n_del_sistema_de_gesti_n_documental_con_agente_ia.md`](./especificaci_n_del_sistema_de_gesti_n_documental_con_agente_ia.md)
* **Diagrama de procesos y flujos del sistema:** [`DIAGRAMA_DE_PROCESOS.md`](./DIAGRAMA_DE_PROCESOS.md)
