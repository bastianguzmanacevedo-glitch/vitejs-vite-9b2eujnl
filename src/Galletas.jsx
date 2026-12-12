import React, { useEffect, useMemo, useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  where,
} from 'firebase/firestore';
import { AlertTriangle, CheckCircle, Cookie, Package, Palette, Scale, Trash2 } from 'lucide-react';
import { COL_GALLETAS, db } from './firebase';
import { isoLocal, rangoPreset } from './catalogo';
import CATALOGO from './galletasCatalogo.json';

// --- GALLETAS: sin planificación ni OT; se registra por producto y fecha ---
export const PUESTOS_GALLETAS = [
  {
    id: 'Dosificación',
    icon: Scale,
    descripcion: 'Pesaje de materias primas por batch',
  },
  { id: 'Producción', icon: Cookie, descripcion: 'De masa a galletas granel' },
  { id: 'Decoración', icon: Palette, descripcion: 'Bandejas decoradas' },
  { id: 'PT', icon: Package, descripcion: 'Producto terminado en cajas' },
];

const ESTILO_INPUT =
  'w-full px-4 py-3 rounded-xl border border-slate-200 text-sm font-medium bg-slate-50 focus:bg-white focus:ring-2 focus:ring-amber-500 transition-all';
const ESTILO_LABEL = 'block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5';

const ES_ENTERO = /^\d+$/;
const fmt = (n, dec = 0) => Number(n || 0).toLocaleString('es-CL', { maximumFractionDigits: dec });
const ahora = () => {
  const d = new Date();
  return {
    fecha: isoLocal(d),
    fechaStr: d.toLocaleDateString('es-CL'),
    horaStr: d.toLocaleTimeString('es-CL', {
      hour: '2-digit',
      minute: '2-digit',
    }),
  };
};
const productosDe = (puesto) =>
  puesto === 'Decoración' ? CATALOGO.decorados : puesto === 'PT' ? CATALOGO.pt : CATALOGO.granel;

// Texto corto de lo registrado (Monitoreo y listas)
// Control de liberación de las fichas P04-R21 (decorado) y P04-R15 (PT)
const CONTROLES_LIBERACION = {
  Decoración: [['producto', 'Producto decorado']],
  PT: [
    ['etiquetaProducto', 'Etiqueta corresponde al producto'],
    ['etiquetaCaja', 'Etiqueta corresponde a la caja'],
    ['fechaElaboracion', 'Corresponde la fecha de elaboración'],
  ],
};
const ACCIONES_LIBERACION = [
  'Se pide cambio de etiqueta',
  'Se pide cambio de fecha',
  'Se pide completar OT',
];
const textoLiberacion = (c) =>
  !c
    ? ''
    : c.cumple
      ? ` · liberación: cumple (${c.liberadoPor})`
      : ` · liberación: NO cumple, ${c.accionCorrectiva.toLowerCase()} (${c.liberadoPor})`;

export const textoGalleta = (r) => {
  if (r.puesto === 'Dosificación') {
    const cambios = (r.materias || [])
      .filter((m) => m.codigoElegido)
      .map(
        (m) =>
          ` · usó ${m.nombreElegido} (${m.codigoElegido})${
            m.cantidadElegida != null ? ` ${fmt(m.cantidadElegida)} ${m.unidadElegida}` : ''
          } en vez de ${m.nombre}`
      )
      .join('');
    return `${r.batches} batch${r.batches === 1 ? '' : 'es'} dosificado${r.batches === 1 ? '' : 's'}${cambios}`;
  }
  if (r.puesto === 'Producción') {
    return `${r.batches} batch · ${fmt(r.cantidadElaborada)} u elaboradas · merma ${fmt(r.merma)} u`;
  }
  if (r.puesto === 'Decoración') {
    const mermaDeco = r.merma != null ? ` · merma ${fmt(r.merma)} u` : '';
    return `${fmt(r.bandejas)} bandejas · ${fmt(r.unidades)} u${mermaDeco}${textoLiberacion(r.controlLiberacion)}`;
  }
  if (r.puesto === 'PT') return `${fmt(r.cajas)} cajas${textoLiberacion(r.controlLiberacion)}`;
  return '';
};

