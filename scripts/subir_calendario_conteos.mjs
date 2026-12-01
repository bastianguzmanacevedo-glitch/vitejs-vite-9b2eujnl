// Sube a Firestore el calendario de conteos de inventario de Bodega.
// Uso: node scripts/subir_calendario_conteos.mjs <calendario.json> [--oficial]
// Sin --oficial escribe en la copia de prueba (prueba_inventario_calendario).
//
// Un documento por día con id 'AAAA-MM-DD': { fecha, items, generado }.
// Volver a subir reemplaza los productos del día; los conteos ya hechos
// (inventario_conteos) no se tocan.
import { readFileSync } from 'node:fs';
import { initializeApp } from 'firebase/app';
import { doc, getFirestore, terminate, writeBatch } from 'firebase/firestore';

const args = process.argv.slice(2);
const archivo = args.find((a) => !a.startsWith('--'));
const oficial = args.includes('--oficial');
if (!archivo) {
  console.error('Falta el archivo. Uso: node scripts/subir_calendario_conteos.mjs <calendario.json> [--oficial]');
  process.exit(1);
}

const cal = JSON.parse(readFileSync(archivo, 'utf8').replace(/^﻿/, ''));
if (!Array.isArray(cal.dias)) {
  console.error('El archivo no tiene la lista "dias".');
  process.exit(1);
}
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
for (const d of cal.dias) {
  if (!FECHA.test(d.fecha) || !Array.isArray(d.items)) {
    console.error(`Día con formato inválido: ${JSON.stringify(d).slice(0, 120)}`);
    process.exit(1);
  }
  for (const it of d.items) {
    if (!it.codigo || !it.alm || !it.nombre) {
      console.error(`Producto sin codigo, alm o nombre el ${d.fecha}: ${JSON.stringify(it)}`);
      process.exit(1);
    }
  }
}

const app = initializeApp({
  apiKey: 'AIzaSyCnoxH5nc6nLeuYlAQcglu_8NTzjWwIJsc',
  projectId: 'el-espigal',
  appId: '1:127308259288:web:daf03dc3437c5fb9b3dcad',
});
const db = getFirestore(app);
const COL = oficial ? 'inventario_calendario' : 'prueba_inventario_calendario';

const batch = writeBatch(db);
for (const d of cal.dias) {
  batch.set(doc(db, COL, d.fecha), {
    fecha: d.fecha,
    items: d.items.map((it) => ({
      codigo: String(it.codigo),
      nombre: it.nombre,
      alm: String(it.alm),
      um: it.um || '',
      clase: it.clase || null,
      vuelta: it.vuelta ?? null,
    })),
    generado: cal.generado || null,
  });
}
await batch.commit();

const productos = cal.dias.reduce((s, d) => s + d.items.length, 0);
console.log(`Destino: ${COL}`);
console.log(`${cal.dias.length} días subidos (${cal.dias[0]?.fecha} a ${cal.dias.at(-1)?.fecha}), ${productos} conteos programados`);

await terminate(db);
process.exit(0);
