// Genera src/galletasCatalogo.json a partir del catálogo de galletas que Sapi saca de SAP
// (C:\Proyects\SAP CONTROL\config\galletas_app.json). Solo los productos en uso.
// Uso: node scripts/generar_catalogo_galletas.mjs [ruta_galletas_app.json]
import { readFileSync, writeFileSync } from 'node:fs';

const origen = process.argv[2] || 'C:/Proyects/SAP CONTROL/config/galletas_app.json';
const g = JSON.parse(readFileSync(origen, 'utf8').replace(/^\uFEFF/, ''));
const enUso = (x) => x.usadoDesdeOct2026;
const unidadMp = (nombre) => (/LITRO|LIQUID/i.test(nombre) ? 'L' : 'kg');

const catalogo = {
  generado: g.generado,
  granel: g.granel.filter(enUso).map((x) => ({
    codigo: x.codigo,
    nombre: x.nombre,
    rendimiento: x.rendimientoPorBatchLdM ?? null,
    materias: (x.materiasPrimasPorBatch || []).map((m) => ({
      codigo: m.codigo,
      nombre: m.nombre,
      cantidad: m.cantidad,
      unidad: unidadMp(m.nombre),
    })),
  })),
  decorados: g.decorados.filter(enUso).map((x) => ({
    codigo: x.codigo,
    nombre: x.nombre,
    porBandeja: x.unidadesPorBandeja ?? null,
    consume: (x.consume || []).map((c) => ({ codigo: c.codigo, nombre: c.nombre, porUnidad: c.porUnidad })),
  })),
  pt: g.pt.filter(enUso).map((x) => ({
    codigo: x.codigo,
    nombre: x.nombre,
    bolsasPorCaja: x.bolsasPorCaja ?? null,
  })),
};
writeFileSync('src/galletasCatalogo.json', `${JSON.stringify(catalogo, null, 1)}\n`);
console.log(`granel ${catalogo.granel.length}, decorados ${catalogo.decorados.length}, PT ${catalogo.pt.length}`);