// Registros de galletas entre dos fechas (AAAA-MM-DD), en tiempo real
export const useRegistrosGalletas = (desde, hasta, { todo = false } = {}) => {
  const [registros, setRegistros] = useState([]);
  const [cargando, setCargando] = useState(true);
  useEffect(() => {
    setCargando(true);
    const col = collection(db, COL_GALLETAS);
    const q = todo ? col : query(col, where('fecha', '>=', desde), where('fecha', '<=', hasta));
    return onSnapshot(
      q,
      (snap) => {
        setRegistros(
          snap.docs
            .map((d) => ({ id: d.id, ...d.data() }))
            .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0))
        );
        setCargando(false);
      },
      (err) => {
        console.error('Error al leer los registros de galletas:', err);
        setCargando(false);
      }
    );
  }, [desde, hasta, todo]);
  return { registros, cargando };
};

export const borrarRegistroGalleta = async (r) => {
  if (
    !window.confirm(
      `¿Eliminar el registro de ${r.puesto}: ${r.nombre} (${textoGalleta(r)})?\n\nNo se puede deshacer.`
    )
  ) {
    return;
  }
  try {
    await deleteDoc(doc(db, COL_GALLETAS, r.id));
  } catch (err) {
    console.error(err);
    alert('No se pudo eliminar. Revisa la conexión.');
  }
};

