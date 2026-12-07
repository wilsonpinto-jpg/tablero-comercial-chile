# Tablero de Control Comercial · Estrategia Logística Chile 2026

Tablero ejecutivo en tiempo real para monitorear el avance de prospección y la meta de 5 pilotos antes del 18 de diciembre de 2026.

## ⚡ Sincronización Automática con Google Sheets (`/api/sheets`)

El tablero consulta automáticamente el endpoint serverless `/api/sheets` cada 2 minutos y al abrir la página. Soporta dos mecanismos de lectura directa sobre la pestaña **`Contactos Sofi y Majo`**:

1. **Lectura en vivo con Google Sheets Publicar en la Web (0 credenciales):**
   - En el Google Sheet, abre **Archivo ➔ Compartir ➔ Publicar en la web**.
   - Selecciona la hoja **`Contactos Sofi y Majo`** y formato **Valores separados por comas (.csv)**.
   - Copia el enlace generado y agrégalo en **Vercel ➔ Project Settings ➔ Environment Variables** como `GOOGLE_SHEET_CSV_URL`.
2. **Lectura privada por API (`GOOGLE_SERVICE_ACCOUNT_JSON`):**
   - Comparte el Google Sheet en modo Lector con el correo de tu Service Account y pega el JSON en la variable de entorno `GOOGLE_SERVICE_ACCOUNT_JSON` en Vercel.
3. **Respaldo Garantizado (`/data/contacts.json`):**
   - Incluye el corte sincronizado completo de los 91 contactos, además de un workflow en `.github/workflows/sync-sheet.yml` programado cada 30 minutos.
