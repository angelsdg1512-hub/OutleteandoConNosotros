# Cómo publicar **Outleteando con nosotros** (24/7 en celular, sin PC encendida)

Esta aplicación es una **PWA (Progressive Web App) instalable** para **Android y iPhone**. Una vez publicada siguiendo estos 2 pasos únicos (toma ~5 minutos y es **100% gratis, sin tarjeta de crédito**):

- Funciona **24/7 de forma independiente** (no necesitás Visual Studio abierto ni la PC encendida).
- Los clientes la **instalan en su celular** con el logo de **Outleteando con nosotros** igual que una app normal.
- Cuando **Nidia**, **Ismael** o **Nathalia** agregan, editan o eliminan un producto desde su celular, **a todos los clientes se les actualiza automáticamente en tiempo real**.

---

## Paso 1: Activar la base de datos gratuita en tiempo real (Firebase Firestore)

1. Ingresá a [https://console.firebase.google.com](https://console.firebase.google.com) con una cuenta de Google.
2. Tocá **"Crear un proyecto"** (por ejemplo: `outleteando-con-nosotros`). No hace falta activar Google Analytics.
3. En el menú izquierdo, entrá en **Compilación → Firestore Database** y tocá **"Crear base de datos"**.
   - Elegí ubicación cercana (ej. `us-central1` o `nam5`).
   - Elegí **"Comenzar en modo de prueba"** (o pegá luego el contenido del archivo `firestore.rules` en la pestaña **Reglas** y tocá **Publicar**).
   - *Nota: El plan gratuito **Spark** de Firebase no pide tarjeta de crédito, nunca se apaga y permite miles de productos con fotos optimizadas.*
4. Volvé a la **Descripción general del proyecto** (ícono de engranaje → **Configuración del proyecto**).
5. Bajá hasta **"Tus apps"** y tocá el ícono web **`</>`**, poné de nombre `Outleteando Web` y registrá la app.
6. Firebase te mostrará un bloque llamado `firebaseConfig` con `apiKey`, `authDomain`, `projectId`, `storageBucket`, `messagingSenderId` y `appId`.
7. Copiá esos 6 valores dentro del archivo **`js/config.js`** en la sección `export const FIREBASE_CONFIG = { ... };`.

---

## Paso 2: Publicar gratis en GitHub Pages (para que funcione sin PC)

1. Subí los cambios a tu repositorio de GitHub (`git add .`, `git commit`, `git push`).
2. Entrá a tu repositorio en GitHub: `https://github.com/angelsdg1512-hub/OutleteandoConNosotros`.
3. Andá a **Settings (Configuración)** → **Pages** (menú izquierdo).
4. En **Build and deployment → Source**, seleccioná **Deploy from a branch**.
5. En **Branch**, elegí **`master`** y carpeta **`/ (root)`**, luego presioná **Save**.
6. Esperá ~1 minuto y tu app quedará publicada permanentemente en:
   **`https://angelsdg1512-hub.github.io/OutleteandoConNosotros/`**

---

## Cómo instalarla en el celular (clientes y administradores)

Solo compartí el enlace `https://angelsdg1512-hub.github.io/OutleteandoConNosotros/` por WhatsApp:

- **En Android (Chrome):** Aparecerá el botón **"Instalar App en tu celular"** dentro de la app (o en el menú `⋮` → *"Instalar aplicación"*). Queda el ícono en la pantalla de inicio y se abre en pantalla completa.
- **En iPhone (Safari):** Tocá el botón **Compartir** (cuadro con flecha hacia arriba) → **"Agregar a inicio"**. Queda instalada con el ícono y nombre **Outleteando**.

---

## Perfiles y datos configurados

- **Pago SINPE Móvil:** `6137-0422` (`61370422`) a nombre de **Nidia Guerrero Jiménez**.
- **Administradores:** `Nidia`, `Ismael` y `Nathalia` (cada uno con su contraseña configurada y registro automático en la pestaña **Auditoría** de quién agrega, edita o elimina cada producto).
- **Clientes:** Cuenta permanente con nombre completo y número de teléfono + historial de compras.
- **Registro de Ventas:** Todos los pedidos se guardan automáticamente con opción de marcar estado (`Pendiente`, `Pagado`, `Entregado`, `Cancelado`) y exportar a **CSV (Excel)**.
