// Script de sincronización para GitHub Actions / CLI
// Reutiliza la misma lógica del endpoint serverless /api/sheets.js para actualizar data/contacts.json

const fs = require('fs');
const path = require('path');
const sheetsHandler = require('../api/sheets');

async function run() {
  if (!process.env.GOOGLE_SERVICE_ACCOUNT_JSON && !process.env.GOOGLE_SHEET_CSV_URL) {
    console.log('Sin variables externas configuradas en GitHub Secrets; manteniendo snapshot actual.');
    return;
  }

  let capturedStatus = 200;
  let capturedPayload = null;

  const mockReq = {};
  const mockRes = {
    setHeader: () => {},
    status: (code) => {
      capturedStatus = code;
      return mockRes;
    },
    json: (data) => {
      capturedPayload = data;
      return mockRes;
    }
  };

  await sheetsHandler(mockReq, mockRes);

  if (capturedStatus === 200 && capturedPayload && capturedPayload.mode !== 'synced_snapshot') {
    const outPath = path.join(__dirname, '..', 'data', 'contacts.json');
    fs.writeFileSync(outPath, JSON.stringify(capturedPayload, null, 2), 'utf8');
    console.log(`Sincronizado exitosamente (${capturedPayload.total} registros, modo: ${capturedPayload.mode}).`);
  } else {
    console.log('No se detectaron cambios desde conector externo.');
  }
}

run().catch(err => {
  console.error(err);
  process.exit(1);
});
