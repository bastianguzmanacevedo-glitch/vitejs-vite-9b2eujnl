import React, { useState, useEffect } from 'react';
import imageCompression from 'browser-image-compression';
import {
  collection,
  addDoc,
  query,
  serverTimestamp,
  where,
  getDocsFromServer,
  getDocFromServer,
  updateDoc,
  doc,
  runTransaction,
} from 'firebase/firestore';
import {
  ref,
  uploadString,
  getDownloadURL,
  deleteObject,
} from 'firebase/storage';
import {
  Camera,
  CheckCircle,
  ShieldCheck,
  User,
  ArrowRight,
  AlertTriangle,
  LogOut,
  ClipboardList,
  PackageSearch,
  Settings,
} from 'lucide-react';
import {
  CONTROLES_PANADERIA,
  CARPETA_FOTOS,
  COL_OTS,
  COL_PLANIFICACION,
  db,
  ES_PRUEBA,
  storage,
} from './firebase';
import { AdminLotes, PlanificacionBodega } from './Planificacion';
import Monitoreo from './Monitoreo';
import Inventario from './Inventario';
import InventarioPT from './InventarioPT';
import ConteosBodega from './ConteosBodega';
import Ajustes, {
  leerRecordado,
  guardarRecordado,
  recordarDesactivado,
} from './Ajustes';
import Tutorial, {
  CLAVE_CALIDAD_HORNO,
  marcarTutorialVisto,
  tutorialPendiente,
} from './Tutorial';
import {
  CATALOGO_PAN,
  CATEGORIAS_EN_LATAS,
  carroCompleto,
  ETAPAS,
  esPersonaCalidad,
  quedaParaSeleccion,
  resumenCarros,
  RESULTADOS_CALIDAD,
  textoCalidadHorno,
} from './catalogo';
import { DetalleCarrosPacking } from './CarrosPacking';
import {
  aplicarSobrantes,
  BloqueSobrantes,
  calcularSobrantes,
  conCalculo,
  errorSobrantes,
  hayDatosSobrantes,
  lotesDelPan,
  SaldoSobrantes,
  sobrantesVacio,
  textoSobrantesUsados,
  unidadesUsadas,
  useSobrantes,
} from './Sobrantes';
import { completarEtapasAnteriores, quitarAutomatico } from './autoEtapas';
import {
  batchVacio,
  ControlAmasado,
  ControlHorneo,
  datosControlAmasado,
  datosControlHorneo,
  errorControlAmasado,
  errorControlHorneo,
  horneoVacio,
  VerificacionHorneo,
} from './ControlesCalidad';
import Galletas, { GalletasAdmin } from './Galletas';

const Pestanas = ({ opciones, valor, onCambiar }) => (
  <div className="grid grid-cols-2 gap-1.5 p-1.5 bg-slate-200/60 rounded-2xl max-w-xl">
    {opciones.map(([id, texto]) => (
      <button
        key={id}
        type="button"
        onClick={() => onCambiar(id)}
        className={`py-2.5 px-2 rounded-xl text-sm font-bold transition-all ${
          valor === id ? 'bg-white text-amber-800 shadow-sm' : 'text-slate-500'
        }`}
      >
        {texto}
      </button>
    ))}
  </div>
);

// Contraseña numérica del Panel Administrador SAP (y de la etapa Control SAP)
const ADMIN_PIN = '2640';


// Nombre de operario: solo letras (con tildes y ñ) y espacios, mínimo 2 letras
const NOMBRE_VALIDO = /^\p{L}[\p{L} ]*\p{L}$/u;

// N° de carro: números, o varios carros separados por guion (ej. 03-02)
const FORMATO_CARRO = /^\d+(-\d+)*$/;

// --- Packing con doble carro ---
const ES_ENTERO = /^\d+$/;
// Una OT sale como máximo en 3 carros. Un carro lleva como máximo 20 latas
// o 180 unidades, y la OT completa, 54 latas o 540 unidades.
const MAX_CARROS = 3;
const MAX_POR_CARRO = { latas: 20, unidades: 180 };
const MAX_POR_OT = { latas: 54, unidades: 540 };
const errorCantidadCarro = (valor, tipo, { total = false } = {}) => {
  const v = String(valor ?? '').trim();
  if (v === '' || !ES_ENTERO.test(v)) return '';
  const t = tipo === 'latas' ? 'latas' : 'unidades';
  const max = (total ? MAX_POR_OT : MAX_POR_CARRO)[t];
  if (Number(v) <= max) return '';
  return total
    ? `Cantidad errónea: una OT lleva como máximo ${max} ${t} (${MAX_CARROS} carros)`
    : `Cantidad errónea: un carro lleva como máximo ${max} ${t}`;
};
// Total de varios carros de la misma OT
const errorTotalOt = (cantidades, tipo) =>
  errorCantidadCarro(
    String(cantidades.reduce((a, c) => a + Number(c || 0), 0)),
    tipo,
    { total: true }
  );
const AvisoCantidad = ({ valor, tipo, total }) => {
  const error = errorCantidadCarro(valor, tipo, { total });
  return error ? (
    <p className="text-xs font-bold text-red-600 mt-1">{error}</p>
  ) : null;
};
// Aviso del total de una lista de carros [{ cantidad }]
const AvisoTotal = ({ lista, tipo }) => {
  const error = errorTotalOt(lista.map((c) => c.cantidad), tipo);
  return error ? <p className="text-xs font-bold text-red-600">{error}</p> : null;
};
// Agrega o quita el tercer carro de una lista de carros [{ carro, cantidad }]
const BotonTercerCarro = ({ lista, cambiar }) =>
  lista.length < MAX_CARROS ? (
    <button
      type="button"
      onClick={() => cambiar((l) => [...l, { carro: '', cantidad: '' }])}
      className="text-xs font-bold text-amber-700 hover:text-amber-900"
    >
      + Agregar tercer carro
    </button>
  ) : (
    <button
      type="button"
      onClick={() => cambiar((l) => l.slice(0, 2))}
      className="text-xs font-bold text-red-500 hover:text-red-700"
    >
      Quitar tercer carro
    </button>
  );
const carroPkVacio = (numero = '') => ({ numero, cantidad: '', cajas: '' });
const carroPkLleno = (c) =>
  String(c.cantidad).trim() !== '' && String(c.cajas).trim() !== '';
// Un carro se completa entero (cantidad y cajas) o se deja en blanco para después.
// La cantidad viene de Amasado (c.fija); solo se escribe si Amasado no la tiene.
// Cajas puede ser 0: carro mermado entero.
const errorCarroPk = (c, i) => {
  const nombre = c.numero ? `carro ${c.numero}` : `carro ${i + 1}`;
  const cantidad = String(c.cantidad).trim();
  const cajas = String(c.cajas).trim();
  if (cajas === '' && (cantidad === '' || c.fija)) return '';
  if (cantidad === '') return `Ingresa la cantidad del ${nombre}`;
  if (cajas === '') return `Ingresa las cajas del ${nombre}`;
  if (!c.fija && (!ES_ENTERO.test(cantidad) || Number(cantidad) <= 0)) {
    return `La cantidad del ${nombre} debe ser un número entero mayor que 0`;
  }
  if (!ES_ENTERO.test(cajas)) {
    return `Las cajas del ${nombre} deben ser un número entero (0 si se mermó el carro entero)`;
  }
  return '';
};

const claveUltimaVariedad = (etapa) => `espigal_ultima_variedad_${etapa}`;

const leerUltimaVariedad = (etapa) => {
  try {
    return JSON.parse(localStorage.getItem(claveUltimaVariedad(etapa))) || {};
  } catch {
    return {};
  }
};

const guardarUltimaVariedad = (etapa, categoria, variedad) => {
  try {
    localStorage.setItem(
      claveUltimaVariedad(etapa),
      JSON.stringify({ categoria, variedad })
    );
  } catch {
    // Sin almacenamiento disponible: la selección dura hasta salir de la app.
  }
};

const BannerPrueba = () =>
  ES_PRUEBA ? (
    <div className="bg-violet-700 text-white text-center text-xs font-bold py-2 px-4">
      COPIA DE PRUEBA: los datos de aquí no afectan a la app oficial
    </div>
  ) : null;

const ESTILO_INPUT =
  'w-full px-4 py-3 rounded-xl border border-slate-200 text-sm font-medium bg-slate-50 focus:bg-white focus:ring-2 focus:ring-amber-500 transition-all';
const ESTILO_LABEL =
  'block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5';

const MSJ_SIN_CONEXION =
  'No se pudo buscar la OT: revisa la señal o el WiFi y vuelve a escribir el número.';

const AvisoSinConexion = () => (
  <div className="p-4 bg-red-50 border border-red-200 text-red-800 text-sm rounded-2xl flex items-center gap-3">
    <AlertTriangle className="w-5 h-5 shrink-0 text-red-600" />
    {MSJ_SIN_CONEXION}
  </div>
);

// Datos que la OT trae de Amasado (y de Horneado), para no volver a escribirlos
const TarjetaOt = ({ info, amasado, horneado, packing, origen, resumenCalidad }) => {
  if (!info) {
    return (
      <p className="text-xs text-slate-400 font-medium -mt-2">
        Al ingresar la OT aparecerán la variedad, el carro y lo producido en
        Amasado.
      </p>
    );
  }
  if (info.cargando) {
    return (
      <p className="text-xs text-slate-400 font-medium -mt-2">Buscando la OT...</p>
    );
  }
  if (info.error) return <AvisoSinConexion />;
  if (!origen) {
    return (
      <div className="p-4 bg-amber-50 border border-amber-200 text-amber-900 text-sm rounded-2xl flex items-center gap-3">
        <AlertTriangle className="w-5 h-5 shrink-0 text-amber-600" />
        No se encontró esta OT en Amasado ni en la planificación. Revisa el
        número y, si está bien, elige el pan de la OT.
      </div>
    );
  }
  const tipo = CATEGORIAS_EN_LATAS.includes(origen.categoria)
    ? 'latas'
    : 'unidades';
  const filas = [
    ['Variedad', `${origen.categoria} · ${origen.variedad}`],
    ['N° de carro', amasado?.batches || '—'],
    [
      tipo === 'latas' ? 'Latas en Amasado' : 'Unidades en Amasado',
      amasado?.cantidadProducida ?? '—',
    ],
  ];
  if (amasado?.carros?.length > 1) {
    filas.push([
      'Por carro',
      amasado.carros
        .map((c) => `Carro ${c.carro}: ${c.cantidad ?? 'pendiente'}`)
        .join(' · '),
    ]);
  }
  if (horneado?.cantidadCorregida != null) {
    filas.push([
      'Corregido en horno',
      `${horneado.cantidadCorregida} ${tipo}`,
    ]);
  }
  if (packing?.sobrantesUsados?.length) {
    filas.push(['Incluye sobrantes', textoSobrantesUsados(packing)]);
  }
  if (packing?.mermas != null && !resumenCalidad) {
    filas.push(['Mermas en Packing', `${packing.mermas} ${tipo}`]);
  }
  // Lo liberado en horno: lo producido menos lo rechazado por calidad
  const resultado = horneado?.resultadoCalidad;
  const producidas = horneado?.cantidadCorregida ?? amasado?.cantidadProducida;
  const rechazadasHorno =
    resultado === 'parcial'
      ? horneado.unidadesRechazadas || 0
      : resultado === 'rechazada'
      ? producidas ?? 0
      : 0;
  let liberadas;
  if (!resultado) liberadas = 'Sin liberación en horno';
  else if (producidas == null) liberadas = '—';
  else {
    liberadas = `${Math.max(producidas - rechazadasHorno, 0)} ${tipo}`;
    if (quedaParaSeleccion(horneado)) liberadas += ' (para selección)';
  }
  const tituloLiberadas =
    tipo === 'latas' ? 'Latas liberadas' : 'Unidades liberadas';
  if (resultado) {
    filas.push([
      'Calidad en horno',
      textoCalidadHorno(horneado, tipo),
    ]);
    // Al lado de la calidad en horno (Control de calidad la muestra abajo)
    if (!resumenCalidad) filas.push([tituloLiberadas, liberadas]);
  }
  // Control de calidad (etapa 5): resumen de lo liberado y lo mermado
  if (resumenCalidad) {
    const mermasPacking = packing?.mermas ?? 0;
    const totalMermas = rechazadasHorno + mermasPacking;
    const detalleMermas =
      rechazadasHorno && mermasPacking
        ? ` (horno ${rechazadasHorno} + packing ${mermasPacking})`
        : rechazadasHorno
        ? ' (horno)'
        : mermasPacking
        ? ' (packing)'
        : '';
    filas.push([tituloLiberadas, liberadas]);
    filas.push([
      tipo === 'latas' ? 'Latas mermadas' : 'Unidades mermadas',
      `${totalMermas} ${tipo}${detalleMermas}`,
    ]);
  }
  return (
    <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50">
      {!amasado && (
        <p className="text-xs font-bold text-amber-700 mb-2">
          Aún no está registrada en Amasado: la variedad viene de la
          planificación.
        </p>
      )}
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
        {filas.map(([titulo, valor]) => (
          <div
            key={titulo}
            className={
              titulo === 'Variedad'
                ? 'col-span-2'
                : titulo === 'Calidad en horno'
                ? 'col-start-1'
                : ''
            }
          >
            <dt className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
              {titulo}
            </dt>
            <dd className="text-sm font-black text-slate-800">{valor}</dd>
          </div>
        ))}
      </dl>
      {packing?.carros?.length > 1 && (
        <div className="mt-3">
          <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
            Packing por carro
          </p>
          <DetalleCarrosPacking ot={packing} />
        </div>
      )}
    </div>
  );
};

