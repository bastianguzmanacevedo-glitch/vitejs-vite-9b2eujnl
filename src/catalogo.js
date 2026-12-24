import {
  CheckCircle,
  ClipboardCheck,
  FileCheck,
  Package,
  RefreshCw,
  Wheat,
} from 'lucide-react';

// --- CATÁLOGO DE PRODUCCIÓN EL ESPIGAL ---
export const CATALOGO_PAN = {
  Coliza: ['Peruana'],
  'Ciabatta coctail': ['Mini Ciabatta', 'Mini Toscano', 'Mini Cebolla'],
  'Ciabatta grande': ['Blanca', 'Cebolla'],
  Fogaccia: ['Cebolla', 'Mini cebolla'],
  'Panes de campo': ['Blanco', 'Integral', 'Integral linaza'],
  Hogazas: ['Integral linaza', 'Aceituna', 'Blanca semillas', 'Multigrano'],
  Moldes: ['Integral linaza', 'Maravilla', 'Amapola', 'Calabaza'],
  'Moldes premium': ['Multisemillas', 'Fibra', 'Proteína', 'Low Gi', 'Cinnamon'],
  Pruebas: ['Otros'],
};

export const ETAPAS = [
  {
    id: 1,
    name: 'Bodega',
    icon: Wheat,
    description: 'Despacho de materias primas por carro',
  },
  {
    id: 2,
    name: 'Amasado',
    icon: RefreshCw,
    description: 'Batea, mezcladora y amasado',
  },
  {
    id: 3,
    name: 'Horneado',
    icon: CheckCircle,
    description: 'Fermentación y horneado de lotes',
  },
  {
    id: 4,
    name: 'Packing',
    icon: Package,
    description: 'Envasado y congelado final',
  },
  {
    id: 5,
    name: 'Control de calidad',
    icon: ClipboardCheck,
    description: 'Revisión final de calidad',
  },
  {
    id: 6,
    name: 'Control SAP',
    icon: FileCheck,
    description: 'N° de OF PT y foto definitiva, lo ingresa el administrador',
    soloAdmin: true,
  },
];

// Etapas en las que la materia prima ya salió de bodega
export const ETAPAS_POSTERIORES = ETAPAS.filter((e) => e.id > 1).map(
  (e) => e.name
);

// Desde Amasado la OT ya se fabricó
export const ETAPAS_FABRICADA = ETAPAS_POSTERIORES;

// Estas categorías se cuentan en latas; todas las demás, en unidades.
export const CATEGORIAS_EN_LATAS = [
  'Coliza',
  'Ciabatta coctail',
  'Ciabatta grande',
  'Fogaccia',
];

// Panes por caja según las listas de materiales de SAP (24-12-2026). Si SAP
// cambia una lista, hay que cambiarla aquí. Clave: categoría|variedad
export const UNIDADES_POR_CAJA = {
  'Coliza|Peruana': 81,
  'Ciabatta coctail|Mini Ciabatta': 82,
  'Ciabatta coctail|Mini Toscano': 82,
  'Ciabatta coctail|Mini Cebolla': 90,
  'Ciabatta grande|Blanca': 38,
  'Ciabatta grande|Cebolla': 36,
  'Fogaccia|Mini cebolla': 125,
  'Fogaccia|Cebolla': 42,
  'Panes de campo|Blanco': 9,
  'Panes de campo|Integral': 9,
  'Panes de campo|Integral linaza': 9,
  'Hogazas|Integral linaza': 10,
  'Hogazas|Aceituna': 8,
  'Hogazas|Blanca semillas': 8,
  'Hogazas|Multigrano': 8,
  'Moldes|Integral linaza': 10,
  'Moldes|Maravilla': 10,
  'Moldes|Amapola': 10,
  'Moldes|Calabaza': 10,
  'Moldes premium|Multisemillas': 10,
  'Moldes premium|Fibra': 10,
  'Moldes premium|Proteína': 10,
  'Moldes premium|Low Gi': 10,
  'Moldes premium|Cinnamon': 18,
};

// Panes por lata. Las Fogaccias son los mismos panes que las Ciabattas de
// cebolla (solo cambia el nombre, por pedido de Tottus)
export const UNIDADES_POR_LATA = {
  'Coliza|Peruana': 30,
  'Ciabatta coctail|Mini Ciabatta': 56,
  'Ciabatta coctail|Mini Toscano': 56,
  'Ciabatta coctail|Mini Cebolla': 56,
  'Ciabatta grande|Blanca': 20,
  'Ciabatta grande|Cebolla': 20,
  'Fogaccia|Mini cebolla': 56,
  'Fogaccia|Cebolla': 20,
};

// Mismo pan con otro nombre por pedido del cliente: Packing guarda sus sobrantes
// mezclados y puede usar los de uno en una OT del otro
const MISMO_PAN = [
  ['Ciabatta coctail|Mini Cebolla', 'Fogaccia|Mini cebolla'],
  ['Ciabatta grande|Cebolla', 'Fogaccia|Cebolla'],
];

// Todos los nombres de ese pan ('categoría|variedad'), incluido el propio
export const nombresDelPan = (pan) => {
  const clave = `${pan.categoria}|${pan.variedad}`;
  return MISMO_PAN.find((g) => g.includes(clave)) || [clave];
};

