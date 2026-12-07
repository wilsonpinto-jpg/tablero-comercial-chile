// Vercel Serverless Endpoint: Sincronización automática desde Google Sheets
// Soporta dos modos sin fricción:
// 1. GOOGLE_SERVICE_ACCOUNT_JSON en variables de entorno de Vercel (100% privado vía Google Sheets API v4)
// 2. GOOGLE_SHEET_CSV_URL o archivo publicado para la web ("Publicar en la web" -> CSV)
// 3. Fallback automático a /data/contacts.json si aún no se ha activado el conector externo

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const SPREADSHEET_ID = process.env.GOOGLE_SHEET_ID || '1N5GcR1C6sbYsK94FB8h1TTUBI45QSUn8bJ7qTQx5ZDE';
const SHEET_GID = process.env.GOOGLE_SHEET_GID || '1071449918';
const SHEET_NAME = process.env.GOOGLE_SHEET_TAB || 'Contactos Sofi y Majo';
const DEFAULT_APPS_SCRIPT_URL = process.env.GOOGLE_APPS_SCRIPT_URL || 'https://script.google.com/macros/s/AKfycbydp5OoZBTC8TIczZEIbjumWfVspWyWyWx2fB3AwZbk7tH6pBN5R65nI4YZGV_6q9joTg/exec';
const DEFAULT_PUBLISHED_CSV_URL = 'https://docs.google.com/spreadsheets/d/e/2PACX-1vSJMU209dS3M6Bcc44CGVJaZhn_ZlM84_Z69AoW9PxEu26ghhrGcE8gfphQ_uI7ACgtJ6M6ps8q8QKy/pub?gid=1071449918&single=true&output=csv';

function base64url(input) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

async function getGoogleAccessToken(sa) {
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: 'RS256', typ: 'JWT' };
  const claim = {
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/spreadsheets.readonly',
    aud: 'https://oauth2.googleapis.com/token',
    exp: now + 3600,
    iat: now
  };

  const unsigned = `${base64url(JSON.stringify(header))}.${base64url(JSON.stringify(claim))}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(unsigned);
  const signature = signer.sign(sa.private_key, 'base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');

  const jwt = `${unsigned}.${signature}`;
  const resp = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=${jwt}`
  });

  if (!resp.ok) {
    throw new Error(`OAuth token error: ${resp.status}`);
  }
  const json = await resp.json();
  return json.access_token;
}

