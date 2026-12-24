import React, { useEffect, useMemo, useState } from 'react';
import { collection, doc, onSnapshot, query, runTransaction, where } from 'firebase/firestore';
import { COL_OTS, db } from './firebase';
import { fechaRegistro, nombresDelPan, UNIDADES_POR_CAJA, UNIDADES_POR_LATA } from './catalogo';

// --- SOBRANTES DE PACKING ---
// Unidades buenas que no completaron una caja. Se guardan en el registro de
// Packing de la OT que las produjo (el lote):
//   sobrantes            unidades que quedaron en total
//   saldoSobrantes       las que aún no se usan
//   sobrantesDescartados unidades dadas de baja ("no queda más de este lote")
//   sobrantesCalculados  lo que calculó la app (puede ser negativo). Si es
//                        distinto de `sobrantes`, Packing lo corrigió o no cuadra
// La OT que las empaca guarda de dónde salieron:
//   sobrantesUsados [{otNumber, origenId, cantidad, fechaOrigen, operario, fechaStr, horaStr}]
//   (panOrigen: solo si el lote tiene otro nombre, ej. Fogaccia con Ciabatta cebolla)
//   (origenId null: lote que no estaba en la app, escrito a mano)
// Siempre en unidades, también en los panes que Amasado cuenta en latas.

const ES_ENTERO = /^\d+$/;
const ESTILO_INPUT =
  'w-full px-4 py-3 rounded-xl border border-slate-200 text-sm font-medium bg-white focus:ring-2 focus:ring-amber-500 transition-all';
const ESTILO_LABEL =
  'block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5';

const unidades = (n) => `${n} ${n === 1 ? 'unidad' : 'unidades'}`;
const nombreClave = (clave) => clave.replace('|', ' ');
const claveDe = (pan) => `${pan.categoria}|${pan.variedad}`;
const nombreDe = (pan) => nombreClave(claveDe(pan));
const fechaCorta = (iso) => iso.split('-').reverse().join('-');

export const sobrantesVacio = () => ({
  quedan: '',
  // true: Packing escribió la cantidad; false: vale la calculada
  tocado: false,
  usa: false,
  // id del lote -> { cantidad, cerrar }
  lotes: {},
  otro: false,
  otroOt: '',
  otroCantidad: '',
});

// Sobrantes de una OT = liberadas - mermas + sobrantes usados - cajas x panes
// por caja. Las cantidades en latas se pasan a unidades. Devuelve null si a ese
// pan le falta el dato de panes por caja (o por lata): se anota a mano.
//   estado 'ok' | 'faltan' (más cajas que panes) | 'caja' (sobra una caja o más)
//          'aprox': panes en latas. Su caja va por peso y la cantidad cambia, así
//          que es solo una referencia: se anota lo contado
export function calcularSobrantes({
  pan, tipo, producidas, rechazadas = 0, mermas = 0, usados = 0, cajas, anteriores = 0,
}) {
  const clave = `${pan?.categoria}|${pan?.variedad}`;
  const porCaja = UNIDADES_POR_CAJA[clave];
  const factor = tipo === 'latas' ? UNIDADES_POR_LATA[clave] : 1;
  if (!porCaja || !factor) return null;
  const liberadas = Math.max(producidas - rechazadas, 0) * factor;
  const enMermas = mermas * factor;
  const n = liberadas - enMermas + usados - cajas * porCaja - anteriores;
  return {
    n,
    estado: tipo === 'latas' ? 'aprox' : n < 0 ? 'faltan' : n >= porCaja ? 'caja' : 'ok',
    porCaja, liberadas, mermas: enMermas, usados, cajas, anteriores,
  };
}

// Unidades de otros lotes elegidas en el formulario
export const unidadesUsadas = (s) =>
  s.usa
    ? Object.values(s.lotes).reduce((a, e) => a + (Number(e.cantidad) || 0), 0) +
      (s.otro ? Number(s.otroCantidad) || 0 : 0)
    : 0;

