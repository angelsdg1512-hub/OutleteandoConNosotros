/**
 * Configuración global de Outleteando con nosotros
 *
 * PARA ACTIVAR LA SINCRONIZACIÓN AUTOMÁTICA EN TIEMPO REAL ENTRE TODOS LOS CELULARES:
 * 1. Crea un proyecto gratuito en https://console.firebase.google.com (Plan Spark - Gratis, sin tarjeta)
 * 2. Activa "Firestore Database" en modo de producción o prueba
 * 3. Agrega una app Web (</>) y pega abajo los valores de firebaseConfig
 * 4. Sube los cambios a GitHub (GitHub Pages los publica automáticamente en ~1 minuto)
 *
 * Consulta el archivo COMO_PUBLICAR.md para los pasos detallados con capturas de texto.
 */

export const APP_CONFIG = {
  appName: 'Outleteando con nosotros',
  tagline: 'SOMOS TUS PERSONAL SHOPPER',
  currencySymbol: '₡',
  currencyLocale: 'es-CR',
  sinpe: {
    number: '61370422',
    formatted: '6137-0422',
    holder: 'Nidia Guerrero Jiménez',
    whatsappCountryCode: '506'
  },
  categories: [
    'Todos',
    'Ropa',
    'Calzado',
    'Bolsos y Accesorios',
    'Belleza',
    'Hogar',
    'Tecnología',
    'Otros'
  ],
  // Contraseñas almacenadas de forma segura como hash SHA-256
  admins: [
    {
      id: 'nidia',
      name: 'Nidia',
      passwordHash: '8c6b1447a242db5d2b8ac420158c6d3f2100f6f01498606d73b680892df6426e'
    },
    {
      id: 'ismael',
      name: 'Ismael',
      passwordHash: '41ac057e5186d71a74da5defcb93e1894e9b2b3d21fc079e59be99eb61120de9'
    },
    {
      id: 'nathalia',
      name: 'Nathalia',
      passwordHash: '44e7f0de0c857a9d074e3d92e50a3a853640be02549054bb0637ae62b8aeb469'
    }
  ]
};

/**
 * Pegue aquí su configuración de Firebase Firestore para sincronizar automáticamente
 * a todos los clientes en tiempo real (sin necesidad de tener la PC encendida).
 *
 * Ejemplo:
 * export const FIREBASE_CONFIG = {
 *   apiKey: "AIzaSy...",
 *   authDomain: "outleteando-con-nosotros.firebaseapp.com",
 *   projectId: "outleteando-con-nosotros",
 *   storageBucket: "outleteando-con-nosotros.firebasestorage.app",
 *   messagingSenderId: "1234567890",
 *   appId: "1:1234567890:web:abcdef123456"
 * };
 */
export const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyCYrlV_bfDGaxb9iGe2NtwbTI8ZTq_uicY',
  authDomain: 'outleteando-con-nosotros.firebaseapp.com',
  projectId: 'outleteando-con-nosotros',
  storageBucket: 'outleteando-con-nosotros.firebasestorage.app',
  messagingSenderId: '867349107687',
  appId: '1:867349107687:web:b4947ea48c27478a982342',
  measurementId: 'G-2F88J0X9R8'
};

export function getActiveFirebaseConfig() {
  if (FIREBASE_CONFIG && FIREBASE_CONFIG.apiKey && FIREBASE_CONFIG.projectId) {
    return FIREBASE_CONFIG;
  }
  try {
    const saved = localStorage.getItem('ocn_firebase_override');
    if (saved) {
      const parsed = JSON.parse(saved);
      if (parsed && parsed.apiKey && parsed.projectId) {
        return parsed;
      }
    }
  } catch {
    // ignore malformed override
  }
  return null;
}

export function saveFirebaseOverride(configObj) {
  if (!configObj || !configObj.apiKey || !configObj.projectId) {
    localStorage.removeItem('ocn_firebase_override');
    return;
  }
  localStorage.setItem('ocn_firebase_override', JSON.stringify(configObj));
}

/**
 * SHA-256 con soporte universal (Web Crypto API en HTTPS/localhost + implementación pura en JS como respaldo)
 */
export async function sha256Hex(message) {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const data = new TextEncoder().encode(message);
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(hashBuffer))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return sha256Fallback(message);
}

function sha256Fallback(ascii) {
  const rightRotate = (value, amount) => (value >>> amount) | (value << (32 - amount));
  const mathPow = Math.pow;
  const maxWord = mathPow(2, 32);
  let result = '';

  const words = [];
  const utf8 = unescape(encodeURIComponent(ascii));
  const asciiBitLength = utf8.length * 8;

  const hash = [];
  const k = [];
  let primeCounter = 0;
  const isComposite = {};
  for (let candidate = 2; primeCounter < 64; candidate++) {
    if (!isComposite[candidate]) {
      for (let i = 0; i < 313; i += candidate) {
        isComposite[i] = candidate;
      }
      hash[primeCounter] = (mathPow(candidate, 0.5) * maxWord) | 0;
      k[primeCounter++] = (mathPow(candidate, 1 / 3) * maxWord) | 0;
    }
  }

  const padded = utf8 + '\x80';
  let paddedStr = padded;
  while ((paddedStr.length % 64) - 56) paddedStr += '\x00';
  for (let i = 0; i < paddedStr.length; i++) {
    const j = paddedStr.charCodeAt(i);
    words[i >> 2] |= j << (((3 - i) % 4) * 8);
  }
  words[words.length] = (asciiBitLength / maxWord) | 0;
  words[words.length] = asciiBitLength;

  for (let j = 0; j < words.length;) {
    const w = words.slice(j, (j += 16));
    const oldHash = hash.slice(0);
    for (let i = 0; i < 64; i++) {
      const w15 = w[i - 15];
      const w2 = w[i - 2];
      const a = hash[0];
      const e = hash[4];
      const temp1 =
        hash[7] +
        (rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25)) +
        ((e & hash[5]) ^ (~e & hash[6])) +
        k[i] +
        (w[i] =
          i < 16
            ? w[i]
            : (w[i - 16] +
                (rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3)) +
                w[i - 7] +
                (rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10))) |
              0);
      const temp2 =
        (rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22)) +
        ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));
      hash.unshift((temp1 + temp2) | 0);
      hash[4] = (hash[4] + temp1) | 0;
      hash.pop();
    }
    for (let i = 0; i < 8; i++) {
      hash[i] = (hash[i] + oldHash[i]) | 0;
    }
  }

  for (let i = 0; i < 8; i++) {
    for (let j = 3; j + 1; j--) {
      const b = (hash[i] >> (j * 8)) & 255;
      result += (b < 16 ? '0' : '') + b.toString(16);
    }
  }
  return result;
}