export default function App() {
  const [session, setSession] = useState(null);

  // Formulario Operario
  const [numOt, setNumOt] = useState('');
  const [categoriaSel, setCategoriaSel] = useState('');
  const [variedadSel, setVariedadSel] = useState('');
  const [batchCount, setBatchCount] = useState('1');
  const [cantidadProducida, setCantidadProducida] = useState('');
  // Amasado con doble carro: segundo carro de la misma OT
  const [dobleCarro, setDobleCarro] = useState(false);
  const [carro2, setCarro2] = useState('');
  const [cantidad2, setCantidad2] = useState('');
  // Tercer carro (OT con mucho sobrante, por ejemplo en producción nocturna)
  const [tercerCarro, setTercerCarro] = useState(false);
  const [carro3, setCarro3] = useState('');
  const [cantidad3, setCantidad3] = useState('');
  // Packing con doble carro: N°, cantidad y cajas de cada carro
  const [carrosPk, setCarrosPk] = useState(() => [carroPkVacio(), carroPkVacio()]);
  const [tipoPk, setTipoPk] = useState('unidades');
  // Packing ya registrado: agregar otro carro (doble carro que no se anotó antes)
  const [agregaPk, setAgregaPk] = useState(false);
  const [nuevoPk, setNuevoPk] = useState(() => carroPkVacio());
  // Si el Packing guardado era de un solo carro, se completa su N° y cantidad
  const [carro1Pk, setCarro1Pk] = useState({ numero: '', cantidad: '' });
  const [cajas, setCajas] = useState('');
  const [ofPT, setOfPT] = useState('');
  const [rechazada100, setRechazada100] = useState(false);
  // Control de calidad: rechazo parcial con las unidades mermadas (control final)
  const [rechazoParcial, setRechazoParcial] = useState(false);
  const [mermasCC, setMermasCC] = useState('');
  const [horneadoOk, setHorneadoOk] = useState(false);
  const [cantidadCorregida, setCantidadCorregida] = useState('');
  const [resultadoCalidad, setResultadoCalidad] = useState('aprobada');
  const [unidadesRechazadas, setUnidadesRechazadas] = useState('');
  // Rechazo parcial con el resto para selección (las dos opciones a la vez)
  const [paraSeleccion, setParaSeleccion] = useState(false);
  // Calidad en horno: N° de carro (lo puede corregir si Amasado lo ingresó mal)
  const [carroHorno, setCarroHorno] = useState('');
  // Calidad (en horno o etapa 5): doble carro que Amasado olvidó registrar
  const [dobleCorr, setDobleCorr] = useState(false);
  const [carrosCorr, setCarrosCorr] = useState([
    { carro: '', cantidad: '' },
    { carro: '', cantidad: '' },
  ]);
  const [mermas, setMermas] = useState('');
  // Packing: sobrantes que quedan de la OT y lotes de sobrantes que se usan
  const [sobrantes, setSobrantes] = useState(sobrantesVacio);
  // Hojas de calidad en la app: control de amasado (P04-R13, por batch),
  // control de horneo (P04-R18) y su verificación por calidad en horno
  const [controlAmasado, setControlAmasado] = useState(() => [batchVacio()]);
  const [controlHorneo, setControlHorneo] = useState(horneoVacio);
  const [verifHorneoOk, setVerifHorneoOk] = useState(false);
  const [verifHorneoObs, setVerifHorneoObs] = useState('');
  // Datos de la OT física que faltan de etapas anteriores: Horneado ingresa los
  // de Amasado; Control de calidad, los de Amasado y Packing
  const [amFalta, setAmFalta] = useState(() => [
    { carro: '', cantidad: '' },
    { carro: '', cantidad: '' },
  ]);
  const [amFaltaDoble, setAmFaltaDoble] = useState(false);
  const [pkFaltaCajas, setPkFaltaCajas] = useState('');
  const [pkFaltaMermas, setPkFaltaMermas] = useState('');
  // Lo que ya se sabe de la OT ingresada (registros y planificación)
  const [infoOt, setInfoOt] = useState(null);
  const [fotoBase64, setFotoBase64] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Acceso
  // Nombre y puesto guardados en este teléfono (Ajustes del operario)
  const [recordado] = useState(leerRecordado);
  const [etapaLogin, setEtapaLogin] = useState(recordado?.etapa || '');
  const [nombreLogin, setNombreLogin] = useState(recordado?.nombre || '');
  const [pinEtapa, setPinEtapa] = useState('');
  const [loginError, setLoginError] = useState('');
  const [showPinAdmin, setShowPinAdmin] = useState(false);
  const [pinAdmin, setPinAdmin] = useState('');
  const [pinError, setPinError] = useState('');

  // Pestañas: Bodega (registrar / planificacion), Admin (monitoreo / lotes / inventario)
  const [vistaBodega, setVistaBodega] = useState('planificacion');
  const [vistaPacking, setVistaPacking] = useState('registrar');
  // Inventario: en Bodega, conteos o stock; en el panel, materias primas o PT
  const [vistaStock, setVistaStock] = useState('conteos');
  const [inventarioAdmin, setInventarioAdmin] = useState('mp');
  const [vistaAdmin, setVistaAdmin] = useState('monitoreo');

  // Ajustes y modo oscuro (por dispositivo)
  const [showAjustes, setShowAjustes] = useState(false);
  // Tutorial de la etapa (solo la primera vez que la persona entra a ella)
  const [tutorial, setTutorial] = useState(null);
  useEffect(() => {
    setTutorial(null);
    if (session?.role !== 'operario') return;
    const clave = session.calidad ? CLAVE_CALIDAD_HORNO : session.etapa;
    let vigente = true;
    tutorialPendiente(session.user, clave).then((pendiente) => {
      if (vigente && pendiente) setTutorial(clave);
    });
    return () => {
      vigente = false;
    };
  }, [session]);
  const [oscuro, setOscuro] = useState(() =>
    document.documentElement.classList.contains('oscuro')
  );
  useEffect(() => {
    document.documentElement.classList.toggle('oscuro', oscuro);
    try {
      localStorage.setItem('espigal_modo_oscuro', oscuro ? '1' : '0');
    } catch {
      // Sin almacenamiento disponible: el modo dura hasta cerrar la app.
    }
  }, [oscuro]);

  const etapaActual = session?.etapa;
  const esControlSap = etapaActual === 'Control SAP';
  // Yara o Katy en Horneado: control de calidad en horno (con contraseña)
  const esCalidadHorno = etapaActual === 'Horneado' && !!session?.calidad;
  // Bodega y Amasado ingresan pan y carro; las etapas siguientes los toman de Amasado
  const pideCarro = etapaActual === 'Bodega' || etapaActual === 'Amasado';
  const usaDatosAmasado = !!etapaActual && !pideCarro;

  const infoVigente =
    infoOt && infoOt.otNumber === numOt.trim() ? infoOt : null;
  const regAmasado = infoVigente?.registros.find((r) => r.etapa === 'Amasado');
  const regHorneado = infoVigente?.registros.find((r) => r.etapa === 'Horneado');
  const regPacking = infoVigente?.registros.find((r) => r.etapa === 'Packing' && !r.registroAutomatico);
  // El Packing de la OT quedó con un carro pendiente: se completa ese registro
  const completarPacking =
    etapaActual === 'Packing' && regPacking?.carrosCompletos === false;
  // El Packing de la OT ya está completo: se le puede agregar otro carro
  const agregarPacking =
    etapaActual === 'Packing' && !!regPacking && !completarPacking;
  // Etapas anteriores sin datos (sin registro, o registro automático que aún
  // no los tiene): Horneado y Packing piden los de Amasado y Control de
  // calidad, los de Amasado y Packing. Están en la OT física.
  const otCargada = !!infoVigente && !infoVigente.cargando;
  const regPackingTodos = infoVigente?.registros.find((r) => r.etapa === 'Packing');
  const pideAmasado =
    otCargada &&
    (etapaActual === 'Horneado' ||
      etapaActual === 'Control de calidad' ||
      // Packing nuevo (no al completar o agregar carros a uno ya guardado)
      (etapaActual === 'Packing' && !regPacking)) &&
    (!regAmasado ||
      (regAmasado.registroAutomatico && regAmasado.cantidadProducida == null));
  const pidePacking =
    otCargada &&
    etapaActual === 'Control de calidad' &&
    (!regPackingTodos ||
      (regPackingTodos.registroAutomatico && regPackingTodos.cajas == null));
  // OT "Para selección" en el horno: Packing debe anotar al menos 1 merma
  const mermasObligatorias =
    etapaActual === 'Packing' && quedaParaSeleccion(regHorneado);
  // El Packing guardado no tiene detalle por carro (se registró con un carro)
  const convertirPacking = agregarPacking && !(regPacking.carros?.length > 0);
  // Packing no cuenta latas ni unidades: las de cada carro vienen de Amasado
  // (corregidas por calidad en horno, si las corrigió). null si no se saben.
  const cantidadDeCarro = (numero) => {
    const n = String(numero ?? '').trim();
    if (!n) return null;
    // Sin datos de Amasado: los que se copian de la OT física en este registro
    if (pideAmasado) {
      const c = (amFaltaDoble ? amFalta : amFalta.slice(0, 1)).find(
        (x) => x.carro && Number(x.carro) === Number(n)
      );
      return c && ES_ENTERO.test(String(c.cantidad).trim()) ? Number(c.cantidad) : null;
    }
    if (!regAmasado) return null;
    if (regAmasado.carros?.length) {
      const c = regAmasado.carros.find((x) => Number(x.carro) === Number(n));
      return c?.cantidad ?? null;
    }
    const nums = String(regAmasado.batches || '').split('-').filter(Boolean);
    if (nums.length === 1 && Number(nums[0]) === Number(n)) {
      return regHorneado?.cantidadCorregida ?? regAmasado.cantidadProducida ?? null;
    }
    return null;
  };
  const conCantidad = (c) => {
    const fija = cantidadDeCarro(c.numero);
    return fija == null ? c : { ...c, cantidad: String(fija), fija: true };
  };
  const carrosPkEf = carrosPk.map(conCantidad);
  const nuevoPkEf = conCantidad(nuevoPk);
  const cantidadCarro1Pk = cantidadDeCarro(carro1Pk.numero) ?? carro1Pk.cantidad;
  const datosOt =
    regAmasado ||
    infoVigente?.registros.find(
      (r) => r.categoria && r.categoria !== 'No especificada'
    ) ||
    (infoVigente?.plan?.categoria ? infoVigente.plan : null);

  // Pan de la planificación (Bodega y Amasado ya no lo eligen a mano)
  const planOt =
    infoVigente?.plan &&
    CATALOGO_PAN[infoVigente.plan.categoria]?.includes(infoVigente.plan.variedad)
      ? infoVigente.plan
      : null;
  // El pan se elige a mano solo si no se puede saber: en Bodega y Amasado,
  // cuando la OT no está en la planificación; en las etapas siguientes,
  // cuando tampoco hay registros con el pan (así nunca queda "No especificada")
  const elegirPanAMano =
    otCargada && !infoVigente.error && (pideCarro ? !planOt : !datosOt);

  const categoriaEfectiva = usaDatosAmasado ? datosOt?.categoria : categoriaSel;
  const tipoCantidad = CATEGORIAS_EN_LATAS.includes(categoriaEfectiva)
    ? 'latas'
    : 'unidades';
  // Moldes, panes de campo y hogazas se cuentan por unidad
  const esUnitario = tipoCantidad === 'unidades';

  const loginCalidadHorno =
    etapaLogin === 'Horneado' && esPersonaCalidad(nombreLogin);
  const loginRequierePin =
    ETAPAS.find((e) => e.name === etapaLogin)?.soloAdmin || loginCalidadHorno;

  // Al entrar a un puesto, recupera la última variedad usada en ese puesto
  useEffect(() => {
    setSuccessMsg('');
    setErrorMsg('');
    if (!etapaActual) return;
    // Las etapas siguientes no parten con un pan: lo toman de la OT o se
    // elige a mano cada vez
    const ultima = pideCarro ? leerUltimaVariedad(etapaActual) : {};
    const categoria = CATALOGO_PAN[ultima.categoria] ? ultima.categoria : '';
    setCategoriaSel(categoria);
    setVariedadSel(
      categoria && CATALOGO_PAN[categoria].includes(ultima.variedad)
        ? ultima.variedad
        : ''
    );
  }, [etapaActual]);

  // Sobrantes de Packing: lotes con saldo del mismo pan. Al cambiar la OT se
  // parte de cero, para no usar lotes elegidos para otro pan
  const { lotes: lotesSobrantes, estado: estadoSobrantes } = useSobrantes(
    session?.role === 'operario' && etapaActual === 'Packing'
  );
  const panSobrantes = datosOt || { categoria: categoriaSel, variedad: variedadSel };
  const sobrantesPan = lotesDelPan(lotesSobrantes, panSobrantes, numOt.trim());
  // OT ya empacada: se pueden anotar solo sus sobrantes, sin agregar un carro
  const soloSobrantes = agregarPacking && !agregaPk && hayDatosSobrantes(sobrantes);
  // Sobrantes calculados con las cajas. `carros` y `pk`: al completar un carro
  // pendiente, los de la última lectura del registro (otra sala pudo guardar)
  const rechazadasHorno = (producidas) =>
    regHorneado?.resultadoCalidad === 'parcial'
      ? regHorneado.unidadesRechazadas || 0
      : regHorneado?.resultadoCalidad === 'rechazada'
      ? producidas
      : 0;
  const calcularConCarros = (carros, pk) => {
    const producidas = carros.reduce((a, c) => a + Number(c.cantidad), 0);
    return calcularSobrantes({
      pan: panSobrantes,
      tipo: pk?.tipoCantidadTotal || tipoPk,
      producidas,
      rechazadas: rechazadasHorno(producidas),
      mermas: (pk?.mermas || 0) + Number(mermas || 0),
      usados:
        unidadesUsadas(sobrantes) +
        (pk?.sobrantesUsados || []).reduce((a, u) => a + u.cantidad, 0),
      cajas: carros.reduce((a, c) => a + Number(c.cajas), 0),
      anteriores: pk?.sobrantes || 0,
    });
  };
  // { calculo } o { espera: qué falta para calcular }; {} si se anota a mano
  const estadoCalculo = () => {
    if (etapaActual !== 'Packing' || !otCargada || infoVigente.error) return {};
    if (agregarPacking && !agregaPk) return {};
    // Sin panes por caja de este pan no hay cálculo
    const prueba = calcularSobrantes({
      pan: panSobrantes,
      tipo: tipoCantidad,
      producidas: 0,
      cajas: 0,
    });
    if (!prueba) return {};
    const entero = (v) => ES_ENTERO.test(String(v ?? '').trim());
    if (mermas !== '' && !entero(mermas)) return { espera: 'Revisa las mermas.' };
    if (mermasObligatorias && mermas === '' && !regPacking?.mermas) {
      return { espera: 'Ingresa las cajas y las mermas para calcularlos.' };
    }
    if (agregarPacking) {
      // Solo el carro nuevo: lo anterior ya se guardó con sus sobrantes
      if (!entero(nuevoPkEf.cantidad) || !entero(nuevoPkEf.cajas)) {
        return { espera: 'Ingresa las cajas para calcularlos.' };
      }
      return {
        calculo: calcularSobrantes({
          pan: panSobrantes,
          tipo: tipoPk,
          producidas: Number(nuevoPkEf.cantidad),
          mermas: Number(mermas || 0),
          usados: unidadesUsadas(sobrantes),
          cajas: Number(nuevoPkEf.cajas),
        }),
      };
    }
    if (dobleCarro || completarPacking) {
      if (!carrosPkEf.every((c) => entero(c.cantidad) && entero(c.cajas))) {
        return { espera: 'Se calculan al completar las cajas del último carro.' };
      }
      return { calculo: calcularConCarros(carrosPkEf, completarPacking ? regPacking : null) };
    }
    const producidas = pideAmasado
      ? amFalta[0].cantidad
      : regHorneado?.cantidadCorregida ?? regAmasado?.cantidadProducida;
    if (!entero(producidas)) return {};
    if (!entero(cajas)) return { espera: 'Ingresa las cajas para calcularlos.' };
    return {
      calculo: calcularSobrantes({
        pan: panSobrantes,
        tipo: tipoCantidad,
        producidas: Number(producidas),
        rechazadas: rechazadasHorno(Number(producidas)),
        mermas: Number(mermas || 0),
        usados: unidadesUsadas(sobrantes),
        cajas: Number(cajas),
      }),
    };
  };
  const { calculo: calculoSobrantes, espera } = estadoCalculo();
  // En latas el cálculo es solo una referencia: no se promete
  const esperaSobrantes = tipoCantidad === 'latas' ? '' : espera;
  useEffect(() => {
    setSobrantes(sobrantesVacio());
  }, [numOt]);

  // Al escribir la OT, trae sus registros y su planificación
  useEffect(() => {
    const ot = numOt.trim();
    if (session?.role !== 'operario' || !/^\d{3,}$/.test(ot)) return;
    let cancelado = false;
    const t = setTimeout(async () => {
      setInfoOt({ otNumber: ot, cargando: true, registros: [], plan: null });
      try {
        // Siempre desde el servidor: sin conexión, Firestore puede devolver
        // una lista vacía y la OT parecería no tener registros ni plan
        const [regs, plan] = await Promise.all([
          getDocsFromServer(query(collection(db, COL_OTS), where('otNumber', '==', ot))),
          getDocFromServer(doc(db, COL_PLANIFICACION, ot)),
        ]);
        if (cancelado) return;
        const registros = regs.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .sort(
            (a, b) =>
              (b.createdAt?.toMillis?.() || 0) -
              (a.createdAt?.toMillis?.() || 0)
          );
        setInfoOt({
          otNumber: ot,
          cargando: false,
          registros,
          plan: plan.exists() ? plan.data() : null,
        });
      } catch (err) {
        console.error('No se pudo buscar la OT:', err);
        if (!cancelado) {
          setInfoOt({ otNumber: ot, cargando: false, registros: [], plan: null, error: true });
        }
      }
    }, 400);
    return () => {
      cancelado = true;
      clearTimeout(t);
    };
  }, [numOt, session]);

  // Bodega y Amasado: el pan y la variedad salen de la planificación de la OT
  useEffect(() => {
    const plan = infoOt?.plan;
    if (etapaActual !== 'Amasado' && etapaActual !== 'Bodega') return;
    // OT sin planificación: no se arrastra el pan de la OT anterior, para que
    // el operario lo elija mirando la OT física (así quedaron Mini Ciabatta
    // como Mini Toscano, OT 18573-18575, 01/12/2026)
    if (infoOt && !infoOt.cargando && !infoOt.error && !plan) {
      setCategoriaSel('');
      setVariedadSel('');
      return;
    }
    if (!plan || !CATALOGO_PAN[plan.categoria]) return;
    setCategoriaSel(plan.categoria);
    setVariedadSel(
      CATALOGO_PAN[plan.categoria].includes(plan.variedad) ? plan.variedad : ''
    );
  }, [infoOt, etapaActual]);

  // Control de calidad en horno: parte con lo contado en Amasado
  useEffect(() => {
    if (!esCalidadHorno || !infoOt || infoOt.cargando) return;
    const amasado = infoOt.registros.find((r) => r.etapa === 'Amasado');
    const horneado = infoOt.registros.find((r) => r.etapa === 'Horneado');
    setCantidadCorregida(
      String(horneado?.cantidadCorregida ?? amasado?.cantidadProducida ?? '')
    );
    setResultadoCalidad(horneado?.resultadoCalidad || 'aprobada');
    setUnidadesRechazadas(String(horneado?.unidadesRechazadas ?? ''));
    setParaSeleccion(horneado?.resultadoCalidad === 'parcial' && !!horneado?.paraSeleccion);
    setCarroHorno(String(horneado?.batches || amasado?.batches || ''));
  }, [infoOt, esCalidadHorno]);

  // Packing: prepara los carros con lo registrado en Amasado o, si el Packing
  // de la OT quedó a medias, con sus carros guardados
  useEffect(() => {
    if (etapaActual !== 'Packing' || !infoOt || infoOt.cargando) return;
    const regs = infoOt.registros;
    const packing = regs.find((r) => r.etapa === 'Packing' && !r.registroAutomatico);
    if (packing?.carrosCompletos === false) {
      setTipoPk(
        packing.tipoCantidadTotal || packing.carros?.[0]?.tipoCantidad || 'unidades'
      );
      setCarrosPk(
        (packing.carros || []).map((c) => ({
          numero: String(c.numero),
          cantidad: c.cantidad == null ? '' : String(c.cantidad),
          cajas: c.cajas == null ? '' : String(c.cajas),
        }))
      );
      return;
    }
    const amasado = regs.find((r) => r.etapa === 'Amasado');
    const origen =
      amasado ||
      regs.find((r) => r.categoria && r.categoria !== 'No especificada') ||
      infoOt.plan;
    const tipoOrigenPk = CATEGORIAS_EN_LATAS.includes(origen?.categoria)
      ? 'latas'
      : 'unidades';
    if (packing) {
      // Ya registrada en Packing: queda lista para agregar otro carro
      setTipoPk(packing.tipoCantidadTotal || packing.tipoCantidad || tipoOrigenPk);
      setAgregaPk(false);
      setNuevoPk(carroPkVacio());
      setCarro1Pk({
        numero: String(packing.batches || amasado?.batches || '').split('-')[0],
        cantidad: String(amasado?.cantidadProducida ?? ''),
      });
      return;
    }
    setTipoPk(tipoOrigenPk);
    const numeros =
      amasado?.carros?.length > 1
        ? amasado.carros.map((c) => String(c.carro))
        : String(amasado?.batches || '').split('-').filter(Boolean);
    setDobleCarro(numeros.length > 1);
    setCarrosPk(
      numeros.length > 1
        ? numeros.map((n) => carroPkVacio(n))
        : [carroPkVacio(numeros[0] || ''), carroPkVacio()]
    );
  }, [infoOt, etapaActual]);

  // Packing sin datos de Amasado: sus carros son los copiados de la OT física
  useEffect(() => {
    if (etapaActual !== 'Packing' || !pideAmasado) return;
    setDobleCarro(amFaltaDoble);
    setCarrosPk((lista) =>
      amFaltaDoble
        ? amFalta.map((c, i) => ({ ...(lista[i] || carroPkVacio()), numero: c.carro }))
        : [{ ...(lista[0] || carroPkVacio()), numero: amFalta[0].carro }, carroPkVacio()]
    );
  }, [amFalta, amFaltaDoble, pideAmasado, etapaActual]);

  // Control de calidad: parte con las mermas que anotó Packing (se pueden corregir)
  useEffect(() => {
    if (etapaActual !== 'Control de calidad' || !infoOt || infoOt.cargando) return;
    const packing = infoOt.registros.find((r) => r.etapa === 'Packing');
    const tieneMermas = packing?.mermas != null && packing.mermas > 0;
    setRechazoParcial(tieneMermas);
    setMermasCC(tieneMermas ? String(packing.mermas) : '');
  }, [infoOt, etapaActual]);

  // Calidad (en horno o etapa 5) parte con los carros que registró Amasado
  const editaCarros = esCalidadHorno || etapaActual === 'Control de calidad';
  useEffect(() => {
    if (!editaCarros || !infoOt || infoOt.cargando) return;
    const amasado = infoOt.registros.find((r) => r.etapa === 'Amasado');
    if (amasado?.carros?.length > 1) {
      setDobleCorr(true);
      setCarrosCorr(
        amasado.carros.map((c) => ({
          carro: String(c.carro ?? ''),
          cantidad: String(c.cantidad ?? ''),
        }))
      );
    } else {
      setDobleCorr(false);
      setCarrosCorr([
        {
          carro: String(amasado?.batches || ''),
          cantidad: String(amasado?.cantidadProducida ?? ''),
        },
        { carro: '', cantidad: '' },
      ]);
    }
  }, [infoOt, editaCarros]);

  const cambiarCarroCorr = (i, campo, valor) =>
    setCarrosCorr((lista) =>
      lista.map((c, j) => (j === i ? { ...c, [campo]: valor } : c))
    );

  const handleCapturePhoto = async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    // Comprime la foto (máx. ~1 MB) para ahorrar espacio en Firebase.
    // Si la compresión falla, se usa la foto original.
    let finalFile = file;
    try {
      finalFile = await imageCompression(file, {
        maxSizeMB: 1,
        maxWidthOrHeight: 1920,
        useWebWorker: true,
      });
    } catch (err) {
      console.error('Error al comprimir la foto:', err);
    }

    const reader = new FileReader();
    reader.onloadend = () => {
      setFotoBase64(reader.result);
    };
    reader.readAsDataURL(finalFile);
  };

  // Borra la foto de cada registro anterior de la OT y lo marca como
  // "foto reemplazada". Un fallo aquí no afecta al registro nuevo.
  const borrarFotosAnteriores = async (docsPrevios, etapaNueva) => {
    for (const d of docsPrevios) {
      const fotoAnterior = d.data().photoURL;
      if (!fotoAnterior) continue;
      try {
        await deleteObject(ref(storage, fotoAnterior));
      } catch (err) {
        // Si la foto ya no existía, igual se limpia el registro
        if (err?.code !== 'storage/object-not-found') {
          console.error('No se pudo borrar la foto anterior:', err);
          continue;
        }
      }
      try {
        await updateDoc(doc(db, COL_OTS, d.id), {
          photoURL: null,
          fotoReemplazadaEn: etapaNueva,
        });
      } catch (err) {
        console.error('No se pudo actualizar el registro anterior:', err);
      }
    }
  };

  const cambiarCarroPk = (i, campo, valor) =>
    setCarrosPk((lista) =>
      lista.map((c, j) => (j === i ? { ...c, [campo]: valor } : c))
    );

  // Latas o unidades de un carro en Packing: fijas si vienen de Amasado; solo
  // se escriben si Amasado no registró ese carro
  const campoCantidadPk = (numero, valor, onChange) => {
    const fija = cantidadDeCarro(numero);
    return (
      <div>
        <label className={ESTILO_LABEL}>
          {tipoPk === 'latas' ? 'Latas' : 'Unidades'}
        </label>
        {fija != null ? (
          <p
            className="px-4 py-3 rounded-xl border border-slate-200 bg-slate-100 text-sm font-black text-slate-700"
            title="Viene de Amasado"
          >
            {fija}
          </p>
        ) : (
          <input
            type="number"
            min="1"
            step="1"
            inputMode="numeric"
            value={valor}
            onChange={(e) => onChange(e.target.value)}
            placeholder={String(numero ?? '').trim() ? 'Sin dato' : ''}
            className={ESTILO_INPUT}
          />
        )}
      </div>
    );
  };

  // Carros de la OT en Amasado: con un solo carro, todos los batches son de él
  const carrosAmasado = (
    dobleCarro
      ? [batchCount, carro2, ...(tercerCarro ? [carro3] : [])]
      : String(batchCount).split('-')
  )
    .map((c) => String(c).trim())
    .filter(Boolean);
  const batchesAmasadoEf = controlAmasado.map((b) => ({
    ...b,
    carro: carrosAmasado.length > 1 ? b.carro : carrosAmasado[0] || '',
  }));

  const limpiarFormulario = () => {
    setNumOt('');
    setFotoBase64(null);
    setBatchCount('1');
    setCantidadProducida('');
    setDobleCarro(false);
    setCarro2('');
    setCantidad2('');
    setTercerCarro(false);
    setCarro3('');
    setCantidad3('');
    setCarrosPk([carroPkVacio(), carroPkVacio()]);
    setTipoPk('unidades');
    setAgregaPk(false);
    setNuevoPk(carroPkVacio());
    setCarro1Pk({ numero: '', cantidad: '' });
    setCajas('');
    setMermas('');
    setOfPT('');
    setRechazada100(false);
    setRechazoParcial(false);
    setMermasCC('');
    setHorneadoOk(false);
    setControlAmasado([batchVacio()]);
    setControlHorneo(horneoVacio());
    setVerifHorneoOk(false);
    setVerifHorneoObs('');
    setCantidadCorregida('');
    setResultadoCalidad('aprobada');
    setUnidadesRechazadas('');
    setCarroHorno('');
    setAmFalta([
      { carro: '', cantidad: '' },
      { carro: '', cantidad: '' },
    ]);
    setAmFaltaDoble(false);
    setPkFaltaCajas('');
    setPkFaltaMermas('');
    setDobleCorr(false);
    setCarrosCorr([
      { carro: '', cantidad: '' },
      { carro: '', cantidad: '' },
    ]);
    setInfoOt(null);
    if (!pideCarro) {
      setCategoriaSel('');
      setVariedadSel('');
    }
  };

  // Packing con varios carros: los carros que Amasado no tenía se agregan a
  // su registro (N° y cantidad), y el N° de carro se actualiza en Horneado y
  // las demás etapas. Lo que ya tenía Amasado se mantiene; lo original queda
  // en carroAnterior / cantidadAnterior. Un fallo aquí no afecta a Packing.
  const sincronizarCarrosAnteriores = async (
    datosPrevios,
    carrosPacking,
    fechaStr,
    horaStr
  ) => {
    try {
      const amasado = datosPrevios.find((d) => d.etapa === 'Amasado');
      let batchesNuevo = carrosPacking.map((c) => c.numero).join('-');
      let anterior = '';
      if (amasado) {
        anterior = String(amasado.batches || '');
        const lista = amasado.carros?.length
          ? amasado.carros.map((c) => ({ carro: String(c.carro), cantidad: c.cantidad ?? null }))
          : anterior
          ? anterior.split('-').map((n, _, todos) => ({
              carro: n,
              cantidad: todos.length === 1 ? amasado.cantidadProducida ?? null : null,
            }))
          : [];
        let cambio = false;
        for (const c of carrosPacking) {
          const existente = lista.find((x) => Number(x.carro) === Number(c.numero));
          if (!existente) {
            lista.push({ carro: String(c.numero), cantidad: c.cantidad ?? null });
            cambio = true;
          } else if (existente.cantidad == null && c.cantidad != null) {
            existente.cantidad = c.cantidad;
            cambio = true;
          }
        }
        if (!cambio) return;
        batchesNuevo = lista.map((c) => c.carro).join('-');
        const total = lista.reduce((a, c) => a + (c.cantidad ?? 0), 0);
        const cambios = {
          carros: lista,
          batches: batchesNuevo,
          cantidadProducida: total,
          carrosCorregidosPor: `${session.user} (Packing)`,
          carrosCorregidosEn: `${fechaStr} ${horaStr}`,
        };
        if (anterior !== batchesNuevo && amasado.carroAnterior == null) {
          cambios.carroAnterior = anterior;
        }
        if (amasado.cantidadProducida !== total && amasado.cantidadAnterior == null) {
          cambios.cantidadAnterior = amasado.cantidadProducida ?? null;
        }
        await updateDoc(doc(db, COL_OTS, amasado.id), cambios);
      }
      for (const d of datosPrevios) {
        if (['Amasado', 'Bodega', 'Packing'].includes(d.etapa)) continue;
        const actual = String(d.batches || '');
        if (actual === batchesNuevo) continue;
        await updateDoc(doc(db, COL_OTS, d.id), {
          batches: batchesNuevo,
          carroAnterior: d.carroAnterior ?? actual,
        });
      }
    } catch (err) {
      console.error('No se pudieron actualizar Amasado y Horneado:', err);
    }
  };

  const handleSubmitRegistro = async (e) => {
    e.preventDefault();
    const otNumber = numOt.trim();
    const carro = String(batchCount).trim();
    const etapa = session.etapa;
    if (!otNumber) return setErrorMsg('Ingresa el número de OT');
    if (esControlSap && !ofPT.trim()) {
      return setErrorMsg('Ingresa el N° de OF PT');
    }
    if (etapa === 'Amasado' && !FORMATO_CARRO.test(carro)) {
      return setErrorMsg('El N° de carro debe ser un número o carros separados por guion, ej. 03-02');
    }
    if (!infoVigente || infoVigente.cargando) {
      return setErrorMsg('Espera un momento: se está buscando la OT');
    }
    if (infoVigente.error) return setErrorMsg(MSJ_SIN_CONEXION);
    // Nunca se guarda una OT sin pan: si no sale de la OT, se elige a mano
    if (elegirPanAMano && (!categoriaSel || !variedadSel)) {
      return setErrorMsg('Selecciona el tipo de pan y la variedad de la OT');
    }
    if (pideAmasado) {
      const lista = amFaltaDoble ? amFalta : amFalta.slice(0, 1);
      for (const [i, c] of lista.entries()) {
        const cual = amFaltaDoble ? ` del carro ${i + 1}` : '';
        if (!ES_ENTERO.test(c.carro.trim())) {
          return setErrorMsg(`Ingresa el N° de carro${cual} (dato de Amasado)`);
        }
        if (!ES_ENTERO.test(String(c.cantidad).trim())) {
          return setErrorMsg(
            `Ingresa ${tipoCantidad === 'latas' ? 'las latas' : 'las unidades'}${cual} (dato de Amasado)`
          );
        }
        const errorCant = errorCantidadCarro(c.cantidad, tipoCantidad);
        if (errorCant) return setErrorMsg(`${errorCant}${cual}. Revisa el dato.`);
      }
      const numsFalta = lista.map((c) => Number(c.carro));
      if (new Set(numsFalta).size !== numsFalta.length) {
        return setErrorMsg('Hay dos carros con el mismo número');
      }
      const errorTotal = errorTotalOt(lista.map((c) => c.cantidad), tipoCantidad);
      if (errorTotal) return setErrorMsg(`${errorTotal}. Revisa el dato.`);
    }
    if (pideCarro && (!categoriaSel || !variedadSel)) {
      return setErrorMsg('Selecciona el tipo de pan y la variedad');
    }
    const usaDobleCarro = etapa === 'Amasado' && dobleCarro;
    if (usaDobleCarro) {
      if (!/^\d+$/.test(carro2.trim())) {
        return setErrorMsg('Ingresa el N° del segundo carro');
      }
      if (cantidad2 === '' || Number(cantidad2) < 0) {
        return setErrorMsg('Ingresa la cantidad del segundo carro');
      }
    }
    const usaTercerCarro = usaDobleCarro && tercerCarro;
    if (usaTercerCarro) {
      if (!/^\d+$/.test(carro3.trim())) {
        return setErrorMsg('Ingresa el N° del tercer carro');
      }
      if (cantidad3 === '' || Number(cantidad3) < 0) {
        return setErrorMsg('Ingresa la cantidad del tercer carro');
      }
    }
    if (usaDobleCarro) {
      const nums = [carro, carro2, ...(usaTercerCarro ? [carro3] : [])].map((c) =>
        Number(String(c).trim())
      );
      if (new Set(nums).size !== nums.length) {
        return setErrorMsg('Hay dos carros con el mismo número');
      }
    }
    if (etapa === 'Amasado') {
      const cantidades = [
        cantidadProducida,
        ...(usaDobleCarro ? [cantidad2] : []),
        ...(usaTercerCarro ? [cantidad3] : []),
      ];
      const errorCant =
        cantidades.map((c) => errorCantidadCarro(c, tipoCantidad)).find(Boolean) ||
        errorTotalOt(cantidades, tipoCantidad);
      if (errorCant) {
        return setErrorMsg(`${errorCant}. Revisa el número y vuelve a ingresarlo.`);
      }
      const errorControl = CONTROLES_PANADERIA && errorControlAmasado(batchesAmasadoEf);
      if (errorControl) return setErrorMsg(errorControl);
    }
    if (etapa === 'Packing') {
      const errorSob = errorSobrantes(sobrantes, sobrantesPan, otNumber);
      if (errorSob) return setErrorMsg(errorSob);
    }
    if (etapa === 'Packing' && agregarPacking && !soloSobrantes) {
      if (!agregaPk) {
        return setErrorMsg(
          `La OT #${otNumber} ya fue registrada en Packing. Si salió en otro carro, marca "Doble carro" para agregarlo.`
        );
      }
      if ((regPacking.carros?.length || 1) >= MAX_CARROS) {
        return setErrorMsg(
          `La OT #${otNumber} ya tiene ${MAX_CARROS} carros en Packing: no se pueden agregar más.`
        );
      }
      if (convertirPacking) {
        if (!ES_ENTERO.test(carro1Pk.numero.trim())) {
          return setErrorMsg('Ingresa el N° del carro ya empacado');
        }
        if (
          !ES_ENTERO.test(String(cantidadCarro1Pk).trim()) ||
          Number(cantidadCarro1Pk) <= 0
        ) {
          return setErrorMsg(
            `Ingresa ${tipoPk === 'latas' ? 'las latas' : 'las unidades'} del carro ya empacado`
          );
        }
      }
      if (!ES_ENTERO.test(String(nuevoPk.numero).trim())) {
        return setErrorMsg('Ingresa el N° del carro que vas a agregar');
      }
      const errorNuevo = errorCarroPk(nuevoPkEf, 1);
      if (errorNuevo) return setErrorMsg(errorNuevo);
      if (!carroPkLleno(nuevoPkEf)) {
        return setErrorMsg(
          nuevoPkEf.fija
            ? 'Ingresa las cajas del carro que vas a agregar (0 si se mermó entero)'
            : 'Ingresa la cantidad y las cajas del carro que vas a agregar'
        );
      }
    }
    if (mermasObligatorias && !(agregarPacking && !agregaPk)) {
      // Cuentan las mermas ya guardadas en el registro de Packing de la OT
      const yaGuardadas = regPacking?.mermas || 0;
      const nuevas = mermas === '' ? 0 : Number(mermas);
      if (
        (mermas !== '' && !ES_ENTERO.test(mermas.trim())) ||
        yaGuardadas + nuevas < 1
      ) {
        return setErrorMsg(
          'Esta OT quedó "Para selección" en el horno: ingresa las mermas (1 o más).'
        );
      }
    }
    const usaCarrosPk =
      etapa === 'Packing' && !agregarPacking && (dobleCarro || completarPacking);
    if (usaCarrosPk) {
      for (const [i, c] of carrosPkEf.entries()) {
        if (!ES_ENTERO.test(String(c.numero).trim())) {
          return setErrorMsg(`Ingresa el N° del carro ${i + 1}`);
        }
        const error = errorCarroPk(c, i);
        if (error) return setErrorMsg(error);
      }
      const numeros = carrosPkEf.map((c) => Number(String(c.numero).trim()));
      if (new Set(numeros).size !== numeros.length) {
        return setErrorMsg('Hay dos carros con el mismo número');
      }
      if (!completarPacking && !carrosPkEf.some(carroPkLleno)) {
        return setErrorMsg('Completa las cajas de al menos un carro');
      }
    }
    if (
      etapa === 'Control de calidad' &&
      rechazoParcial &&
      !(ES_ENTERO.test(mermasCC.trim()) && Number(mermasCC) > 0)
    ) {
      return setErrorMsg('Ingresa las unidades rechazadas (número entero mayor que 0)');
    }
    if (etapa === 'Horneado' && !esCalidadHorno && !horneadoOk) {
      return setErrorMsg('Marca la casilla "Horneado" para confirmar');
    }
    if (etapa === 'Horneado' && !esCalidadHorno) {
      const errorHorneo = CONTROLES_PANADERIA && errorControlHorneo(controlHorneo);
      if (errorHorneo) return setErrorMsg(errorHorneo);
    }
    if (esCalidadHorno && regHorneado?.controlHorneo && !verifHorneoOk) {
      return setErrorMsg('Marca "Verifico el control de horneo" para guardar');
    }
    if (pidePacking) {
      if (!ES_ENTERO.test(pkFaltaCajas.trim())) {
        return setErrorMsg('Ingresa las cajas empacadas (dato de Packing, 0 si se mermó todo)');
      }
      if (pkFaltaMermas.trim() !== '' && !ES_ENTERO.test(pkFaltaMermas.trim())) {
        return setErrorMsg('Las mermas de Packing deben ser un número entero');
      }
    }
    // Sin datos de Amasado se ingresan arriba: no hay carros que corregir
    const usaDobleCorr = editaCarros && dobleCorr && !pideAmasado;
    if (usaDobleCorr) {
      for (const [i, c] of carrosCorr.entries()) {
        if (!ES_ENTERO.test(c.carro.trim())) {
          return setErrorMsg(`Ingresa el N° del carro ${i + 1}`);
        }
        if (!ES_ENTERO.test(String(c.cantidad).trim())) {
          return setErrorMsg(
            `Ingresa ${tipoCantidad === 'latas' ? 'las latas' : 'las unidades'} del carro ${i + 1} (número entero)`
          );
        }
        const errorCant = errorCantidadCarro(c.cantidad, tipoCantidad);
        if (errorCant) return setErrorMsg(`${errorCant} (carro ${i + 1})`);
      }
      const nums = carrosCorr.map((c) => Number(c.carro));
      if (new Set(nums).size !== nums.length) {
        return setErrorMsg('Hay dos carros con el mismo número');
      }
      const errorTotal = errorTotalOt(carrosCorr.map((c) => c.cantidad), tipoCantidad);
      if (errorTotal) return setErrorMsg(errorTotal);
    }
    if (esCalidadHorno) {
      if (
        !usaDobleCorr &&
        !pideAmasado &&
        (cantidadCorregida === '' || Number(cantidadCorregida) < 0)
      ) {
        return setErrorMsg(
          esUnitario ? 'Ingresa las unidades producidas' : 'Ingresa las latas producidas'
        );
      }
      // Corrección de un solo campo: es el total de la OT (puede sumar
      // carros olvidados)
      if (!usaDobleCorr && !pideAmasado) {
        const errorCant = errorCantidadCarro(cantidadCorregida, tipoCantidad, {
          total: true,
        });
        if (errorCant) return setErrorMsg(errorCant);
      }
      if (resultadoCalidad === 'parcial' && !(Number(unidadesRechazadas) > 0)) {
        return setErrorMsg('Ingresa cuántas unidades se rechazaron');
      }
      const carroH = usaDobleCorr || pideAmasado ? '' : carroHorno.trim();
      if (carroH && !FORMATO_CARRO.test(carroH)) {
        return setErrorMsg('El N° de carro debe ser un número o carros separados por guion, ej. 38-17');
      }
      const nCarros = regAmasado?.carros?.length || 0;
      if (carroH && nCarros > 1 && carroH.split('-').length !== nCarros) {
        return setErrorMsg(
          `Esta OT salió en ${nCarros} carros: escribe los ${nCarros} números separados por guion (ej. 38-17)`
        );
      }
    }

    setUploading(true);
    setErrorMsg('');
    setSuccessMsg('');

    const ahora = new Date();
    const fechaStr = ahora.toLocaleDateString('es-CL');
    const horaStr = ahora.toLocaleTimeString('es-CL', {
      hour: '2-digit',
      minute: '2-digit',
    });

    try {
      // Todos los registros previos de esta OT (en cualquier etapa), leídos
      // del servidor: sin conexión no se guarda nada
      let previos;
      try {
        previos = await getDocsFromServer(
          query(collection(db, COL_OTS), where('otNumber', '==', otNumber))
        );
      } catch (err) {
        console.error('Sin conexión al guardar:', err);
        return setErrorMsg(MSJ_SIN_CONEXION);
      }
      const datosPrevios = previos.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .sort(
          (a, b) =>
            (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0)
        );
      // Si una etapa tiene un registro real y uno automático, vale el real
      const previoDe = (et) =>
        datosPrevios.find((d) => d.etapa === et && !d.registroAutomatico) ||
        datosPrevios.find((d) => d.etapa === et);
      const previoAmasado = previoDe('Amasado');
      const previoHorneado = previoDe('Horneado');

      // Pan de la OT para las etapas siguientes: de Amasado, de otro registro,
      // de la planificación o elegido a mano. Si no hay, no se guarda.
      const origenPan =
        previoAmasado?.categoria && previoAmasado.categoria !== 'No especificada'
          ? previoAmasado
          : datosPrevios.find(
              (d) => d.categoria && d.categoria !== 'No especificada'
            ) ||
            (infoVigente.plan?.categoria ? infoVigente.plan : null) ||
            (categoriaSel && variedadSel
              ? { categoria: categoriaSel, variedad: variedadSel }
              : null);
      if (usaDatosAmasado && !origenPan) {
        return setErrorMsg('Selecciona el tipo de pan y la variedad de la OT');
      }

      // Datos de la OT física que faltaban en Amasado y Packing. Si la etapa
      // tiene un registro automático sin datos, se completa ese registro; si
      // no tiene registro, se crea más abajo con estos datos (y Bodega se
      // marca sola).
      let datosAm = null;
      const amSinDatos =
        !previoAmasado ||
        (previoAmasado.registroAutomatico && previoAmasado.cantidadProducida == null);
      if (pideAmasado && amSinDatos) {
        const lista = (amFaltaDoble ? amFalta : amFalta.slice(0, 1)).map((c) => ({
          carro: c.carro.trim(),
          cantidad: Number(c.cantidad),
        }));
        datosAm = {
          batches: lista.map((c) => c.carro).join('-'),
          cantidadProducida: lista.reduce((a, c) => a + c.cantidad, 0),
          tipoCantidad,
          ingresadoPor: session.user,
          ingresadoEn: esCalidadHorno ? CLAVE_CALIDAD_HORNO : etapa,
        };
        if (lista.length > 1) datosAm.carros = lista;
        if (previoAmasado) {
          const cambios = { ...datosAm, pendienteFoto: false, datosIngresados: true };
          await updateDoc(doc(db, COL_OTS, previoAmasado.id), cambios);
          Object.assign(previoAmasado, cambios);
        }
        // Los registros que quedaron sin carro reciben el de Amasado
        for (const d of datosPrevios) {
          if (['Bodega', 'Amasado'].includes(d.etapa) || d.batches) continue;
          try {
            await updateDoc(doc(db, COL_OTS, d.id), { batches: datosAm.batches });
            d.batches = datosAm.batches;
          } catch (err) {
            console.error('No se pudo pasar el carro a', d.etapa, err);
          }
        }
      }
      let datosPk = null;
      const previoPkTodos = datosPrevios.find((d) => d.etapa === 'Packing');
      if (
        pidePacking &&
        (!previoPkTodos ||
          (previoPkTodos.registroAutomatico && previoPkTodos.cajas == null))
      ) {
        datosPk = {
          cajas: Number(pkFaltaCajas),
          carrosCompletos: true,
          ingresadoPor: session.user,
          ingresadoEn: etapa,
        };
        if (pkFaltaMermas.trim() !== '') datosPk.mermas = Number(pkFaltaMermas);
        if (previoPkTodos) {
          const cambios = { ...datosPk, pendienteFoto: false, datosIngresados: true };
          await updateDoc(doc(db, COL_OTS, previoPkTodos.id), cambios);
          Object.assign(previoPkTodos, cambios);
        }
      }
      const datosFaltantes = {
        ...(datosAm && { Amasado: datosAm }),
        ...(datosPk && { Packing: datosPk }),
      };

      // Doble carro que Amasado olvidó registrar: calidad (en horno o en la
      // etapa 5) lo completa en el registro de Amasado, y el N° de carro se
      // corrige en las etapas siguientes que tenían el carro anterior.
      let carrosCorregidos = null;
      if (usaDobleCorr) {
        const lista = carrosCorr.map((c) => ({
          carro: c.carro.trim(),
          cantidad: Number(c.cantidad),
        }));
        const batchesNuevo = lista.map((c) => c.carro).join('-');
        const total = lista.reduce((a, c) => a + c.cantidad, 0);
        const anterior = String(
          previoAmasado?.batches || previoHorneado?.batches || ''
        );
        const sinCambios =
          previoAmasado?.carros?.length === lista.length &&
          previoAmasado.carros.every(
            (c, i) =>
              String(c.carro) === lista[i].carro &&
              c.cantidad === lista[i].cantidad
          );
        if (!sinCambios) {
          if (previoAmasado) {
            const cambios = {
              carros: lista,
              batches: batchesNuevo,
              cantidadProducida: total,
              carrosCorregidosPor: session.user,
              carrosCorregidosEn: `${fechaStr} ${horaStr}`,
            };
            // Se guarda lo que registró Amasado originalmente (la primera vez)
            if (anterior !== batchesNuevo && previoAmasado.carroAnterior == null) {
              cambios.carroAnterior = anterior;
            }
            if (
              previoAmasado.cantidadProducida !== total &&
              previoAmasado.cantidadAnterior == null
            ) {
              cambios.cantidadAnterior = previoAmasado.cantidadProducida ?? null;
            }
            await updateDoc(doc(db, COL_OTS, previoAmasado.id), cambios);
            Object.assign(previoAmasado, cambios);
          }
          if (anterior !== batchesNuevo) {
            for (const d of datosPrevios) {
              if (d.etapa === 'Amasado' || d.etapa === 'Bodega') continue;
              // En horno, el registro de Horneado se actualiza más abajo
              if (esCalidadHorno && d.etapa === 'Horneado') continue;
              if (String(d.batches || '') !== anterior) continue;
              await updateDoc(doc(db, COL_OTS, d.id), {
                batches: batchesNuevo,
                carroAnterior: d.carroAnterior ?? anterior,
              });
              d.batches = batchesNuevo;
            }
          }
        }
        carrosCorregidos = { batches: batchesNuevo, total, anterior, sinCambios };
      }
      const notaCarros =
        carrosCorregidos && !carrosCorregidos.sinCambios
          ? ` Doble carro guardado: ${carrosCorregidos.batches} (${carrosCorregidos.total} ${tipoCantidad}).`
          : '';

      // Control de calidad en horno: unidades corregidas y rechazos
      let datosCalidad = {};
      if (esCalidadHorno) {
        const contadas = previoAmasado?.cantidadProducida;
        const corregida = Number(cantidadCorregida);
        datosCalidad = {
          resultadoCalidad,
          unidadesRechazadas:
            resultadoCalidad === 'parcial' ? Number(unidadesRechazadas) : null,
          paraSeleccion:
            resultadoCalidad === 'seleccion' ||
            (resultadoCalidad === 'parcial' && paraSeleccion),
          // Con doble carro corregido, lo producido queda en Amasado (la suma)
          // Sin datos de Amasado, lo contado se ingresó como dato de Amasado
          cantidadCorregida:
            !carrosCorregidos && !pideAmasado && corregida !== contadas
              ? corregida
              : // Amasado ya tiene la corrección anterior: se conserva
                !carrosCorregidos &&
                  !pideAmasado &&
                  previoHorneado?.cantidadCorregida === corregida
                ? corregida
                : null,
          revisadoPor: session.user,
          revisadoFecha: fechaStr,
          revisadoHora: horaStr,
        };
        if (previoHorneado?.controlHorneo && verifHorneoOk) {
          datosCalidad.verificacionHorneo = {
            por: session.user,
            fecha: fechaStr,
            hora: horaStr,
            observacion: verifHorneoObs.trim() || null,
          };
        }
        // Lo que calidad corrigió en horno también corrige Amasado (lo
        // original queda en cantidadAnterior). Horneado guarda la corrección.
        if (datosCalidad.cantidadCorregida != null && previoAmasado) {
          const cambios = {
            cantidadProducida: corregida,
            cantidadCorregidaPor: `${session.user} (calidad en horno)`,
            cantidadCorregidaEn: `${fechaStr} ${horaStr}`,
          };
          if (previoAmasado.cantidadAnterior == null) {
            cambios.cantidadAnterior = contadas ?? null;
          }
          if (previoAmasado.carros?.length === 1) {
            cambios.carros = [{ ...previoAmasado.carros[0], cantidad: corregida }];
          }
          try {
            await updateDoc(doc(db, COL_OTS, previoAmasado.id), cambios);
            Object.assign(previoAmasado, cambios);
          } catch (err) {
            console.error('No se pudo corregir la cantidad en Amasado', err);
          }
        }
        if (carrosCorregidos) {
          datosCalidad.batches = carrosCorregidos.batches;
          if (
            carrosCorregidos.anterior !== carrosCorregidos.batches &&
            previoHorneado?.carroAnterior == null
          ) {
            datosCalidad.carroAnterior = carrosCorregidos.anterior;
          }
        }

        // Carro corregido en horno: se corrige también en los registros de la
        // OT que tenían el carro anterior (Amasado y siguientes), porque las
        // etapas siguientes copian el carro de Amasado.
        const carroAnterior = String(
          previoHorneado?.batches || previoAmasado?.batches || ''
        );
        if (datosAm) datosCalidad.batches = datosAm.batches;
        const carroNuevo =
          carrosCorregidos || pideAmasado ? '' : carroHorno.trim();
        if (carroNuevo && carroNuevo !== carroAnterior) {
          datosCalidad.batches = carroNuevo;
          datosCalidad.carroAnterior = carroAnterior;
          const partes = carroNuevo.split('-');
          for (const d of datosPrevios) {
            if (d.etapa === 'Horneado' || d.etapa === 'Bodega') continue;
            if (String(d.batches || '') !== carroAnterior) continue;
            const cambios = { batches: carroNuevo, carroAnterior };
            if (d.carros?.length === partes.length && d.carros.length > 1) {
              cambios.carros = d.carros.map((c, i) =>
                d.etapa === 'Packing'
                  ? { ...c, numero: partes[i] }
                  : { ...c, carro: partes[i] }
              );
            }
            await updateDoc(doc(db, COL_OTS, d.id), cambios);
          }
        }
      }

      // Si el horno ya registró la OT, control de calidad completa ese registro
      if (esCalidadHorno && previoHorneado) {
        await updateDoc(doc(db, COL_OTS, previoHorneado.id), datosCalidad);
        await completarEtapasAnteriores({
          otNumber,
          etapa: 'Horneado',
          previos: datosPrevios,
          categoria: previoHorneado.categoria,
          variedad: previoHorneado.variedad,
          batches: datosCalidad.batches ?? previoHorneado.batches,
          usuario: session.user,
          fechaStr,
          horaStr,
          datos: datosFaltantes,
        });
        setSuccessMsg(
          `¡Control de calidad en horno guardado para la OT #${otNumber}!${notaCarros}`
        );
        limpiarFormulario();
        return;
      }

      const quien = { pan: panSobrantes, operario: session.user, fechaStr, horaStr };
      const avisoSobrantes = (campos) =>
        (campos.sobrantesUsados ? ' Sobrantes usados descontados.' : '') +
        (Number(sobGuardar.quedan) > 0
          ? ` ${Number(sobGuardar.quedan) === 1 ? 'Quedó 1 sobrante guardado' : `Quedaron ${sobGuardar.quedan.trim()} sobrantes guardados`}.`
          : '');
      let camposSobrantes = {};
      // Con la cantidad escrita o, si no se tocó, la calculada
      let sobGuardar = conCalculo(sobrantes, calculoSobrantes);

      // Packing con carro pendiente: se completa el mismo registro
      const previoPacking = datosPrevios.find((d) => d.etapa === 'Packing' && !d.registroAutomatico);
      if (etapa === 'Packing' && previoPacking?.carrosCompletos === false) {
        if (!completarPacking) {
          setErrorMsg(
            `La OT #${otNumber} ya tiene Packing con un carro pendiente. Vuelve a ingresar la OT para completarlo.`
          );
          return;
        }
        // En una transacción: si otra sala guarda su carro al mismo tiempo,
        // se trabaja sobre lo último guardado y no se pierde ningún carro
        const agregados = [];
        let carros = [];
        const refPk = doc(db, COL_OTS, previoPacking.id);
        await runTransaction(db, async (tx) => {
          const pk = (await tx.get(refPk)).data();
          const tipo = pk.tipoCantidadTotal || tipoPk;
          agregados.length = 0;
          carros = (pk.carros || []).map((c) => {
            if (carroCompleto(c)) return c;
            const f = carrosPkEf.find((x) => String(x.numero) === String(c.numero));
            if (!f || !carroPkLleno(f)) return c;
            agregados.push(c.numero);
            return {
              ...c,
              cantidad: Number(f.cantidad),
              tipoCantidad: tipo,
              cajas: Number(f.cajas),
              operario: session.user,
              fechaStr,
              horaStr,
            };
          });
          if (!agregados.length) throw new Error('SIN_CARRO');
          if (new Set(carros.map((c) => c.tipoCantidad)).size > 1) {
            throw new Error('MEZCLA');
          }
          const cambios = {
            carros,
            ...resumenCarros(carros, tipo),
            tipoCantidad: tipo,
          };
          if (mermas !== '') cambios.mermas = (pk.mermas || 0) + Number(mermas);
          sobGuardar = conCalculo(
            sobrantes,
            carros.every(carroCompleto) ? calcularConCarros(carros, pk) : null
          );
          camposSobrantes = await aplicarSobrantes(tx, sobGuardar, { previo: pk, ...quien });
          tx.update(refPk, { ...cambios, ...camposSobrantes });
        }).catch((err) => {
          if (err.message === 'SIN_CARRO') {
            throw new Error('AVISO:Ese carro ya fue registrado por otra persona. Vuelve a ingresar la OT.');
          }
          if (err.message === 'MEZCLA') {
            throw new Error('AVISO:No se pueden mezclar unidades y latas en una misma OT');
          }
          throw err;
        });
        await sincronizarCarrosAnteriores(datosPrevios, carros, fechaStr, horaStr);
        const pendientes = carros.filter((c) => !carroCompleto(c));
        setSuccessMsg(
          (pendientes.length
            ? `¡Carro ${agregados.join(' y ')} de la OT #${otNumber} registrado! Aún falta carro ${pendientes.map((c) => c.numero).join(' y ')}.`
            : `¡Carro ${agregados.join(' y ')} registrado! La OT #${otNumber} quedó con todos sus carros empacados.`) +
            avisoSobrantes(camposSobrantes)
        );
        limpiarFormulario();
        return;
      }

      // Packing ya registrado: solo se anotan sus sobrantes
      if (etapa === 'Packing' && previoPacking && soloSobrantes) {
        const refPk = doc(db, COL_OTS, previoPacking.id);
        await runTransaction(db, async (tx) => {
          const pk = (await tx.get(refPk)).data();
          camposSobrantes = await aplicarSobrantes(tx, sobGuardar, { previo: pk, ...quien });
          if (Object.keys(camposSobrantes).length) tx.update(refPk, camposSobrantes);
        });
        setSuccessMsg(`¡OT #${otNumber} actualizada!${avisoSobrantes(camposSobrantes)}`);
        limpiarFormulario();
        return;
      }

      // Packing ya registrado: se agrega otro carro al mismo registro (doble
      // carro que no se anotó en Amasado). Un registro de un solo carro pasa
      // a tener detalle por carro: el ya empacado y el nuevo.
      if (etapa === 'Packing' && previoPacking && agregaPk) {
        if (!agregarPacking) {
          setErrorMsg('Vuelve a ingresar la OT para agregar el carro.');
          return;
        }
        const refPk = doc(db, COL_OTS, previoPacking.id);
        let carros = [];
        await runTransaction(db, async (tx) => {
          const pk = (await tx.get(refPk)).data();
          const tipo = pk.tipoCantidadTotal || pk.tipoCantidad || tipoPk;
          carros = pk.carros?.length
            ? [...pk.carros]
            : [
                {
                  numero: carro1Pk.numero.trim(),
                  cantidad: Number(cantidadCarro1Pk),
                  tipoCantidad: tipo,
                  cajas: pk.cajas ?? 0,
                  operario: pk.operario || '',
                  fechaStr: pk.fechaStr || '',
                  horaStr: pk.horaStr || '',
                },
              ];
          const numero = String(nuevoPk.numero).trim();
          if (carros.some((c) => Number(c.numero) === Number(numero))) {
            throw new Error('AVISO:Ese N° de carro ya está registrado en esta OT');
          }
          if (carros.some((c) => c.tipoCantidad && c.tipoCantidad !== tipo)) {
            throw new Error('AVISO:No se pueden mezclar unidades y latas en una misma OT');
          }
          carros.push({
            numero,
            cantidad: Number(nuevoPkEf.cantidad),
            tipoCantidad: tipo,
            cajas: Number(nuevoPkEf.cajas),
            operario: session.user,
            fechaStr,
            horaStr,
          });
          const cambios = {
            carros,
            ...resumenCarros(carros, tipo),
            tipoCantidad: tipo,
          };
          if (mermas !== '') cambios.mermas = (pk.mermas || 0) + Number(mermas);
          camposSobrantes = await aplicarSobrantes(tx, sobGuardar, { previo: pk, ...quien });
          tx.update(refPk, { ...cambios, ...camposSobrantes });
        });
        await sincronizarCarrosAnteriores(datosPrevios, carros, fechaStr, horaStr);
        const pendientes = carros.filter((c) => !carroCompleto(c));
        setSuccessMsg(
          `¡Carro ${nuevoPk.numero} agregado a la OT #${otNumber}! Carros: ${carros
            .map((c) => c.numero)
            .join('-')}.${
            pendientes.length
              ? ` Aún falta carro ${pendientes.map((c) => c.numero).join(' y ')}.`
              : ''
          }${avisoSobrantes(camposSobrantes)}`
        );
        limpiarFormulario();
        return;
      }

      // Bloquea OTs duplicadas en la misma etapa. Un registro automático de
      // esta etapa (creado porque la OT pasó a una etapa siguiente) se
      // reemplaza por el registro real.
      const mismaEtapa = datosPrevios.filter((d) => d.etapa === etapa);
      if (mismaEtapa.some((d) => !d.registroAutomatico)) {
        setErrorMsg(`La OT #${otNumber} ya fue registrada en la etapa ${etapa}.`);
        return;
      }
      for (const d of mismaEtapa) await quitarAutomatico(d);

      // Foto de la OT (opcional): en Horneado y Control SAP (la definitiva).
      // Sirve también para completar las etapas que quedaron sin registrar.
      let photoURL = null;
      const llevaFoto = esControlSap || (etapa === 'Horneado' && !esCalidadHorno);
      if (fotoBase64 && llevaFoto) {
        const photoRef = ref(
          storage,
          `${CARPETA_FOTOS}/${otNumber}_${etapa}_${Date.now()}.jpg`
        );
        await uploadString(photoRef, fotoBase64, 'data_url');
        photoURL = await getDownloadURL(photoRef);
      }

      // Pan y carro: en Bodega y Amasado se ingresan; después se copian de
      // Amasado (o del último registro, o de la planificación).
      let categoria = categoriaSel || 'No especificada';
      let variedad = variedadSel || 'No especificada';
      // Bodega no registra carro: lo ingresa Amasado
      let batches = etapa === 'Bodega' ? '' : carro;
      let tipoOrigen = tipoCantidad;
      if (usaDatosAmasado) {
        categoria = origenPan.categoria;
        variedad = origenPan.variedad;
        batches = origenPan.batches || previoAmasado?.batches || '';
        tipoOrigen = CATEGORIAS_EN_LATAS.includes(categoria)
          ? 'latas'
          : 'unidades';
        // Carro ingresado desde la OT física (Amasado no lo registró)
        if (datosAm) batches = datosAm.batches;
      }

      const datosEtapa = {};
      if (etapa === 'Amasado') {
        datosEtapa.cantidadProducida = Number(cantidadProducida);
        datosEtapa.tipoCantidad = tipoCantidad;
        if (usaDobleCarro) {
          // Se guarda el total y el detalle de cada carro
          const lista = [
            { carro, cantidad: Number(cantidadProducida) },
            { carro: carro2.trim(), cantidad: Number(cantidad2) },
          ];
          if (usaTercerCarro) {
            lista.push({ carro: carro3.trim(), cantidad: Number(cantidad3) });
          }
          datosEtapa.carros = lista;
          datosEtapa.cantidadProducida = lista.reduce((a, c) => a + c.cantidad, 0);
          batches = lista.map((c) => c.carro).join('-');
        }
        if (CONTROLES_PANADERIA) {
          datosEtapa.controlAmasado = datosControlAmasado(batchesAmasadoEf);
        }
      }
      if (etapa === 'Horneado') {
        datosEtapa.horneado = true;
        datosEtapa.tipoCantidad = tipoOrigen;
        if (!esCalidadHorno && CONTROLES_PANADERIA) {
          datosEtapa.controlHorneo = datosControlHorneo(controlHorneo);
        }
        Object.assign(datosEtapa, datosCalidad);
      }
      if (etapa === 'Packing') {
        if (dobleCarro) {
          // Un carro en blanco queda pendiente y se completa después
          const carros = carrosPkEf.map((c) => {
            const lleno = carroPkLleno(c);
            return {
              numero: String(c.numero).trim(),
              cantidad: lleno ? Number(c.cantidad) : null,
              tipoCantidad: tipoPk,
              cajas: lleno ? Number(c.cajas) : null,
              operario: lleno ? session.user : '',
              fechaStr: lleno ? fechaStr : '',
              horaStr: lleno ? horaStr : '',
            };
          });
          const resumen = resumenCarros(carros, tipoPk);
          datosEtapa.carros = carros;
          Object.assign(datosEtapa, resumen);
          datosEtapa.tipoCantidad = tipoPk;
          batches = resumen.batches;
        } else {
          datosEtapa.cajas = Number(cajas);
          datosEtapa.carrosCompletos = true;
        }
        if (mermas !== '') {
          datosEtapa.mermas = Number(mermas);
          datosEtapa.tipoCantidad = dobleCarro ? tipoPk : tipoOrigen;
        }
      }
      if (esControlSap) datosEtapa.ofPT = ofPT.trim();
      if (etapa === 'Control de calidad') {
        datosEtapa.rechazada100 = rechazada100;
        datosEtapa.rechazoParcial = !rechazada100 && rechazoParcial;
        const previoPk =
          datosPrevios.find((d) => d.etapa === 'Packing') || datosPk;
        if (datosEtapa.rechazoParcial) {
          // Merma final de la OT (control de calidad la confirma o la corrige)
          datosEtapa.mermas = Number(mermasCC);
          datosEtapa.tipoCantidad =
            previoPk?.tipoCantidadTotal || previoPk?.tipoCantidad || tipoOrigen;
        }
        if (previoPk?.mermas != null) datosEtapa.mermasPacking = previoPk.mermas;
      }

      const registro = {
        otNumber: otNumber,
        categoria,
        variedad,
        batches,
        ...datosEtapa,
        etapa,
        operario: session.user,
        photoURL: photoURL,
        createdAt: serverTimestamp(),
        fechaStr,
        horaStr,
      };
      if (etapa === 'Packing' && (hayDatosSobrantes(sobGuardar) || sobGuardar.calculado != null)) {
        // El registro y el descuento de los lotes se guardan juntos
        await runTransaction(db, async (tx) => {
          camposSobrantes = await aplicarSobrantes(tx, sobGuardar, quien);
          tx.set(doc(collection(db, COL_OTS)), { ...registro, ...camposSobrantes });
        });
      } else {
        await addDoc(collection(db, COL_OTS), registro);
      }

      // Packing con doble carro: Amasado y Horneado reciben los carros nuevos
      if (etapa === 'Packing' && datosEtapa.carros?.length > 1) {
        await sincronizarCarrosAnteriores(
          datosPrevios,
          datosEtapa.carros,
          fechaStr,
          horaStr
        );
      }

      // Amasado registrado después de las etapas siguientes: su carro pasa a
      // los registros que quedaron sin carro
      if (etapa === 'Amasado' && batches) {
        for (const d of datosPrevios) {
          if (['Bodega', 'Amasado'].includes(d.etapa) || d.batches) continue;
          try {
            await updateDoc(doc(db, COL_OTS, d.id), { batches });
          } catch (err) {
            console.error('No se pudo pasar el carro a', d.etapa, err);
          }
        }
      }

      // Etapas anteriores que quedaron sin registrar (Bodega a Packing)
      await completarEtapasAnteriores({
        otNumber,
        etapa,
        previos: datosPrevios.filter((d) => !mismaEtapa.includes(d)),
        categoria,
        variedad,
        batches,
        usuario: session.user,
        fechaStr,
        horaStr,
        datos: datosFaltantes,
      });

      // Si se subió una foto nueva, borra las fotos de etapas anteriores
      // para dejar solo una foto por OT y ahorrar espacio en Storage.
      if (photoURL) {
        await borrarFotosAnteriores(previos.docs, etapa);
      }

      const faltan =
        datosEtapa.carrosCompletos === false
          ? datosEtapa.carros.filter((c) => !carroCompleto(c)).map((c) => c.numero)
          : [];
      setSuccessMsg(
        (faltan.length
          ? `¡OT #${otNumber} registrada en Packing! Falta carro ${faltan.join(' y ')}: se completa ingresando la misma OT.`
          : `¡OT #${otNumber} registrada exitosamente en ${etapa}!${notaCarros}`) + avisoSobrantes(camposSobrantes)
      );
      // Se mantiene la variedad: suelen venir muchas OT seguidas de la misma
      if (pideCarro) {
        guardarUltimaVariedad(etapa, categoriaSel, variedadSel);
      }
      limpiarFormulario();
    } catch (err) {
      console.error(err);
      setErrorMsg(
        err?.message?.startsWith('AVISO:')
          ? err.message.slice(6)
          : 'Error al guardar. Verifica tu conexión a internet.'
      );
    } finally {
      setUploading(false);
    }
  };

  // Datos que faltan de etapas anteriores, copiados de la OT física
  const cambiarAmFalta = (i, campo, valor) =>
    setAmFalta((lista) =>
      lista.map((c, j) => (j === i ? { ...c, [campo]: valor } : c))
    );
  const bloqueDatosFaltantes = () => {
    if (!pideAmasado && !pidePacking) return null;
    const nombreCant = tipoCantidad === 'latas' ? 'Latas' : 'Unidades';
    const carros = amFaltaDoble ? amFalta : amFalta.slice(0, 1);
    const total = carros.reduce((a, c) => a + Number(c.cantidad || 0), 0);
    return (
      <div className="p-4 rounded-2xl border border-sky-200 bg-sky-50/60 space-y-4">
        {pideAmasado && (
          <div className="space-y-3">
            <div>
              <p className="text-sm font-black text-sky-900">Datos de Amasado</p>
              <p className="text-xs text-slate-500">
                Esta OT no tiene los datos de Amasado: cópialos de la OT física.
                Las etapas anteriores quedarán marcadas solas.
              </p>
            </div>
            {carros.map((c, i) => (
              <div key={i} className="grid grid-cols-2 gap-3">
                <div>
                  <label className={ESTILO_LABEL}>
                    {amFaltaDoble ? `Carro ${i + 1}: N° de carro` : 'N° de carro'}
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    required
                    value={c.carro}
                    onChange={(e) =>
                      cambiarAmFalta(i, 'carro', e.target.value.replace(/\D/g, ''))
                    }
                    placeholder="Ej. 38"
                    className={ESTILO_INPUT}
                  />
                </div>
                <div>
                  <label className={ESTILO_LABEL}>
                    {amFaltaDoble ? `Carro ${i + 1}: ${nombreCant}` : nombreCant}
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    inputMode="numeric"
                    required
                    value={c.cantidad}
                    onChange={(e) => cambiarAmFalta(i, 'cantidad', e.target.value)}
                    className={ESTILO_INPUT}
                  />
                  <AvisoCantidad valor={c.cantidad} tipo={tipoCantidad} />
                </div>
              </div>
            ))}
            <label className="flex items-center gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={amFaltaDoble}
                onChange={(e) => setAmFaltaDoble(e.target.checked)}
                className="w-5 h-5 accent-sky-600 [color-scheme:light]"
              />
              <span className="text-sm font-bold text-slate-700">
                Doble carro
              </span>
            </label>
            {amFaltaDoble && (
              <>
                <BotonTercerCarro lista={amFalta} cambiar={setAmFalta} />
                <p className="text-xs font-bold text-slate-600">
                  Total de la OT: {total} {tipoCantidad}
                </p>
                <AvisoTotal lista={carros} tipo={tipoCantidad} />
              </>
            )}
          </div>
        )}
        {pidePacking && (
          <div className="space-y-3">
            <div>
              <p className="text-sm font-black text-sky-900">Datos de Packing</p>
              <p className="text-xs text-slate-500">
                Esta OT no tiene los datos de Packing: cópialos de la OT física.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={ESTILO_LABEL}>Cajas</label>
                <input
                  type="number"
                  min="0"
                  step="1"
                  inputMode="numeric"
                  required
                  value={pkFaltaCajas}
                  onChange={(e) => setPkFaltaCajas(e.target.value)}
                  className={ESTILO_INPUT}
                />
              </div>
              <div>
                <label className={ESTILO_LABEL}>Mermas (opcional)</label>
                <input
                  type="number"
                  min="0"
                  step="1"
                  inputMode="numeric"
                  value={pkFaltaMermas}
                  onChange={(e) => {
                    const v = e.target.value;
                    setPkFaltaMermas(v);
                    // Las mermas de Packing pasan al rechazo parcial (se pueden corregir)
                    if (Number(v) > 0) {
                      setRechazoParcial(true);
                      setRechazada100(false);
                      setMermasCC(v);
                    }
                  }}
                  placeholder={nombreCant}
                  className={ESTILO_INPUT}
                />
              </div>
            </div>
          </div>
        )}
      </div>
    );
  };

  // Casilla "Doble carro" de calidad (en horno y etapa 5): completa el
  // segundo carro si Amasado olvidó registrarlo
  const bloqueDobleCarro = () => {
    const total = carrosCorr.reduce((a, c) => a + Number(c.cantidad || 0), 0);
    return (
      <div className="space-y-3">
        <label
          className={`flex items-center gap-3 p-3.5 rounded-2xl border cursor-pointer transition-all ${
            dobleCorr
              ? 'bg-amber-50 border-amber-300'
              : 'bg-white border-slate-200'
          }`}
        >
          <input
            type="checkbox"
            checked={dobleCorr}
            onChange={(e) => setDobleCorr(e.target.checked)}
            className="w-5 h-5 accent-amber-600 [color-scheme:light]"
          />
          <span>
            <span className="block text-left text-sm font-bold text-slate-800">
              Doble carro
            </span>
            <span className="block text-left text-xs text-slate-500">
              {regAmasado?.carros?.length > 1
                ? `Amasado registró ${regAmasado.carros.length} carros: corrígelos si no coinciden`
                : 'Márcala si en Amasado olvidaron registrar el segundo carro'}
            </span>
          </span>
        </label>
        {dobleCorr && (
          <div className="space-y-3 pl-3 border-l-2 border-amber-200">
            {carrosCorr.map((c, i) => (
              <div key={i} className="grid grid-cols-2 gap-3">
                <div>
                  <label className={ESTILO_LABEL}>Carro {i + 1}: N° de carro</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={c.carro}
                    onChange={(e) =>
                      cambiarCarroCorr(i, 'carro', e.target.value.replace(/\D/g, ''))
                    }
                    placeholder="Ej. 38"
                    className={ESTILO_INPUT}
                  />
                </div>
                <div>
                  <label className={ESTILO_LABEL}>
                    Carro {i + 1}: {tipoCantidad === 'latas' ? 'Latas' : 'Unidades'}
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    inputMode="numeric"
                    value={c.cantidad}
                    onChange={(e) => cambiarCarroCorr(i, 'cantidad', e.target.value)}
                    className={ESTILO_INPUT}
                  />
                  <AvisoCantidad valor={c.cantidad} tipo={tipoCantidad} />
                </div>
              </div>
            ))}
            <BotonTercerCarro lista={carrosCorr} cambiar={setCarrosCorr} />
            <p className="text-xs font-bold text-slate-600">
              Total de la OT: {total} {tipoCantidad}. Se corrige en Amasado y en
              las etapas siguientes.
            </p>
            <AvisoTotal lista={carrosCorr} tipo={tipoCantidad} />
          </div>
        )}
      </div>
    );
  };

  if (!session) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col justify-center pb-12 sm:px-6 lg:px-8 font-sans">
        <BannerPrueba />
        <div className="mt-12 sm:mx-auto sm:w-full sm:max-w-md text-center">
          <div className="w-44 h-44 sm:w-48 sm:h-48 rounded-full mx-auto mb-5 p-[5px] bg-gradient-to-br from-amber-400 via-amber-700 to-amber-900 shadow-xl shadow-amber-900/25">
            <img
              src="/logo.png"
              alt="Logo EL ESPIGAL"
              className="w-full h-full rounded-full bg-white object-contain ring-1 ring-black/10"
            />
          </div>
          <h2 className="text-3xl font-black text-amber-900 tracking-tight">
            EL ESPIGAL
          </h2>
          <p className="mt-2 text-sm text-slate-500 font-medium">
            Control Digital de Órdenes de Trabajo
          </p>
        </div>

        <div className="mt-8 sm:mx-auto sm:w-full sm:max-w-md px-4">
          <div className="bg-white py-8 px-6 shadow-xl rounded-3xl border border-slate-100 space-y-6">
            <div>
              <h3 className="text-base font-bold text-slate-800 mb-5 flex items-center gap-2">
                <User className="w-5 h-5 text-amber-600" /> Acceso Operarios
              </h3>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const name = e.target.operarioName.value
                    .replace(/\s+/g, ' ')
                    .trim();
                  if (!etapaLogin) return;
                  if (!NOMBRE_VALIDO.test(name)) {
                    setLoginError('Escribe tu nombre con letras, sin números');
                    return;
                  }
                  if (loginRequierePin && pinEtapa !== ADMIN_PIN) {
                    setLoginError('Contraseña incorrecta');
                    setPinEtapa('');
                    return;
                  }
                  setLoginError('');
                  setPinEtapa('');
                  // Si el teléfono recuerda al operario, guarda su último puesto
                  // La app recuerda nombre y puesto sola (salvo que se haya
                  // desactivado en Ajustes en este teléfono)
                  if (!recordarDesactivado()) {
                    guardarRecordado({ nombre: name, etapa: etapaLogin });
                  }
                  setSession({
                    user: name,
                    role: 'operario',
                    etapa: etapaLogin,
                    calidad:
                      etapaLogin === 'Horneado' && esPersonaCalidad(name),
                  });
                }}
                className="space-y-4"
              >
                <div>
                  <label className={ESTILO_LABEL}>Nombre Completo</label>
                  <input
                    name="operarioName"
                    type="text"
                    required
                    defaultValue={leerRecordado()?.nombre || ''}
                    autoComplete="name"
                    autoCapitalize="words"
                    onChange={(e) => {
                      // Solo letras y espacios: evita escribir la OT aquí por error
                      e.target.value = e.target.value.replace(
                        /[^\p{L}\s]/gu,
                        ''
                      );
                      setNombreLogin(e.target.value);
                      setLoginError('');
                    }}
                    placeholder="Ej. Juan Pérez"
                    className="w-full px-4 py-3 rounded-xl border border-slate-200 focus:ring-2 focus:ring-amber-500 focus:border-amber-500 text-sm transition-all bg-slate-50 focus:bg-white"
                  />
                </div>
                <div>
                  <label className={ESTILO_LABEL}>Etapa de Trabajo</label>
                  <select
                    name="etapaSel"
                    required
                    value={etapaLogin}
                    onChange={(e) => {
                      setEtapaLogin(e.target.value);
                      setLoginError('');
                    }}
                    className="w-full px-4 py-3 rounded-xl border border-slate-200 focus:ring-2 focus:ring-amber-500 focus:border-amber-500 text-sm transition-all bg-slate-50 focus:bg-white"
                  >
                    <option value="">-- Selecciona tu puesto --</option>
                    {ETAPAS.map((e) => (
                      <option key={e.id} value={e.name}>
                        {e.id}. {e.name}
                      </option>
                    ))}
                    <option value="Galletas">Galletas</option>
                  </select>
                </div>
                {loginRequierePin && (
                  <div>
                    <label className={ESTILO_LABEL}>
                      {loginCalidadHorno
                        ? 'Contraseña de control de calidad'
                        : 'Contraseña Administrador'}
                    </label>
                    <input
                      type="password"
                      inputMode="numeric"
                      autoComplete="off"
                      value={pinEtapa}
                      onChange={(e) =>
                        setPinEtapa(e.target.value.replace(/\D/g, ''))
                      }
                      placeholder="••••"
                      className="w-full px-4 py-3 rounded-xl border border-slate-200 text-center text-lg tracking-[0.5em] font-bold bg-slate-50 focus:bg-white transition-all"
                    />
                  </div>
                )}
                {loginError && (
                  <p className="text-xs text-red-600 font-bold text-center">
                    {loginError}
                  </p>
                )}
                <button
                  type="submit"
                  className="w-full py-3.5 px-4 bg-amber-700 hover:bg-amber-800 text-white font-bold rounded-xl shadow-md shadow-amber-900/20 transition-all flex items-center justify-center gap-2 mt-2"
                >
                  Ingresar a Puesto <ArrowRight className="w-4 h-4" />
                </button>
              </form>
            </div>

            <div className="relative py-2">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t border-slate-100"></div>
              </div>
              <div className="relative flex justify-center text-[10px] font-bold uppercase tracking-widest">
                <span className="bg-white px-3 text-slate-300">
                  O Administrador
                </span>
              </div>
            </div>

            {!showPinAdmin ? (
              <button
                onClick={() => {
                  setShowPinAdmin(true);
                  setPinAdmin('');
                  setPinError('');
                }}
                className="w-full py-3 px-4 bg-slate-900 hover:bg-slate-800 text-white font-semibold rounded-xl text-sm flex items-center justify-center gap-2 transition-all shadow-md shadow-slate-900/20"
              >
                <ShieldCheck className="w-4 h-4 text-amber-400" /> Panel
                Administrador SAP
              </button>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (pinAdmin === ADMIN_PIN) {
                    setShowPinAdmin(false);
                    setPinAdmin('');
                    setPinError('');
                    setSession({ user: 'Administrador SAP', role: 'admin' });
                  } else {
                    setPinError('Contraseña incorrecta');
                    setPinAdmin('');
                  }
                }}
                className="space-y-3"
              >
                <label className={ESTILO_LABEL}>Contraseña Administrador</label>
                <input
                  type="password"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  autoComplete="off"
                  autoFocus
                  value={pinAdmin}
                  onChange={(e) =>
                    setPinAdmin(e.target.value.replace(/\D/g, ''))
                  }
                  placeholder="••••"
                  className="w-full px-4 py-3 rounded-xl border border-slate-200 focus:ring-2 focus:ring-slate-700 focus:border-slate-700 text-center text-lg tracking-[0.5em] font-bold bg-slate-50 focus:bg-white transition-all"
                />
                {pinError && (
                  <p className="text-xs text-red-600 font-bold text-center">
                    {pinError}
                  </p>
                )}
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setShowPinAdmin(false)}
                    className="flex-1 py-3 px-4 bg-white hover:bg-slate-50 text-slate-600 font-semibold rounded-xl text-sm border border-slate-200 transition-all"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    className="flex-1 py-3 px-4 bg-slate-900 hover:bg-slate-800 text-white font-semibold rounded-xl text-sm flex items-center justify-center gap-2 transition-all shadow-md shadow-slate-900/20"
                  >
                    <ShieldCheck className="w-4 h-4 text-amber-400" /> Entrar
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 font-sans pb-12">
      <header className="bg-amber-800 text-white shadow-lg sticky top-0 z-50">
        <BannerPrueba />
        <div className="max-w-[1920px] mx-auto px-4 lg:px-8 py-3 flex justify-between items-center">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 sm:w-14 sm:h-14 shrink-0 rounded-full p-[3px] bg-gradient-to-br from-amber-200 via-amber-500 to-amber-900 shadow-md shadow-black/30">
              <img
                src="/logo.png"
                alt="Logo"
                className="w-full h-full rounded-full bg-white object-contain"
              />
            </div>
            <div>
              <h1 className="font-black text-lg leading-tight tracking-wide">
                EL ESPIGAL
              </h1>
              <p className="text-[10px] uppercase tracking-wider text-amber-200/80 font-semibold">
                {session.role === 'admin'
                  ? 'Administración SAP'
                  : `Puesto: ${session.etapa}${
                      session.calidad ? ' · Control de calidad' : ''
                    }`}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-4">
            {session.role === 'admin' ? (
              <button
                type="button"
                onClick={() => setShowAjustes(true)}
                title="Ajustes"
                className="text-xs bg-black/20 hover:bg-black/30 px-3 py-1.5 rounded-full border border-white/10 flex items-center gap-1.5 font-medium transition-all"
              >
                <Settings className="w-3.5 h-3.5 text-amber-300" />{' '}
                {session.user}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setShowAjustes(true)}
                title="Ajustes"
                className="text-xs bg-black/20 hover:bg-black/30 px-3 py-1.5 rounded-full border border-white/10 flex items-center gap-1.5 font-medium transition-all"
              >
                <Settings className="w-3.5 h-3.5 text-amber-300" />{' '}
                {session.user}
              </button>
            )}
            <button
              onClick={() => {
                setSession(null);
                // Al salir, el siguiente operario parte con el formulario vacío
                limpiarFormulario();
                setErrorMsg('');
                setSuccessMsg('');
                const r = leerRecordado();
                setNombreLogin(r?.nombre || '');
                if (r?.etapa) setEtapaLogin(r.etapa);
              }}
              aria-label="Salir"
              className="p-2 text-white/60 hover:text-white hover:bg-white/10 rounded-xl transition-all"
            >
              <LogOut className="w-5 h-5" />
            </button>
          </div>
        </div>
      </header>

      {tutorial && session?.role === 'operario' && (
        <Tutorial
          clave={tutorial}
          nombre={session.user}
          onTerminar={() => {
            marcarTutorialVisto(session.user, tutorial);
            setTutorial(null);
          }}
        />
      )}

      {showAjustes && (
        <Ajustes
          session={session}
          onCerrar={() => setShowAjustes(false)}
          oscuro={oscuro}
          setOscuro={setOscuro}
        />
      )}

      <main className="max-w-[1920px] mx-auto px-4 lg:px-8 mt-6">
        {session.role === 'operario' && (
          <div
            className={`mx-auto space-y-4 ${
              session.etapa === 'Bodega' && vistaBodega === 'planificacion'
                ? 'max-w-xl lg:max-w-6xl'
                : 'max-w-xl'
            }`}
          >
            {session.etapa === 'Bodega' && (
              <div className="grid grid-cols-2 gap-1.5 p-1.5 bg-slate-200/60 rounded-2xl max-w-xl mx-auto">
                {[
                  ['planificacion', 'Planificación', ClipboardList],
                  ['inventario', 'Inventario', PackageSearch],
                ].map(([id, texto, Icono]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setVistaBodega(id)}
                    className={`py-2.5 rounded-xl text-sm font-bold flex items-center justify-center gap-2 transition-all ${
                      vistaBodega === id
                        ? 'bg-white text-amber-800 shadow-sm'
                        : 'text-slate-500'
                    }`}
                  >
                    <Icono className="w-4 h-4" /> {texto}
                  </button>
                ))}
              </div>
            )}

            {session.etapa === 'Bodega' && vistaBodega === 'inventario' && (
              <Pestanas
                opciones={[
                  ['conteos', 'Conteos del día'],
                  ['stock', 'Stock SAP'],
                ]}
                valor={vistaStock}
                onCambiar={setVistaStock}
              />
            )}
            {session.etapa === 'Packing' && (
              <Pestanas
                opciones={[
                  ['registrar', 'Registrar OT'],
                  ['inventario', 'Inventario PT'],
                ]}
                valor={vistaPacking}
                onCambiar={setVistaPacking}
              />
            )}

            {session.etapa === 'Packing' && vistaPacking === 'inventario' ? (
              <div className="space-y-6">
                <SaldoSobrantes />
                <InventarioPT />
              </div>
            ) : session.etapa === 'Bodega' && vistaBodega === 'inventario' && vistaStock === 'stock' ? (
              <Inventario />
            ) : session.etapa === 'Bodega' && vistaBodega === 'planificacion' ? (
              <PlanificacionBodega session={session} />
            ) : session.etapa === 'Bodega' ? (
              // Bodega registra las OT desde la planificación; esta pestaña es
              // para los conteos de inventario del día
              <ConteosBodega session={session} />
            ) : session.etapa === 'Galletas' ? (
              // Galletas: sin OT, elige su puesto (Dosificación, Producción,
              // Decoración o PT) dentro de la sección
              <Galletas session={session} />
            ) : (
              <div className="bg-white rounded-3xl p-6 sm:p-8 shadow-sm border border-slate-100">
                <h2 className="text-2xl font-black text-slate-800 mb-1">
                  Registrar OT en {session.etapa}
                </h2>
                <p className="text-sm text-slate-500 mb-8">
                  {esControlSap
                    ? 'Ingresa el N° de OT, el N° de OF PT creada en SAP y la foto definitiva.'
                    : esCalidadHorno
                    ? 'Ingresa el N° de OT para revisar lo producido y registrar el control de calidad.'
                    : usaDatosAmasado
                    ? 'Ingresa el N° de OT: la variedad y el carro se toman de Amasado.'
                    : 'Completa los datos para registrar el avance.'}
                </p>

                {errorMsg && (
                  <div className="mb-6 p-4 bg-red-50 border border-red-100 text-red-700 text-sm rounded-2xl flex items-center gap-3">
                    <AlertTriangle className="w-5 h-5 shrink-0 text-red-500" />{' '}
                    {errorMsg}
                  </div>
                )}

                {successMsg && (
                  <div className="mb-6 p-4 bg-emerald-50 border border-emerald-100 text-emerald-800 text-sm rounded-2xl flex items-center gap-3">
                    <CheckCircle className="w-5 h-5 shrink-0 text-emerald-500" />{' '}
                    {successMsg}
                  </div>
                )}

                <form onSubmit={handleSubmitRegistro} className="space-y-5">
                  <div>
                    <label className={ESTILO_LABEL}>Número de OT (SAP)</label>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={numOt}
                      onChange={(e) => setNumOt(e.target.value)}
                      placeholder="Ej. 100452"
                      className="w-full px-4 py-3.5 rounded-xl border border-slate-200 focus:ring-2 focus:ring-amber-500 focus:border-amber-500 font-mono text-base font-bold text-slate-700 bg-slate-50 focus:bg-white transition-all"
                      required
                    />
                  </div>

                  {usaDatosAmasado && (
                    <TarjetaOt
                      info={infoVigente}
                      amasado={regAmasado}
                      horneado={regHorneado}
                      packing={etapaActual === 'Packing' ? null : regPacking}
                      resumenCalidad={etapaActual === 'Control de calidad'}
                      origen={datosOt}
                    />
                  )}

                  {esControlSap && (
                    <div>
                      <label className={ESTILO_LABEL}>N° OF PT</label>
                      <input
                        type="text"
                        inputMode="numeric"
                        required
                        value={ofPT}
                        onChange={(e) =>
                          setOfPT(e.target.value.replace(/\D/g, ''))
                        }
                        placeholder="Ej. 16550"
                        className={`${ESTILO_INPUT} font-mono text-base font-bold`}
                      />
                    </div>
                  )}

                  {pideCarro && !elegirPanAMano && (
                    planOt ? (
                      <div className="p-4 rounded-2xl border border-emerald-200 bg-emerald-50/60">
                        <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                          Pan de la planificación
                        </p>
                        <p className="text-sm font-black text-slate-800">
                          {planOt.categoria} · {planOt.variedad}
                        </p>
                      </div>
                    ) : infoVigente?.error ? (
                      <AvisoSinConexion />
                    ) : (
                      <p className="text-xs text-slate-400 font-medium -mt-2">
                        {infoVigente?.cargando
                          ? 'Buscando la OT...'
                          : 'Al ingresar la OT aparecerán el tipo de pan y la variedad.'}
                      </p>
                    )
                  )}

                  {elegirPanAMano && (
                      <>
                      <p className="-mb-2 text-xs font-bold text-amber-700">
                        {pideCarro
                          ? 'Esta OT no está en la planificación de SAP: revisa que el N° de OT esté bien escrito. Si está bien, elige el pan mirando la OT física.'
                          : 'No se encontró el pan de esta OT: elígelo según la OT física.'}
                      </p>
                      <div className="grid grid-cols-2 gap-4">
                        <div>
                          <label className={ESTILO_LABEL}>Tipo de Pan</label>
                          <select
                            value={categoriaSel}
                            required={elegirPanAMano}
                            onChange={(e) => {
                              setCategoriaSel(e.target.value);
                              setVariedadSel('');
                            }}
                            className="w-full px-3 py-3 rounded-xl border border-slate-200 text-sm font-medium text-slate-700 bg-slate-50 focus:bg-white focus:ring-2 focus:ring-amber-500 transition-all"
                          >
                            <option value="">-- Categoría --</option>
                            {Object.keys(CATALOGO_PAN).map((cat) => (
                              <option key={cat} value={cat}>
                                {cat}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className={ESTILO_LABEL}>Variedad Exacta</label>
                          <select
                            value={variedadSel}
                            required={elegirPanAMano}
                            onChange={(e) => setVariedadSel(e.target.value)}
                            disabled={!categoriaSel}
                            className="w-full px-3 py-3 rounded-xl border border-slate-200 text-sm font-medium text-slate-700 bg-slate-50 focus:bg-white focus:ring-2 focus:ring-amber-500 transition-all disabled:opacity-50"
                          >
                            <option value="">-- Variedad --</option>
                            {categoriaSel &&
                              CATALOGO_PAN[categoriaSel].map((varItem) => (
                                <option key={varItem} value={varItem}>
                                  {varItem}
                                </option>
                              ))}
                          </select>
                        </div>
                      </div>
                      </>
                  )}

                  {pideCarro && (
                    <>
                      <div
                        className={
                          session.etapa === 'Amasado' ? 'grid grid-cols-2 gap-4' : ''
                        }
                      >
                        {/* Solo Amasado ingresa el N° de carro; Bodega no */}
                        {session.etapa === 'Amasado' && (
                        <div>
                          <label className={ESTILO_LABEL}>
                            {dobleCarro ? 'Carro 1: N° de carro' : 'Número de carro'}
                          </label>
                          <input
                            type="text"
                            inputMode="numeric"
                            pattern={dobleCarro ? '\\d+' : '\\d+(-\\d+)*'}
                            title="Número de carro"
                            required
                            value={batchCount}
                            onChange={(e) =>
                              setBatchCount(
                                e.target.value.replace(
                                  dobleCarro ? /\D/g : /[^\d-]/g,
                                  ''
                                )
                              )
                            }
                            placeholder="Ej. 3"
                            className={ESTILO_INPUT}
                          />
                        </div>
                        )}
                        {session.etapa === 'Amasado' && (
                          <div>
                            <label className={ESTILO_LABEL}>
                              {dobleCarro ? 'Carro 1: ' : ''}
                              {tipoCantidad === 'latas'
                                ? 'N° de latas'
                                : 'Unidades'}
                            </label>
                            <input
                              type="number"
                              min="0"
                              inputMode="numeric"
                              required
                              value={cantidadProducida}
                              onChange={(e) => setCantidadProducida(e.target.value)}
                              className={ESTILO_INPUT}
                            />
                            <AvisoCantidad valor={cantidadProducida} tipo={tipoCantidad} />
                          </div>
                        )}
                      </div>

                      {session.etapa === 'Amasado' && (
                        <label
                          className={`flex items-center gap-3 p-3.5 rounded-2xl border cursor-pointer transition-all ${
                            dobleCarro
                              ? 'bg-amber-50 border-amber-300'
                              : 'bg-slate-50 border-slate-200'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={dobleCarro}
                            onChange={(e) => {
                              setDobleCarro(e.target.checked);
                              if (e.target.checked) {
                                setBatchCount((c) => c.split('-')[0]);
                              }
                            }}
                            className="w-5 h-5 accent-amber-600 [color-scheme:light]"
                          />
                          <span>
                            <span className="block text-left text-sm font-bold text-slate-800">
                              Doble carro (opcional)
                            </span>
                            <span className="block text-left text-xs text-slate-500">
                              Márcala si la OT salió en dos carros
                            </span>
                          </span>
                        </label>
                      )}

                      {session.etapa === 'Amasado' && dobleCarro && (
                        <div className="grid grid-cols-2 gap-4 pl-3 border-l-2 border-amber-200">
                          <div>
                            <label className={ESTILO_LABEL}>Carro 2: N° de carro</label>
                            <input
                              type="text"
                              inputMode="numeric"
                              required
                              value={carro2}
                              onChange={(e) =>
                                setCarro2(e.target.value.replace(/\D/g, ''))
                              }
                              placeholder="Ej. 2"
                              className={ESTILO_INPUT}
                            />
                          </div>
                          <div>
                            <label className={ESTILO_LABEL}>
                              Carro 2:{' '}
                              {tipoCantidad === 'latas' ? 'N° de latas' : 'Unidades'}
                            </label>
                            <input
                              type="number"
                              min="0"
                              inputMode="numeric"
                              required
                              value={cantidad2}
                              onChange={(e) => setCantidad2(e.target.value)}
                              className={ESTILO_INPUT}
                            />
                            <AvisoCantidad valor={cantidad2} tipo={tipoCantidad} />
                          </div>
                          {tercerCarro ? (
                            <>
                              <div>
                                <label className={ESTILO_LABEL}>Carro 3: N° de carro</label>
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  required
                                  value={carro3}
                                  onChange={(e) =>
                                    setCarro3(e.target.value.replace(/\D/g, ''))
                                  }
                                  placeholder="Ej. 4"
                                  className={ESTILO_INPUT}
                                />
                              </div>
                              <div>
                                <label className={ESTILO_LABEL}>
                                  Carro 3:{' '}
                                  {tipoCantidad === 'latas' ? 'N° de latas' : 'Unidades'}
                                </label>
                                <input
                                  type="number"
                                  min="0"
                                  inputMode="numeric"
                                  required
                                  value={cantidad3}
                                  onChange={(e) => setCantidad3(e.target.value)}
                                  className={ESTILO_INPUT}
                                />
                                <AvisoCantidad valor={cantidad3} tipo={tipoCantidad} />
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  setTercerCarro(false);
                                  setCarro3('');
                                  setCantidad3('');
                                }}
                                className="col-span-2 text-left text-xs font-bold text-red-500 hover:text-red-700"
                              >
                                Quitar tercer carro
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setTercerCarro(true)}
                              className="col-span-2 text-left text-xs font-bold text-amber-700 hover:text-amber-900"
                            >
                              + Agregar tercer carro
                            </button>
                          )}
                          {cantidadProducida !== '' && cantidad2 !== '' && (
                            <p className="col-span-2 text-xs font-bold text-slate-600">
                              Total de la OT:{' '}
                              {Number(cantidadProducida) +
                                Number(cantidad2) +
                                (tercerCarro ? Number(cantidad3 || 0) : 0)}{' '}
                              {tipoCantidad}
                            </p>
                          )}
                          {errorTotalOt(
                            [cantidadProducida, cantidad2, tercerCarro ? cantidad3 : 0],
                            tipoCantidad
                          ) && (
                            <p className="col-span-2 text-xs font-bold text-red-600">
                              {errorTotalOt(
                                [cantidadProducida, cantidad2, tercerCarro ? cantidad3 : 0],
                                tipoCantidad
                              )}
                            </p>
                          )}
                        </div>
                      )}
                    </>
                  )}

                  {CONTROLES_PANADERIA && session.etapa === 'Amasado' && (
                    <ControlAmasado
                      batches={controlAmasado}
                      setBatches={setControlAmasado}
                      carros={carrosAmasado}
                    />
                  )}

                  {session.etapa === 'Horneado' && bloqueDatosFaltantes()}

                  {CONTROLES_PANADERIA && session.etapa === 'Horneado' && !esCalidadHorno && (
                    <ControlHorneo valor={controlHorneo} setValor={setControlHorneo} />
                  )}

                  {session.etapa === 'Horneado' && !esCalidadHorno && (
                    <label
                      className={`flex items-center gap-3 p-4 rounded-2xl border cursor-pointer transition-all ${
                        horneadoOk
                          ? 'bg-emerald-50 border-emerald-300'
                          : 'bg-slate-50 border-slate-200'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={horneadoOk}
                        onChange={(e) => setHorneadoOk(e.target.checked)}
                        className="w-6 h-6 accent-emerald-600 [color-scheme:light]"
                      />
                      <span>
                        <span className="block text-left text-base font-bold text-slate-800">
                          Horneado
                        </span>
                        <span className="block text-left text-xs text-slate-500">
                          Marca la casilla cuando el carro salga del horno
                        </span>
                      </span>
                    </label>
                  )}

                  {esCalidadHorno && infoVigente && !infoVigente.cargando && (
                    <div className="p-4 rounded-2xl border border-violet-200 bg-violet-50/60 space-y-4">
                      <div>
                        <p className="text-sm font-black text-violet-900">
                          Control de calidad en horno
                        </p>
                        <p className="text-xs text-slate-500">
                          {regHorneado
                            ? 'El horno ya registró esta OT: se agregará tu revisión.'
                            : 'La OT quedará registrada como horneada con tu revisión.'}
                        </p>
                      </div>

                      {regHorneado?.controlHorneo && (
                        <VerificacionHorneo
                          control={regHorneado.controlHorneo}
                          hornero={regHorneado.operario}
                          ok={verifHorneoOk}
                          setOk={setVerifHorneoOk}
                          obs={verifHorneoObs}
                          setObs={setVerifHorneoObs}
                        />
                      )}

                      {datosOt && !dobleCorr && !pideAmasado ? (
                        <div>
                          <label className={ESTILO_LABEL}>
                            {esUnitario ? 'Unidades producidas' : 'Latas producidas'}
                          </label>
                          <input
                            type="number"
                            min="0"
                            inputMode="numeric"
                            required
                            value={cantidadCorregida}
                            onChange={(e) => setCantidadCorregida(e.target.value)}
                            className={ESTILO_INPUT}
                          />
                          <AvisoCantidad valor={cantidadCorregida} tipo={tipoCantidad} total />
                          <p className="text-[11px] text-slate-500 mt-1">
                            {regAmasado?.cantidadProducida != null
                              ? `En Amasado se registraron ${regAmasado.cantidadProducida} ${tipoCantidad}. Corrígelo si no coincide (por ejemplo, si faltó sumar el segundo carro).`
                              : `Esta OT no tiene ${tipoCantidad} registradas en Amasado.`}
                          </p>
                        </div>
                      ) : null}

                      {!pideAmasado && bloqueDobleCarro()}

                      {!dobleCorr && !pideAmasado && (
                      <div>
                        <label className={ESTILO_LABEL}>N° de carro</label>
                        <input
                          type="text"
                          inputMode="numeric"
                          value={carroHorno}
                          onChange={(e) =>
                            setCarroHorno(e.target.value.replace(/[^\d-]/g, ''))
                          }
                          placeholder="Ej. 3"
                          className={ESTILO_INPUT}
                        />
                        <p className="text-[11px] text-slate-500 mt-1">
                          {regAmasado?.batches
                            ? `En Amasado se registró el carro ${regAmasado.batches}. Corrígelo si está mal ingresado.`
                            : 'Corrígelo si está mal ingresado.'}
                          {regAmasado?.carros?.length > 1
                            ? ` Son ${regAmasado.carros.length} carros: sepáralos con guion (ej. 38-17).`
                            : ''}
                        </p>
                      </div>
                      )}

                      <div>
                        <label className={ESTILO_LABEL}>Resultado</label>
                        <div className="grid grid-cols-2 gap-2">
                          {Object.entries(RESULTADOS_CALIDAD).map(
                            ([id, texto]) => {
                              // "Rechazo parcial" y "Para selección" se pueden marcar juntos
                              const marcado =
                                resultadoCalidad === id ||
                                (id === 'seleccion' && resultadoCalidad === 'parcial' && paraSeleccion);
                              const elegir = () => {
                                const ambos =
                                  (id === 'parcial' && resultadoCalidad === 'seleccion') ||
                                  (id === 'seleccion' && resultadoCalidad === 'parcial');
                                if (ambos) {
                                  setResultadoCalidad('parcial');
                                  setParaSeleccion(id === 'seleccion' ? !paraSeleccion : true);
                                } else if (id === 'parcial' && resultadoCalidad === 'parcial' && paraSeleccion) {
                                  // Desmarca el rechazo y queda solo para selección
                                  setResultadoCalidad('seleccion');
                                  setParaSeleccion(false);
                                } else {
                                  setResultadoCalidad(id);
                                  setParaSeleccion(false);
                                }
                              };
                              return (
                              <button
                                key={id}
                                type="button"
                                onClick={elegir}
                                aria-pressed={marcado}
                                className={`py-3 px-2 rounded-xl text-xs font-bold border transition-all ${
                                  marcado
                                    ? id === 'aprobada'
                                      ? 'bg-emerald-600 text-white border-emerald-600'
                                      : id === 'rechazada'
                                      ? 'bg-red-600 text-white border-red-600'
                                      : 'bg-amber-600 text-white border-amber-600'
                                    : 'bg-white text-slate-600 border-slate-200'
                                }`}
                              >
                                {texto}
                              </button>
                              );
                            }
                          )}
                        </div>
                        <p className="text-[11px] text-slate-500 mt-1.5">
                          Puedes marcar "Rechazo parcial" y "Para selección" juntos.
                        </p>
                      </div>

                      {resultadoCalidad === 'parcial' && (
                        <div>
                          <label className={ESTILO_LABEL}>
                            {tipoCantidad === 'latas'
                              ? 'Latas rechazadas'
                              : 'Unidades rechazadas'}
                          </label>
                          <input
                            type="number"
                            min="1"
                            inputMode="numeric"
                            required
                            value={unidadesRechazadas}
                            onChange={(e) => setUnidadesRechazadas(e.target.value)}
                            className={ESTILO_INPUT}
                          />
                        </div>
                      )}
                      {(resultadoCalidad === 'seleccion' ||
                        (resultadoCalidad === 'parcial' && paraSeleccion)) && (
                        <p className="text-xs text-amber-800 font-medium">
                          {resultadoCalidad === 'parcial'
                            ? 'Las rechazadas quedan como merma y el resto va a selección: en Packing seleccionarán las unidades buenas y anotarán las mermas.'
                            : 'En Packing seleccionarán las unidades buenas y anotarán las mermas.'}
                        </p>
                      )}
                    </div>
                  )}

                  {session.etapa === 'Packing' && (
                    <>
                      {bloqueDatosFaltantes()}
                      {mermasObligatorias && (
                        <div className="p-4 bg-amber-50 border border-amber-200 text-amber-900 text-sm rounded-2xl flex items-center gap-3">
                          <AlertTriangle className="w-5 h-5 shrink-0 text-amber-600" />
                          Control de calidad dejó esta OT para selección: las
                          mermas son obligatorias (1 o más).
                        </div>
                      )}
                      {agregarPacking ? (
                        <div className="p-4 rounded-2xl border border-emerald-200 bg-emerald-50/60 space-y-4">
                          <div>
                            <p className="text-sm font-black text-emerald-900">
                              Esta OT ya está registrada en Packing
                            </p>
                            {regPacking.carros?.length > 0 ? (
                              <ul className="mt-1 space-y-0.5">
                                {regPacking.carros.map((c, i) => (
                                  <li key={i} className="text-xs text-slate-600">
                                    <span className="font-bold text-slate-800">
                                      Carro {c.numero}:
                                    </span>{' '}
                                    {c.cantidad} {c.tipoCantidad} · {c.cajas} cajas ·{' '}
                                    {c.operario} {c.horaStr}
                                  </li>
                                ))}
                              </ul>
                            ) : (
                              <p className="text-xs text-slate-600">
                                {regPacking.batches
                                  ? `Carro ${regPacking.batches}: `
                                  : ''}
                                {regPacking.cajas ?? 0} cajas · {regPacking.operario}{' '}
                                {regPacking.horaStr}
                              </p>
                            )}
                          </div>

                          <label
                            className={`flex items-center gap-3 p-3.5 rounded-2xl border cursor-pointer transition-all ${
                              agregaPk
                                ? 'bg-amber-50 border-amber-300'
                                : 'bg-white border-slate-200'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={agregaPk}
                              onChange={(e) => setAgregaPk(e.target.checked)}
                              className="w-5 h-5 accent-amber-600 [color-scheme:light]"
                            />
                            <span>
                              <span className="block text-left text-sm font-bold text-slate-800">
                                Doble carro (opcional)
                              </span>
                              <span className="block text-left text-xs text-slate-500">
                                Márcala si la OT salió en otro carro que no se
                                anotó: se agrega a este mismo registro
                              </span>
                            </span>
                          </label>

                          {agregaPk && (
                            <div className="space-y-4">
                              {convertirPacking && (
                                <div className="pl-3 border-l-2 border-emerald-300 space-y-2">
                                  <p className="text-xs font-black text-slate-700">
                                    Carro ya empacado ({regPacking.cajas ?? 0} cajas)
                                  </p>
                                  <div className="grid grid-cols-2 gap-2">
                                    <div>
                                      <label className={ESTILO_LABEL}>N° carro</label>
                                      <input
                                        type="text"
                                        inputMode="numeric"
                                        value={carro1Pk.numero}
                                        onChange={(e) =>
                                          setCarro1Pk((c) => ({
                                            ...c,
                                            numero: e.target.value.replace(/\D/g, ''),
                                          }))
                                        }
                                        placeholder="Ej. 28"
                                        className={ESTILO_INPUT}
                                      />
                                    </div>
                                    {campoCantidadPk(carro1Pk.numero, carro1Pk.cantidad, (v) =>
                                      setCarro1Pk((c) => ({ ...c, cantidad: v }))
                                    )}
                                  </div>
                                  <p className="text-[11px] text-slate-500">
                                    El N° de carro viene de Amasado: corrígelo si no coincide.
                                  </p>
                                </div>
                              )}

                              <div className="pl-3 border-l-2 border-amber-300 space-y-2">
                                <p className="text-xs font-black text-amber-900">
                                  Carro que vas a agregar
                                </p>
                                <div className="grid grid-cols-3 gap-2">
                                  <div>
                                    <label className={ESTILO_LABEL}>N° carro</label>
                                    <input
                                      type="text"
                                      inputMode="numeric"
                                      value={nuevoPk.numero}
                                      onChange={(e) =>
                                        setNuevoPk((c) => ({
                                          ...c,
                                          numero: e.target.value.replace(/\D/g, ''),
                                        }))
                                      }
                                      placeholder="Ej. 17"
                                      className={ESTILO_INPUT}
                                    />
                                  </div>
                                  {campoCantidadPk(nuevoPk.numero, nuevoPk.cantidad, (v) =>
                                    setNuevoPk((c) => ({ ...c, cantidad: v }))
                                  )}
                                  <div>
                                    <label className={ESTILO_LABEL}>Cajas</label>
                                    <input
                                      type="number"
                                      min="0"
                                      step="1"
                                      inputMode="numeric"
                                      value={nuevoPk.cajas}
                                      onChange={(e) =>
                                        setNuevoPk((c) => ({
                                          ...c,
                                          cajas: e.target.value,
                                        }))
                                      }
                                      className={ESTILO_INPUT}
                                    />
                                  </div>
                                </div>
                                <p className="text-[11px] text-slate-500">
                                  {nuevoPkEf.fija
                                    ? `Las ${tipoPk} vienen de Amasado. Si el carro se mermó entero, anota 0 cajas.`
                                    : `Amasado no tiene este carro: ingresa sus ${tipoPk}. Si se mermó entero, anota 0 cajas.`}
                                </p>
                              </div>
                              <div>
                                <label className={ESTILO_LABEL}>
                                  {mermasObligatorias ? 'Mermas de este carro (obligatorio)' : 'Mermas de este carro (opcional)'}
                                </label>
                                <input
                                  type="number"
                                  min="0"
                                  inputMode="numeric"
                                  value={mermas}
                                  onChange={(e) => setMermas(e.target.value)}
                                  placeholder={tipoPk === 'latas' ? 'Latas' : 'Unidades'}
                                  className={ESTILO_INPUT}
                                />
                              </div>
                            </div>
                          )}
                        </div>
                      ) : completarPacking ? (
                        <div className="p-4 rounded-2xl border border-amber-300 bg-amber-50/70 space-y-4">
                          <div>
                            <p className="text-sm font-black text-amber-900">
                              Packing con carro pendiente
                            </p>
                            <p className="text-xs text-slate-600">
                              Esta OT ya se registró en Packing. Completa las
                              cajas del carro que falta (0 si se mermó entero):
                              queda en el mismo registro.
                            </p>
                          </div>
                          {carrosPk.map((c, i) => {
                            const guardado = regPacking.carros?.[i];
                            if (guardado && carroCompleto(guardado)) {
                              return (
                                <p
                                  key={i}
                                  className="text-sm text-slate-600 flex items-center gap-2"
                                >
                                  <CheckCircle className="w-4 h-4 text-emerald-500 shrink-0" />
                                  <span>
                                    <span className="font-bold text-slate-800">
                                      Carro {guardado.numero}:
                                    </span>{' '}
                                    {guardado.cantidad} {guardado.tipoCantidad} ·{' '}
                                    {guardado.cajas} cajas
                                    <span className="text-xs text-slate-400">
                                      {' '}
                                      · {guardado.operario} {guardado.horaStr}
                                    </span>
                                  </span>
                                </p>
                              );
                            }
                            return (
                              <div
                                key={i}
                                className="grid grid-cols-2 gap-3 pl-3 border-l-2 border-amber-300"
                              >
                                <p className="col-span-2 text-xs font-black text-amber-900">
                                  Carro {c.numero} (pendiente)
                                </p>
                                {campoCantidadPk(c.numero, c.cantidad, (v) =>
                                  cambiarCarroPk(i, 'cantidad', v)
                                )}
                                <div>
                                  <label className={ESTILO_LABEL}>Cajas</label>
                                  <input
                                    type="number"
                                    min="0"
                                    step="1"
                                    inputMode="numeric"
                                    value={c.cajas}
                                    onChange={(e) =>
                                      cambiarCarroPk(i, 'cajas', e.target.value)
                                    }
                                    className={ESTILO_INPUT}
                                  />
                                </div>
                              </div>
                            );
                          })}
                        <div>
                          <label className={ESTILO_LABEL}>
                            {mermasObligatorias ? 'Mermas (obligatorio)' : 'Mermas (opcional)'}
                          </label>
                          <input
                            type="number"
                            min="0"
                            inputMode="numeric"
                            value={mermas}
                            onChange={(e) => setMermas(e.target.value)}
                            placeholder={
                              (dobleCarro || completarPacking ? tipoPk : tipoCantidad) === 'latas'
                                ? 'Latas'
                                : 'Unidades'
                            }
                            className={ESTILO_INPUT}
                          />
                        </div>
                        </div>
                      ) : (
                        <>
                          {/* Sin datos de Amasado, el doble carro se marca en "Datos de Amasado" */}
                          {!pideAmasado && (
                          <label
                            className={`flex items-center gap-3 p-3.5 rounded-2xl border cursor-pointer transition-all ${
                              dobleCarro
                                ? 'bg-amber-50 border-amber-300'
                                : 'bg-slate-50 border-slate-200'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={dobleCarro}
                              onChange={(e) => setDobleCarro(e.target.checked)}
                              className="w-5 h-5 accent-amber-600 [color-scheme:light]"
                            />
                            <span>
                              <span className="block text-left text-sm font-bold text-slate-800">
                                Doble carro (opcional)
                              </span>
                              <span className="block text-left text-xs text-slate-500">
                                Márcala si la OT salió en dos carros (por ejemplo,
                                con masa de sobrantes)
                              </span>
                            </span>
                          </label>
                          )}

                          {dobleCarro ? (
                            <div className="space-y-4">
                              <p className="text-[11px] text-slate-500">
                                {datosOt?.categoria
                                  ? `${datosOt.categoria}: se cuenta en ${tipoPk}.`
                                  : `Se cuenta en ${tipoPk}.`}{' '}
                                Las {tipoPk} de cada carro vienen de Amasado
                                (y de la revisión de calidad en horno).
                              </p>

                              {carrosPk.map((c, i) => (
                                <div
                                  key={i}
                                  className="pl-3 border-l-2 border-amber-200 space-y-2"
                                >
                                  <div className="flex items-center justify-between">
                                    <p className="text-xs font-black text-slate-700">
                                      Carro {i + 1}
                                    </p>
                                    {i >= 2 && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setCarrosPk((l) => l.filter((_, j) => j !== i))
                                        }
                                        className="text-xs font-bold text-red-500 hover:text-red-700"
                                      >
                                        Quitar
                                      </button>
                                    )}
                                  </div>
                                  <div className="grid grid-cols-3 gap-2">
                                    <div>
                                      <label className={ESTILO_LABEL}>N° carro</label>
                                      <input
                                        type="text"
                                        inputMode="numeric"
                                        required
                                        value={c.numero}
                                        onChange={(e) =>
                                          cambiarCarroPk(
                                            i,
                                            'numero',
                                            e.target.value.replace(/\D/g, '')
                                          )
                                        }
                                        placeholder="Ej. 38"
                                        className={ESTILO_INPUT}
                                      />
                                    </div>
                                    {campoCantidadPk(c.numero, c.cantidad, (v) =>
                                      cambiarCarroPk(i, 'cantidad', v)
                                    )}
                                    <div>
                                      <label className={ESTILO_LABEL}>Cajas</label>
                                      <input
                                        type="number"
                                        min="0"
                                        step="1"
                                        inputMode="numeric"
                                        value={c.cajas}
                                        onChange={(e) =>
                                          cambiarCarroPk(i, 'cajas', e.target.value)
                                        }
                                        className={ESTILO_INPUT}
                                      />
                                    </div>
                                  </div>
                                </div>
                              ))}

                              {carrosPk.length < MAX_CARROS && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setCarrosPk((l) => [...l, carroPkVacio()])
                                  }
                                  className="text-xs font-bold text-amber-700 hover:text-amber-900"
                                >
                                  + Agregar tercer carro
                                </button>
                              )}

                              {carrosPkEf.some(carroPkLleno) && (
                                <p className="text-xs font-bold text-slate-600">
                                  Total empacado:{' '}
                                  {carrosPkEf
                                    .filter(carroPkLleno)
                                    .reduce((a, c) => a + Number(c.cantidad), 0)}{' '}
                                  {tipoPk} ·{' '}
                                  {carrosPkEf
                                    .filter(carroPkLleno)
                                    .reduce((a, c) => a + Number(c.cajas), 0)}{' '}
                                  cajas
                                </p>
                              )}
                              <p className="text-[11px] text-slate-500">
                                Si un carro se mermó entero, anota 0 cajas. Si se
                                empaca después, deja sus cajas en blanco: se
                                completa ingresando la misma OT.
                              </p>
                        <div>
                          <label className={ESTILO_LABEL}>
                            {mermasObligatorias ? 'Mermas (obligatorio)' : 'Mermas (opcional)'}
                          </label>
                          <input
                            type="number"
                            min="0"
                            inputMode="numeric"
                            value={mermas}
                            onChange={(e) => setMermas(e.target.value)}
                            placeholder={
                              (dobleCarro || completarPacking ? tipoPk : tipoCantidad) === 'latas'
                                ? 'Latas'
                                : 'Unidades'
                            }
                            className={ESTILO_INPUT}
                          />
                        </div>
                            </div>
                          ) : (
                            <div className="grid grid-cols-2 gap-4">
                              <div>
                                <label className={ESTILO_LABEL}>Cajas</label>
                                <input
                                  type="number"
                                  min="0"
                                  inputMode="numeric"
                                  required
                                  value={cajas}
                                  onChange={(e) => setCajas(e.target.value)}
                                  className={ESTILO_INPUT}
                                />
                              </div>
                        <div>
                          <label className={ESTILO_LABEL}>
                            {mermasObligatorias ? 'Mermas (obligatorio)' : 'Mermas (opcional)'}
                          </label>
                          <input
                            type="number"
                            min="0"
                            inputMode="numeric"
                            value={mermas}
                            onChange={(e) => setMermas(e.target.value)}
                            placeholder={
                              (dobleCarro || completarPacking ? tipoPk : tipoCantidad) === 'latas'
                                ? 'Latas'
                                : 'Unidades'
                            }
                            className={ESTILO_INPUT}
                          />
                        </div>
                            </div>
                          )}
                        </>
                      )}
                      <BloqueSobrantes
                        valor={sobrantes}
                        onCambiar={setSobrantes}
                        disponibles={sobrantesPan}
                        estado={estadoSobrantes}
                        pan={panSobrantes}
                        calculo={calculoSobrantes}
                        espera={esperaSobrantes}
                      />
                    </>
                  )}

                  {session.etapa === 'Control de calidad' && (
                    <>
                    {bloqueDatosFaltantes()}
                    {otCargada && !pideAmasado && bloqueDobleCarro()}
                    <label
                      className={`flex items-center gap-3 p-4 rounded-2xl border cursor-pointer transition-all ${
                        rechazoParcial
                          ? 'bg-amber-50 border-amber-300'
                          : 'bg-slate-50 border-slate-200'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={rechazoParcial}
                        onChange={(e) => {
                          setRechazoParcial(e.target.checked);
                          if (e.target.checked) setRechazada100(false);
                        }}
                        className="w-5 h-5 accent-amber-600 [color-scheme:light]"
                      />
                      <span>
                        <span className="block text-left text-sm font-bold text-slate-800">
                          Rechazo parcial (opcional)
                        </span>
                        <span className="block text-left text-xs text-slate-500">
                          {regPacking?.mermas > 0
                            ? `Packing anotó ${regPacking.mermas} mermas: corrígelas si no coinciden`
                            : 'Márcala si hay unidades mermadas o rechazadas'}
                        </span>
                      </span>
                    </label>
                    {rechazoParcial && (
                      <div className="pl-3 border-l-2 border-amber-200">
                        <label className={ESTILO_LABEL}>
                          {(regPacking?.tipoCantidadTotal || regPacking?.tipoCantidad || tipoCantidad) === 'latas'
                            ? 'Latas rechazadas'
                            : 'Unidades rechazadas'}
                        </label>
                        <input
                          type="number"
                          min="1"
                          step="1"
                          inputMode="numeric"
                          required
                          value={mermasCC}
                          onChange={(e) => setMermasCC(e.target.value)}
                          className={ESTILO_INPUT}
                        />
                      </div>
                    )}
                    <label
                      className={`flex items-center gap-3 p-4 rounded-2xl border cursor-pointer transition-all ${
                        rechazada100
                          ? 'bg-red-50 border-red-300'
                          : 'bg-slate-50 border-slate-200'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={rechazada100}
                        onChange={(e) => {
                          setRechazada100(e.target.checked);
                          if (e.target.checked) setRechazoParcial(false);
                        }}
                        className="w-5 h-5 accent-red-600 [color-scheme:light]"
                      />
                      <span>
                        <span className="block text-left text-sm font-bold text-slate-800">
                          Rechazada al 100%
                        </span>
                        <span className="block text-left text-xs text-slate-500">
                          Marcar solo si se rechazó el carro completo
                        </span>
                      </span>
                    </label>
                    </>
                  )}

                  {(esControlSap || (etapaActual === 'Horneado' && !esCalidadHorno)) && (
                    <div className="pt-2">
                      <label className={`${ESTILO_LABEL} mb-2 text-center`}>
                        {esControlSap ? 'Foto definitiva de la OT (opcional)' : 'Foto de la OT (opcional)'}
                      </label>
                      <div className="flex justify-center px-6 pt-6 pb-7 border-2 border-slate-200 border-dashed rounded-2xl hover:border-amber-500 hover:bg-amber-50/30 transition-all bg-slate-50 relative">
                        {fotoBase64 ? (
                          <div className="space-y-3 text-center w-full">
                            <img
                              src={fotoBase64}
                              alt="Vista previa OT"
                              className="max-h-64 rounded-xl mx-auto shadow-md border border-slate-200"
                            />
                            <button
                              type="button"
                              onClick={() => setFotoBase64(null)}
                              className="text-xs text-red-500 font-bold hover:text-red-700 transition-colors uppercase tracking-wider"
                            >
                              Reemplazar Foto
                            </button>
                          </div>
                        ) : (
                          <div className="space-y-3 text-center">
                            <Camera className="mx-auto h-12 w-12 text-slate-300" />
                            <div className="flex text-sm text-slate-600 justify-center">
                              <label className="relative cursor-pointer bg-white rounded-xl font-bold text-amber-700 hover:text-amber-800 px-5 py-2.5 shadow-sm border border-slate-200 hover:border-amber-300 transition-all">
                                <span>Tomar Foto / Abrir Cámara</span>
                                <input
                                  type="file"
                                  accept="image/*"
                                  capture="environment"
                                  onChange={handleCapturePhoto}
                                  className="sr-only"
                                />
                              </label>
                            </div>
                            <p className="text-[10px] text-slate-400 font-medium uppercase tracking-wider">
                              Captura clara de la ficha física
                            </p>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={uploading}
                    className="w-full py-4 px-4 bg-amber-700 hover:bg-amber-800 disabled:bg-slate-300 disabled:shadow-none text-white font-bold rounded-2xl shadow-lg shadow-amber-900/20 transition-all flex items-center justify-center gap-2 text-base mt-6"
                  >
                    {uploading ? (
                      <>Guardando...</>
                    ) : (
                      <>
                        <CheckCircle className="w-5 h-5" />{' '}
                        {esCalidadHorno
                          ? 'Guardar control de calidad'
                          : completarPacking
                          ? 'Guardar carro pendiente'
                          : soloSobrantes
                          ? 'Guardar sobrantes'
                          : agregarPacking
                          ? 'Agregar carro'
                          : `Registrar OT en ${session.etapa}`}
                      </>
                    )}
                  </button>
                </form>
              </div>
            )}
          </div>
        )}

        {session.role === 'admin' && (
          <div className="space-y-6">
            <div className="grid grid-cols-4 gap-1.5 p-1.5 bg-slate-200/60 rounded-2xl max-w-2xl">
              {[
                ['monitoreo', 'Monitoreo'],
                ['lotes', 'Pan'],
                ['galletas', 'Galletas'],
                ['inventario', 'Inventario'],
              ].map(([id, texto]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setVistaAdmin(id)}
                  className={`py-2.5 px-2 rounded-xl text-xs sm:text-sm font-bold transition-all ${
                    vistaAdmin === id
                      ? 'bg-white text-amber-800 shadow-sm'
                      : 'text-slate-500'
                  }`}
                >
                  {texto}
                </button>
              ))}
            </div>

            {vistaAdmin === 'monitoreo' && <Monitoreo />}
            {vistaAdmin === 'lotes' && <AdminLotes />}
            {vistaAdmin === 'inventario' && (
              <>
                <Pestanas
                  opciones={[
                    ['mp', 'Materias primas'],
                    ['pt', 'Producto terminado'],
                  ]}
                  valor={inventarioAdmin}
                  onCambiar={setInventarioAdmin}
                />
                {inventarioAdmin === 'pt' ? (
                  <div className="space-y-6">
                    <SaldoSobrantes />
                    <InventarioPT />
                  </div>
                ) : (
                  <Inventario />
                )}
              </>
            )}
            {vistaAdmin === 'galletas' && <GalletasAdmin />}
          </div>
        )}
      </main>
    </div>
  );
}
