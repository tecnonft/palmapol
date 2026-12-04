# PalmaPOL

App web (PWA) para gestionar servicios y filiaciones durante el turno.

- Funciona en el iPhone sin instalar nada de la App Store: se abre en Safari y se añade a la pantalla de inicio.
- Todo el reconocimiento de documentos (OCR y MRZ) se hace **en el propio teléfono**.
- Los datos (servicios y filiaciones) se guardan **solo en el iPhone** (IndexedDB). Este repositorio contiene únicamente el código de la app; no contiene datos personales.
- Las fotos de documentos no se guardan: se usan en memoria para leer los datos y se descartan.

Versión 1: sin sincronización entre agentes.

Librerías: tesseract.js (Apache-2.0), mrz (MIT).
