import React from 'react';

// Registros de calidad que antes se llenaban en papel:
// P04-R13 Registro control de amasado (por batch) y
// P04-R18 Registro control y monitoreo de horneo (por OT que sale del horno).

const ESTILO_INPUT =
  'w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm font-bold text-slate-800 bg-white focus:ring-2 focus:ring-amber-500 transition-all';
const ESTILO_LABEL =
  'block text-left text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1';

// Número con coma o punto decimal; null si está vacío o no es número
export const aNumero = (v) => {
  const t = String(v ?? '').trim().replace(',', '.');
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? n : null;
};
const soloDecimal = (v) => v.replace(/[^\d.,]/g, '');

// --- P04-R13: CONTROL DE AMASADO ---
const CAMPOS_AMASADO = [
  ['aguaL', 'Agua (L)'],
  ['levaduraG', 'Levadura (g)'],
  ['masaKg', 'Masa adicionada (kg)'],
  ['bollos', 'N° de bollos'],
  ['sobranteKg', 'Masa sobrante (kg)'],
  ['mermaKg', 'Merma (kg)'],
  ['pesoUnidadG', 'Peso unidades (g)'],
];

export const batchVacio = (carro = '') => ({
  carro,
  aguaL: '',
  levaduraG: '',
  masaKg: '',
  bollos: '',
  sobranteKg: '',
  mermaKg: '',
  pesoUnidadG: '',
});

export const errorControlAmasado = (batches) => {
  for (const [i, b] of batches.entries()) {
    const cual = batches.length > 1 ? ` del batch ${i + 1}` : '';
    if (!/^\d+(-\d+)*$/.test(String(b.carro).trim())) {
      return `Control de amasado: ingresa el N° de carro${cual}`;
    }
    for (const [campo, texto] of CAMPOS_AMASADO) {
      if (aNumero(b[campo]) == null) {
        return `Control de amasado: falta "${texto}"${cual} (0 si no hubo)`;
      }
    }
    if (!Number.isInteger(aNumero(b.bollos))) {
      return `Control de amasado: el N° de bollos${cual} debe ser un número entero`;
    }
  }
  return '';
};

export const datosControlAmasado = (batches) =>
  batches.map((b, i) => ({
    batch: i + 1,
    carro: String(b.carro).trim(),
    ...Object.fromEntries(CAMPOS_AMASADO.map(([c]) => [c, aNumero(b[c])])),
  }));