// --- FORMULARIO DE CADA PUESTO ---
const FormularioPuesto = ({ puesto, session }) => {
  const [codigo, setCodigo] = useState('');
  const [batches, setBatches] = useState('1');
  const [marcadas, setMarcadas] = useState({});
  // Materia prima cambiada por línea (código de la receta -> alternativa elegida)
  const [elegidas, setElegidas] = useState({});
  const [cambiando, setCambiando] = useState(null);
  // Cantidad usada de una alternativa con unidad propia (ej. huevos quebrados en unidades)
  const [cantAlt, setCantAlt] = useState({});
  const [elaborada, setElaborada] = useState('');
  const [merma, setMerma] = useState('');
  const [bandejas, setBandejas] = useState('');
  const [unidadesManual, setUnidadesManual] = useState('');
  const [cajas, setCajas] = useState('');
  // Control de liberación: { control: true | false }, acción correctiva y quién libera
  const [liberacion, setLiberacion] = useState({});
  const [accionLib, setAccionLib] = useState('');
  const [liberadoPor, setLiberadoPor] = useState('');
  const [obs, setObs] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [okMsg, setOkMsg] = useState('');

  const productos = productosDe(puesto);
  const producto = productos.find((p) => p.codigo === codigo);
  const nBatches = ES_ENTERO.test(batches) ? Number(batches) : 0;
  const rendimiento = producto?.rendimiento ? producto.rendimiento * nBatches : null;
  const unidadesDeco =
    puesto === 'Decoración' && producto?.porBandeja && ES_ENTERO.test(bandejas)
      ? Number(bandejas) * producto.porBandeja
      : null;

  const controles = CONTROLES_LIBERACION[puesto] || [];
  const noCumple = controles.some(([id]) => liberacion[id] === false);

  const limpiar = () => {
    setCodigo('');
    setBatches('1');
    setMarcadas({});
    setElegidas({});
    setCambiando(null);
    setCantAlt({});
    setElaborada('');
    setMerma('');
    setBandejas('');
    setUnidadesManual('');
    setCajas('');
    setLiberacion({});
    setAccionLib('');
    setLiberadoPor('');
    setObs('');
  };

  const guardar = async (e) => {
    e.preventDefault();
    setOkMsg('');
    if (!producto) return setErrorMsg('Elige el producto');
    const datos = {};
    if (puesto === 'Dosificación' || puesto === 'Producción') {
      if (!nBatches) return setErrorMsg('Ingresa la cantidad de batches (1 o más)');
      datos.batches = nBatches;
    }
    if (puesto === 'Dosificación') {
      const faltan = producto.materias.filter((m) => !marcadas[m.codigo]);
      if (faltan.length) {
        const nombreUsado = (m) =>
          (m.alternativas || []).find((x) => x.codigo === elegidas[m.codigo])?.nombre || m.nombre;
        return setErrorMsg(`Falta marcar: ${faltan.map(nombreUsado).join(', ')}`);
      }
      for (const m of producto.materias) {
        const alt = (m.alternativas || []).find((a) => a.codigo === elegidas[m.codigo]);
        if (
          alt?.unidad &&
          !(ES_ENTERO.test(cantAlt[m.codigo] || '') && Number(cantAlt[m.codigo]) > 0)
        ) {
          return setErrorMsg(`Ingresa cuántas unidades de ${alt.nombre} usaste`);
        }
      }
      datos.materias = producto.materias.map(({ alternativas, ...m }) => {
        const alt = (alternativas || []).find((a) => a.codigo === elegidas[m.codigo]);
        return {
          ...m,
          cantidad: Math.round(m.cantidad * nBatches * 1000) / 1000,
          ...(alt ? { codigoElegido: alt.codigo, nombreElegido: alt.nombre } : {}),
          ...(alt?.unidad
            ? { cantidadElegida: Number(cantAlt[m.codigo]), unidadElegida: alt.unidad }
            : {}),
        };
      });
    }
    if (puesto === 'Producción') {
      if (!ES_ENTERO.test(elaborada.trim())) {
        return setErrorMsg('Ingresa la cantidad elaborada (unidades reales)');
      }
      if (!ES_ENTERO.test(merma.trim()))
        return setErrorMsg('Ingresa la merma en unidades (0 si no hubo)');
      datos.rendimientoTeorico = rendimiento;
      datos.cantidadElaborada = Number(elaborada);
      datos.merma = Number(merma);
    }
    if (puesto === 'Decoración') {
      if (!ES_ENTERO.test(bandejas.trim()) || Number(bandejas) <= 0) {
        return setErrorMsg('Ingresa las bandejas decoradas');
      }
      const unidades =
        unidadesDeco ?? (ES_ENTERO.test(unidadesManual) ? Number(unidadesManual) : null);
      if (unidades == null) return setErrorMsg('Ingresa las unidades decoradas');
      datos.bandejas = Number(bandejas);
      datos.porBandeja = producto.porBandeja ?? null;
      datos.unidades = unidades;
      if (!ES_ENTERO.test(merma.trim()))
        return setErrorMsg('Ingresa la merma en unidades (0 si no hubo)');
      datos.merma = Number(merma);
    }
    if (puesto === 'PT') {
      if (!ES_ENTERO.test(cajas.trim()) || Number(cajas) <= 0) {
        return setErrorMsg('Ingresa las cajas de producto terminado');
      }
      datos.cajas = Number(cajas);
      datos.bolsasPorCaja = producto.bolsasPorCaja ?? null;
    }
    if (controles.length) {
      const falta = controles.find(([id]) => liberacion[id] == null);
      if (falta) return setErrorMsg(`Control de liberación: marca si cumple "${falta[1]}"`);
      if (noCumple && !accionLib) {
        return setErrorMsg('Control de liberación: elige la acción correctiva');
      }
      if (!liberadoPor.trim()) return setErrorMsg('Control de liberación: escribe quién libera');
      datos.controlLiberacion = {
        cumple: !noCumple,
        controles: Object.fromEntries(controles.map(([id]) => [id, liberacion[id]])),
        accionCorrectiva: noCumple ? accionLib : null,
        liberadoPor: liberadoPor.trim(),
      };
    }
    setErrorMsg('');
    setGuardando(true);
    try {
      await addDoc(collection(db, COL_GALLETAS), {
        linea: 'Galletas',
        puesto,
        codigo: producto.codigo,
        nombre: producto.nombre,
        ...datos,
        observaciones: obs.trim() || null,
        operario: session.user,
        ...ahora(),
        createdAt: serverTimestamp(),
      });
      setOkMsg(`Registrado: ${producto.nombre}`);
      limpiar();
    } catch (err) {
      console.error(err);
      setErrorMsg('No se pudo guardar. Revisa la señal o el WiFi y vuelve a intentarlo.');
    } finally {
      setGuardando(false);
    }
  };

  return (
    <form onSubmit={guardar} className="space-y-5">
      {errorMsg && (
        <div className="p-4 bg-red-50 border border-red-100 text-red-700 text-sm rounded-2xl flex items-center gap-3">
          <AlertTriangle className="w-5 h-5 shrink-0 text-red-500" /> {errorMsg}
        </div>
      )}
      {okMsg && (
        <div className="p-4 bg-emerald-50 border border-emerald-100 text-emerald-800 text-sm rounded-2xl flex items-center gap-3">
          <CheckCircle className="w-5 h-5 shrink-0 text-emerald-500" /> {okMsg}
        </div>
      )}

      <div>
        <label className={ESTILO_LABEL}>
          {puesto === 'Decoración'
            ? 'Variedad decorada'
            : puesto === 'PT'
              ? 'Producto terminado'
              : 'Galleta'}
        </label>
        <select
          aria-label="Producto"
          value={codigo}
          onChange={(e) => {
            setCodigo(e.target.value);
            setMarcadas({});
            setElegidas({});
            setCambiando(null);
            setErrorMsg('');
          }}
          className={ESTILO_INPUT}
        >
          <option value="">-- Elige --</option>
          {productos.map((p) => (
            <option key={p.codigo} value={p.codigo}>
              {p.nombre} ({p.codigo})
            </option>
          ))}
        </select>
      </div>

      {(puesto === 'Dosificación' || puesto === 'Producción') && (
        <div>
          <label className={ESTILO_LABEL}>Cantidad de batches</label>
          <input
            type="text"
            inputMode="numeric"
            aria-label="Batches"
            value={batches}
            onChange={(e) => {
              setBatches(e.target.value.replace(/\D/g, ''));
              setMarcadas({});
            }}
            className={ESTILO_INPUT}
          />
        </div>
      )}

      {puesto === 'Dosificación' && producto && nBatches > 0 && (
        <div className="space-y-2">
          <p className={ESTILO_LABEL}>
            Materias primas para {nBatches} batch{nBatches === 1 ? '' : 'es'} (marca cada una al
            pesarla)
          </p>
          {producto.materias.map((m) => {
            const ok = !!marcadas[m.codigo];
            const alt = (m.alternativas || []).find((a) => a.codigo === elegidas[m.codigo]);
            return (
              <div key={m.codigo}>
                <label
                  key={m.codigo}
                  className={`flex items-center gap-3 p-3.5 rounded-2xl border cursor-pointer transition-all ${
                    ok ? 'bg-emerald-50 border-emerald-300' : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={ok}
                    onChange={(e) =>
                      setMarcadas((x) => ({
                        ...x,
                        [m.codigo]: e.target.checked,
                      }))
                    }
                    className="w-5 h-5 accent-emerald-600 [color-scheme:light]"
                  />
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm font-bold text-slate-800">
                      {alt ? alt.nombre : m.nombre}
                    </span>
                    <span className="text-xs text-slate-500">{alt ? alt.codigo : m.codigo}</span>
                    {alt && (
                      <span className="block text-xs font-bold text-indigo-700">
                        En vez de {m.nombre} ({m.codigo})
                      </span>
                    )}
                  </span>
                  <span className="font-mono text-sm font-black text-slate-700 whitespace-nowrap">
                    {alt?.unidad
                      ? `${cantAlt[m.codigo] || '?'} ${alt.unidad}`
                      : `${fmt(m.cantidad * nBatches, 3)} ${m.unidad}`}
                  </span>
                </label>
                {m.alternativas?.length > 0 && (
                  <div className="mt-2 space-y-2">
                    <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-2">
                      <button
                        type="button"
                        onClick={() => setCambiando(cambiando === m.codigo ? null : m.codigo)}
                        className="text-sm font-bold px-5 py-2.5 rounded-xl border bg-white border-indigo-200 text-indigo-700 hover:border-indigo-400 transition-all"
                      >
                        Cambiar materia prima
                      </button>
                      {alt?.unidad && (
                        <label className="flex items-center gap-2 text-xs font-bold text-indigo-900">
                          Cantidad usada
                          <input
                            type="text"
                            inputMode="numeric"
                            aria-label={`Cantidad de ${alt.nombre}`}
                            value={cantAlt[m.codigo] || ''}
                            onChange={(e) =>
                              setCantAlt((x) => ({
                                ...x,
                                [m.codigo]: e.target.value.replace(/D/g, ''),
                              }))
                            }
                            placeholder="Ej. 40"
                            className="w-24 px-3 py-1.5 rounded-lg border border-indigo-300 bg-white text-sm font-bold text-slate-800 focus:ring-2 focus:ring-indigo-400"
                          />
                          {alt.unidad === 'u' ? 'unidades' : alt.unidad}
                        </label>
                      )}
                    </div>
                    {cambiando === m.codigo && (
                      <div className="p-3 bg-indigo-50/60 border border-indigo-200 rounded-xl space-y-2">
                        <p className="text-xs font-bold text-indigo-900">
                          ¿Qué materia prima se usa?
                        </p>
                        {[
                          { codigo: m.codigo, nombre: m.nombre, receta: true },
                          ...m.alternativas,
                        ].map((a) => {
                          const actual = (elegidas[m.codigo] || m.codigo) === a.codigo;
                          return (
                            <button
                              key={a.codigo}
                              type="button"
                              disabled={actual}
                              onClick={() => {
                                setElegidas((x) => {
                                  const n = { ...x };
                                  if (a.receta) delete n[m.codigo];
                                  else n[m.codigo] = a.codigo;
                                  return n;
                                });
                                setMarcadas((x) => ({
                                  ...x,
                                  [m.codigo]: false,
                                }));
                                setCambiando(null);
                              }}
                              className={`w-full text-left p-2.5 rounded-lg border text-sm transition-all ${
                                actual
                                  ? 'bg-indigo-600 border-indigo-600 text-white'
                                  : 'bg-white border-slate-200 text-slate-700 hover:border-indigo-400'
                              }`}
                            >
                              <span className="font-bold">{a.nombre}</span>{' '}
                              <span className="text-xs opacity-75">({a.codigo})</span>
                              {a.receta && <span className="text-xs opacity-75"> · receta</span>}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {puesto === 'Producción' && (
        <>
          {rendimiento != null && (
            <p className="text-sm text-slate-600">
              Rendimiento teórico:{' '}
              <span className="font-black text-slate-800">{fmt(rendimiento)} u</span>
            </p>
          )}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className={ESTILO_LABEL}>Cantidad elaborada (u)</label>
              <input
                type="text"
                inputMode="numeric"
                aria-label="Cantidad elaborada"
                value={elaborada}
                onChange={(e) => setElaborada(e.target.value.replace(/\D/g, ''))}
                className={ESTILO_INPUT}
              />
            </div>
            <div>
              <label className={ESTILO_LABEL}>Merma (u)</label>
              <input
                type="text"
                inputMode="numeric"
                aria-label="Merma"
                value={merma}
                onChange={(e) => setMerma(e.target.value.replace(/\D/g, ''))}
                className={ESTILO_INPUT}
              />
            </div>
          </div>
        </>
      )}

      {puesto === 'Decoración' && (
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className={ESTILO_LABEL}>Bandejas</label>
            <input
              type="text"
              inputMode="numeric"
              aria-label="Bandejas"
              value={bandejas}
              onChange={(e) => setBandejas(e.target.value.replace(/\D/g, ''))}
              className={ESTILO_INPUT}
            />
          </div>
          <div>
            <label className={ESTILO_LABEL}>
              Unidades
              {producto?.porBandeja ? ` (${producto.porBandeja} por bandeja)` : ''}
            </label>
            {producto && !producto.porBandeja ? (
              <input
                type="text"
                inputMode="numeric"
                aria-label="Unidades"
                value={unidadesManual}
                onChange={(e) => setUnidadesManual(e.target.value.replace(/\D/g, ''))}
                className={ESTILO_INPUT}
              />
            ) : (
              <p className="px-4 py-3 rounded-xl bg-slate-100 font-black text-slate-700">
                {unidadesDeco != null ? fmt(unidadesDeco) : '-'}
              </p>
            )}
          </div>
          <div className="col-span-2">
            <label className={ESTILO_LABEL}>Merma (u)</label>
            <input
              type="text"
              inputMode="numeric"
              aria-label="Merma"
              value={merma}
              onChange={(e) => setMerma(e.target.value.replace(/\D/g, ''))}
              placeholder="0 si no hubo"
              className={ESTILO_INPUT}
            />
          </div>
        </div>
      )}

      {puesto === 'PT' && (
        <div>
          <label className={ESTILO_LABEL}>
            Cajas
            {producto?.bolsasPorCaja ? ` (${producto.bolsasPorCaja} bolsas por caja)` : ''}
          </label>
          <input
            type="text"
            inputMode="numeric"
            aria-label="Cajas"
            value={cajas}
            onChange={(e) => setCajas(e.target.value.replace(/\D/g, ''))}
            className={ESTILO_INPUT}
          />
        </div>
      )}

      {controles.length > 0 && (
        <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-4">
          <p className="text-sm font-black text-slate-800">Control de liberación</p>
          {controles.map(([id, textoControl]) => (
            <div key={id} className="space-y-2">
              <p className="text-sm font-bold text-slate-700">{textoControl}</p>
              <div className="grid grid-cols-2 gap-2">
                {[
                  [true, 'Cumple', 'bg-emerald-600 border-emerald-600 text-white'],
                  [false, 'No cumple', 'bg-red-600 border-red-600 text-white'],
                ].map(([valor, t, activo]) => (
                  <button
                    key={t}
                    type="button"
                    aria-label={`${textoControl}: ${t}`}
                    aria-pressed={liberacion[id] === valor}
                    onClick={() => setLiberacion((x) => ({ ...x, [id]: valor }))}
                    className={`py-2.5 rounded-xl border text-sm font-bold transition-all ${
                      liberacion[id] === valor ? activo : 'bg-white border-slate-200 text-slate-600'
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>
          ))}
          {noCumple && (
            <div>
              <label className={ESTILO_LABEL}>Acción correctiva</label>
              <select
                aria-label="Acción correctiva"
                value={accionLib}
                onChange={(e) => setAccionLib(e.target.value)}
                className={ESTILO_INPUT}
              >
                <option value="">-- Elige --</option>
                {ACCIONES_LIBERACION.map((a) => (
                  <option key={a}>{a}</option>
                ))}
              </select>
            </div>
          )}
          <div>
            <label className={ESTILO_LABEL}>Quién libera</label>
            <input
              type="text"
              aria-label="Quién libera"
              value={liberadoPor}
              onChange={(e) => setLiberadoPor(e.target.value)}
              className={ESTILO_INPUT}
            />
          </div>
        </div>
      )}

      {puesto !== 'Dosificación' && (
        <div>
          <label className={ESTILO_LABEL}>Observaciones (opcional)</label>
          <input
            type="text"
            aria-label="Observaciones"
            value={obs}
            onChange={(e) => setObs(e.target.value)}
            placeholder={puesto === 'Producción' ? 'Ej. huevo quebrado (12 huevos)' : ''}
            className={ESTILO_INPUT}
          />
        </div>
      )}

      <button
        type="submit"
        disabled={guardando}
        className="w-full py-4 px-4 bg-amber-700 hover:bg-amber-800 disabled:bg-slate-300 text-white font-bold rounded-2xl shadow-lg shadow-amber-900/20 flex items-center justify-center gap-2 text-base"
      >
        {guardando ? (
          'Guardando...'
        ) : (
          <>
            <CheckCircle className="w-5 h-5" /> Registrar en {puesto}
          </>
        )}
      </button>
    </form>
  );
};

// --- PUESTO GALLETAS (operarios) ---
export default function Galletas({ session }) {
  const [puesto, setPuesto] = useState(() => {
    try {
      const p = localStorage.getItem('espigal_puesto_galletas');
      return PUESTOS_GALLETAS.some((x) => x.id === p) ? p : 'Dosificación';
    } catch {
      return 'Dosificación';
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem('espigal_puesto_galletas', puesto);
    } catch {
      // Sin almacenamiento: parte en Dosificación la próxima vez
    }
  }, [puesto]);

  const hoy = isoLocal(new Date());
  const { registros } = useRegistrosGalletas(hoy, hoy);
  const deHoy = registros.filter((r) => r.puesto === puesto);
  const info = PUESTOS_GALLETAS.find((p) => p.id === puesto);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-4 gap-1.5 p-1.5 bg-slate-200/60 rounded-2xl">
        {PUESTOS_GALLETAS.map(({ id, icon: Icono }) => (
          <button
            key={id}
            type="button"
            onClick={() => setPuesto(id)}
            className={`py-2.5 px-1 rounded-xl text-[11px] sm:text-sm font-bold flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 transition-all ${
              puesto === id ? 'bg-white text-amber-800 shadow-sm' : 'text-slate-500'
            }`}
          >
            <Icono className="w-4 h-4" /> {id}
          </button>
        ))}
      </div>

      <div className="bg-white rounded-3xl p-6 sm:p-8 shadow-sm border border-slate-100">
        <h2 className="text-2xl font-black text-slate-800 mb-1">Galletas · {puesto}</h2>
        <p className="text-sm text-slate-500 mb-6">{info.descripcion}.</p>
        <FormularioPuesto key={puesto} puesto={puesto} session={session} />
      </div>

      <div className="bg-white rounded-3xl p-5 shadow-sm border border-slate-100">
        <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-3">
          Registrado hoy en {puesto} ({deHoy.length})
        </p>
        {deHoy.length === 0 ? (
          <p className="text-sm text-slate-400">Todavía nada.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {deHoy.map((r) => (
              <li key={r.id} className="py-2.5 flex items-start justify-between gap-3">
                <span className="min-w-0">
                  <span className="block text-sm font-bold text-slate-800">{r.nombre}</span>
                  <span className="text-xs text-slate-500">
                    {textoGalleta(r)} · {r.operario} · {r.horaStr}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

// --- PANEL ADMIN: AVANCE DE GALLETAS ---
export function GalletasAdmin() {
  const [preset, setPreset] = useState('hoy');
  const [[desde, hasta], setRango] = useState(() => rangoPreset('hoy'));
  const { registros, cargando } = useRegistrosGalletas(desde, hasta);

  // Totales por producto en cada etapa
  const resumen = useMemo(() => {
    const por = (puesto, campos) => {
      const mapa = new Map();
      for (const r of registros.filter((x) => x.puesto === puesto)) {
        const t = mapa.get(r.codigo) || {
          codigo: r.codigo,
          nombre: r.nombre,
          registros: 0,
        };
        t.registros += 1;
        for (const c of campos) t[c] = (t[c] || 0) + (r[c] || 0);
        mapa.set(r.codigo, t);
      }
      return [...mapa.values()].sort((a, b) => a.nombre.localeCompare(b.nombre));
    };
    return {
      dosificacion: por('Dosificación', ['batches']),
      granel: por('Producción', ['batches', 'rendimientoTeorico', 'cantidadElaborada', 'merma']),
      decoracion: por('Decoración', ['bandejas', 'unidades', 'merma']),
      pt: por('PT', ['cajas']),
    };
  }, [registros]);
  const suma = (lista, c) => lista.reduce((a, x) => a + (x[c] || 0), 0);

  const Tabla = ({ titulo, filas, columnas }) => (
    <div className="bg-white rounded-3xl border border-slate-100 shadow-sm overflow-hidden">
      <p className="px-5 pt-4 pb-2 text-sm font-black text-slate-800">{titulo}</p>
      {filas.length === 0 ? (
        <p className="px-5 pb-4 text-sm text-slate-400">Sin registros.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm text-slate-600">
            <thead className="text-[10px] font-bold text-slate-400 uppercase tracking-wider border-b border-slate-100">
              <tr>
                <th className="px-5 py-2">Producto</th>
                {columnas.map(([, t]) => (
                  <th key={t} className="px-4 py-2 text-right">
                    {t}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50">
              {filas.map((f) => (
                <tr key={f.codigo}>
                  <td className="px-5 py-2.5">
                    <span className="font-bold text-slate-800 block">{f.nombre}</span>
                    <span className="text-xs text-slate-400">{f.codigo}</span>
                  </td>
                  {columnas.map(([c]) => (
                    <td key={c} className="px-4 py-2.5 text-right font-bold text-slate-700">
                      {fmt(f[c])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );

  const tarjetas = [
    ['Batches dosificados', fmt(suma(resumen.dosificacion, 'batches'))],
    ['Granel elaborado (u)', fmt(suma(resumen.granel, 'cantidadElaborada'))],
    ['Merma granel (u)', fmt(suma(resumen.granel, 'merma'))],
    ['Decoradas (u)', fmt(suma(resumen.decoracion, 'unidades'))],
    ['PT (cajas)', fmt(suma(resumen.pt, 'cajas'))],
  ];

  return (
    <div className="space-y-4">
      <div className="bg-white p-5 rounded-3xl border border-slate-100 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-black text-slate-800">Galletas</h2>
          <p className="text-sm text-slate-500">
            Avance de producción granel, decoración y PT
            {cargando ? ' · cargando...' : ` · ${registros.length} registros`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            ['hoy', 'Hoy'],
            ['semana', 'Esta semana'],
            ['mes', 'Este mes'],
          ].map(([id, texto]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setPreset(id);
                setRango(rangoPreset(id));
              }}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold border ${
                preset === id
                  ? 'bg-amber-700 text-white border-amber-700'
                  : 'bg-white text-slate-600 border-slate-200'
              }`}
            >
              {texto}
            </button>
          ))}
          <input
            type="date"
            aria-label="Desde"
            value={desde}
            max={hasta}
            onChange={(e) => e.target.value && (setPreset(''), setRango([e.target.value, hasta]))}
            className="px-2.5 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold text-slate-700"
          />
          <input
            type="date"
            aria-label="Hasta"
            value={hasta}
            min={desde}
            onChange={(e) => e.target.value && (setPreset(''), setRango([desde, e.target.value]))}
            className="px-2.5 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold text-slate-700"
          />
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        {tarjetas.map(([t, v]) => (
          <div key={t} className="bg-white p-4 rounded-3xl border border-slate-100 shadow-sm">
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">{t}</p>
            <p className="text-2xl font-black text-slate-800 mt-1">{v}</p>
          </div>
        ))}
      </div>

      <div className="grid lg:grid-cols-2 gap-4">
        <Tabla
          titulo="Producción granel"
          filas={resumen.granel}
          columnas={[
            ['batches', 'Batches'],
            ['rendimientoTeorico', 'Teórico'],
            ['cantidadElaborada', 'Elaborada'],
            ['merma', 'Merma'],
          ]}
        />
        <Tabla
          titulo="Decoración"
          filas={resumen.decoracion}
          columnas={[
            ['bandejas', 'Bandejas'],
            ['unidades', 'Unidades'],
            ['merma', 'Merma'],
          ]}
        />
        <Tabla
          titulo="Producto terminado (PT)"
          filas={resumen.pt}
          columnas={[['cajas', 'Cajas']]}
        />
        <Tabla
          titulo="Dosificación"
          filas={resumen.dosificacion}
          columnas={[['batches', 'Batches']]}
        />
      </div>

      <div className="bg-white rounded-3xl border border-slate-100 shadow-sm overflow-hidden">
        <p className="px-5 pt-4 pb-2 text-sm font-black text-slate-800">Detalle de registros</p>
        {registros.length === 0 ? (
          <p className="px-5 pb-4 text-sm text-slate-400">Sin registros en estas fechas.</p>
        ) : (
          <ul className="divide-y divide-slate-50">
            {registros.map((r) => (
              <li key={r.id} className="px-5 py-3 flex items-start justify-between gap-3">
                <span className="min-w-0">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-pink-700">
                    {r.puesto}
                  </span>
                  <span className="block text-sm font-bold text-slate-800">{r.nombre}</span>
                  <span className="text-xs text-slate-500">
                    {textoGalleta(r)} · {r.operario} · {r.fechaStr} {r.horaStr}
                    {r.observaciones ? ` · ${r.observaciones}` : ''}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => borrarRegistroGalleta(r)}
                  title="Eliminar registro"
                  className="p-2 text-red-500 hover:text-red-700 hover:bg-red-50 rounded-xl shrink-0"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
