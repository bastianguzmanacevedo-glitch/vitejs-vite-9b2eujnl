import React, { useEffect, useState } from 'react';
import {
  arrayUnion,
  collection,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { CheckCircle, ChevronRight, PackageSearch, X } from 'lucide-react';
import { COL_CONTEOS, COL_CALENDARIO_CONTEOS, db, ES_PRUEBA } from './firebase';
import { isoLocal } from './catalogo';
import { useInventarioProyectado } from './stock';

// Quiénes cuentan y en qué momento (solo se cuenta en esos dos momentos)
const CONTADORES = ['Marcelino', 'Maximiliano', 'Bastián'];
const MOMENTOS = ['Antes de entregar MP', 'Después de dosificar'];

const numero = (n) =>
  Number(n || 0).toLocaleString('es-CL', { maximumFractionDigits: 3 });
const fechaLarga = (iso) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString('es-CL', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
// Un conteo por producto, almacén y día: corregirlo actualiza el mismo registro
const idConteo = (fecha, item) => `${fecha}_${item.codigo}_${item.alm}`;
const horaDe = (ts) =>
  ts?.toDate
    ? ts.toDate().toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' })
    : '';

// Lo contado frente a lo que quedará en SAP, con el stock del momento del conteo
const Diferencia = ({ conteo, um }) => {
  if (conteo.quedaraSap == null) return null;
  const dif = Math.round((conteo.cantidad - conteo.quedaraSap) * 1000) / 1000;
  return (
    <span className={`block text-xs font-bold mt-0.5 ${dif ? 'text-red-700' : 'text-emerald-700'}`}>
      Quedará en SAP: {numero(conteo.quedaraSap)} {um} ·{' '}
      {dif ? `diferencia ${dif > 0 ? '+' : ''}${numero(dif)} ${um}` : 'cuadra'}
    </span>
  );
};

const CuadroConteo = ({ item, previo, usuario, fecha, stock, onCerrar }) => {
  const [cantidad, setCantidad] = useState(previo ? String(previo.cantidad) : '');
  const [contadoPor, setContadoPor] = useState(
    previo?.contadoPor ||
      CONTADORES.find((c) => c.toLowerCase() === String(usuario).toLowerCase()) ||
      ''
  );
  const [momento, setMomento] = useState(previo?.momento || '');
  const [observacion, setObservacion] = useState(previo?.observacion || '');
  const [guardando, setGuardando] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const guardar = async (e) => {
    e.preventDefault();
    const valor = Number(String(cantidad).replace(',', '.'));
    if (String(cantidad).trim() === '' || !Number.isFinite(valor) || valor < 0) {
      return setErrorMsg('Ingresa la cantidad contada (0 si no hay).');
    }
    if (!contadoPor) return setErrorMsg('Elige quién contó.');
    if (!momento) return setErrorMsg('Elige el momento del conteo.');
    setGuardando(true);
    setErrorMsg('');
    const datos = {
      cantidad: valor,
      contadoPor,
      momento,
      observacion: observacion.trim() || null,
      // Foto del stock al contar: después cambia con cada OT que se dosifica
      stockSap: stock?.sap ?? null,
      dosificadoSinDescontar: stock?.dosificado ?? null,
      quedaraSap: stock?.quedara ?? null,
      stockActualizado: stock?.actualizado ?? null,
    };
    try {
      const ref = doc(db, COL_CONTEOS, idConteo(fecha, item));
      if (previo) {
        // Corrección del mismo día: queda el valor anterior en el historial
        await updateDoc(ref, {
          ...datos,
          corregidoEn: serverTimestamp(),
          correcciones: arrayUnion({
            cantidad: previo.cantidad,
            contadoPor: previo.contadoPor,
            momento: previo.momento,
            hora: horaDe(previo.corregidoEn || previo.createdAt),
          }),
        });
      } else {
        await setDoc(ref, {
          fecha,
          codigo: item.codigo,
          alm: item.alm,
          nombre: item.nombre,
          um: item.um,
          ...datos,
          registradoPor: usuario,
          createdAt: serverTimestamp(),
        });
      }
      onCerrar();
    } catch (err) {
      console.error(err);
      setErrorMsg('No se pudo guardar. Revisa tu conexión a internet.');
      setGuardando(false);
    }
  };

  const boton = (activo) =>
    `py-2.5 px-2 rounded-xl border text-sm font-bold transition-all ${
      activo
        ? 'bg-amber-700 border-amber-700 text-white'
        : 'bg-slate-50 border-slate-200 text-slate-600 hover:border-amber-400'
    }`;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 flex items-end sm:items-center justify-center p-3"
      onClick={onCerrar}
    >
      <form
        onSubmit={guardar}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md bg-white rounded-3xl p-5 shadow-xl space-y-4 max-h-[92vh] overflow-y-auto"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
              {item.codigo} · Almacén {item.alm}
            </p>
            <h3 className="text-lg font-black text-slate-800 leading-tight">
              {item.nombre}
            </h3>
          </div>
          <button
            type="button"
            onClick={onCerrar}
            aria-label="Cerrar"
            className="p-1.5 text-slate-400 hover:text-slate-700"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div>
          <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">
            Cantidad contada ({item.um})
          </label>
          <input
            type="text"
            inputMode="decimal"
            autoFocus
            value={cantidad}
            onChange={(e) => setCantidad(e.target.value.replace(/[^\d.,]/g, ''))}
            placeholder="Ej. 125"
            className="w-full px-4 py-3.5 rounded-xl border border-slate-200 font-mono text-xl font-black text-slate-800 bg-slate-50 focus:bg-white focus:ring-2 focus:ring-amber-500"
          />
        </div>

        <div>
          <p className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">
            Quién contó
          </p>
          <div className="grid grid-cols-3 gap-2">
            {CONTADORES.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setContadoPor(c)}
                className={boton(contadoPor === c)}
              >
                {c}
              </button>
            ))}
          </div>
        </div>

        <div>
          <p className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">
            Momento del conteo
          </p>
          <div className="grid grid-cols-2 gap-2">
            {MOMENTOS.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMomento(m)}
                className={boton(momento === m)}
              >
                {m}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">
            Observación (opcional)
          </label>
          <input
            type="text"
            value={observacion}
            onChange={(e) => setObservacion(e.target.value)}
            placeholder="Ej. saco roto, falta etiqueta"
            className="w-full px-4 py-3 rounded-xl border border-slate-200 text-sm bg-slate-50 focus:bg-white focus:ring-2 focus:ring-amber-500"
          />
        </div>

        {errorMsg && <p className="text-sm font-bold text-red-600">{errorMsg}</p>}

        <button
          type="submit"
          disabled={guardando}
          className="w-full py-3.5 bg-amber-700 hover:bg-amber-800 disabled:bg-slate-300 text-white font-bold rounded-2xl"
        >
          {guardando ? 'Guardando...' : previo ? 'Guardar corrección' : 'Guardar conteo'}
        </button>
      </form>
    </div>
  );
};