// Lo que se guarda: la cantidad escrita o, si no se tocó, la calculada (solo si
// cuadra: un resultado negativo o de una caja o más no se suma al saldo)
export const conCalculo = (s, calculo) => ({
  ...s,
  quedan: s.tocado ? s.quedan : calculo?.estado === 'ok' ? String(calculo.n) : '',
  calculado: calculo && calculo.estado !== 'aprox' ? calculo.n : null,
});

// Lotes con saldo, en tiempo real y del más antiguo al más nuevo. Solo lee los
// que tienen saldo: son pocos documentos.
export function useSobrantes(activo) {
  const [lotes, setLotes] = useState([]);
  const [estado, setEstado] = useState('cargando');
  useEffect(() => {
    if (!activo) return;
    setEstado('cargando');
    return onSnapshot(
      query(collection(db, COL_OTS), where('saldoSobrantes', '>', 0)),
      (snap) => {
        setLotes(
          snap.docs
            .map((d) => ({ id: d.id, ...d.data() }))
            .map((d) => ({ ...d, fecha: fechaRegistro(d) }))
            .sort((a, b) => a.fecha.localeCompare(b.fecha) || a.otNumber.localeCompare(b.otNumber))
        );
        setEstado('listo');
      },
      (err) => {
        console.error('Error al leer los sobrantes:', err);
        setEstado('error');
      }
    );
  }, [activo]);
  return { lotes, estado };
}

// Lotes que sirven para ese pan, también los del mismo pan con otro nombre
export const lotesDelPan = (lotes, pan, otNumber) =>
  pan?.categoria && pan?.variedad
    ? lotes.filter((l) => nombresDelPan(pan).includes(claveDe(l)) && l.otNumber !== otNumber)
    : [];

export const hayDatosSobrantes = (s) => s.quedan.trim() !== '' || s.usa;

export function errorSobrantes(s, disponibles, otNumber) {
  if (s.quedan.trim() !== '' && !ES_ENTERO.test(s.quedan.trim())) {
    return 'Los sobrantes que quedan deben ser un número entero';
  }
  if (!s.usa) return '';
  const elegidos = Object.entries(s.lotes);
  if (!elegidos.length && !s.otro) {
    return 'Elige el lote de sobrantes que vas a usar, o desmarca "Usar sobrantes"';
  }
  for (const [id, e] of elegidos) {
    const lote = disponibles.find((l) => l.id === id);
    if (!lote) return 'Uno de los lotes elegidos ya no tiene sobrantes. Vuelve a elegir.';
    const cantidad = String(e.cantidad).trim();
    if (!ES_ENTERO.test(cantidad) || (Number(cantidad) === 0 && !e.cerrar)) {
      return `Ingresa cuántas unidades usaste del lote OT ${lote.otNumber}`;
    }
    if (Number(cantidad) > lote.saldoSobrantes) {
      return `El lote OT ${lote.otNumber} tiene ${unidades(lote.saldoSobrantes)}: no puedes usar ${cantidad}`;
    }
  }
  if (s.otro) {
    const ot = s.otroOt.trim();
    if (!/^\d{3,}$/.test(ot)) return 'Ingresa el N° de OT del otro lote de sobrantes';
    if (ot === otNumber) return 'El otro lote de sobrantes no puede ser esta misma OT';
    if (disponibles.some((l) => l.otNumber === ot)) {
      return `El lote OT ${ot} está en la lista: elígelo ahí`;
    }
    if (!ES_ENTERO.test(s.otroCantidad.trim()) || Number(s.otroCantidad) <= 0) {
      return `Ingresa cuántas unidades usaste del lote OT ${ot}`;
    }
  }
  return '';
}

