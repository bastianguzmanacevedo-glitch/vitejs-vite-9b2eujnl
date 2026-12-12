import React, { useState } from 'react';
import { ChevronDown, ChevronRight, Search } from 'lucide-react';
import { useInventarioPT } from './stock';

const numero = (n) => Number(n || 0).toLocaleString('es-CL');
const fechaInforme = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso || 'sin fecha'
    : `${d.toLocaleDateString('es-CL', { day: '2-digit', month: '2-digit', year: 'numeric' })} ${d.toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' })}`;
};

// --- INVENTARIO DE PRODUCTO TERMINADO (cajas en fábrica y en ICE STAR) ---
export default function InventarioPT() {
  const { datos, articulos, cargando, error } = useInventarioPT();
  const [busqueda, setBusqueda] = useState('');
  const [abierto, setAbierto] = useState(null);

  const aviso = (texto) => (
    <div className="bg-white rounded-3xl border border-slate-100 shadow-sm p-12 text-center text-slate-400 font-medium">
      {texto}
    </div>
  );
  if (error) return aviso('No se pudo leer el inventario. Revisa tu conexión a internet.');
  if (cargando) return aviso('Cargando inventario...');
  if (!datos) return aviso('Todavía no hay inventario de producto terminado cargado desde SAP.');

  const t = busqueda.trim().toLowerCase();
  const lista = articulos
    .filter((a) => !t || a.codigo.toLowerCase().includes(t) || a.nombre.toLowerCase().includes(t))
    .sort((a, b) => a.codigo.localeCompare(b.codigo));
  const suma = (c) => articulos.reduce((s, a) => s + a[c], 0);
  const porTraslado = datos.modoIceStar === 'sap06';

  return (
    <div className="bg-white rounded-3xl border border-slate-100 shadow-sm overflow-hidden">
      <div className="p-5 sm:p-6 border-b border-slate-100 bg-slate-50/50 space-y-4">
        <div>
          <h2 className="text-xl font-black text-slate-800">Inventario de producto terminado</h2>
          <p className="text-sm text-slate-500 font-medium">
            En cajas · SAP actualizado {datos.actualizado}
          </p>
          {!porTraslado && (
            <p className="text-sm text-slate-500 font-medium">
              Informe de ICE STAR: {fechaInforme(datos.iceStarInforme)}. No incluye lo que va en
              camino.
            </p>
          )}
        </div>
        <div className="grid grid-cols-3 gap-2 text-center">
          {[
            ['En fábrica', suma('enFabrica')],
            ['ICE STAR', suma('enIceStar')],
            ['Empacado sin ingresar a SAP', suma('empacado')],
          ].map(([titulo, valor]) => (
            <div key={titulo} className="px-2 py-2 rounded-2xl bg-white border border-slate-200">
              <p className="text-xl font-black text-slate-800">{numero(valor)}</p>
              <p className="text-[10px] font-bold text-slate-400 uppercase">{titulo}</p>
            </div>
          ))}
        </div>
        <div className="relative">
          <Search className="w-4 h-4 absolute left-3.5 top-3.5 text-slate-400" />
          <input
            type="text"
            placeholder="Buscar producto o código..."
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            className="pl-10 pr-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm w-full font-medium"
          />
        </div>
      </div>
      <ul className="divide-y divide-slate-100 px-4 sm:px-6">
        {lista.map((a) => {
          const esAbierto = abierto === a.codigo;
          return (
            <li key={a.codigo}>
              <button
                type="button"
                onClick={() => setAbierto(esAbierto ? null : a.codigo)}
                className="w-full py-3 flex items-center gap-3 text-left"
              >
                {esAbierto ? (
                  <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                ) : (
                  <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                )}
                <span className="flex-1 min-w-0">
                  <span className="block font-bold text-slate-800 text-sm">{a.nombre}</span>
                  <span className="text-xs text-slate-400">{a.codigo}</span>
                  {/* Ya facturado en SAP: no suma al stock, pero sigue allá */}
                  {a.iceStar?.asignado > 0 && (
                    <span className="block text-xs font-bold text-sky-700">
                      Asignado a pedidos, aún en ICE STAR: {numero(a.iceStar.asignado)}
                    </span>
                  )}
                  {a.porCuadrar && (
                    <span className="mt-1 inline-block px-2 py-0.5 rounded-md border text-[11px] font-bold text-red-700 bg-red-50 border-red-200">
                      Por cuadrar
                    </span>
                  )}
                </span>
                <span className="w-16 text-right shrink-0">
                  <span
                    className={`block text-lg font-black ${
                      a.enFabrica < 0 ? 'text-red-600' : 'text-slate-900'
                    }`}
                  >
                    {numero(a.enFabrica)}
                  </span>
                  <span className="text-[10px] font-bold text-slate-400">Fábrica</span>
                </span>
                <span className="w-16 text-right shrink-0">
                  <span className="block text-lg font-black text-slate-900">
                    {numero(a.enIceStar)}
                  </span>
                  <span className="text-[10px] font-bold text-slate-400">ICE STAR</span>
                </span>
              </button>
              {esAbierto && (
                <div className="pb-4 pl-7 text-xs text-slate-600 space-y-1">
                  <p>
                    SAP almacén 04: <b>{numero(a.sap04)}</b> · almacén 06: <b>{numero(a.sap06)}</b>
                  </p>
                  {a.iceStar && (
                    <p>
                      ICE STAR: {numero(a.iceStar.disponible)} disponibles ·{' '}
                      {numero(a.iceStar.bloqueado)} bloqueadas
                    </p>
                  )}
                  <p>
                    Empacado sin ingresar a SAP: <b>{numero(a.empacado)}</b>
                  </p>
                  {a.porCuadrar && (
                    <p className="font-bold text-red-700">
                      ICE STAR informa más cajas que las que tiene SAP.
                    </p>
                  )}
                  {a.filas.map((f, i) => (
                    <p key={i} className="text-slate-500">
                      {f.origen} · {f.fecha} · {numero(f.cajas)} cajas
                    </p>
                  ))}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {lista.length === 0 && (
        <p className="p-12 text-center text-slate-400 font-medium">
          No hay productos con esa búsqueda.
        </p>
      )}
    </div>
  );
}
