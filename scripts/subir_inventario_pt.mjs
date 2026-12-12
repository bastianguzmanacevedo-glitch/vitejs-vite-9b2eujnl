// Sube a Firestore el inventario de producto terminado (cajas) exportado desde SAP.
// Uso: node scripts/subir_inventario_pt.mjs <archivo.json> [--oficial]
// Sin --oficial escribe en la copia de prueba (prueba_inventario/pt).
// Reemplaza el documento completo. Estructura:
//   actualizado      'DD-MM-AAAA HH:MM' del dato de SAP
//   iceStarInforme   fecha y hora ISO del informe de ICE STAR
//   modoIceStar      'informe' (por defecto): ICE STAR = iceStar.disponible y fábrica = sap04 + sap06 - ese disponible
//                    'sap06': ya se hace el traslado 04 -> 06; ICE STAR = sap06 y fábrica = sap04
//   otConPTDesde     'AAAA-MM-DD': desde cuándo la app suma lo empacado (usa como máximo 30 días)
//   otConPT          ['19001', ...] OT cuyo PT ya entró a SAP: su Packing no se suma
//   galletasConPT    [ids de galletas_registros, puesto PT] ya ingresados a SAP (opcional)
//   articulos        [{codigo, nombre, sap04, sap06, iceStar: {disponible, asignado, bloqueado} | null}]
import { readFileSync } from 'node:fs';
import { initializeApp } from 'firebase/app';
import { doc, getFirestore, setDoc, terminate } from 'firebase/firestore';

const args = process.argv.slice(2);
const archivo = args.find((a) => !a.startsWith('--'));
const oficial = args.includes('--oficial');
const salir = (texto) => {
  console.error(texto);
  process.exit(1);
};
if (!archivo) {
  salir('Falta el archivo. Uso: node scripts/subir_inventario_pt.mjs <archivo.json> [--oficial]');
}

const pt = JSON.parse(readFileSync(archivo, 'utf8').replace(/^﻿/, ''));
if (!Array.isArray(pt.articulos) || !pt.articulos.length) salir('El archivo no trae articulos.');
if (!Array.isArray(pt.otConPT)) salir('El archivo no trae otConPT: se sumaría todo lo empacado.');
if (!/^\d{4}-\d{2}-\d{2}$/.test(pt.otConPTDesde || '')) salir('otConPTDesde debe ser AAAA-MM-DD.');
if (pt.modoIceStar && !['informe', 'sap06'].includes(pt.modoIceStar)) {
  salir("modoIceStar debe ser 'informe' o 'sap06'.");
}
const bytes = Buffer.byteLength(JSON.stringify(pt));
if (bytes > 900 * 1024) salir(`Pesa ${Math.round(bytes / 1024)} KB y supera el límite.`);

const app = initializeApp({
  apiKey: 'AIzaSyCnoxH5nc6nLeuYlAQcglu_8NTzjWwIJsc',
  projectId: 'el-espigal',
  appId: '1:127308259288:web:daf03dc3437c5fb9b3dcad',
});
const db = getFirestore(app);
const COL = oficial ? 'inventario' : 'prueba_inventario';

await setDoc(doc(db, COL, 'pt'), pt);
console.log(`Destino: ${COL}/pt`);
console.log(
  `Artículos: ${pt.articulos.length} | OT con PT: ${pt.otConPT.length} | Actualizado: ${pt.actualizado}`
);

await terminate(db);
process.exit(0);