// Dentro de la transacción que guarda el Packing: descuenta de cada lote lo
// usado y devuelve los campos que se agregan al registro. `previo` es el
// registro ya guardado, si existe. Lee antes de escribir (lo exige Firestore).
export async function aplicarSobrantes(tx, s, { previo = {}, pan, operario, fechaStr, horaStr }) {
  const usados = [];
  const escribir = [];
  if (s.usa) {
    for (const [id, e] of Object.entries(s.lotes)) {
      const ref = doc(db, COL_OTS, id);
      const snap = await tx.get(ref);
      const lote = snap.data();
      const cantidad = Number(e.cantidad);
      const saldo = lote?.saldoSobrantes || 0;
      if (!lote || saldo < cantidad || saldo === 0) {
        throw new Error(
          `AVISO:Al lote OT ${lote?.otNumber || ''} le quedan ${unidades(saldo)}: otra persona ya usó sobrantes. Vuelve a elegir.`
        );
      }
      const resto = saldo - cantidad;
      const cambios = { saldoSobrantes: e.cerrar ? 0 : resto };
      if (e.cerrar && resto > 0) {
        cambios.sobrantesDescartados = (lote.sobrantesDescartados || 0) + resto;
      }
      escribir.push([ref, cambios]);
      if (cantidad > 0) {
        usados.push({
          otNumber: lote.otNumber,
          origenId: id,
          cantidad,
          fechaOrigen: lote.fechaStr || '',
          ...(pan && claveDe(lote) !== claveDe(pan) ? { panOrigen: nombreDe(lote) } : {}),
          operario,
          fechaStr,
          horaStr,
        });
      }
    }
    if (s.otro) {
      usados.push({
        otNumber: s.otroOt.trim(),
        origenId: null,
        cantidad: Number(s.otroCantidad),
        fechaOrigen: '',
        operario,
        fechaStr,
        horaStr,
      });
    }
  }
  escribir.forEach(([ref, cambios]) => tx.update(ref, cambios));

  const campos = {};
  const quedan = Number(s.quedan.trim() || 0);
  if (quedan > 0) {
    campos.sobrantes = (previo.sobrantes || 0) + quedan;
    campos.saldoSobrantes = (previo.saldoSobrantes || 0) + quedan;
  }
  if (s.calculado != null) {
    campos.sobrantesCalculados =
      (previo.sobrantesCalculados ?? previo.sobrantes ?? 0) + s.calculado;
  }
  if (usados.length) campos.sobrantesUsados = [...(previo.sobrantesUsados || []), ...usados];
  return campos;
}

// Al eliminar un Packing, los sobrantes que usó vuelven a su lote
export async function eliminarPackingConSobrantes(registro) {
  await runTransaction(db, async (tx) => {
    const porLote = {};
    (registro.sobrantesUsados || []).forEach((u) => {
      if (u.origenId) porLote[u.origenId] = (porLote[u.origenId] || 0) + u.cantidad;
    });
    const devolver = [];
    for (const [id, cantidad] of Object.entries(porLote)) {
      const ref = doc(db, COL_OTS, id);
      const snap = await tx.get(ref);
      if (snap.exists()) devolver.push([ref, (snap.data().saldoSobrantes || 0) + cantidad]);
    }
    devolver.forEach(([ref, saldoSobrantes]) => tx.update(ref, { saldoSobrantes }));
    tx.delete(doc(db, COL_OTS, registro.id));
  });
}

export const textoSobrantesUsados = (ot) =>
  (ot?.sobrantesUsados || [])
    .map((u) => `OT ${u.otNumber}${u.panOrigen ? ` (${u.panOrigen})` : ''}: ${u.cantidad} un`)
    .join(' · ');

// Detalle en Monitoreo
export function DetalleSobrantes({ ot }) {
  const calculado = ot.sobrantesCalculados;
  const distinto = calculado != null && calculado !== (ot.sobrantes || 0);
  if (!ot.sobrantes && !ot.sobrantesUsados?.length && !distinto) return null;
  return (
    <div className="mt-1.5 space-y-0.5 text-xs font-medium text-slate-500">
      {ot.sobrantesUsados?.length > 0 && (
        <p>
          <span className="font-bold text-sky-700">Usó sobrantes:</span> {textoSobrantesUsados(ot)}
        </p>
      )}
      {ot.sobrantes > 0 && (
        <p>
          <span className="font-bold text-slate-700">Sobrantes:</span> {ot.sobrantes} un · quedan{' '}
          {ot.saldoSobrantes ?? 0}
          {ot.sobrantesDescartados ? ` · ${ot.sobrantesDescartados} dadas de baja` : ''}
        </p>
      )}
      {distinto && (
        <p className="text-amber-700">
          {calculado < 0
            ? `No cuadra: faltan ${unidades(-calculado)} para esas cajas`
            : `Según las cajas debían quedar ${unidades(calculado)}; Packing anotó ${ot.sobrantes || 0}`}
        </p>
      )}
    </div>
  );
}

