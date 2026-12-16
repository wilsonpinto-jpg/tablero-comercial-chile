// Vercel Serverless Endpoint: Lectura 100% en tiempo real desde "Bases Logistica Sofia"
// Pestaña activa: "Base Portuaria Chile Sofi y Majo" (ID: 1gjW9sdWtzDeejpxOMzxu4lZ8fhYbHU3aXTHs2VYBs3M)

const fs = require('fs');
const path = require('path');

const SPREADSHEET_ID = process.env.GOOGLE_SHEET_ID || '1gjW9sdWtzDeejpxOMzxu4lZ8fhYbHU3aXTHs2VYBs3M';
const SHEET_NAME = process.env.GOOGLE_SHEET_TAB || 'Base Portuaria Chile Sofi y Majo';
const APPS_SCRIPT_BASE_URL =
  process.env.GOOGLE_APPS_SCRIPT_URL ||
  'https://script.google.com/macros/s/AKfycbxiylcZ5tL6zphRbRi2wOCBoKgihmYZLkYh-3v_4uwB4Isl6UkdrPmQmuN2BmcbBWHF/exec';

function findCol(headers, patterns, fallbackIdx) {
  for (let i = 0; i < headers.length; i++) {
    const h = String(headers[i] || '').toLowerCase().trim();
    if (patterns.some(p => h.includes(p))) return i;
  }
  return fallbackIdx;
}

function mapRawMatrixToRecords(matrix) {
  if (!matrix || matrix.length < 2) return [];
  const headers = matrix[0] || [];

  const idxOla = findCol(headers, ['ola'], 0);
  const idxPrio = findCol(headers, ['prioridad'], 1);
  const idxTipo = findCol(headers, ['tipo'], 2);
  const idxEmpresa = findCol(headers, ['empresa'], 3);
  const idxCargo = findCol(headers, ['cargo'], 4);
  const idxNombre = findCol(headers, ['nombre'], 5);
  const idxTelefono = findCol(headers, ['teléfono', 'telefono', 'celular'], 6);
  const idxCorreo = findCol(headers, ['correo', 'email', 'mail'], 7);
  const idxLinkedin = findCol(headers, ['linkedin'], 8);
  const idxHubspot = findCol(headers, ['hubspot'], 9);
  const idxSales = findCol(headers, ['sales'], 10);
  const idxBdr = findCol(headers, ['bdr', 'responsable'], 11);
  const idxEstado = findCol(headers, ['estado'], 12);
  const idxCanal = findCol(headers, ['contacto', 'canal'], 13);
  const idxCom = findCol(headers, ['comentario', 'observaci'], 14);

  const dataRows = matrix.slice(1).filter(r => r.some(c => String(c || '').trim() !== ''));

  return dataRows.map((r, idx) => {
    const ola = String(r[idxOla] || '').trim();
    const prioridad = String(r[idxPrio] || '').trim();
    const tipo = String(r[idxTipo] || '').trim();
    const empresa = String(r[idxEmpresa] || '').trim().replace(/\s{2,}.*$/, '');
    const cargo = String(r[idxCargo] || '').trim();
    const nombre = String(r[idxNombre] || '').trim();
    const correo = String(r[idxCorreo] || '').trim();
    const telefono = String(r[idxTelefono] || '').trim();
    const linkedin = String(r[idxLinkedin] || '').trim();
    const colHs = String(r[idxHubspot] || '').trim();
    const colSales = String(r[idxSales] || '').trim();
    const bdrRaw = String(r[idxBdr] || '').trim();
    const estadoRaw = String(r[idxEstado] || '').trim();
    const canalRaw = String(r[idxCanal] || '').trim();

    const rawNotes = [r[idxCom], r[idxCom + 1], r[idxCom + 2]]
      .map(x => String(x || '').trim())
      .filter(n => {
        if (!n) return false;
        if (n.toLowerCase().startsWith(empresa.toLowerCase()) && n.length > 20 && !n.includes('/')) {
          return false;
        }
        return true;
      });
    const comentarios = rawNotes.join(' · ');

    const hubspot = colHs.includes('hubspot.com') ? colHs : (colSales.includes('hubspot.com') ? colSales : '');
    const salesNav = colSales.includes('linkedin.com') ? colSales : (colHs.includes('linkedin.com') ? colHs : '');
    const bdr = bdrRaw.toLowerCase().startsWith('majo') ? 'Majo' : 'Sofia';

    let categoria = 'Por contactar';
    const estLower = estadoRaw.toLowerCase();
    const canalLower = canalRaw.toLowerCase();
    const comLower = comentarios.toLowerCase();

    const hasBookedMeetingInNote = /se agenda reuni[oó]n|agend[eé] reuni[oó]n|reunion para el viernes|cita agendada/i.test(comentarios);

    if (estLower.includes('reunión') || estLower.includes('reunion') || hasBookedMeetingInNote) {
      categoria = 'Reunión agendada';
    } else if (estLower.includes('descartado') || comLower.includes('ya no labora') || comLower.includes('ya no trabaja')) {
      categoria = 'Descartado / Cambio cargo';
    } else if (estLower === 'contactado' || estLower === 'en contacto') {
      if (comLower.includes('no le interesa') || comLower.includes('no les interesa') || comLower.includes('no esta interesado')) {
        categoria = 'Sin interés actual';
      } else if (
        comLower.includes('solicita correo') ||
        comLower.includes('watsapp') ||
        comLower.includes('whatsapp') ||
        comLower.includes('llamar') ||
        comLower.includes('contactar a') ||
        comLower.includes('enero')
      ) {
        categoria = 'Interés / Seguimiento activo';
      } else {
        categoria = 'Contactado';
      }
    } else if (estLower.includes('no contesta')) {
      if (comLower.includes('no les interesa') || comLower.includes('no le interesa')) {
        categoria = 'Sin interés actual';
      } else {
        categoria = 'No contesta (En reintento)';
      }
    } else if ((!estadoRaw && canalLower.includes('linkedin')) || estLower.includes('sin datos')) {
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

  const liveUrl = `${APPS_SCRIPT_BASE_URL}?tab=${encodeURIComponent(SHEET_NAME)}`;

  try {
    const gasResp = await fetch(liveUrl, { redirect: 'follow' });
    if (gasResp.ok) {
      const gasData = await gasResp.json();
      const values = gasData.values || (gasData.sheets && gasData.sheets[SHEET_NAME]);
      if (Array.isArray(values) && values.length > 1) {
        const records = mapRawMatrixToRecords(values);
        return res.status(200).json({
          mode: 'live_google_sheet',
          sourceSpreadsheetId: SPREADSHEET_ID,
          sourceTab: SHEET_NAME,
          syncedAt: new Date().toISOString(),
          total: records.length,
          records
        });
      }
    }
  } catch (err) {
    console.error('Live Apps Script sync error:', err.message);
  }

  // Fallback local snapshot
  try {
    const snapshotPath = path.join(process.cwd(), 'data', 'contacts.json');
    const raw = fs.readFileSync(snapshotPath, 'utf8');
    return res.status(200).json(JSON.parse(raw));
  } catch (err) {
    return res.status(500).json({ error: 'No se pudo cargar la hoja activa', details: err.message });
  }
};