// En la copia de prueba se puede ver otro día con ?fecha=AAAA-MM-DD
const fechaConteo = () => {
  const pedida = ES_PRUEBA && new URLSearchParams(window.location.search).get('fecha');
  return pedida && /^\d{4}-\d{2}-\d{2}$/.test(pedida) ? pedida : isoLocal(new Date());
};

// --- BODEGA: CONTEOS DE INVENTARIO DEL DÍA ---
export default function ConteosBodega({ session }) {
  const [fecha] = useState(fechaConteo);
  const [calendario, setCalendario] = useState(null);
  const [conteos, setConteos] = useState({});
  const [cargando, setCargando] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [abierto, setAbierto] = useState(null);

  useEffect(
    () =>
      onSnapshot(
        doc(db, COL_CALENDARIO_CONTEOS, fecha),
        (snap) => {
          setCalendario(snap.exists() ? snap.data() : null);
          setCargando(false);
        },
        (err) => {
          console.error('Error al leer el calendario de conteos:', err);
          setErrorMsg('No se pudo leer el calendario. Revisa tu conexión a internet.');
          setCargando(false);
        }
      ),
    [fecha]
  );

  useEffect(
    () =>
      onSnapshot(
        query(collection(db, COL_CONTEOS), where('fecha', '==', fecha)),
        (snap) =>
          setConteos(Object.fromEntries(snap.docs.map((d) => [d.id, d.data()]))),
        (err) => console.error('Error al leer los conteos:', err)
      ),
    [fecha]
  );

  const inventario = useInventarioProyectado();
  const stockDe = (it) => {
    if (!inventario.proyeccionLista) return null;
    const w = inventario.articulos
      .find((a) => a.codigo === it.codigo)
      ?.porAlmacen.find((x) => x.almacen === it.alm);
    return { ...(w || { sap: 0, dosificado: 0, quedara: 0 }), actualizado: inventario.datos.actualizado };
  };

  const items = calendario?.items || [];
  const contados = items.filter((it) => conteos[idConteo(fecha, it)]).length;

  return (
    <div className="bg-white rounded-3xl p-5 sm:p-8 shadow-sm border border-slate-100">
      <h2 className="text-2xl font-black text-slate-800 mb-1">Inventario</h2>
      <p className="text-sm text-slate-500 mb-5">
        Conteos de hoy, <span className="font-bold">{fechaLarga(fecha)}</span>.
        Toca un producto para ingresar lo contado.
      </p>

      {errorMsg && (
        <div className="mb-4 p-3 bg-red-50 border border-red-100 text-red-700 text-sm rounded-xl">
          {errorMsg}
        </div>
      )}

      {cargando ? (
        <p className="py-12 text-center text-slate-400 font-medium">Cargando conteos...</p>
      ) : items.length === 0 ? (
        <div className="py-12 text-center text-slate-400">
          <PackageSearch className="w-10 h-10 mx-auto mb-3 text-slate-300" />
          <p className="font-medium">No hay conteos programados para hoy.</p>
        </div>
      ) : (
        <>
          <div className="mb-4">
            <div className="flex justify-between text-xs font-bold text-slate-500 mb-1.5">
              <span>Contados</span>
              <span>
                {contados} de {items.length}
              </span>
            </div>
            <div className="h-2.5 bg-slate-100 rounded-full overflow-hidden">
              <div
                className={`h-full transition-all ${
                  contados === items.length ? 'bg-emerald-500' : 'bg-amber-500'
                }`}
                style={{ width: `${(contados / items.length) * 100}%` }}
              />
            </div>
          </div>
          <ul className="space-y-2.5">
            {items.map((it) => {
              const c = conteos[idConteo(fecha, it)];
              return (
                <li key={`${it.codigo}_${it.alm}`}>
                  <button
                    type="button"
                    onClick={() => setAbierto(it)}
                    className={`w-full text-left p-4 rounded-2xl border flex items-center justify-between gap-3 transition-all ${
                      c
                        ? 'bg-emerald-50 border-emerald-200'
                        : 'bg-slate-50 border-slate-200 hover:border-amber-400'
                    }`}
                  >
                    <span className="min-w-0">
                      <span className="block font-bold text-slate-800">{it.nombre}</span>
                      <span className="text-xs font-medium text-slate-500">
                        {it.codigo} · Almacén {it.alm} · {it.um}
                        {it.clase === 'F' ? ' · todos los días' : ''}
                      </span>
                      {c && (
                        <span className="block text-xs font-bold text-emerald-700 mt-1">
                          {numero(c.cantidad)} {it.um} · {c.contadoPor} · {c.momento}
                          {c.correcciones?.length ? ' · corregido' : ''}
                        </span>
                      )}
                      {c && <Diferencia conteo={c} um={it.um} />}
                    </span>
                    {c ? (
                      <CheckCircle className="w-6 h-6 text-emerald-500 shrink-0" />
                    ) : (
                      <ChevronRight className="w-6 h-6 text-slate-300 shrink-0" />
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
          <p className="mt-4 text-xs text-slate-400 text-center">
            Un producto contado se puede corregir durante el día tocándolo de nuevo.
          </p>
        </>
      )}

      {abierto && (
        <CuadroConteo
          item={abierto}
          previo={conteos[idConteo(fecha, abierto)]}
          usuario={session.user}
          fecha={fecha}
          stock={stockDe(abierto)}
          onCerrar={() => setAbierto(null)}
        />
      )}
    </div>
  );
}
