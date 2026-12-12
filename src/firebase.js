import { initializeApp } from 'firebase/app';
import { getFirestore } from 'firebase/firestore';
import { getStorage } from 'firebase/storage';

// --- CONFIGURACIÓN DE FIREBASE ---
const firebaseConfig = {
  apiKey: 'AIzaSyCnoxH5nc6nLeuYlAQcglu_8NTzjWwIJsc',
  authDomain: 'el-espigal.firebaseapp.com',
  projectId: 'el-espigal',
  storageBucket: 'el-espigal.firebasestorage.app',
  messagingSenderId: '127308259288',
  appId: '1:127308259288:web:daf03dc3437c5fb9b3dcad',
  measurementId: 'G-F6TY4PJ658',
};

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);
export const storage = getStorage(app);

// Solo la dirección oficial usa los datos reales. Cualquier otra (copia de
// prueba de Vercel, localhost) trabaja en colecciones "prueba_" separadas.
const HOST_OFICIAL = 'el-espigal-ot.vercel.app';
export const ES_PRUEBA = window.location.hostname !== HOST_OFICIAL;

// Controles de amasado (P04-R13) y horneo (P04-R18): solo en la copia de prueba.
// En la app oficial siguen en papel hasta que haya Wi-Fi en toda la panadería
// (decisión del usuario, 12/12/2026). Para publicarlos: cambiar a true.
export const CONTROLES_PANADERIA = ES_PRUEBA;

const PREFIJO = ES_PRUEBA ? 'prueba_' : '';
export const COL_OTS = `${PREFIJO}ordenes_trabajo`;
export const COL_PLANIFICACION = `${PREFIJO}planificacion_ots`;
export const CARPETA_FOTOS = `${PREFIJO}ots`;
export const COL_INVENTARIO = `${PREFIJO}inventario`;
// Tutoriales ya vistos por cada operario (por etapa)
export const COL_OPERARIOS = `${PREFIJO}operarios`;
// Conteos de inventario de Bodega: calendario del día (lo sube un script) y
// lo contado por los bodegueros
export const COL_CALENDARIO_CONTEOS = `${PREFIJO}inventario_calendario`;
export const COL_CONTEOS = `${PREFIJO}inventario_conteos`;
// Galletas: registros de Dosificación, Producción (granel), Decoración y PT,
// por producto y fecha (sin OT)
export const COL_GALLETAS = `${PREFIJO}galletas_registros`;
