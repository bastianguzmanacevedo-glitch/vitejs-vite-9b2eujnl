// Genera src/galletasCatalogo.json a partir del catálogo de galletas que Sapi saca de SAP
// (C:\Proyects\SAP CONTROL\config\galletas_app.json). Solo los productos en uso.
// Uso: node scripts/generar_catalogo_galletas.mjs [ruta_galletas_app.json]
import { readFileSync, writeFileSync } from 'node:fs';

const origen = process.argv[2] || 'C:/Proyects/SAP CONTROL/config/galletas_app.json';
const g = JSON.parse(readFileSync(origen, 'utf8').replace(/^\uFEFF/, ''));
const enUso = (x) => x.usadoDesdeOct2026;
const unidadMp = (nombre) => (/LITRO|LIQUID/i.test(nombre) ? 'L' : 'kg');

// Materias primas que se pueden cambiar en Dosificación: grupos confirmados de
// sustitutos.json (Sapi, solo lectura) más los de scripts/galletas_alternativas.json
const leer = (ruta) => {
  try {
    return JSON.parse(readFileSync(ruta, 'utf8').replace(/^﻿/, ''));
  } catch {
    return { grupos: [] };
  }
};
const grupos = [
  ...leer('C:/Proyects/SAP CONTROL/config/sustitutos.json').grupos.filter((x) => x.confirmado),
  ...leer('scripts/galletas_alternativas.json').grupos,
];
const nombres = {};
for (const x of g.granel)
  for (const m of x.materiasPrimasPorBatch || []) nombres[m.codigo] ??= m.nombre;
for (const gr of grupos) for (const [c, n] of Object.entries(gr.detalle || {})) nombres[c] ??= n;
// Unidad propia de una alternativa (por ejemplo huevo quebrado en unidades): la app pide la cantidad
const unidades = {};
for (const gr of grupos) Object.assign(unidades, gr.unidades || {});
const alternativasDe = (codigo) => {
  const set = new Set();
  for (const gr of grupos)
    if (gr.codigos.includes(codigo)) gr.codigos.forEach((c) => c !== codigo && set.add(c));
  return [...set].map((c) => ({
    codigo: c,
    nombre: nombres[c] || c,
    ...(unidades[c] ? { unidad: unidades[c] } : {}),
  }));
};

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
      ...(alternativasDe(m.codigo).length ? { alternativas: alternativasDe(m.codigo) } : {}),
    })),
  })),
  decorados: g.decorados.filter(enUso).map((x) => ({
    codigo: x.codigo,
    nombre: x.nombre,
    porBandeja: x.unidadesPorBandeja ?? null,
    consume: (x.consume || []).map((c) => ({
      codigo: c.codigo,
      nombre: c.nombre,
      porUnidad: c.porUnidad,
    })),
  })),
  pt: g.pt.filter(enUso).map((x) => ({
    codigo: x.codigo,
    nombre: x.nombre,
    bolsasPorCaja: x.bolsasPorCaja ?? null,
  })),
};
writeFileSync('src/galletasCatalogo.json', `${JSON.stringify(catalogo, null, 1)}\n`);
console.log(
  `granel ${catalogo.granel.length}, decorados ${catalogo.decorados.length}, PT ${catalogo.pt.length}`
);
