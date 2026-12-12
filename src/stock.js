// Cálculos de stock sobre los datos que sube Sapi desde SAP (colección inventario):
//  - inventario/actual: materias primas, con porEmitir (MP de OF abiertas que SAP aún no descuenta)
//  - inventario/pt: cajas de producto terminado
import { useEffect, useMemo, useState } from 'react';
import { collection, doc, onSnapshot, query, where } from 'firebase/firestore';
import { COL_GALLETAS, COL_INVENTARIO, COL_OTS, COL_PLANIFICACION, db } from './firebase';
import { isoLocal } from './catalogo';

const redondear = (n) => Math.round(n * 10000) / 10000;
const haceDias = (n) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return isoLocal(d);
};

// --- LECTURAS ---
export const useDocInventario = (id) => {
  const [estado, setEstado] = useState({ datos: null, cargando: true, error: false });
  useEffect(
    () =>
      onSnapshot(
        doc(db, COL_INVENTARIO, id),
        (snap) =>
          setEstado({ datos: snap.exists() ? snap.data() : null, cargando: false, error: false }),
        (err) => {
          console.error(`Error al leer inventario/${id}:`, err);
          setEstado({ datos: null, cargando: false, error: true });
        }
      ),
    [id]
  );
  return estado;
};

// Une varias consultas en tiempo real. `listo` recién cuando todas respondieron:
// así no se muestra un stock a medio calcular.
const useConsultas = (clave, crear) => {
  const [estado, setEstado] = useState({ clave: null, docs: [], listo: false, error: false });
  useEffect(() => {
    if (clave == null) return undefined;
    const consultas = crear();
    if (!consultas.length) {
      setEstado({ clave, docs: [], listo: true, error: false });
      return undefined;
    }
    const partes = consultas.map(() => null);
    const bajas = consultas.map((q, i) =>
      onSnapshot(
        q,
        (snap) => {
          partes[i] = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
          if (partes.every(Boolean)) {
            setEstado({ clave, docs: partes.flat(), listo: true, error: false });
          }
        },
        (err) => {
          console.error('Error al leer datos para el stock:', err);
          setEstado({ clave, docs: [], listo: false, error: true });
        }
      )
    );
    return () => bajas.forEach((b) => b());
    // `crear` depende solo de `clave`
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clave]);
  return estado.clave === clave ? estado : { docs: [], listo: false, error: false };
};

const POR_CONSULTA = 30; // máximo de valores de un "in" en Firestore
const trozos = (lista) => {
  const r = [];
  for (let i = 0; i < lista.length; i += POR_CONSULTA) r.push(lista.slice(i, i + POR_CONSULTA));
  return r;
};
const useDocsDeOts = (col, ots) =>
  useConsultas(ots ? [...new Set(ots.map(String))].sort().join(',') : null, () =>
    trozos([...new Set(ots.map(String))].sort()).map((p) =>
      query(collection(db, col), where('otNumber', 'in', p))
    )
  );
const useGalletasDesde = (desde) =>
  useConsultas(desde, () => [query(collection(db, COL_GALLETAS), where('fecha', '>=', desde))]);

// --- MATERIAS PRIMAS: LO QUE QUEDARÁ EN SAP ---
// Reparte lo que una OF aún no emite entre el código de SAP y el que Bodega
// eligió en la app. Las líneas omitidas (sin stock) no se descuentan.
const repartir = (cantidad, codigo, lineas) => {
  const propias = lineas.filter((l) => l.codigo === codigo);
  const pendientes = propias.filter((l) => !l.emitido);
  const base = pendientes.length ? pendientes : propias;
  const suma = base.reduce((a, l) => a + (Number(l.cantidad) || 0), 0);
  if (!base.length || !suma) return [{ codigo, cantidad }];
  return base
    .filter((l) => !l.omitida)
    .map((l) => ({
      codigo: l.codigoElegido || codigo,
      nombre: l.codigoElegido ? l.nombreElegido : l.nombre,
      cantidad: (cantidad * (Number(l.cantidad) || 0)) / suma,
      cambio: l.codigoElegido ? codigo : null,
    }));
};