// --- FORMULARIO DE PACKING ---
// Sobrantes que quedan: se calculan solos y Packing los corrige si no coinciden
function QuedanSobrantes({ valor, cambiar, calculo: resultado, espera }) {
  const aprox = resultado?.estado === 'aprox' ? resultado : null;
  const calculo = aprox ? null : resultado;
  const mostrado = conCalculo(valor, calculo).quedan;
  const corregido = valor.tocado && calculo?.estado === 'ok' && valor.quedan !== String(calculo.n);
  const cuenta = calculo && [
    `${calculo.liberadas} liberadas`,
    calculo.mermas ? `− ${calculo.mermas} ${calculo.mermas === 1 ? 'merma' : 'mermas'}` : '',
    calculo.usados ? `+ ${calculo.usados} de otros lotes` : '',
    `− ${calculo.cajas} cajas de ${calculo.porCaja}`,
    calculo.anteriores ? `− ${calculo.anteriores} ya guardadas` : '',
  ].filter(Boolean).join(' ');

  return (
    <div>
      <label className={ESTILO_LABEL}>
        Sobrantes que quedan de esta OT {calculo || espera ? '' : '(opcional)'}
      </label>
      <input
        type="number"
        min="0"
        inputMode="numeric"
        aria-label="Sobrantes que quedan"
        value={mostrado}
        onChange={(e) => cambiar({ quedan: e.target.value, tocado: true })}
        placeholder={espera ? 'Se calcula solo' : 'Unidades'}
        className={`${ESTILO_INPUT} ${mostrado ? 'text-slate-900 !font-bold' : ''}`}
      />
      {espera && <p className="mt-1 text-[11px] text-slate-500">{espera}</p>}
      {calculo && <p className="mt-1 text-[11px] text-slate-500">{cuenta}</p>}
      {calculo?.estado === 'ok' && !corregido && (
        <p className="text-[11px] text-slate-500">
          Cuéntalos: si no coinciden, revisa las mermas o corrige el número.
        </p>
      )}
      {corregido && (
        <button
          type="button"
          onClick={() => cambiar({ quedan: '', tocado: false })}
          className="mt-1 text-xs font-bold text-sky-700"
        >
          Volver a lo calculado ({calculo.n})
        </button>
      )}
      {calculo && calculo.estado !== 'ok' && (
        <p className="mt-2 p-3 rounded-xl border border-amber-300 bg-amber-50 text-xs font-medium text-amber-900">
          {calculo.estado === 'faltan'
            ? `No cuadra: para esas cajas faltan ${unidades(-calculo.n)}. Revisa las cajas o marca "Usar sobrantes" si usaste de otro lote.`
            : `No cuadra: quedarían ${unidades(calculo.n)}, una caja completa o más. Revisa las cajas y las mermas.`}{' '}
          Si está bien así, anota los sobrantes que tienes: si no, no se suma nada.
        </p>
      )}
      {aprox && (
        <p className="mt-1 text-[11px] text-slate-500">
          {aprox.n >= 0 ? `Referencia: cerca de ${unidades(aprox.n)}, con cajas de ${aprox.porCaja}. ` : ''}
          En este pan la cantidad por caja varía: cuenta los sobrantes y anótalos.
        </p>
      )}
      {!calculo && !espera && (
        <p className="mt-1 text-[11px] text-slate-500">
          Unidades buenas que no completaron una caja y se guardan para después. No son mermas.
        </p>
      )}
    </div>
  );
}