export const ControlAmasado = ({ batches, setBatches, carros }) => {
  const cambiar = (i, campo, valor) =>
    setBatches((lista) => lista.map((b, j) => (j === i ? { ...b, [campo]: valor } : b)));
  return (
    <div className="p-4 rounded-2xl border border-amber-200 bg-amber-50/50 space-y-4">
      <div>
        <p className="text-sm font-black text-amber-900">Control de amasado</p>
        <p className="text-xs text-slate-500">
          Reemplaza la hoja P04-R13. Un batch por columna de la hoja; si el
          sobrante de los carros anteriores salió en otro batch con la misma OT,
          agrégalo con "+ Agregar batch".
        </p>
      </div>
      {batches.map((b, i) => (
        <div key={i} className="space-y-2.5">
          <div className="flex items-center justify-between">
            <p className="text-xs font-black text-slate-700">Batch {i + 1}</p>
            {batches.length > 1 && (
              <button
                type="button"
                onClick={() => setBatches((l) => l.filter((_, j) => j !== i))}
                className="text-xs font-bold text-red-500 hover:text-red-700"
              >
                Quitar batch
              </button>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            {carros.length > 1 && (
              <div>
                <label className={ESTILO_LABEL}>N° de carro</label>
                <select
                    aria-label={`Carro batch ${i + 1}`}
                    value={b.carro}
                    onChange={(e) => cambiar(i, 'carro', e.target.value)}
                    className={ESTILO_INPUT}
                  >
                    <option value="">--</option>
                    {carros.map((c) => (
                      <option key={c} value={c}>
                        Carro {c}
                      </option>
                    ))}
                  </select>
              </div>
            )}
            {CAMPOS_AMASADO.map(([campo, texto]) => (
              <div key={campo}>
                <label className={ESTILO_LABEL}>{texto}</label>
                <input
                  type="text"
                  inputMode={campo === 'bollos' ? 'numeric' : 'decimal'}
                  aria-label={`${texto} batch ${i + 1}`}
                  value={b[campo]}
                  onChange={(e) =>
                    cambiar(
                      i,
                      campo,
                      campo === 'bollos'
                        ? e.target.value.replace(/\D/g, '')
                        : soloDecimal(e.target.value)
                    )
                  }
                  className={ESTILO_INPUT}
                />
              </div>
            ))}
          </div>
        </div>
      ))}
      {batches.length < 4 && (
        <button
          type="button"
          onClick={() =>
            setBatches((l) => [...l, batchVacio(l[l.length - 1]?.carro || '')])
          }
          className="text-xs font-bold text-amber-700 hover:text-amber-900"
        >
          + Agregar batch
        </button>
      )}
    </div>
  );
};

// --- P04-R18: CONTROL Y MONITOREO DE HORNEO ---
export const TEMP_MINIMA_PAN = 85;
export const ACCIONES_CORRECTIVAS = [
  'Se continuó el horneo hasta alcanzar la temperatura',
  'Se solicitó mantención del horno o termocupla',
  'Se mermó el batch',
];

export const horneoVacio = () => ({
  horno: '',
  tempHorno: '',
  tiempoMin: '',
  tempInterna: '',
  accion: '',
  tempPostAC: '',
});

export const bajoLimite = (h) => {
  const t = aNumero(h.tempInterna);
  return t != null && t <= TEMP_MINIMA_PAN;
};

export const errorControlHorneo = (h) => {
  if (!String(h.horno).trim()) return 'Control de horneo: ingresa el N° de horno';
  if (aNumero(h.tempHorno) == null) return 'Control de horneo: ingresa la temperatura del horno';
  if (aNumero(h.tiempoMin) == null) return 'Control de horneo: ingresa el tiempo de horneado';
  if (aNumero(h.tempInterna) == null) {
    return 'Control de horneo: ingresa la temperatura interna del pan';
  }
  if (bajoLimite(h)) {
    if (!h.accion) {
      return `El pan quedó en ${h.tempInterna} °C (debe superar ${TEMP_MINIMA_PAN} °C): elige la acción correctiva`;
    }
    if (h.accion !== ACCIONES_CORRECTIVAS[2] && aNumero(h.tempPostAC) == null) {
      return 'Ingresa la temperatura del pan después de la acción correctiva';
    }
  }
  return '';
};

export const datosControlHorneo = (h) => {
  const bajo = bajoLimite(h);
  return {
    horno: String(h.horno).trim(),
    tempHorno: aNumero(h.tempHorno),
    tiempoMin: aNumero(h.tiempoMin),
    tempInterna: aNumero(h.tempInterna),
    cumpleLimite: !bajo,
    accionCorrectiva: bajo ? h.accion : null,
    tempPostAC: bajo ? aNumero(h.tempPostAC) : null,
  };
};

export const ControlHorneo = ({ valor, setValor }) => {
  const cambiar = (campo, v) => setValor((h) => ({ ...h, [campo]: v }));
  const bajo = bajoLimite(valor);
  return (
    <div className="p-4 rounded-2xl border border-orange-200 bg-orange-50/50 space-y-3">
      <div>
        <p className="text-sm font-black text-orange-900">Control de horneo</p>
        <p className="text-xs text-slate-500">
          Reemplaza la hoja P04-R18. Al terminar el horneo, mide la temperatura
          interna con el termómetro de pincho: debe ser mayor a {TEMP_MINIMA_PAN} °C.
        </p>
      </div>
      <div className="grid grid-cols-2 gap-2.5">
        <div>
          <label className={ESTILO_LABEL}>N° de horno</label>
          <input
            type="text"
            aria-label="N° de horno"
            value={valor.horno}
            onChange={(e) => cambiar('horno', e.target.value.slice(0, 10))}
            className={ESTILO_INPUT}
          />
        </div>
        <div>
          <label className={ESTILO_LABEL}>T° del horno (°C)</label>
          <input
            type="text"
            inputMode="decimal"
            aria-label="Temperatura del horno"
            value={valor.tempHorno}
            onChange={(e) => cambiar('tempHorno', soloDecimal(e.target.value))}
            className={ESTILO_INPUT}
          />
        </div>
        <div>
          <label className={ESTILO_LABEL}>Tiempo de horneado (min)</label>
          <input
            type="text"
            inputMode="decimal"
            aria-label="Tiempo de horneado"
            value={valor.tiempoMin}
            onChange={(e) => cambiar('tiempoMin', soloDecimal(e.target.value))}
            className={ESTILO_INPUT}
          />
        </div>
        <div>
          <label className={ESTILO_LABEL}>T° interna del pan (°C)</label>
          <input
            type="text"
            inputMode="decimal"
            aria-label="Temperatura interna del pan"
            value={valor.tempInterna}
            onChange={(e) => cambiar('tempInterna', soloDecimal(e.target.value))}
            className={`${ESTILO_INPUT} ${bajo ? 'border-red-400 bg-red-50' : ''}`}
          />
        </div>
      </div>
      {bajo && (
        <div className="p-3 rounded-xl bg-red-50 border border-red-200 space-y-2.5">
          <p className="text-xs font-bold text-red-700">
            Bajo el límite: la T° interna debe ser mayor a {TEMP_MINIMA_PAN} °C.
          </p>
          <div>
            <label className={ESTILO_LABEL}>Acción correctiva</label>
            <select
              aria-label="Acción correctiva"
              value={valor.accion}
              onChange={(e) => cambiar('accion', e.target.value)}
              className={ESTILO_INPUT}
            >
              <option value="">-- Elige --</option>
              {ACCIONES_CORRECTIVAS.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
          </div>
          {valor.accion && valor.accion !== ACCIONES_CORRECTIVAS[2] && (
            <div>
              <label className={ESTILO_LABEL}>T° del pan después de la acción (°C)</label>
              <input
                type="text"
                inputMode="decimal"
                aria-label="Temperatura post acción correctiva"
                value={valor.tempPostAC}
                onChange={(e) => cambiar('tempPostAC', soloDecimal(e.target.value))}
                className={ESTILO_INPUT}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export const textoControlHorneo = (c) =>
  c
    ? `Horno ${c.horno} · ${c.tempHorno} °C · ${c.tiempoMin} min · pan ${c.tempInterna} °C${
        c.cumpleLimite
          ? ''
          : ` · ${c.accionCorrectiva}${c.tempPostAC != null ? ` (después ${c.tempPostAC} °C)` : ''}`
      }`
    : '';

// Calidad (Yara o Katy) verifica el control que registró el hornero
export const VerificacionHorneo = ({ control, hornero, ok, setOk, obs, setObs }) => (
  <div className="p-3.5 rounded-xl border border-orange-200 bg-white space-y-2.5">
    <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
      Control de horneo de {hornero || 'el hornero'}
    </p>
    <p
      className={`text-sm font-bold ${
        control.cumpleLimite ? 'text-slate-700' : 'text-red-700'
      }`}
    >
      {textoControlHorneo(control)}
    </p>
    <label className="flex items-center gap-2.5 cursor-pointer">
      <input
        type="checkbox"
        checked={ok}
        onChange={(e) => setOk(e.target.checked)}
        className="w-5 h-5 accent-violet-600 [color-scheme:light]"
      />
      <span className="text-sm font-bold text-slate-800">Verifico el control de horneo</span>
    </label>
    <input
      type="text"
      aria-label="Observaciones de la verificación"
      value={obs}
      onChange={(e) => setObs(e.target.value)}
      placeholder="Observaciones de la verificación (opcional)"
      className={ESTILO_INPUT}
    />
  </div>
);