export const calcularProyeccion = ({ articulos, dosificadas, planes, galletas, emitidas }) => {
  const porCodigo = new Map(articulos.map((a) => [a.codigo, a]));
  const almacenDe = (codigo, sugerido) => {
    const alms = porCodigo.get(codigo)?.almacenes || [];
    if (sugerido && (!alms.length || alms.some((w) => w.almacen === sugerido))) return sugerido;
    return [...alms].sort((a, b) => b.cantidad - a.cantidad)[0]?.almacen || sugerido || null;
  };
  const res = new Map();
  const restar = (codigo, nombre, almacen, cantidad, origen, nota) => {
    if (!cantidad) return;
    if (!res.has(codigo)) res.set(codigo, { dosificado: 0, porAlmacen: {}, detalle: [], nombre });
    const r = res.get(codigo);
    r.dosificado = redondear(r.dosificado + cantidad);
    r.porAlmacen[almacen] = redondear((r.porAlmacen[almacen] || 0) + cantidad);
    r.detalle.push({ origen, almacen, cantidad: redondear(cantidad), nota });
  };
  const lineasDe = new Map(planes.map((p) => [String(p.otNumber), p.ingredientes || []]));
  for (const a of articulos) {
    for (const e of a.porEmitir || []) {
      const ot = String(e.ot);
      if (!dosificadas.has(ot)) continue;
      for (const p of repartir(Number(e.cantidad) || 0, a.codigo, lineasDe.get(ot) || [])) {
        restar(
          p.codigo,
          p.nombre || a.nombre,
          p.cambio ? almacenDe(p.codigo, e.almacen) : e.almacen,
          p.cantidad,
          `OT ${ot}`,
          p.cambio ? `en vez de ${p.cambio}` : null
        );
      }
    }
  }
  for (const g of galletas) {
    if (g.puesto !== 'Dosificación' || emitidas.has(g.id)) continue;
    for (const m of g.materias || []) {
      const codigo = m.codigoElegido || m.codigo;
      restar(
        codigo,
        m.nombreElegido || m.nombre,
        almacenDe(codigo, null),
        Number(m.cantidadElegida ?? m.cantidad) || 0,
        `Galletas ${g.nombre} ${g.fechaStr}`,
        m.codigoElegido ? `en vez de ${m.codigo}` : null
      );
    }
  }
  return res;
};

// Inventario de SAP con lo dosificado sin descontar y lo que quedará
export const useInventarioProyectado = () => {
  const { datos, cargando, error } = useDocInventario('actual');
  const ots = useMemo(
    () =>
      datos
        ? [
            ...new Set(
              (datos.articulos || []).flatMap((a) => (a.porEmitir || []).map((e) => String(e.ot)))
            ),
          ]
        : null,
    [datos]
  );
  // Una OT con cualquier registro (Bodega o después) ya se dosificó
  const regs = useDocsDeOts(COL_OTS, ots);
  const dosificadas = useMemo(
    () => new Set(regs.docs.map((r) => String(r.otNumber))),
    [regs.docs]
  );
  const planes = useDocsDeOts(COL_PLANIFICACION, regs.listo ? [...dosificadas] : null);
  const galletas = useGalletasDesde(datos ? datos.galletasDesde || haceDias(30) : null);
  const listo = regs.listo && planes.listo && galletas.listo;

  const articulos = useMemo(() => {
    if (!datos) return [];
    const base = datos.articulos || [];
    const proy = listo
      ? calcularProyeccion({
          articulos: base,
          dosificadas,
          planes: planes.docs,
          galletas: galletas.docs,
          emitidas: new Set(datos.galletasEmitidas || []),
        })
      : new Map();
    const vacio = { dosificado: 0, porAlmacen: {}, detalle: [] };
    const conocidos = new Set(base.map((a) => a.codigo));
    // Se usó una materia prima que SAP no trae en el inventario: no se oculta
    const extra = [...proy.entries()]
      .filter(([c]) => !conocidos.has(c))
      .map(([codigo, p]) => ({
        codigo,
        nombre: p.nombre || codigo,
        grupo: 'Sin stock en SAP',
        unidad: '',
        total: 0,
        almacenes: [],
        lotes: [],
      }));
    return [...base, ...extra].map((a) => {
      const p = proy.get(a.codigo) || vacio;
      const total = Number(a.total) || 0;
      const enSap = Object.fromEntries((a.almacenes || []).map((w) => [w.almacen, w.cantidad]));
      const alms = [...new Set([...Object.keys(enSap), ...Object.keys(p.porAlmacen)])].sort();
      return {
        ...a,
        total,
        dosificado: p.dosificado,
        quedara: redondear(total - p.dosificado),
        detalleDosificado: p.detalle,
        porAlmacen: alms.map((almacen) => ({
          almacen,
          sap: enSap[almacen] || 0,
          dosificado: p.porAlmacen[almacen] || 0,
          quedara: redondear((enSap[almacen] || 0) - (p.porAlmacen[almacen] || 0)),
        })),
      };
    });
  }, [datos, listo, dosificadas, planes.docs, galletas.docs]);

  return {
    datos,
    articulos,
    cargando,
    error: error || regs.error || planes.error || galletas.error,
    proyeccionLista: listo,
  };
};