export const COLOR_ETAPA = {
  Bodega: 'bg-blue-50 text-blue-700 border-blue-200',
  Amasado: 'bg-amber-50 text-amber-700 border-amber-200',
  Horneado: 'bg-orange-50 text-orange-700 border-orange-200',
  Packing: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  'Control SAP': 'bg-sky-50 text-sky-700 border-sky-200',
  'Control de calidad': 'bg-violet-50 text-violet-700 border-violet-200',
};

// Fecha local AAAA-MM-DD
export const isoLocal = (d) => {
  const mes = String(d.getMonth() + 1).padStart(2, '0');
  const dia = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mes}-${dia}`;
};

// Rango de fechas de calendario: hoy, esta semana (desde el lunes) o este mes,
// siempre hasta hoy.
export const rangoPreset = (preset) => {
  const hoy = new Date();
  const h = isoLocal(hoy);
  if (preset === 'semana') {
    const lunes = new Date(hoy);
    lunes.setDate(hoy.getDate() - ((hoy.getDay() + 6) % 7));
    return [isoLocal(lunes), h];
  }
  if (preset === 'mes') {
    return [isoLocal(new Date(hoy.getFullYear(), hoy.getMonth(), 1)), h];
  }
  return [h, h];
};

// Día de un registro: la hora del servidor o, si aún no llega, la del teléfono
export const fechaRegistro = (ot) => {
  if (ot.createdAt?.toDate) return isoLocal(ot.createdAt.toDate());
  const m = /^(\d{1,2})-(\d{1,2})-(\d{4})$/.exec(ot.fechaStr || '');
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return isoLocal(new Date());
};

// Control de calidad: Yara, Katherine Núñez (Katy) y Carolina (Caro). En
// Horneado entran con la contraseña y pueden corregir unidades y marcar rechazos.
export const esPersonaCalidad = (nombre) =>
  /^(yara|katy|kathy|katherine|katherin|katerine|catherine|caro|carolina)\b/.test(
    String(nombre || '')
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .trim()
  );

export const RESULTADOS_CALIDAD = {
  aprobada: 'Sin rechazo',
  parcial: 'Rechazo parcial',
  seleccion: 'Para selección',
  rechazada: 'Rechazada al 100%',
};

// Rechazo parcial con el resto para selección (las dos mermas a la vez)
export const textoCalidadHorno = (ot, tipo = ot.tipoCantidad || 'unidades') =>
  ot.resultadoCalidad === 'parcial'
    ? `${ot.unidadesRechazadas} ${tipo} rechazadas${ot.paraSeleccion ? ' y resto para selección' : ''}`
    : RESULTADOS_CALIDAD[ot.resultadoCalidad];

// La OT quedó (toda o el resto) para selección: Packing anota las mermas
export const quedaParaSeleccion = (ot) =>
  ot?.resultadoCalidad === 'seleccion' ||
  (ot?.resultadoCalidad === 'parcial' && !!ot?.paraSeleccion);

export const textoProduccion = (ot, { conCalidad = true } = {}) => {
  const partes = [];
  const tipo = ot.tipoCantidad || 'unidades';
  if (ot.cantidadProducida != null) {
    partes.push(`${ot.cantidadProducida} ${tipo}`);
  }
  if (ot.horneado) partes.push('Horneado');
  if (conCalidad && ot.cantidadCorregida != null) {
    partes.push(`corregido a ${ot.cantidadCorregida} ${tipo}`);
  }
  if (!conCalidad) {
    // Sin liberación en horno ni mermas
  } else if (ot.resultadoCalidad === 'parcial') {
    partes.push(textoCalidadHorno(ot, tipo));
  } else if (ot.resultadoCalidad === 'seleccion') {
    partes.push('para selección');
  } else if (ot.resultadoCalidad === 'rechazada') {
    partes.push('rechazada al 100%');
  }
  if (ot.cantidadTotal != null) {
    partes.push(`${ot.cantidadTotal} ${ot.tipoCantidadTotal || tipo}`);
  }
  if (ot.cajas != null) partes.push(`${ot.cajas} cajas`);
  if (conCalidad && ot.mermas != null) partes.push(`${ot.mermas} mermas`);
  if (ot.ofPT) partes.push(`OF PT ${ot.ofPT}`);
  return partes.join(' / ');
};

// --- PACKING CON VARIOS CARROS ---
// Un carro está completo cuando ya tiene su cantidad y sus cajas
export const carroCompleto = (c) => c.cantidad != null && c.cajas != null;

// Carros que faltan por empacar en un registro de Packing
export const carrosPendientes = (ot) =>
  ot?.carrosCompletos === false
    ? (ot.carros || []).filter((c) => !carroCompleto(c))
    : [];

export const textoFaltaCarros = (ot) => {
  const pendientes = carrosPendientes(ot);
  return pendientes.length
    ? `Falta carro ${pendientes.map((c) => c.numero).join(' y ')}`
    : '';
};

// Totales del registro de Packing a partir de sus carros
export const resumenCarros = (carros, tipo) => {
  const completos = carros.filter(carroCompleto);
  return {
    cajas: completos.reduce((a, c) => a + c.cajas, 0),
    cantidadTotal: completos.reduce((a, c) => a + c.cantidad, 0),
    tipoCantidadTotal: tipo,
    carrosCompletos: completos.length === carros.length,
    batches: carros.map((c) => c.numero).join('-'),
  };
};