function parseCsvRows(csvText) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < csvText.length; i++) {
    const ch = csvText[i];
    const next = csvText[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(field);
        field = '';
      } else if (ch === '\n') {
        row.push(field);
        rows.push(row);
        row = [];
        field = '';
      } else if (ch !== '\r') {
        field += ch;
      }
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function mapRawMatrixToRecords(matrix) {
  if (!matrix || matrix.length < 2) return [];
  const dataRows = matrix.slice(1).filter(r => r.some(c => String(c || '').trim() !== ''));

  return dataRows.map((r, idx) => {
    const ola = String(r[0] || '').trim();
    const prioridad = String(r[1] || '').trim();
    const tipo = String(r[2] || '').trim();
    const empresa = String(r[3] || '').trim().replace(/\s{2,}.*$/, '');
    const cargo = String(r[4] || '').trim();
    const nombre = String(r[5] || '').trim();
    const correo = String(r[6] || '').trim();
    const telefono = String(r[7] || '').trim();
    const linkedin = String(r[8] || '').trim();
    const col9 = String(r[9] || '').trim();
    const col10 = String(r[10] || '').trim();
    const bdrRaw = String(r[11] || '').trim();
    const estadoRaw = String(r[12] || '').trim();
    const canalRaw = String(r[13] || '').trim();
    const nota1 = String(r[14] || '').trim();
    const nota2 = String(r[15] || '').trim();
    const nota3 = String(r[16] || '').trim();

    const hubspot = col9.includes('hubspot.com') ? col9 : (col10.includes('hubspot.com') ? col10 : '');
    const salesNav = col10.includes('linkedin.com/sales') ? col10 : (col9.includes('linkedin.com/sales') ? col9 : '');
    const bdr = bdrRaw.toLowerCase().startsWith('majo') ? 'Majo' : 'Sofia';

    // Normalizar comentarios evitando textos repetitivos de "Empresa Nombre Cargo"
    const notasLimpias = [nota2, nota3, nota1].filter(n => {
      if (!n) return false;
      const composite = `${empresa} ${nombre}`.toLowerCase();
      if (n.toLowerCase().startsWith(empresa.toLowerCase()) && n.length > 20 && !n.includes('/')) {
        return false;
      }
      return true;
    });
    const comentarios = notasLimpias.join(' · ');

    // Clasificación comercial clara del estado real
    let categoria = 'Por contactar';
    const estLower = estadoRaw.toLowerCase();
    const canalLower = canalRaw.toLowerCase();
    const comLower = comentarios.toLowerCase();

    if (estLower.includes('reunión') || estLower.includes('reunion')) {
      categoria = 'Reunión agendada';
    } else if (estLower.includes('descartado') || comLower.includes('ya no labora') || comLower.includes('ya no trabaja')) {
      categoria = 'Descartado / Cambio cargo';
    } else if (estLower === 'contactado') {
      if (
        comLower.includes('solicita correo') ||
        comLower.includes('watsapp') ||
        comLower.includes('whatsapp') ||
        comLower.includes('llamar') ||
        comLower.includes('enero')
      ) {
        categoria = 'Interés / Seguimiento activo';
      } else if (comLower.includes('no le interesa') || comLower.includes('no les interesa')) {
        categoria = 'Sin interés actual';
      } else {
        categoria = 'Contactado';
      }
    } else if (estLower.includes('no contesta')) {
      if (comLower.includes('no les interesa') || comLower.includes('no le interesa')) {
        categoria = 'Sin interés actual';
      } else {
        categoria = 'No contesta (En reintento)';
      }
    } else if (!estadoRaw && canalLower.includes('linkedin')) {
      categoria = 'Toque LinkedIn enviado';
    } else if (estLower.includes('sin datos')) {
      categoria = 'Toque LinkedIn enviado';
    } else {
      categoria = 'Por contactar';
    }

    return {
      id: idx + 1,
      ola: ola || '-',
      prioridad: prioridad || 'B',
      tipo: tipo || 'Logística',
      empresa,
      cargo,
      nombre,
      hasEmail: Boolean(correo && correo.includes('@') && !correo.startsWith('@')),
      hasPhone: Boolean(telefono && telefono.replace(/\D/g, '').length >= 7),
      hasLinkedin: Boolean(linkedin || salesNav),
      hasHubspot: Boolean(hubspot),
      bdr,
      estadoOriginal: estadoRaw || (canalLower.includes('linkedin') ? 'Mensaje LinkedIn' : 'Por contactar'),
      categoria,
      canal: canalRaw || 'Pendiente',
      comentarios
    };
  });
}

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 's-maxage=15, stale-while-revalidate=45');

  // Modo 0 (Primario): Google Apps Script Web App en tiempo real directo a la hoja privada
  if (DEFAULT_APPS_SCRIPT_URL) {
    try {
      const gasResp = await fetch(DEFAULT_APPS_SCRIPT_URL, { redirect: 'follow' });
      if (gasResp.ok) {
        const gasData = await gasResp.json();
        if (gasData && Array.isArray(gasData.values) && gasData.values.length > 1) {
          const records = mapRawMatrixToRecords(gasData.values);
          return res.status(200).json({
            mode: 'live_google_sheet',
            syncedAt: new Date().toISOString(),
            total: records.length,
            records
          });
        }
      }
    } catch (err) {
      console.error('Apps Script sync warning:', err.message);
    }
  }

  // Modo 1: Google Service Account JSON (Tiempo real privado directo a Google Sheets API)
  if (process.env.GOOGLE_SERVICE_ACCOUNT_JSON) {
    try {
      const sa = JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT_JSON);
      const token = await getGoogleAccessToken(sa);
      const range = encodeURIComponent(`'${SHEET_NAME}'!A1:Q200`);
      const apiUrl = `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${range}`;
      const sheetResp = await fetch(apiUrl, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (sheetResp.ok) {
        const payload = await sheetResp.json();
        const records = mapRawMatrixToRecords(payload.values || []);
        return res.status(200).json({
          mode: 'live_google_api',
          syncedAt: new Date().toISOString(),
          total: records.length,
          records
        });
      }
    } catch (err) {
      console.error('Service Account sync warning:', err.message);
    }
  }

  // Modo 2: URL CSV publicada o exportación directa de Google Sheets
  const csvUrls = [
    process.env.GOOGLE_SHEET_CSV_URL,
    DEFAULT_PUBLISHED_CSV_URL,
    `https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}/gviz/tq?tqx=out:csv&gid=${SHEET_GID}`,
    `https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}/export?format=csv&gid=${SHEET_GID}`
  ].filter(Boolean);

  for (const url of csvUrls) {
    try {
      const resp = await fetch(url, { redirect: 'follow' });
      const contentType = resp.headers.get('content-type') || '';
      if (resp.ok && (contentType.includes('text/csv') || contentType.includes('text/plain'))) {
        const csvText = await resp.text();
        if (csvText && csvText.includes('Empresa') && !csvText.trim().startsWith('<!DOCTYPE')) {
          const matrix = parseCsvRows(csvText);
          const records = mapRawMatrixToRecords(matrix);
          if (records.length > 0) {
            return res.status(200).json({
              mode: 'live_google_sheet',
              syncedAt: new Date().toISOString(),
              total: records.length,
              records
            });
          }
        }
      }
    } catch (_) {
      // Continúa al siguiente método
    }
  }

  // Modo 3: Snapshot sincronizado en el repositorio (/data/contacts.json)
  try {
    const snapshotPath = path.join(process.cwd(), 'data', 'contacts.json');
    const raw = fs.readFileSync(snapshotPath, 'utf8');
    const snapshot = JSON.parse(raw);
    return res.status(200).json({
      ...snapshot,
      mode: snapshot.mode || 'synced_snapshot'
    });
  } catch (err) {
    return res.status(500).json({ error: 'No se pudo cargar la fuente de datos', details: err.message });
  }
};