// --- PRODUCTO TERMINADO ---
// Código PT de SAP de cada pan del catálogo (categoría|variedad)
export const CODIGO_PT = {
  'Coliza|Peruana': 'PT01.03.19',
  'Panes de campo|Blanco': 'PT02.01.119',
  'Panes de campo|Integral': 'PT02.01.120',
  'Panes de campo|Integral linaza': 'PT02.01.121',
  'Moldes|Amapola': 'PT05.10.102',
  'Moldes|Maravilla': 'PT05.10.103',
  'Moldes|Calabaza': 'PT05.10.104',
  'Moldes|Integral linaza': 'PT05.10.116',
  'Moldes premium|Fibra': 'PT05.10.105',
  'Moldes premium|Multisemillas': 'PT05.10.107',
  'Moldes premium|Proteína': 'PT05.10.109',
  'Moldes premium|Low Gi': 'PT05.10.111',
  'Moldes premium|Cinnamon': 'PT05.10.118',
  'Hogazas|Integral linaza': 'PT08.08.108',
  'Hogazas|Blanca semillas': 'PT08.08.110',
  'Hogazas|Multigrano': 'PT08.08.111',
  'Hogazas|Aceituna': 'PT08.08.115',
  'Ciabatta coctail|Mini Ciabatta': 'PT08.08.116',
  'Ciabatta coctail|Mini Toscano': 'PT08.08.117',
  'Ciabatta coctail|Mini Cebolla': 'PT08.08.121',
  'Ciabatta grande|Cebolla': 'PT08.08.122',
  'Ciabatta grande|Blanca': 'PT08.08.123',
  'Fogaccia|Mini cebolla': 'PT08.08.126',
  'Fogaccia|Cebolla': 'PT08.08.127',
};