export function BloqueSobrantes({ valor, onCambiar, disponibles, estado, pan, calculo, espera }) {
  const cambiar = (cambios) => onCambiar({ ...valor, ...cambios });
  const total = disponibles.reduce((a, l) => a + l.saldoSobrantes, 0);
  const cambiarLote = (id, cambios) =>
    cambiar({ lotes: { ...valor.lotes, [id]: { ...valor.lotes[id], ...cambios } } });
  const alternarLote = (lote) => {
    const lotes = { ...valor.lotes };
    if (lotes[lote.id]) delete lotes[lote.id];
    else lotes[lote.id] = { cantidad: String(lote.saldoSobrantes), cerrar: false };
    cambiar({ lotes });
  };

  const nombres = pan?.variedad ? nombresDelPan(pan) : [];
  const nombrePan = nombres.map(nombreClave).join(' o ');
  let resumen = `No hay sobrantes registrados de ${nombrePan}`;
  if (!pan?.variedad) resumen = 'Ingresa la OT para ver los sobrantes de ese pan';
  else if (estado === 'cargando') resumen = 'Buscando sobrantes...';
  else if (estado === 'error') resumen = 'No se pudieron leer los sobrantes: revisa el WiFi';
  else if (total) {
    resumen = `Deberían haber ${unidades(total)} de ${nombrePan} en ${disponibles.length} ${
      disponibles.length === 1 ? 'lote' : 'lotes'
    }`;
  }

  return (
    <div className="space-y-4">
      <div
        className={`rounded-2xl border transition-all ${
          valor.usa ? 'bg-sky-50 border-sky-300' : 'bg-slate-50 border-slate-200'
        }`}
      >
        <label className="flex items-center gap-3 p-3.5 cursor-pointer">
          <input
            type="checkbox"
            checked={valor.usa}
            onChange={(e) => cambiar({ usa: e.target.checked })}
            className="w-5 h-5 shrink-0 accent-sky-600 [color-scheme:light]"
          />
          <span>
            <span className="block text-left text-sm font-bold text-slate-800">
              Usar sobrantes (opcional)
            </span>
            <span
              className={`block text-left text-xs ${
                total ? 'font-bold text-sky-800' : 'text-slate-500'
              }`}
            >
              {resumen}
            </span>
          </span>
        </label>

        {valor.usa && (
          <div className="px-3.5 pb-3.5 space-y-2">
            {disponibles.length > 0 && (
              <p className="text-xs text-slate-600">
                Marca el lote que vas a usar. El más antiguo está primero.
                {nombres.length > 1 && ' Es el mismo pan con otro nombre: puedes usar cualquiera.'}
              </p>
            )}
            {disponibles.map((l) => {
              const elegido = valor.lotes[l.id];
              const parcial = elegido && Number(elegido.cantidad || 0) < l.saldoSobrantes;
              return (
                <div
                  key={l.id}
                  className={`rounded-xl border bg-white ${
                    elegido ? 'border-sky-400' : 'border-slate-200'
                  }`}
                >
                  <label className="flex items-center gap-3 p-3 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={!!elegido}
                      onChange={() => alternarLote(l)}
                      className="w-5 h-5 shrink-0 accent-sky-600 [color-scheme:light]"
                    />
                    <span className="flex-1 text-left">
                      <span className="block text-sm font-bold text-slate-800">
                        Lote OT {l.otNumber}
                      </span>
                      <span className="block text-xs text-slate-500">
                        {nombres.length > 1 && `${nombreDe(l)} · `}Empacado el{' '}
                        {fechaCorta(l.fecha)}
                      </span>
                    </span>
                    <span className="text-right shrink-0">
                      <span className="block text-lg font-black text-slate-900">
                        {l.saldoSobrantes}
                      </span>
                      <span className="text-[10px] font-bold text-slate-400">disponibles</span>
                    </span>
                  </label>
                  {elegido && (
                    <div className="px-3 pb-3 space-y-2">
                      <div>
                        <label className={ESTILO_LABEL}>Unidades que usaste</label>
                        <input
                          type="number"
                          min="0"
                          max={l.saldoSobrantes}
                          inputMode="numeric"
                          aria-label={`Unidades del lote OT ${l.otNumber}`}
                          value={elegido.cantidad}
                          onChange={(e) => cambiarLote(l.id, { cantidad: e.target.value })}
                          className={ESTILO_INPUT}
                        />
                      </div>
                      {parcial && (
                        <label className="flex items-center gap-2 text-left text-xs font-medium text-slate-600 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={elegido.cerrar}
                            onChange={(e) => cambiarLote(l.id, { cerrar: e.target.checked })}
                            className="w-4 h-4 shrink-0 accent-sky-600 [color-scheme:light]"
                          />
                          No queda más de este lote (dar de baja{' '}
                          {l.saldoSobrantes - Number(elegido.cantidad || 0)})
                        </label>
                      )}
                    </div>
                  )}
                </div>
              );
            })}

            <div
              className={`rounded-xl border bg-white ${
                valor.otro ? 'border-sky-400' : 'border-slate-200'
              }`}
            >
              <label className="flex items-center gap-3 p-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={valor.otro}
                  onChange={(e) => cambiar({ otro: e.target.checked })}
                  className="w-5 h-5 shrink-0 accent-sky-600 [color-scheme:light]"
                />
                <span className="text-left text-sm font-bold text-slate-700">
                  Otro lote que no aparece aquí
                </span>
              </label>
              {valor.otro && (
                <div className="px-3 pb-3 grid grid-cols-2 gap-3">
                  <div>
                    <label className={ESTILO_LABEL}>N° de OT del lote</label>
                    <input
                      type="text"
                      inputMode="numeric"
                      aria-label="OT del otro lote"
                      value={valor.otroOt}
                      onChange={(e) => cambiar({ otroOt: e.target.value.replace(/\D/g, '') })}
                      className={ESTILO_INPUT}
                    />
                  </div>
                  <div>
                    <label className={ESTILO_LABEL}>Unidades</label>
                    <input
                      type="number"
                      min="1"
                      inputMode="numeric"
                      aria-label="Unidades del otro lote"
                      value={valor.otroCantidad}
                      onChange={(e) => cambiar({ otroCantidad: e.target.value })}
                      className={ESTILO_INPUT}
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      <QuedanSobrantes valor={valor} cambiar={cambiar} calculo={calculo} espera={espera} />
    </div>
  );
}

// --- SALDO DE SOBRANTES (Packing > Inventario PT y panel) ---
export function SaldoSobrantes() {
  const { lotes, estado } = useSobrantes(true);
  const grupos = useMemo(() => {
    const g = new Map();
    lotes.forEach((l) => {
      const k = nombresDelPan(l).map((c) => c.replace('|', ' · ')).join(' / ');
      g.set(k, [...(g.get(k) || []), l]);
    });
    return [...g].sort((a, b) => a[0].localeCompare(b[0]));
  }, [lotes]);
  return (
    <div className="bg-white rounded-3xl border border-slate-100 shadow-sm p-5 sm:p-6">
      <h2 className="text-xl font-black text-slate-800">Sobrantes guardados</h2>
      <p className="text-sm text-slate-500 font-medium">
        Unidades por lote que Packing dejó para otra OT
      </p>
      {estado === 'error' ? (
        <p className="mt-3 text-sm font-medium text-red-700">
          No se pudieron leer los sobrantes. Revisa tu conexión a internet.
        </p>
      ) : estado === 'cargando' ? (
        <p className="mt-3 text-sm font-medium text-slate-400">Cargando sobrantes...</p>
      ) : grupos.length === 0 ? (
        <p className="mt-3 text-sm font-medium text-slate-400">No hay sobrantes registrados.</p>
      ) : (
        <ul className="mt-3 divide-y divide-slate-100">
          {grupos.map(([pan, ls]) => (
            <li key={pan} className="py-2.5 flex items-start justify-between gap-3">
              <div className="text-left">
                <p className="text-sm font-bold text-slate-800">{pan}</p>
                {ls.map((l) => (
                  <p key={l.id} className="text-xs text-slate-500">
                    Lote OT {l.otNumber}
                    {nombresDelPan(l).length > 1 && ` · ${nombreDe(l)}`} · {fechaCorta(l.fecha)} · {l.saldoSobrantes} un
                  </p>
                ))}
              </div>
              <p className="text-lg font-black text-slate-900 whitespace-nowrap">
                {ls.reduce((a, l) => a + l.saldoSobrantes, 0)}{' '}
                <span className="text-[10px] font-bold text-slate-400">un</span>
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