// Una OT empacada falta en SAP si no está en otConPT ni tiene Control SAP
export const calcularPT = ({ datos, packing, conControlSap, galletas }) => {
  const conPT = new Set((datos.otConPT || []).map(String));
  const galletasConPT = new Set(datos.galletasConPT || []);
  const pendientes = new Map();
  const sumar = (codigo, nombre, fila) => {
    if (!fila.cajas) return;
    if (!pendientes.has(codigo)) pendientes.set(codigo, { nombre, filas: [] });
    pendientes.get(codigo).filas.push(fila);
  };
  for (const r of packing) {
    const ot = String(r.otNumber);
    if (conPT.has(ot) || conControlSap.has(ot)) continue;
    const clave = `${r.categoria}|${r.variedad}`;
    sumar(CODIGO_PT[clave] || `Sin código: ${clave}`, `${r.categoria} ${r.variedad}`, {
      origen: `OT ${ot}`,
      cajas: Number(r.cajas) || 0,
      fecha: r.fechaStr,
    });
  }
  for (const g of galletas) {
    if (g.puesto !== 'PT' || galletasConPT.has(g.id)) continue;
    sumar(g.codigo, g.nombre, {
      origen: 'Galletas',
      cajas: Number(g.cajas) || 0,
      fecha: g.fechaStr,
    });
  }
  // 'informe': ICE STAR sale de su informe. 'sap06': ya se hace el traslado 04 -> 06 en SAP
  const porTraslado = datos.modoIceStar === 'sap06';
  const base = datos.articulos || [];
  const conocidos = new Set(base.map((a) => a.codigo));
  const extra = [...pendientes.entries()]
    .filter(([c]) => !conocidos.has(c))
    .map(([codigo, p]) => ({ codigo, nombre: p.nombre, sap04: 0, sap06: 0, iceStar: null }));
  return [...base, ...extra].map((a) => {
    const filas = pendientes.get(a.codigo)?.filas || [];
    const empacado = filas.reduce((s, f) => s + f.cajas, 0);
    const iceStar = porTraslado ? a.sap06 || 0 : a.iceStar?.disponible || 0;
    // Con el traslado a medias, SAP reparte el stock entre 04 y 06: en modo
    // 'informe' se usa la suma para no restar dos veces lo ya trasladado
    const sapFabrica = porTraslado
      ? a.sap04 || 0
      : (a.sap04 || 0) + (a.sap06 || 0) - iceStar;
    return {
      ...a,
      empacado,
      filas,
      enFabrica: sapFabrica + empacado,
      enIceStar: iceStar,
      porCuadrar: sapFabrica < 0,
      sinCodigo: a.codigo.startsWith('Sin código'),
    };
  });
};

// Días 'DD-MM-AAAA' (como fechaStr) desde una fecha hasta hoy, máximo 30
const diasDesde = (iso) => {
  const dias = [];
  for (let i = 0; i < POR_CONSULTA; i += 1) {
    const f = haceDias(i);
    if (iso && f < iso) break;
    dias.push(f.split('-').reverse().join('-'));
  }
  return dias;
};

export const useInventarioPT = () => {
  const { datos, cargando, error } = useDocInventario('pt');
  const dias = useMemo(() => (datos ? diasDesde(datos.otConPTDesde) : null), [datos]);
  const packing = useConsultas(dias ? dias.join(',') : null, () =>
    dias.length
      ? [
          query(
            collection(db, COL_OTS),
            where('etapa', '==', 'Packing'),
            where('fechaStr', 'in', dias)
          ),
        ]
      : []
  );
  const candidatas = useMemo(() => {
    if (!packing.listo || !datos) return null;
    const conPT = new Set((datos.otConPT || []).map(String));
    return [...new Set(packing.docs.map((r) => String(r.otNumber)))].filter((o) => !conPT.has(o));
  }, [packing.listo, packing.docs, datos]);
  const regs = useDocsDeOts(COL_OTS, candidatas);
  const galletas = useGalletasDesde(
    datos ? datos.galletasDesde || datos.otConPTDesde || haceDias(30) : null
  );
  const listo = packing.listo && regs.listo && galletas.listo;
  const articulos = useMemo(
    () =>
      datos && listo
        ? calcularPT({
            datos,
            packing: packing.docs,
            conControlSap: new Set(
              regs.docs
                .filter((r) => r.etapa === 'Control SAP' && r.ofPT)
                .map((r) => String(r.otNumber))
            ),
            galletas: galletas.docs,
          })
        : [],
    [datos, listo, packing.docs, regs.docs, galletas.docs]
  );
  return {
    datos,
    articulos,
    cargando: cargando || (!!datos && !listo),
    error: error || packing.error || regs.error || galletas.error,
  };
};
