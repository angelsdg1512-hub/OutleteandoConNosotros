import {
  APP_CONFIG,
  getActiveFirebaseConfig,
  saveFirebaseOverride,
  sha256Hex
} from './config.js?v=20261224c';
import {
  store,
  compressImageFile,
  formatPhoneDisplay,
  normalizePhone
} from './store.js?v=20261224c';

/* ==================== App Session & UI State ==================== */
const SESSION_KEY = 'ocn_session_v1';
const CART_KEY = 'ocn_cart_v1';

const ui = {
  session: null, // { role: 'customer', customer } | { role: 'admin', adminName, previewStore?: boolean }
  currentView: 'store',
  selectedCategory: 'Todos',
  storeSearch: '',
  adminProductSearch: '',
  salesSearch: '',
  salesFilter: 'all',
  auditAdminFilter: 'all',
  auditActionFilter: 'all',
  customersSearch: '',
  cart: [], // [{ productId, qty }]
  detailProductId: null,
  detailQty: 1,
  deletingProductId: null,
  uploadedImageDataUrl: '',
  deferredInstallPrompt: null,
  snapshot: {
    mode: 'local',
    products: [],
    sales: [],
    auditLogs: [],
    customers: []
  }
};

/* ==================== Formatting & Helpers ==================== */
const $ = (id) => document.getElementById(id);

function formatMoney(amount) {
  const num = Number(amount || 0);
  return `${APP_CONFIG.currencySymbol}${num.toLocaleString(APP_CONFIG.currencyLocale)}`;
}

function getOfferDiscountPercent(prod) {
  if (!prod?.onSale || !prod?.originalPrice || Number(prod.originalPrice) <= Number(prod.price)) {
    return 0;
  }
  return Math.max(
    1,
    Math.round(((Number(prod.originalPrice) - Number(prod.price)) / Number(prod.originalPrice)) * 100)
  );
}

function formatDateTime(ts) {
  if (!ts) return '';
  return new Date(ts).toLocaleString('es-CR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function toast(message, type = 'default', durationMs = 3000) {
  const container = $('toast-container');
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transform = 'translateY(-6px)';
    el.style.transition = 'all 0.2s ease';
    setTimeout(() => el.remove(), 220);
  }, durationMs);
}

async function copyText(text, successMsg = 'Copiado al portapapeles') {
  try {
    await navigator.clipboard.writeText(text);
    toast(successMsg, 'success');
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
    toast(successMsg, 'success');
  }
}

function saveSession() {
  if (ui.session) {
    localStorage.setItem(SESSION_KEY, JSON.stringify(ui.session));
  } else {
    localStorage.removeItem(SESSION_KEY);
  }
}

function loadSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function saveCart() {
  localStorage.setItem(CART_KEY, JSON.stringify(ui.cart));
}

function loadCart() {
  try {
    const raw = localStorage.getItem(CART_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function openModal(id) {
  $(id).classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}

function closeModal(id) {
  $(id).classList.add('hidden');
  const anyOpen = document.querySelector('.modal-overlay:not(.hidden)');
  if (!anyOpen) document.body.style.overflow = '';
}

/* ==================== Real-Time Notifications Engine ==================== */
function getNotifStorageKey() {
  if (!ui.session) return null;
  if (ui.session.role === 'customer' && ui.session.customer?.id) {
    return `ocn_notifs_v1_cust_${ui.session.customer.id}`;
  }
  if (ui.session.role === 'admin' && ui.session.adminName) {
    return `ocn_notifs_v1_admin_${ui.session.adminName.toLowerCase()}`;
  }
  return null;
}

function loadNotifState(currentNotifications = []) {
  const key = getNotifStorageKey();
  if (!key) return null;
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.initializedAt === 'number') {
        parsed.deliveredIds = Array.isArray(parsed.deliveredIds) ? parsed.deliveredIds : [];
        return parsed;
      }
    }
  } catch {
    // ignore storage parse error
  }

  // First time on this device for this user: baseline existing history so only new events alert
  const now = Date.now();
  const initial = {
    initializedAt: now,
    lastReadAt: now,
    dismissedPrompt: false,
    deliveredIds: currentNotifications.map((n) => n.id).slice(0, 120)
  };
  saveNotifState(initial);
  return initial;
}

function saveNotifState(state) {
  const key = getNotifStorageKey();
  if (!key || !state) return;
  try {
    const trimmed = {
      ...state,
      deliveredIds: (state.deliveredIds || []).slice(-150)
    };
    localStorage.setItem(key, JSON.stringify(trimmed));
  } catch {
    // ignore quota error
  }
}

function buildNotificationsForSession() {
  if (!ui.session) return [];
  const items = [];

  if (ui.session.role === 'customer') {
    // 1) Admin publishes a new product & 2) Product is put on sale (oferta)
    for (const p of ui.snapshot.products) {
      if (p.inCatalog === false || p.available === false) continue;
      const isSeedDemo = String(p.id || '').startsWith('demo_prod_');
      const discountPct = getOfferDiscountPercent(p);
      const createdSimultaneousOffer =
        p.onSale && p.saleActivatedAt && Math.abs((p.saleActivatedAt || 0) - (p.createdAt || 0)) < 2000;

      if (!isSeedDemo && p.createdAt) {
        items.push({
          id: `cust_new_${p.id}_${p.createdAt}`,
          icon: createdSimultaneousOffer ? '🔥' : '🛍️',
          image: p.image || '',
          title: createdSimultaneousOffer
            ? `¡Nuevo producto en oferta (-${discountPct}%)!`
            : '¡Nuevo producto publicado!',
          body: createdSimultaneousOffer
            ? `${p.name} · Ahora ${formatMoney(p.price)} (antes ${formatMoney(p.originalPrice)})`
            : `${p.name} · ${formatMoney(p.price)}`,
          timestamp: p.createdAt,
          action: { type: 'product', productId: p.id }
        });
      }

      if (p.onSale && discountPct > 0 && p.saleActivatedAt && !createdSimultaneousOffer) {
        items.push({
          id: `cust_offer_${p.id}_${p.saleActivatedAt}`,
          icon: '🔥',
          image: p.image || '',
          title: `¡Producto en oferta (-${discountPct}%)!`,
          body: `${p.name} bajó a ${formatMoney(p.price)} (antes ${formatMoney(p.originalPrice)})`,
          timestamp: p.saleActivatedAt,
          action: { type: 'product', productId: p.id }
        });
      }
    }
  } else if (ui.session.role === 'admin') {
    const myAdminLower = (ui.session.adminName || '').toLowerCase();
    const selfPreviewBuyerId = `admin_${myAdminLower}`;

    // 3) Customer adds product to cart / places an order
    for (const s of ui.snapshot.sales) {
      if (s.customerId === selfPreviewBuyerId) continue;

      if (s.status === 'En carrito') {
        const ts = s.lastCartEventAt || s.updatedAt || s.createdAt;
        const latestName =
          s.lastCartProductName || s.items?.[s.items.length - 1]?.name || 'un producto';
        const thumb = s.items?.[s.items.length - 1]?.image || '';
        items.push({
          id: `adm_cart_${s.id}_${ts}`,
          icon: '🛒',
          image: thumb,
          title: 'Nuevo pedido en carrito',
          body: `${s.customerName} agregó "${latestName}" al carrito (${formatMoney(s.total)})`,
          timestamp: ts,
          action: { type: 'view', view: 'admin-sales' }
        });
      } else if (!s.isCartOnly) {
        const ts = s.confirmedAt || s.createdAt;
        const summary = (s.items || []).map((i) => `${i.qty}× ${i.name}`).join(', ');
        const thumb = s.items?.[0]?.image || '';
        items.push({
          id: `adm_order_${s.id}_${ts}`,
          icon: '🧾',
          image: thumb,
          title: `Pedido de ${s.customerName}`,
          body: `#${s.orderCode}: ${summary} · ${formatMoney(s.total)}`,
          timestamp: ts,
          action: { type: 'view', view: 'admin-sales' }
        });
      }
    }

    // 4) Another admin adds a product
    for (const log of ui.snapshot.auditLogs) {
      if (log.action !== 'AGREGADO') continue;
      if (log.details === 'Producto de ejemplo inicial') continue;
      if (!log.adminName || log.adminName.toLowerCase() === myAdminLower) continue;

      const prod = ui.snapshot.products.find((p) => p.id === log.productId);
      items.push({
        id: `adm_peer_${log.id}`,
        icon: '📦',
        image: prod?.image || '',
        title: `${log.adminName} añadió un producto`,
        body: `${log.productName} · ${formatMoney(log.productPrice)}`,
        timestamp: log.timestamp,
        action: { type: 'view', view: 'admin-products' }
      });
    }
  }

  return items.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0)).slice(0, 40);
}

async function triggerSystemNotification(notif) {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') {
    return;
  }
  const payloadData = {
    url: './',
    action: notif.action || null
  };
  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(notif.title, {
          body: notif.body,
          icon: './assets/icon-192.png',
          badge: './assets/icon-192.png',
          tag: notif.id,
          vibrate: [180, 80, 180],
          data: payloadData
        });
        return;
      }
    }
    const nativeNotif = new Notification(notif.title, {
      body: notif.body,
      icon: './assets/icon-192.png',
      tag: notif.id
    });
    nativeNotif.onclick = () => {
      window.focus();
      handleNotificationAction(notif.action);
    };
  } catch (err) {
    console.warn('Notificación del sistema omitida:', err);
  }
}

function handleNotificationAction(action) {
  if (!action || !ui.session) return;
  if (action.type === 'product' && action.productId) {
    if (ui.session.role === 'admin' && !ui.session.previewStore) {
      navigateTo('admin-products');
      return;
    }
    navigateTo('store');
    const prod = ui.snapshot.products.find((p) => p.id === action.productId);
    if (prod && prod.inCatalog !== false) {
      openProductDetail(prod.id);
    }
  } else if (action.type === 'view' && action.view) {
    if (ui.session.role === 'admin' && ui.session.previewStore) {
      ui.session.previewStore = false;
      saveSession();
      enterApp();
    }
    navigateTo(action.view);
  }
}

function processRealtimeNotifications() {
  if (!store.ready || !ui.session) return 0;

  const notifications = buildNotificationsForSession();
  const state = loadNotifState(notifications);
  if (!state) return 0;

  let deliveredNow = 0;
  const freshToDeliver = notifications
    .filter(
      (n) =>
        (n.timestamp || 0) >= state.initializedAt - 4000 &&
        !state.deliveredIds.includes(n.id)
    )
    .sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));

  for (const notif of freshToDeliver) {
    state.deliveredIds.push(notif.id);
    deliveredNow += 1;
    toast(`${notif.icon} ${notif.title}: ${notif.body}`, 'notif', 4800);
    triggerSystemNotification(notif);
  }

  if (deliveredNow > 0) {
    saveNotifState(state);
  }

  renderNotificationIndicators(notifications, state);
  if (!$('modal-notifications').classList.contains('hidden')) {
    renderNotificationsModal();
  }

  return deliveredNow;
}

function renderNotificationIndicators(notificationsList = null, existingState = null) {
  const badge = $('notif-unread-badge');
  const permBar = $('notif-permission-bar');
  if (!ui.session || !store.ready) {
    if (badge) badge.classList.add('hidden');
    if (permBar) permBar.classList.add('hidden');
    return;
  }

  const notifications = notificationsList || buildNotificationsForSession();
  const state = existingState || loadNotifState(notifications);
  const unreadCount = notifications.filter((n) => (n.timestamp || 0) > (state?.lastReadAt || 0)).length;

  if (badge) {
    if (unreadCount > 0) {
      badge.textContent = unreadCount > 99 ? '99+' : String(unreadCount);
      badge.classList.remove('hidden');
    } else {
      badge.classList.add('hidden');
    }
  }

  if (permBar) {
    const permDesc = $('notif-perm-desc');
    if (permDesc) {
      permDesc.textContent =
        ui.session.role === 'admin'
          ? 'Recibí alertas cuando un cliente agregue al carrito o cuando otro admin suba productos.'
          : 'Recibí alertas cuando se publiquen nuevos productos o hayan ofertas.';
    }
    const canAsk =
      typeof Notification !== 'undefined' &&
      Notification.permission === 'default' &&
      !state?.dismissedPrompt;
    permBar.classList.toggle('hidden', !canAsk);
  }
}

async function requestDeviceNotificationsPermission() {
  if (typeof Notification === 'undefined') {
    toast(
      'En iPhone instalá primero la app con "Agregar a inicio" para activar alertas del sistema. Igual las verás en la campanita 🔔.',
      'default',
      5000
    );
    renderNotificationsModal();
    return;
  }

  if (Notification.permission === 'granted') {
    toast('Las notificaciones ya están activas en este dispositivo.', 'success');
    renderNotificationIndicators();
    renderNotificationsModal();
    return;
  }

  if (Notification.permission === 'denied') {
    toast('Las notificaciones están bloqueadas en los permisos del navegador.', 'error', 4200);
    renderNotificationsModal();
    return;
  }

  try {
    const result = await Notification.requestPermission();
    if (result === 'granted') {
      toast('¡Notificaciones activadas en tu dispositivo!', 'success');
      triggerSystemNotification({
        id: `welcome_notif_${Date.now()}`,
        title: '🔔 Notificaciones activadas',
        body:
          ui.session?.role === 'admin'
            ? 'Te avisaremos cuando entren productos a carrito o publicaciones de otros admins.'
            : 'Te avisaremos cuando salgan productos nuevos y ofertas en Outleteando.',
        action: null
      });
    } else {
      toast('Podés activar las notificaciones cuando gustés desde la campanita 🔔.', 'default');
    }
  } catch {
    toast('No se pudo solicitar el permiso de notificaciones.', 'error');
  }

  renderNotificationIndicators();
  if (!$('modal-notifications').classList.contains('hidden')) {
    renderNotificationsModal();
  }
}

function markAllNotificationsRead() {
  if (!ui.session) return;
  const notifications = buildNotificationsForSession();
  const state = loadNotifState(notifications);
  if (!state) return;
  state.lastReadAt = Date.now();
  saveNotifState(state);
  renderNotificationIndicators(notifications, state);
  renderNotificationsModal();
}

function renderNotificationsModal() {
  if (!ui.session) return;
  const notifications = buildNotificationsForSession();
  const state = loadNotifState(notifications);
  const statusBox = $('notif-device-status-box');
  const list = $('notifications-list');
  const empty = $('notifications-empty');
  const emptyDesc = $('notifications-empty-desc');

  if (emptyDesc) {
    emptyDesc.textContent =
      ui.session.role === 'admin'
        ? 'Aquí aparecerán los apartados en carrito de clientes y productos añadidos por otros administradores.'
        : 'Aquí aparecerán los nuevos productos publicados y los descuentos en oferta.';
  }

  if (statusBox) {
    if (typeof Notification === 'undefined') {
      statusBox.innerHTML = `
        <div>
          <strong>Alertas internas activas 🔔</strong>
          <div class="muted-xs">En iPhone, agregá la app a la pantalla de inicio para recibir notificaciones fuera de la app.</div>
        </div>`;
    } else if (Notification.permission === 'granted') {
      statusBox.innerHTML = `
        <div>
          <strong style="color: var(--sage);">✓ Notificaciones activas en este dispositivo</strong>
          <div class="muted-xs">Recibirás avisos automáticos en tiempo real.</div>
        </div>
        <span class="badge badge-sage">Activas</span>`;
    } else if (Notification.permission === 'denied') {
      statusBox.innerHTML = `
        <div>
          <strong style="color: var(--danger);">Permiso bloqueado en el navegador</strong>
          <div class="muted-xs">Habilitalo en el candado de la barra de dirección para recibir alertas del sistema.</div>
        </div>`;
    } else {
      statusBox.innerHTML = `
        <div>
          <strong>Alertas del dispositivo desactivadas</strong>
          <div class="muted-xs">Activalas para que te avise en la pantalla del celular.</div>
        </div>
        <button type="button" id="modal-enable-notifs-btn" class="btn btn-primary btn-sm">Activar alertas</button>`;
    }
  }

  if (!notifications.length) {
    list.innerHTML = '';
    empty.classList.remove('hidden');
    return;
  }

  empty.classList.add('hidden');
  list.innerHTML = notifications
    .map((n, idx) => {
      const isUnread = (n.timestamp || 0) > (state?.lastReadAt || 0);
      return `
      <article class="notif-card ${isUnread ? 'unread' : ''}" data-notif-idx="${idx}">
        <div class="notif-icon-box">
          ${
            n.image
              ? `<img src="${escapeHtml(n.image)}" alt="" loading="lazy" />`
              : `<span>${n.icon || '🔔'}</span>`
          }
        </div>
        <div class="notif-content">
          <div class="notif-title-row">
            <span class="notif-title">${escapeHtml(n.icon || '')} ${escapeHtml(n.title)}</span>
            ${isUnread ? '<span class="notif-unread-dot"></span>' : ''}
          </div>
          <div class="notif-body">${escapeHtml(n.body)}</div>
          <div class="notif-time">${formatDateTime(n.timestamp)}</div>
        </div>
      </article>`;
    })
    .join('');
}

/* ==================== Cart Logic ==================== */
function getCurrentBuyer() {
  if (ui.session?.role === 'customer' && ui.session.customer) {
    return ui.session.customer;
  }
  if (ui.session?.role === 'admin' && ui.session.adminName) {
    return {
      id: `admin_${ui.session.adminName.toLowerCase()}`,
      name: `${ui.session.adminName} (Admin)`,
      phone: APP_CONFIG.sinpe.number,
      phoneFormatted: APP_CONFIG.sinpe.formatted
    };
  }
  return null;
}

function syncCartWithStore() {
  if (!store.ready) return;
  const buyer = getCurrentBuyer();
  if (!buyer) {
    ui.cart = [];
    saveCart();
    return;
  }
  const activeCartSale = ui.snapshot.sales.find(
    (s) => s.customerId === buyer.id && s.status === 'En carrito'
  );
  if (activeCartSale && Array.isArray(activeCartSale.items)) {
    ui.cart = activeCartSale.items
      .filter((it) => !it.reincorporated && Number(it.qty) > 0)
      .map((it) => ({ productId: it.productId, qty: Number(it.qty) }));
  } else {
    ui.cart = [];
  }
  saveCart();
}

function getEnrichedCart() {
  const buyer = getCurrentBuyer();
  const activeCartSale = buyer
    ? ui.snapshot.sales.find((s) => s.customerId === buyer.id && s.status === 'En carrito')
    : null;
  const saleItemsMap = new Map(
    (activeCartSale?.items || [])
      .filter((it) => !it.reincorporated)
      .map((it) => [it.productId, it])
  );
  const productsMap = new Map(ui.snapshot.products.map((p) => [p.id, p]));
  const enriched = [];

  for (const item of ui.cart) {
    const prod = productsMap.get(item.productId);
    const saleItem = saleItemsMap.get(item.productId);
    const reservedForBuyer =
      buyer && (prod?.reservedByCustomerId === buyer.id || Boolean(saleItem));

    if (prod && (reservedForBuyer || (prod.available !== false && prod.inCatalog !== false))) {
      enriched.push({
        productId: prod.id,
        name: prod.name,
        price: Number(prod.price),
        image: prod.image,
        qty: item.qty,
        subtotal: Number(prod.price) * item.qty
      });
    } else if (saleItem) {
      enriched.push({
        productId: saleItem.productId,
        name: saleItem.name,
        price: Number(saleItem.price),
        image: saleItem.image || saleItem.productSnapshot?.image || '',
        qty: item.qty,
        subtotal: Number(saleItem.price) * item.qty
      });
    }
  }
  return enriched;
}

async function addToCart(productId, qty = 1) {
  const buyer = getCurrentBuyer();
  if (!buyer) return;

  const prod = ui.snapshot.products.find((p) => p.id === productId);
  if (!prod || prod.available === false || (prod.inCatalog === false && prod.reservedByCustomerId !== buyer.id)) {
    toast('Este producto ya no está disponible en el catálogo.', 'error');
    return;
  }

  try {
    await store.reserveProductForCart({ customer: buyer, productId, qty });
    syncCartWithStore();
    updateCartBadgesAndBar();
    if (ui.currentView === 'cart') renderCartView();
    if (ui.currentView === 'store') renderStoreView();
    toast(`"${prod.name}" agregado al carrito y apartado del catálogo`, 'success');
  } catch (err) {
    toast(err.message || 'No se pudo agregar al carrito.', 'error');
  }
}

async function setCartQty(productId, delta) {
  const buyer = getCurrentBuyer();
  if (!buyer) return;
  const idx = ui.cart.findIndex((c) => c.productId === productId);
  if (idx === -1) return;

  const nextQty = ui.cart[idx].qty + delta;
  try {
    await store.updateCartReservationQty({
      customer: buyer,
      productId,
      newQty: nextQty
    });
    syncCartWithStore();
    updateCartBadgesAndBar();
    renderCartView();
    if (nextQty <= 0) {
      toast('Producto quitado de tu carrito.', 'default');
    }
  } catch (err) {
    toast(err.message || 'Error al actualizar el carrito.', 'error');
  }
}

function clearLocalCart() {
  ui.cart = [];
  saveCart();
  updateCartBadgesAndBar();
  if (ui.currentView === 'cart') renderCartView();
}

async function discardCart() {
  const buyer = getCurrentBuyer();
  try {
    if (buyer) {
      await store.discardCustomerCart(buyer);
    }
    clearLocalCart();
  } catch (err) {
    toast(err.message || 'No se pudo vaciar el carrito.', 'error');
  }
}

function updateCartBadgesAndBar() {
  const items = getEnrichedCart();
  const totalQty = items.reduce((s, i) => s + i.qty, 0);
  const totalAmount = items.reduce((s, i) => s + i.subtotal, 0);

  const navBadge = $('nav-cart-badge');
  if (totalQty > 0) {
    navBadge.textContent = totalQty > 99 ? '99+' : String(totalQty);
    navBadge.classList.remove('hidden');
  } else {
    navBadge.classList.add('hidden');
  }

  const bar = $('floating-cart-bar');
  const showBar =
    ui.session &&
    ui.currentView === 'store' &&
    totalQty > 0 &&
    (ui.session.role === 'customer' || ui.session.previewStore);

  if (showBar) {
    $('floating-cart-count').textContent = String(totalQty);
    $('floating-cart-total').textContent = formatMoney(totalAmount);
    bar.classList.remove('hidden');
  } else {
    bar.classList.add('hidden');
  }
}

/* ==================== Checkout & SINPE Flow ==================== */
async function performPurchase(items, notes = '', fromCart = false) {
  if (!items.length) {
    toast('No hay productos seleccionados para comprar.', 'error');
    return;
  }

  const buyer = getCurrentBuyer();
  if (!buyer) return;

  try {
    const sale = await store.createSale({ customer: buyer, items, notes, fromCart });
    syncCartWithStore();
    showSinpeModal(sale);
    toast('¡Pedido registrado!', 'success');
    return sale;
  } catch (err) {
    console.error(err);
    toast('Error al registrar la compra. Intentá de nuevo.', 'error');
  }
}

function showSinpeModal(sale) {
  const activeItems =
    sale.status !== 'Cancelado' && (sale.items || []).some((it) => !it.reincorporated)
      ? sale.items.filter((it) => !it.reincorporated)
      : sale.items || [];

  $('sinpe-order-id').textContent = `Pedido #${sale.orderCode}`;
  $('sinpe-total-amount').textContent = formatMoney(sale.total);
  $('sinpe-phone-display').textContent = APP_CONFIG.sinpe.formatted;
  $('sinpe-holder-display').textContent = APP_CONFIG.sinpe.holder;

  const listHtml = activeItems
    .map(
      (it) => `
      <div class="order-item-line">
        <span>${it.qty}× ${escapeHtml(it.name)}</span>
        <strong>${formatMoney(it.subtotal)}</strong>
      </div>`
    )
    .join('');

  $('sinpe-items-list').innerHTML = `
    ${listHtml}
    ${sale.notes ? `<div class="muted-xs" style="margin-top:6px;">Nota: ${escapeHtml(sale.notes)}</div>` : ''}
  `;

  const customerPhone = sale.customerPhoneFormatted || formatPhoneDisplay(sale.customerPhone);
  const productLines =
    activeItems.length === 1 && Number(activeItems[0].qty) === 1
      ? [
          `Producto: ${activeItems[0].name}`,
          `Valor: ${formatMoney(activeItems[0].price)}`
        ]
      : activeItems.length === 1
        ? [
            `Producto: ${activeItems[0].name} (x${activeItems[0].qty})`,
            `Valor unitario: ${formatMoney(activeItems[0].price)}`,
            `Valor total: ${formatMoney(sale.total)}`
          ]
        : [
            `Productos:`,
            ...activeItems.map((it) =>
              Number(it.qty) > 1
                ? `• ${it.name} (x${it.qty} · ${formatMoney(it.price)} c/u) — ${formatMoney(it.subtotal)}`
                : `• ${it.name} — ${formatMoney(it.price)}`
            ),
            `Valor total: ${formatMoney(sale.total)}`
          ];

  const lines = [
    `Hola! Quiero realizar un *Pedido rápido*:`,
    `Cliente: ${sale.customerName}`,
    `Teléfono: ${customerPhone}`,
    ...productLines
  ];
  if (sale.notes) lines.push(`Nota: ${sale.notes}`);

  const waUrl = `https://wa.me/${APP_CONFIG.sinpe.whatsappCountryCode}${APP_CONFIG.sinpe.number}?text=${encodeURIComponent(lines.join('\n'))}`;
  $('sinpe-whatsapp-btn').href = waUrl;

  openModal('modal-sinpe');
}

/* ==================== Navigation & Shell Rendering ==================== */
function enterApp() {
  $('auth-screen').classList.add('hidden');
  $('app-shell').classList.remove('hidden');

  const isAdmin = ui.session.role === 'admin';
  const adminToggle = $('admin-mode-toggle');

  if (isAdmin) {
    $('topbar-user-sub').textContent = `Admin: ${ui.session.adminName}`;
    $('admin-active-name').textContent = ui.session.adminName;
    $('cloud-admin-name').textContent = ui.session.adminName;
    $('admin-profile-title').textContent = ui.session.adminName;
    $('admin-profile-avatar').textContent = ui.session.adminName[0].toUpperCase();
    $('pw-change-admin-name').textContent = ui.session.adminName;
    $('admin-pw-feedback').classList.add('hidden');
    adminToggle.classList.remove('hidden');

    if (ui.session.previewStore) {
      adminToggle.textContent = 'Volver a Admin';
      $('nav-admin').classList.add('hidden');
      $('nav-customer').classList.remove('hidden');
      navigateTo('store');
    } else {
      adminToggle.textContent = 'Ver Tienda';
      $('nav-customer').classList.add('hidden');
      $('nav-admin').classList.remove('hidden');
      navigateTo('admin-products');
    }
  } else {
    $('topbar-user-sub').textContent = `${ui.session.customer.name} · ${ui.session.customer.phoneFormatted}`;
    adminToggle.classList.add('hidden');
    $('nav-admin').classList.add('hidden');
    $('nav-customer').classList.remove('hidden');
    navigateTo('store');
  }

  syncCartWithStore();
  renderSyncBadge();
  processRealtimeNotifications();
  renderAllCurrent();
}

function logout() {
  ui.session = null;
  saveSession();
  $('app-shell').classList.add('hidden');
  $('auth-screen').classList.remove('hidden');
  $('admin-password').value = '';
  $('admin-new-password').value = '';
  $('admin-new-password').type = 'password';
  $('admin-pw-feedback').classList.add('hidden');
  $('admin-error').classList.add('hidden');
  $('cust-error').classList.add('hidden');
  toast('Sesión cerrada.');
}

function navigateTo(viewName) {
  ui.currentView = viewName;

  document.querySelectorAll('.view').forEach((v) => v.classList.add('hidden'));
  const target = $(`view-${viewName}`);
  if (target) target.classList.remove('hidden');

  document.querySelectorAll('.bottom-nav .nav-item').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.nav === viewName);
  });

  window.scrollTo({ top: 0, behavior: 'instant' });
  renderAllCurrent();
}

function renderSyncBadge() {
  const pill = $('sync-status-pill');
  const txt = $('sync-status-text');
  const notice = $('cloud-notice-banner');
  const isFirebase = ui.snapshot.mode === 'firebase';

  pill.classList.toggle('live', isFirebase);
  pill.classList.toggle('local', !isFirebase);
  txt.textContent = isFirebase ? 'En vivo' : 'Local';

  if (notice) {
    notice.classList.toggle('hidden', isFirebase);
  }

  const cloudTitle = $('cloud-status-title');
  const cloudDesc = $('cloud-status-desc');
  const cloudBadge = $('cloud-status-badge');
  if (cloudTitle) {
    if (isFirebase) {
      const cfg = getActiveFirebaseConfig();
      cloudTitle.textContent = `Conectado a Firebase (${cfg?.projectId || 'Nube'})`;
      cloudDesc.textContent =
        'Sincronización automática en tiempo real activa. Todos los clientes reciben tus cambios al instante sin encender la PC.';
      cloudBadge.className = 'badge badge-sage';
      cloudBadge.textContent = 'En vivo 24/7';
    } else {
      cloudTitle.textContent = 'Estado actual: Modo Local';
      cloudDesc.textContent =
        'Los datos se guardan solo en este dispositivo. Conectá Firebase Firestore (gratis) para sincronizar todos los celulares en vivo.';
      cloudBadge.className = 'badge badge-amber';
      cloudBadge.textContent = 'Local';
    }
  }
}

function renderAllCurrent() {
  if (!ui.session) return;
  renderSyncBadge();
  updateCartBadgesAndBar();

  // Pending + active cart reservations badge for admin
  const pendingCount = ui.snapshot.sales.filter(
    (s) => s.status === 'Pendiente' || s.status === 'En carrito'
  ).length;
  const pendingBadge = $('nav-pending-badge');
  if (pendingBadge) {
    if (pendingCount > 0) {
      pendingBadge.textContent = String(pendingCount);
      pendingBadge.classList.remove('hidden');
    } else {
      pendingBadge.classList.add('hidden');
    }
  }

  switch (ui.currentView) {
    case 'store':
      renderStoreView();
      break;
    case 'cart':
      renderCartView();
      break;
    case 'orders':
      renderCustomerOrdersView();
      break;
    case 'account':
      renderAccountView();
      break;
    case 'admin-products':
      renderAdminProductsView();
      break;
    case 'admin-sales':
      renderAdminSalesView();
      break;
    case 'admin-audit':
      renderAdminAuditView();
      break;
    case 'admin-customers':
      renderAdminCustomersView();
      break;
    case 'admin-cloud':
      renderAdminCloudView();
      break;
  }
}

/* ==================== CUSTOMER VIEWS ==================== */
function renderStoreView() {
  const firstName =
    ui.session.role === 'customer'
      ? ui.session.customer.name.split(' ')[0]
      : ui.session.adminName;
  $('store-greeting').textContent = `¡Felices Fiestas, ${firstName}!`;

  // Categories chips (include 🔥 Ofertas dynamically when at least one active product is on sale)
  const hasOffers = ui.snapshot.products.some(
    (p) => p.inCatalog !== false && p.available !== false && getOfferDiscountPercent(p) > 0
  );
  if (ui.selectedCategory === '🔥 Ofertas' && !hasOffers) {
    ui.selectedCategory = 'Todos';
  }
  const storeCategories = hasOffers
    ? ['Todos', '🔥 Ofertas', ...APP_CONFIG.categories.filter((c) => c !== 'Todos')]
    : APP_CONFIG.categories;

  const chipsContainer = $('category-chips');
  chipsContainer.innerHTML = storeCategories
    .map(
      (cat) => `
      <button type="button" class="chip ${ui.selectedCategory === cat ? 'active' : ''}" data-cat="${escapeHtml(cat)}">
        ${escapeHtml(cat)}
      </button>`
    )
    .join('');

  const q = ui.storeSearch.trim().toLowerCase();
  const filtered = ui.snapshot.products.filter((p) => {
    if (p.inCatalog === false) return false;
    const matchCat =
      ui.selectedCategory === 'Todos'
        ? true
        : ui.selectedCategory === '🔥 Ofertas'
          ? getOfferDiscountPercent(p) > 0
          : p.category === ui.selectedCategory;
    const matchSearch =
      !q ||
      (p.name || '').toLowerCase().includes(q) ||
      (p.description || '').toLowerCase().includes(q) ||
      (p.category || '').toLowerCase().includes(q);
    return matchCat && matchSearch;
  });

  const grid = $('store-products-grid');
  const empty = $('store-empty');

  if (!filtered.length) {
    grid.innerHTML = '';
    empty.classList.remove('hidden');
    return;
  }

  empty.classList.add('hidden');
  grid.innerHTML = filtered
    .map((p) => {
      const available = p.available !== false;
      const discountPct = getOfferDiscountPercent(p);
      const priceHtml =
        discountPct > 0
          ? `<span class="price-sale">${formatMoney(p.price)}</span><span class="price-old">${formatMoney(p.originalPrice)}</span>`
          : formatMoney(p.price);

      return `
      <article class="product-card" data-product-id="${escapeHtml(p.id)}">
        <div class="product-thumb" data-open-detail="${escapeHtml(p.id)}">
          ${discountPct > 0 ? `<span class="sale-ribbon">🔥 OFERTA -${discountPct}%</span>` : ''}
          <img src="${escapeHtml(p.image)}" alt="${escapeHtml(p.name)}" loading="lazy" />
          ${!available ? '<div class="soldout-overlay"><span>Agotado</span></div>' : ''}
        </div>
        <div class="product-body">
          <span class="product-cat">${escapeHtml(p.category || 'Otros')}</span>
          <h3 class="product-title" data-open-detail="${escapeHtml(p.id)}">${escapeHtml(p.name)}</h3>
          <p class="product-desc">${escapeHtml(p.description)}</p>
          <div class="product-price">${priceHtml}</div>
          <div class="product-actions">
            <button type="button" class="btn-buy-card" data-quick-buy="${escapeHtml(p.id)}" ${!available ? 'disabled' : ''}>
              ${available ? 'Comprar' : 'Agotado'}
            </button>
            <button type="button" class="btn-cart-card" data-add-cart="${escapeHtml(p.id)}" title="Agregar al carrito" ${!available ? 'disabled' : ''}>
              +🛒
            </button>
          </div>
        </div>
      </article>`;
    })
    .join('');
}

function openProductDetail(productId) {
  const p = ui.snapshot.products.find((x) => x.id === productId);
  if (!p || p.inCatalog === false) return;
  ui.detailProductId = p.id;
  ui.detailQty = 1;

  const discountPct = getOfferDiscountPercent(p);
  $('detail-img').src = p.image;
  $('detail-img').alt = p.name;
  $('detail-category').textContent =
    discountPct > 0 ? `🔥 Oferta -${discountPct}% · ${p.category || 'Otros'}` : p.category || 'Otros';
  $('detail-name').textContent = p.name;
  $('detail-price').innerHTML =
    discountPct > 0
      ? `<div style="text-align:right;"><div class="price-old">${formatMoney(p.originalPrice)}</div><div>${formatMoney(p.price)}</div></div>`
      : formatMoney(p.price);
  $('detail-desc').textContent = p.description;
  $('detail-qty-val').textContent = '1';

  const available = p.available !== false;
  $('detail-actions-wrap').classList.toggle('hidden', !available);
  $('detail-soldout-msg').classList.toggle('hidden', available);

  openModal('modal-product-detail');
}

function renderCartView() {
  const items = getEnrichedCart();
  const list = $('cart-items-list');
  const empty = $('cart-empty');
  const summaryCard = $('cart-summary-card');
  const clearBtn = $('clear-cart-btn');

  if (!items.length) {
    list.innerHTML = '';
    empty.classList.remove('hidden');
    summaryCard.classList.add('hidden');
    clearBtn.classList.add('hidden');
    return;
  }

  empty.classList.add('hidden');
  summaryCard.classList.remove('hidden');
  clearBtn.classList.remove('hidden');

  list.innerHTML = items
    .map(
      (it) => `
      <div class="cart-item">
        <img src="${escapeHtml(it.image)}" alt="${escapeHtml(it.name)}" />
        <div class="cart-item-info">
          <h4>${escapeHtml(it.name)}</h4>
          <div class="cart-item-price">${formatMoney(it.price)} c/u</div>
          <div class="muted-xs">Subtotal: ${formatMoney(it.subtotal)}</div>
        </div>
        <div class="cart-item-controls">
          <div class="qty-stepper">
            <button type="button" data-cart-dec="${escapeHtml(it.productId)}">−</button>
            <span>${it.qty}</span>
            <button type="button" data-cart-inc="${escapeHtml(it.productId)}">+</button>
          </div>
        </div>
      </div>`
    )
    .join('');

  const totalQty = items.reduce((s, i) => s + i.qty, 0);
  const totalAmount = items.reduce((s, i) => s + i.subtotal, 0);
  $('cart-count-summary').textContent = String(totalQty);
  $('cart-subtotal-summary').textContent = formatMoney(totalAmount);
  $('cart-total-summary').textContent = formatMoney(totalAmount);
  $('checkout-btn-total').textContent = formatMoney(totalAmount);
}

function statusBadgeClass(status) {
  switch (status) {
    case 'En carrito':
      return 'badge-primary';
    case 'Pagado':
    case 'Entregado':
      return 'badge-sage';
    case 'Cancelado':
      return 'badge-danger';
    default:
      return 'badge-amber';
  }
}

function renderCustomerOrdersView() {
  const custId =
    ui.session.role === 'customer'
      ? ui.session.customer.id
      : `admin_${ui.session.adminName.toLowerCase()}`;

  const mySales = ui.snapshot.sales.filter(
    (s) => s.customerId === custId && s.status !== 'En carrito' && !s.isCartOnly
  );
  $('my-orders-count').textContent = `${mySales.length} ${mySales.length === 1 ? 'pedido' : 'pedidos'}`;

  const list = $('my-orders-list');
  const empty = $('my-orders-empty');

  if (!mySales.length) {
    list.innerHTML = '';
    empty.classList.remove('hidden');
    return;
  }

  empty.classList.add('hidden');
  list.innerHTML = mySales
    .map(
      (s) => `
      <article class="order-card">
        <div class="order-card-top">
          <div>
            <div class="order-code">Pedido #${escapeHtml(s.orderCode)}</div>
            <div class="order-date">${formatDateTime(s.createdAt)}</div>
          </div>
          <span class="badge ${statusBadgeClass(s.status)}">${escapeHtml(s.status)}</span>
        </div>
        <div class="order-items-mini">
          ${s.items
            .map(
              (it) => `
            <div class="order-item-line">
              <span>${it.qty}× ${escapeHtml(it.name)}</span>
              <span>${formatMoney(it.subtotal)}</span>
            </div>`
            )
            .join('')}
        </div>
        <div class="order-card-bottom">
          <div class="order-total-val">${formatMoney(s.total)}</div>
          <button type="button" class="btn btn-soft btn-sm" data-view-sinpe="${escapeHtml(s.id)}">
            Ver SINPE
          </button>
        </div>
      </article>`
    )
    .join('');
}

function renderAccountView() {
  const custNamePanel = $('customer-name-panel');
  const adminPreviewPanel = $('admin-preview-profile-panel');

  if (ui.session.role !== 'customer') {
    custNamePanel.classList.add('hidden');
    adminPreviewPanel.classList.remove('hidden');
    $('account-name').textContent = `${ui.session.adminName} (Vista Previa)`;
    $('account-phone').textContent = 'Sesión de administrador';
    $('account-avatar').textContent = ui.session.adminName[0].toUpperCase();
    return;
  }

  custNamePanel.classList.remove('hidden');
  adminPreviewPanel.classList.add('hidden');

  const cust = ui.session.customer;
  const mySales = ui.snapshot.sales.filter(
    (s) =>
      s.customerId === cust.id &&
      s.status !== 'Cancelado' &&
      s.status !== 'En carrito' &&
      !s.isCartOnly
  );
  const totalSpent = mySales.reduce((sum, s) => sum + Number(s.total || 0), 0);

  $('account-avatar').textContent = (cust.name || 'C')[0].toUpperCase();
  $('account-name').textContent = cust.name;
  $('account-phone').textContent = cust.phoneFormatted || formatPhoneDisplay(cust.phone);
  $('account-orders-total').textContent = String(mySales.length);
  $('account-spent-total').textContent = formatMoney(totalSpent);
  $('edit-cust-name').value = cust.name;
}

/* ==================== ADMIN VIEWS ==================== */
function renderAdminProductsView() {
  const reservedCount = ui.snapshot.products.filter((p) => p.inCatalog === false).length;
  const reservedNotice = $('reserved-products-notice');
  if (reservedNotice) {
    if (reservedCount > 0) {
      $('reserved-products-title').textContent =
        reservedCount === 1
          ? '1 producto apartado fuera del catálogo'
          : `${reservedCount} productos apartados fuera del catálogo`;
      reservedNotice.classList.remove('hidden');
    } else {
      reservedNotice.classList.add('hidden');
    }
  }

  const q = ui.adminProductSearch.trim().toLowerCase();
  const filtered = ui.snapshot.products.filter(
    (p) =>
      p.inCatalog !== false &&
      (!q ||
        (p.name || '').toLowerCase().includes(q) ||
        (p.description || '').toLowerCase().includes(q) ||
        (p.category || '').toLowerCase().includes(q) ||
        (p.createdBy || '').toLowerCase().includes(q))
  );

  const list = $('admin-products-list');
  const empty = $('admin-products-empty');

  if (!filtered.length) {
    list.innerHTML = '';
    empty.classList.remove('hidden');
    return;
  }

  empty.classList.add('hidden');
  list.innerHTML = filtered
    .map((p) => {
      const discountPct = getOfferDiscountPercent(p);
      return `
      <article class="admin-product-row">
        <img src="${escapeHtml(p.image)}" alt="${escapeHtml(p.name)}" loading="lazy" />
        <div class="admin-product-meta">
          <h4>${escapeHtml(p.name)}</h4>
          <p>${escapeHtml(p.description)}</p>
          <div class="admin-product-sub">
            <strong style="color: var(--primary); font-size: 0.92rem;">${formatMoney(p.price)}</strong>
            ${discountPct > 0 ? `<span class="price-old">${formatMoney(p.originalPrice)}</span><span class="badge badge-primary">🔥 Oferta -${discountPct}%</span>` : ''}
            <span class="badge ${p.available !== false ? 'badge-sage' : 'badge-danger'}">
              ${p.available !== false ? 'Disponible' : 'Agotado'}
            </span>
            <span>Subido por <strong>${escapeHtml(p.createdBy || 'Admin')}</strong></span>
          </div>
        </div>
        <div class="admin-product-actions">
          <button type="button" class="btn btn-soft btn-sm" data-edit-prod="${escapeHtml(p.id)}">Editar</button>
          <button type="button" class="btn btn-outline-danger btn-sm" data-delete-prod="${escapeHtml(p.id)}">Eliminar</button>
        </div>
      </article>`;
    })
    .join('');
}

function renderAdminSalesView() {
  const allSales = ui.snapshot.sales;
  const productsMap = new Map(ui.snapshot.products.map((p) => [p.id, p]));
  const activeSales = allSales.filter(
    (s) => s.status !== 'Cancelado' && s.status !== 'En carrito' && !s.isCartOnly
  );
  const totalRevenue = activeSales.reduce((sum, s) => sum + Number(s.total || 0), 0);
  const pendingCount = allSales.filter(
    (s) => s.status === 'Pendiente' || s.status === 'En carrito'
  ).length;
  const completedCount = allSales.filter(
    (s) => s.status === 'Pagado' || s.status === 'Entregado'
  ).length;

  $('kpi-total-revenue').textContent = formatMoney(totalRevenue);
  $('kpi-total-orders').textContent = String(allSales.length);
  $('kpi-pending-orders').textContent = String(pendingCount);
  $('kpi-completed-orders').textContent = String(completedCount);

  const q = ui.salesSearch.trim().toLowerCase();
  const filtered = allSales.filter((s) => {
    const matchStatus = ui.salesFilter === 'all' || s.status === ui.salesFilter;
    const matchQuery =
      !q ||
      (s.orderCode || '').toLowerCase().includes(q) ||
      (s.customerName || '').toLowerCase().includes(q) ||
      (s.customerPhone || '').toLowerCase().includes(q) ||
      (s.items || []).some((it) => (it.name || '').toLowerCase().includes(q));
    return matchStatus && matchQuery;
  });

  const list = $('admin-sales-list');
  const empty = $('admin-sales-empty');

  if (!filtered.length) {
    list.innerHTML = '';
    empty.classList.remove('hidden');
    return;
  }

  empty.classList.add('hidden');
  list.innerHTML = filtered
    .map((s) => {
      const statusOptions =
        s.status === 'En carrito'
          ? ['En carrito', 'Pendiente', 'Pagado', 'Entregado', 'Cancelado']
          : ['Pendiente', 'Pagado', 'Entregado', 'Cancelado'];

      const itemsHtml = (s.items || [])
        .map((it) => {
          const prod = productsMap.get(it.productId);
          const thumb = prod?.image || it.image || it.productSnapshot?.image || '';
          const canReincorporate =
            !it.reincorporated &&
            (!prod || prod.inCatalog === false) &&
            (!prod?.reservedSaleId || prod.reservedSaleId === s.id);

          let actionHtml = '';
          if (canReincorporate) {
            actionHtml = `
              <button
                type="button"
                class="btn btn-reincorporate btn-sm"
                data-reincorporate-sale="${escapeHtml(s.id)}"
                data-reincorporate-prod="${escapeHtml(it.productId)}"
              >
                ↩ Reincorporar al catálogo
              </button>`;
          } else if (it.reincorporated) {
            actionHtml = `<span class="badge badge-sage">✓ Reincorporado</span>`;
          } else if (prod && prod.inCatalog !== false) {
            actionHtml = `<span class="badge badge-soft">En catálogo</span>`;
          }

          return `
            <div class="order-item-admin-row">
              <div class="order-item-admin-info">
                ${thumb ? `<img class="order-item-thumb" src="${escapeHtml(thumb)}" alt="${escapeHtml(it.name)}" loading="lazy" />` : ''}
                <div class="order-item-admin-text">
                  <div class="order-item-admin-title">${it.qty}× ${escapeHtml(it.name)}</div>
                  <div class="order-item-admin-price">${formatMoney(it.subtotal)}</div>
                </div>
              </div>
              ${actionHtml}
            </div>`;
        })
        .join('');

      return `
      <article class="order-card">
        <div class="order-card-top">
          <div>
            <div class="order-code">#${escapeHtml(s.orderCode)} · ${escapeHtml(s.customerName)}</div>
            <div class="order-date">
              Tel: <a href="https://wa.me/506${escapeHtml(normalizePhone(s.customerPhone))}" target="_blank" rel="noopener" style="color: var(--primary); font-weight:700;">${escapeHtml(s.customerPhoneFormatted || s.customerPhone)}</a>
              · ${formatDateTime(s.createdAt)}
            </div>
          </div>
          <span class="badge ${statusBadgeClass(s.status)}">${escapeHtml(s.status)}</span>
        </div>

        <div class="order-items-mini">
          ${itemsHtml}
          ${s.notes ? `<div class="muted-xs" style="margin-top:6px;">Nota: ${escapeHtml(s.notes)}</div>` : ''}
        </div>

        <div class="order-card-bottom">
          <div>
            <div class="order-total-val">${formatMoney(s.total)}</div>
            ${s.updatedByAdmin ? `<div class="muted-xs">Actualizado por ${escapeHtml(s.updatedByAdmin)}</div>` : ''}
          </div>
          <select class="sale-status-select" data-sale-status="${escapeHtml(s.id)}">
            ${statusOptions
              .map(
                (st) =>
                  `<option value="${st}" ${s.status === st ? 'selected' : ''}>${st}</option>`
              )
              .join('')}
          </select>
        </div>
      </article>`;
    })
    .join('');
}

function renderAdminAuditView() {
  const filtered = ui.snapshot.auditLogs.filter((log) => {
    const matchAdmin =
      ui.auditAdminFilter === 'all' || log.adminName === ui.auditAdminFilter;
    const matchAction =
      ui.auditActionFilter === 'all' || log.action === ui.auditActionFilter;
    return matchAdmin && matchAction;
  });

  const list = $('admin-audit-list');
  const empty = $('admin-audit-empty');

  if (!filtered.length) {
    list.innerHTML = '';
    empty.classList.remove('hidden');
    return;
  }

  const icons = { AGREGADO: '+', OFERTA: '🔥', EDITADO: '✎', REINCORPORADO: '↩', ELIMINADO: '✕' };
  const verbs = {
    AGREGADO: 'añadió',
    OFERTA: 'puso en oferta',
    EDITADO: 'editó',
    REINCORPORADO: 'reincorporó al catálogo',
    ELIMINADO: 'eliminó'
  };

  empty.classList.add('hidden');
  list.innerHTML = filtered
    .map(
      (log) => `
      <article class="audit-item">
        <div class="audit-icon ${escapeHtml(log.action)}">${icons[log.action] || '•'}</div>
        <div class="audit-body">
          <div class="audit-top">
            <div class="audit-title">
              <span class="badge badge-primary">${escapeHtml(log.adminName)}</span>
              ${verbs[log.action] || log.action} <strong>${escapeHtml(log.productName)}</strong>
            </div>
            <span class="audit-time">${formatDateTime(log.timestamp)}</span>
          </div>
          <div class="audit-details">
            Precio: <strong>${formatMoney(log.productPrice)}</strong>
            ${log.details ? ` · ${escapeHtml(log.details)}` : ''}
          </div>
        </div>
      </article>`
    )
    .join('');
}

function renderAdminCustomersView() {
  const q = ui.customersSearch.trim().toLowerCase();
  const salesByCustomer = new Map();
  ui.snapshot.sales.forEach((s) => {
    if (s.status === 'Cancelado' || s.status === 'En carrito' || s.isCartOnly) return;
    const cur = salesByCustomer.get(s.customerId) || { count: 0, spent: 0 };
    cur.count += 1;
    cur.spent += Number(s.total || 0);
    salesByCustomer.set(s.customerId, cur);
  });

  const filtered = ui.snapshot.customers.filter(
    (c) =>
      !q ||
      (c.name || '').toLowerCase().includes(q) ||
      (c.phone || '').includes(q)
  );

  $('customers-total-badge').textContent = `${ui.snapshot.customers.length} clientes`;

  const list = $('admin-customers-list');
  const empty = $('admin-customers-empty');

  if (!filtered.length) {
    list.innerHTML = '';
    empty.classList.remove('hidden');
    return;
  }

  empty.classList.add('hidden');
  list.innerHTML = filtered
    .map((c) => {
      const stats = salesByCustomer.get(c.id) || { count: 0, spent: 0 };
      return `
      <article class="customer-card">
        <div class="customer-left">
          <div class="customer-avatar-sm">${escapeHtml((c.name || 'C')[0].toUpperCase())}</div>
          <div>
            <strong>${escapeHtml(c.name)}</strong>
            <div class="muted-xs">${escapeHtml(c.phoneFormatted || c.phone)} · Registrado: ${formatDateTime(c.createdAt)}</div>
            <div class="muted-xs">${stats.count} compras · Total: <strong>${formatMoney(stats.spent)}</strong></div>
          </div>
        </div>
        <a href="https://wa.me/506${escapeHtml(normalizePhone(c.phone))}" target="_blank" rel="noopener" class="btn btn-whatsapp btn-sm">
          WhatsApp
        </a>
      </article>`;
    })
    .join('');
}

function renderAdminCloudView() {
  if (ui.session?.role === 'admin' && ui.session.adminName) {
    $('admin-profile-title').textContent = ui.session.adminName;
    $('admin-profile-avatar').textContent = ui.session.adminName[0].toUpperCase();
    $('pw-change-admin-name').textContent = ui.session.adminName;
    $('cloud-admin-name').textContent = ui.session.adminName;
  }
  const cfg = getActiveFirebaseConfig();
  if (cfg && !$('firebase-config-input').value.trim()) {
    $('firebase-config-input').value = JSON.stringify(cfg, null, 2);
  }
}

/* ==================== Product Form Modal (Admin) ==================== */
function updateOfferFormUi() {
  const isEditing = Boolean($('prod-id').value);
  const onSale = isEditing && $('prod-on-sale').checked;
  $('prod-price-label').textContent = onSale
    ? 'Precio regular / anterior (₡) *'
    : 'Precio (₡ Colones) *';
  $('prod-sale-fields').classList.toggle('hidden', !onSale);
  $('prod-sale-price').required = onSale;

  const preview = $('prod-sale-preview');
  if (!onSale) {
    preview.classList.add('hidden');
    return;
  }

  const regularPrice = Number($('prod-price').value || 0);
  const salePrice = Number($('prod-sale-price').value || 0);
  if (!regularPrice || !salePrice) {
    preview.classList.add('hidden');
    return;
  }

  preview.classList.remove('hidden');
  if (salePrice >= regularPrice) {
    preview.textContent = 'El precio en oferta debe ser menor al precio regular.';
    preview.classList.add('invalid');
  } else {
    const pct = Math.max(1, Math.round(((regularPrice - salePrice) / regularPrice) * 100));
    const saved = regularPrice - salePrice;
    preview.textContent = `🔥 Descuento de ${pct}% (ahorro de ${formatMoney(saved)}) · Se notificará a los clientes`;
    preview.classList.remove('invalid');
  }
}

function openProductFormModal(product = null) {
  const catSelect = $('prod-category');
  catSelect.innerHTML = APP_CONFIG.categories
    .filter((c) => c !== 'Todos')
    .map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`)
    .join('');

  $('prod-form-error').classList.add('hidden');
  $('prod-img-file').value = '';

  if (product) {
    const regularPrice =
      product.onSale && product.originalPrice ? Number(product.originalPrice) : Number(product.price);
    $('product-form-title').textContent = 'Editar Producto';
    $('prod-id').value = product.id;
    $('prod-name').value = product.name;
    $('prod-price').value = regularPrice;
    $('prod-category').value = product.category || 'Otros';
    $('prod-desc').value = product.description;
    $('prod-available').checked = product.available !== false;
    $('prod-offer-box').classList.remove('hidden');
    $('prod-on-sale').checked = Boolean(product.onSale);
    $('prod-sale-price').value = product.onSale ? Number(product.salePrice || product.price) : '';
    $('prod-img-url').value =
      product.image && !product.image.startsWith('data:') ? product.image : '';
    ui.uploadedImageDataUrl = product.image || '';
    showImagePreview(product.image);
  } else {
    $('product-form-title').textContent = 'Nuevo Producto';
    $('prod-id').value = '';
    $('prod-name').value = '';
    $('prod-price').value = '';
    $('prod-category').value = 'Ropa';
    $('prod-desc').value = '';
    $('prod-available').checked = true;
    $('prod-offer-box').classList.add('hidden');
    $('prod-on-sale').checked = false;
    $('prod-sale-price').value = '';
    $('prod-img-url').value = '';
    ui.uploadedImageDataUrl = '';
    showImagePreview('');
  }

  updateOfferFormUi();
  openModal('modal-product-form');
}

function showImagePreview(src) {
  const preview = $('prod-img-preview');
  const placeholder = $('prod-img-placeholder');
  if (src) {
    preview.src = src;
    preview.classList.remove('hidden');
    placeholder.classList.add('hidden');
  } else {
    preview.src = '';
    preview.classList.add('hidden');
    placeholder.classList.remove('hidden');
  }
}

/* ==================== CSV Export ==================== */
function downloadCsv(filename, rows) {
  const csvContent =
    '\uFEFF' +
    rows
      .map((row) =>
        row
          .map((cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`)
          .join(',')
      )
      .join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/* ==================== Firebase Config Parser ==================== */
function parseFirebaseInput(rawText) {
  const trimmed = rawText.trim();
  if (!trimmed) throw new Error('Pegá la configuración de Firebase.');
  // Try standard JSON first
  try {
    return JSON.parse(trimmed);
  } catch {
    // Parse JS object literal copied directly from Firebase Console
    const objMatch = trimmed.match(/\{[\s\S]*\}/);
    if (!objMatch) throw new Error('Formato no reconocido.');
    const jsonLike = objMatch[0]
      .replace(/\/\/.*$/gm, '')
      .replace(/,\s*}/g, '}')
      .replace(/(['"])?([a-zA-Z0-9_]+)(['"])?\s*:/g, '"$2":')
      .replace(/'/g, '"');
    return JSON.parse(jsonLike);
  }
}

/* ==================== PWA Install & Service Worker ==================== */
function setupPwaInstall() {
  if ('serviceWorker' in navigator) {
    const hadController = Boolean(navigator.serviceWorker.controller);
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (hadController && !reloaded) {
        reloaded = true;
        window.location.reload();
      }
    });

    navigator.serviceWorker.addEventListener('message', (event) => {
      if (event.data?.type === 'NOTIFICATION_CLICK') {
        handleNotificationAction(event.data.payload?.action || null);
      }
    });

    navigator.serviceWorker
      .register('./sw.js', { updateViaCache: 'none' })
      .then((reg) => reg.update().catch(() => {}))
      .catch((err) => {
        console.warn('Service Worker registro omitido:', err);
      });
  }

  const isStandalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    window.navigator.standalone === true;

  const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent);

  const showInstallTriggers = () => {
    if (isStandalone) return;
    $('auth-install-wrap').classList.remove('hidden');
    $('header-install-btn').classList.remove('hidden');
    $('account-install-btn').classList.remove('hidden');
  };

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    ui.deferredInstallPrompt = e;
    showInstallTriggers();
  });

  // Always offer the install guide on iOS or mobile browsers when not yet installed
  if (!isStandalone && (isIos || /android/i.test(navigator.userAgent))) {
    showInstallTriggers();
  }

  const triggerInstall = async () => {
    if (ui.deferredInstallPrompt) {
      ui.deferredInstallPrompt.prompt();
      const { outcome } = await ui.deferredInstallPrompt.userChoice;
      if (outcome === 'accepted') {
        toast('¡Aplicación instalada en tu celular!', 'success');
        $('auth-install-wrap').classList.add('hidden');
        $('header-install-btn').classList.add('hidden');
        $('account-install-btn').classList.add('hidden');
      }
      ui.deferredInstallPrompt = null;
    } else {
      openModal('modal-install-guide');
    }
  };

  $('auth-install-btn').addEventListener('click', triggerInstall);
  $('header-install-btn').addEventListener('click', triggerInstall);
  $('account-install-btn').addEventListener('click', triggerInstall);
}

/* ==================== Event Wiring ==================== */
function wireEvents() {
  // Auth tabs
  document.querySelectorAll('.auth-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      const target = tab.dataset.authTab;
      document.querySelectorAll('.auth-tab').forEach((t) => {
        t.classList.toggle('active', t === tab);
        t.setAttribute('aria-selected', String(t === tab));
      });
      $('customer-login-form').classList.toggle('hidden', target !== 'customer');
      $('admin-login-form').classList.toggle('hidden', target !== 'admin');
    });
  });

  // Admin selector chips
  let selectedAdminName = 'Nidia';
  document.querySelectorAll('#admin-selector .admin-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      selectedAdminName = chip.dataset.adminName;
      document
        .querySelectorAll('#admin-selector .admin-chip')
        .forEach((c) => c.classList.toggle('active', c === chip));
      $('admin-error').classList.add('hidden');
      $('admin-password').focus();
    });
  });

  // Toggle admin password visibility
  $('toggle-admin-pw').addEventListener('click', () => {
    const pw = $('admin-password');
    pw.type = pw.type === 'password' ? 'text' : 'password';
  });

  // Restrict customer phone input to 8 digits
  $('cust-phone').addEventListener('input', (e) => {
    const raw = e.target.value;
    let digits = raw.replace(/\D/g, '');
    if (raw.trim().startsWith('+506') && digits.length === 11 && digits.startsWith('506')) {
      digits = digits.slice(3);
    }
    e.target.value = digits.slice(0, 8);
    $('cust-error').classList.add('hidden');
  });

  // Customer Login Submit (Permanent Account)
  $('customer-login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = $('cust-error');
    errEl.classList.add('hidden');
    try {
      const customer = await store.upsertCustomer({
        name: $('cust-name').value,
        phone: $('cust-phone').value
      });
      ui.session = { role: 'customer', customer };
      saveSession();
      enterApp();
      toast(`¡Bienvenida/o, ${customer.name}!`, 'success');
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    }
  });

  // Admin Login Submit (Nidia, Ismael, Nathalia)
  $('admin-login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = $('admin-error');
    errEl.classList.add('hidden');

    if (!store.ready && store.initPromise) {
      try {
        await store.initPromise;
      } catch {
        // fallback to cached/default password hashes
      }
    }

    const admin = APP_CONFIG.admins.find((a) => a.name === selectedAdminName);
    const expectedHash = store.getAdminPasswordHash(selectedAdminName);
    const password = $('admin-password').value;
    const hash = await sha256Hex(password);

    if (!admin || !expectedHash || hash !== expectedHash) {
      errEl.textContent = `Contraseña incorrecta para ${selectedAdminName}.`;
      errEl.classList.remove('hidden');
      return;
    }

    ui.session = { role: 'admin', adminName: admin.name, previewStore: false };
    saveSession();
    enterApp();
    toast(`Sesión de administrador iniciada: ${admin.name}`, 'success');
  });

  // Admin Profile: Change own password (no requirements, just new password)
  $('toggle-new-admin-pw').addEventListener('click', () => {
    const pw = $('admin-new-password');
    pw.type = pw.type === 'password' ? 'text' : 'password';
  });

  $('admin-new-password').addEventListener('input', () => {
    $('admin-pw-feedback').classList.add('hidden');
  });

  $('admin-change-pw-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const feedback = $('admin-pw-feedback');
    feedback.classList.add('hidden');
    feedback.classList.remove('success', 'error');

    if (ui.session?.role !== 'admin' || !ui.session.adminName) {
      feedback.textContent = 'Debés iniciar sesión como administrador.';
      feedback.classList.add('error');
      feedback.classList.remove('hidden');
      return;
    }

    const newPassword = $('admin-new-password').value;
    if (!newPassword) {
      feedback.textContent = 'Ingresá la nueva contraseña.';
      feedback.classList.add('error');
      feedback.classList.remove('hidden');
      return;
    }

    try {
      const newHash = await sha256Hex(newPassword);
      await store.updateAdminPassword(ui.session.adminName, newHash);
      $('admin-new-password').value = '';
      $('admin-new-password').type = 'password';
      feedback.textContent = `Contraseña actualizada correctamente para ${ui.session.adminName}.`;
      feedback.classList.add('success');
      feedback.classList.remove('hidden');
      toast(`Contraseña de ${ui.session.adminName} actualizada`, 'success');
    } catch (err) {
      feedback.textContent = err.message || 'No se pudo actualizar la contraseña.';
      feedback.classList.add('error');
      feedback.classList.remove('hidden');
    }
  });

  $('go-admin-profile-btn').addEventListener('click', () => {
    if (ui.session?.role !== 'admin') return;
    ui.session.previewStore = false;
    saveSession();
    enterApp();
    navigateTo('admin-cloud');
  });

  // Brand logo click -> Home
  $('brand-home-btn').addEventListener('click', () => {
    if (!ui.session) return;
    if (ui.session.role === 'admin' && !ui.session.previewStore) {
      navigateTo('admin-products');
    } else {
      navigateTo('store');
    }
  });

  // Notifications bell & permission triggers
  $('notif-bell-btn').addEventListener('click', () => {
    if (!ui.session) return;
    renderNotificationsModal();
    openModal('modal-notifications');
    // Mark as read after opening so unread badge clears cleanly
    const notifications = buildNotificationsForSession();
    const state = loadNotifState(notifications);
    if (state) {
      state.lastReadAt = Date.now();
      saveNotifState(state);
      renderNotificationIndicators(notifications, state);
    }
  });

  $('mark-notifs-read-btn').addEventListener('click', () => {
    markAllNotificationsRead();
    toast('Notificaciones marcadas como leídas.', 'success');
  });

  $('enable-notifs-bar-btn').addEventListener('click', () => {
    requestDeviceNotificationsPermission();
  });

  $('dismiss-notifs-bar-btn').addEventListener('click', () => {
    const notifications = buildNotificationsForSession();
    const state = loadNotifState(notifications);
    if (state) {
      state.dismissedPrompt = true;
      saveNotifState(state);
    }
    $('notif-permission-bar').classList.add('hidden');
  });

  // Sync pill click -> Cloud view for admins, info toast for customers
  $('sync-status-pill').addEventListener('click', () => {
    if (ui.session?.role === 'admin') {
      ui.session.previewStore = false;
      saveSession();
      enterApp();
      navigateTo('admin-cloud');
    } else if (ui.snapshot.mode === 'firebase') {
      toast('Catálogo conectado en tiempo real.', 'success');
    } else {
      toast('Modo local activo en este dispositivo.');
    }
  });

  // Admin preview store toggle
  $('admin-mode-toggle').addEventListener('click', () => {
    if (ui.session?.role !== 'admin') return;
    ui.session.previewStore = !ui.session.previewStore;
    saveSession();
    enterApp();
  });

  // Bottom navigation & data-nav buttons (delegated)
  document.addEventListener('click', (e) => {
    const navBtn = e.target.closest('[data-nav]');
    if (navBtn) {
      navigateTo(navBtn.dataset.nav);
      return;
    }

    const closeBtn = e.target.closest('[data-close-modal]');
    if (closeBtn) {
      closeModal(closeBtn.dataset.closeModal);
      return;
    }

    // Close modal when clicking backdrop
    if (e.target.classList.contains('modal-overlay')) {
      closeModal(e.target.id);
      return;
    }

    // Category filter click
    const catChip = e.target.closest('#category-chips [data-cat]');
    if (catChip) {
      ui.selectedCategory = catChip.dataset.cat;
      renderStoreView();
      return;
    }

    // Store product interactions
    const detailTrigger = e.target.closest('[data-open-detail]');
    if (detailTrigger) {
      openProductDetail(detailTrigger.dataset.openDetail);
      return;
    }

    const addCartBtn = e.target.closest('[data-add-cart]');
    if (addCartBtn) {
      addToCart(addCartBtn.dataset.addCart, 1);
      return;
    }

    const quickBuyBtn = e.target.closest('[data-quick-buy]');
    if (quickBuyBtn) {
      const prod = ui.snapshot.products.find((p) => p.id === quickBuyBtn.dataset.quickBuy);
      if (!prod || prod.available === false || prod.inCatalog === false) return;
      performPurchase(
        [{ productId: prod.id, name: prod.name, price: prod.price, qty: 1 }],
        '',
        false
      );
      return;
    }

    // Admin reincorporate product back into catalog from Pedidos
    const reincorporateBtn = e.target.closest('[data-reincorporate-prod]');
    if (reincorporateBtn && ui.session?.role === 'admin') {
      const saleId = reincorporateBtn.dataset.reincorporateSale;
      const prodId = reincorporateBtn.dataset.reincorporateProd;
      reincorporateBtn.disabled = true;
      store
        .reincorporateProductFromSale(saleId, prodId, ui.session.adminName)
        .then((restored) => {
          toast(`"${restored.name}" reincorporado al catálogo`, 'success');
        })
        .catch((err) => {
          reincorporateBtn.disabled = false;
          toast(err.message || 'No se pudo reincorporar el producto.', 'error');
        });
      return;
    }

    // Cart steppers
    const decBtn = e.target.closest('[data-cart-dec]');
    if (decBtn) {
      setCartQty(decBtn.dataset.cartDec, -1);
      return;
    }
    const incBtn = e.target.closest('[data-cart-inc]');
    if (incBtn) {
      setCartQty(incBtn.dataset.cartInc, 1);
      return;
    }

    // Re-open SINPE modal from customer orders
    const viewSinpeBtn = e.target.closest('[data-view-sinpe]');
    if (viewSinpeBtn) {
      const sale = ui.snapshot.sales.find((s) => s.id === viewSinpeBtn.dataset.viewSinpe);
      if (sale) showSinpeModal(sale);
      return;
    }

    // Admin edit product
    const editProdBtn = e.target.closest('[data-edit-prod]');
    if (editProdBtn) {
      const prod = ui.snapshot.products.find((p) => p.id === editProdBtn.dataset.editProd);
      if (prod) openProductFormModal(prod);
      return;
    }

    // Admin delete product prompt
    const delProdBtn = e.target.closest('[data-delete-prod]');
    if (delProdBtn) {
      const prod = ui.snapshot.products.find((p) => p.id === delProdBtn.dataset.deleteProd);
      if (!prod) return;
      ui.deletingProductId = prod.id;
      $('confirm-delete-text').textContent =
        `Vas a eliminar "${prod.name}" (${formatMoney(prod.price)}). Esta acción se actualizará a los clientes al instante y quedará registrada bajo el perfil de ${ui.session.adminName}.`;
      openModal('modal-confirm-delete');
      return;
    }

    // Sales status filter chips
    const saleChip = e.target.closest('[data-sale-filter]');
    if (saleChip) {
      ui.salesFilter = saleChip.dataset.saleFilter;
      document
        .querySelectorAll('[data-sale-filter]')
        .forEach((c) => c.classList.toggle('active', c === saleChip));
      renderAdminSalesView();
      return;
    }

    // Audit filters
    const auditAdminChip = e.target.closest('[data-audit-admin]');
    if (auditAdminChip) {
      ui.auditAdminFilter = auditAdminChip.dataset.auditAdmin;
      document
        .querySelectorAll('[data-audit-admin]')
        .forEach((c) => c.classList.toggle('active', c === auditAdminChip));
      renderAdminAuditView();
      return;
    }

    const auditActionChip = e.target.closest('[data-audit-action]');
    if (auditActionChip) {
      ui.auditActionFilter = auditActionChip.dataset.auditAction;
      document
        .querySelectorAll('[data-audit-action]')
        .forEach((c) => c.classList.toggle('active', c === auditActionChip));
      renderAdminAuditView();
      return;
    }

    if (e.target.closest('#modal-enable-notifs-btn')) {
      requestDeviceNotificationsPermission();
      return;
    }

    const notifCard = e.target.closest('[data-notif-idx]');
    if (notifCard) {
      const idx = Number(notifCard.dataset.notifIdx);
      const notifications = buildNotificationsForSession();
      const targetNotif = notifications[idx];
      closeModal('modal-notifications');
      if (targetNotif?.action) {
        handleNotificationAction(targetNotif.action);
      }
    }
  });

  // Search inputs
  $('store-search').addEventListener('input', (e) => {
    ui.storeSearch = e.target.value;
    renderStoreView();
  });
  $('admin-product-search').addEventListener('input', (e) => {
    ui.adminProductSearch = e.target.value;
    renderAdminProductsView();
  });
  $('sales-search').addEventListener('input', (e) => {
    ui.salesSearch = e.target.value;
    renderAdminSalesView();
  });
  $('customers-search').addEventListener('input', (e) => {
    ui.customersSearch = e.target.value;
    renderAdminCustomersView();
  });

  // Product detail modal actions
  $('detail-qty-minus').addEventListener('click', () => {
    if (ui.detailQty > 1) {
      ui.detailQty -= 1;
      $('detail-qty-val').textContent = String(ui.detailQty);
    }
  });
  $('detail-qty-plus').addEventListener('click', () => {
    ui.detailQty += 1;
    $('detail-qty-val').textContent = String(ui.detailQty);
  });
  $('detail-add-cart').addEventListener('click', async () => {
    const prodId = ui.detailProductId;
    const qty = ui.detailQty;
    closeModal('modal-product-detail');
    await addToCart(prodId, qty);
  });
  $('detail-buy-now').addEventListener('click', async () => {
    const prod = ui.snapshot.products.find((p) => p.id === ui.detailProductId);
    if (!prod || prod.inCatalog === false) return;
    const qty = ui.detailQty;
    closeModal('modal-product-detail');
    await performPurchase(
      [{ productId: prod.id, name: prod.name, price: prod.price, qty }],
      '',
      false
    );
  });

  // Cart checkout & clear
  $('clear-cart-btn').addEventListener('click', async () => {
    await discardCart();
    toast('Carrito vaciado.');
  });
  $('checkout-buy-btn').addEventListener('click', async () => {
    const items = getEnrichedCart();
    if (!items.length) return;
    const notes = $('order-notes').value;
    const sale = await performPurchase(items, notes, true);
    if (sale) {
      $('order-notes').value = '';
      clearLocalCart();
    }
  });

  // Copy SINPE buttons
  $('copy-sinpe-number-btn').addEventListener('click', () => {
    copyText(APP_CONFIG.sinpe.number, 'Número SINPE 61370422 copiado');
  });
  $('account-copy-sinpe').addEventListener('click', () => {
    copyText(APP_CONFIG.sinpe.number, 'Número SINPE 61370422 copiado');
  });

  // Update customer permanent name
  $('update-profile-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (ui.session?.role !== 'customer') return;
    try {
      const updated = await store.upsertCustomer({
        name: $('edit-cust-name').value,
        phone: ui.session.customer.phone
      });
      ui.session.customer = updated;
      saveSession();
      $('topbar-user-sub').textContent = `${updated.name} · ${updated.phoneFormatted}`;
      renderAccountView();
      toast('Nombre actualizado en tu cuenta permanente.', 'success');
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  // Logout buttons
  $('logout-btn').addEventListener('click', logout);
  $('admin-logout-btn').addEventListener('click', logout);

  // Admin: Add Product
  $('open-add-product-btn').addEventListener('click', () => openProductFormModal(null));

  // Admin: Image File Upload with auto-compression
  $('prod-img-file').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageFile(file);
      ui.uploadedImageDataUrl = compressed;
      $('prod-img-url').value = '';
      showImagePreview(compressed);
      toast('Imagen optimizada y lista.', 'success');
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  $('prod-img-url').addEventListener('input', (e) => {
    const url = e.target.value.trim();
    if (url) {
      ui.uploadedImageDataUrl = url;
      showImagePreview(url);
    }
  });

  // Admin: Offer toggle & live discount preview in Edit Product
  $('prod-on-sale').addEventListener('change', () => {
    updateOfferFormUi();
    if ($('prod-on-sale').checked) {
      $('prod-sale-price').focus();
    }
  });
  $('prod-price').addEventListener('input', updateOfferFormUi);
  $('prod-sale-price').addEventListener('input', updateOfferFormUi);

  // Admin: Save Product Form
  $('product-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = $('prod-form-error');
    errEl.classList.add('hidden');
    const submitBtn = $('prod-submit-btn');
    submitBtn.disabled = true;

    try {
      const id = $('prod-id').value;
      const regularPrice = Number($('prod-price').value);
      const onSale = Boolean(id && $('prod-on-sale').checked);
      const salePrice = onSale ? Number($('prod-sale-price').value) : 0;

      if (! $('prod-name').value.trim() || !regularPrice || regularPrice <= 0) {
        throw new Error('Completá el nombre y un precio válido.');
      }
      if (onSale && (!salePrice || salePrice <= 0 || salePrice >= regularPrice)) {
        throw new Error('El precio en oferta debe ser mayor a 0 y menor al precio regular.');
      }

      const payload = {
        name: $('prod-name').value,
        regularPrice,
        price: onSale ? salePrice : regularPrice,
        onSale,
        salePrice: onSale ? salePrice : null,
        category: $('prod-category').value,
        description: $('prod-desc').value,
        available: $('prod-available').checked,
        image: ui.uploadedImageDataUrl || $('prod-img-url').value.trim()
      };

      if (id) {
        await store.updateProduct(id, payload, ui.session.adminName);
        toast(
          onSale
            ? '🔥 Producto puesto en oferta y clientes notificados.'
            : 'Producto actualizado y sincronizado.',
          'success'
        );
      } else {
        await store.addProduct(payload, ui.session.adminName);
        toast('Producto publicado y notificado en tiempo real.', 'success');
      }

      closeModal('modal-product-form');
    } catch (err) {
      errEl.textContent = err.message || 'No se pudo guardar el producto.';
      errEl.classList.remove('hidden');
    } finally {
      submitBtn.disabled = false;
    }
  });

  // Admin: Confirm Delete Product
  $('confirm-delete-btn').addEventListener('click', async () => {
    const prod = ui.snapshot.products.find((p) => p.id === ui.deletingProductId);
    if (!prod) return;
    try {
      await store.deleteProduct(prod, ui.session.adminName);
      closeModal('modal-confirm-delete');
      toast(`Producto "${prod.name}" eliminado.`, 'success');
    } catch {
      toast('Error al eliminar producto.', 'error');
    }
  });

  // Admin: Change Sale Status
  document.addEventListener('change', async (e) => {
    const sel = e.target.closest('[data-sale-status]');
    if (!sel || ui.session?.role !== 'admin') return;
    await store.updateSaleStatus(sel.dataset.saleStatus, sel.value, ui.session.adminName);
    toast(`Estado de venta actualizado a ${sel.value}`, 'success');
  });

  // Admin: Export CSVs
  $('export-sales-csv-btn').addEventListener('click', () => {
    const rows = [
      ['Pedido', 'Fecha', 'Cliente', 'Teléfono', 'Productos', 'Total (CRC)', 'Estado', 'Nota']
    ];
    ui.snapshot.sales.forEach((s) => {
      rows.push([
        s.orderCode,
        formatDateTime(s.createdAt),
        s.customerName,
        s.customerPhoneFormatted || s.customerPhone,
        s.items.map((i) => `${i.qty}x ${i.name}`).join(' | '),
        s.total,
        s.status,
        s.notes || ''
      ]);
    });
    downloadCsv('ventas_outleteando.csv', rows);
    toast('Archivo CSV de ventas descargado.', 'success');
  });

  $('export-audit-csv-btn').addEventListener('click', () => {
    const rows = [['Fecha', 'Administrador', 'Acción', 'Producto', 'Precio (CRC)', 'Detalle']];
    ui.snapshot.auditLogs.forEach((l) => {
      rows.push([
        formatDateTime(l.timestamp),
        l.adminName,
        l.action,
        l.productName,
        l.productPrice,
        l.details || ''
      ]);
    });
    downloadCsv('auditoria_admins_outleteando.csv', rows);
    toast('Archivo CSV de auditoría descargado.', 'success');
  });

  // Admin: Cloud Firebase Config Save
  $('save-firebase-btn').addEventListener('click', () => {
    try {
      const parsed = parseFirebaseInput($('firebase-config-input').value);
      if (!parsed.apiKey || !parsed.projectId) {
        throw new Error('Faltan los campos apiKey o projectId.');
      }
      saveFirebaseOverride(parsed);
      toast('Configuración guardada. Reiniciando en modo Nube...', 'success');
      setTimeout(() => window.location.reload(), 900);
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  $('disconnect-firebase-btn').addEventListener('click', () => {
    saveFirebaseOverride(null);
    toast('Volviendo a Modo Local...', 'default');
    setTimeout(() => window.location.reload(), 700);
  });
}

/* ==================== Bootstrap ==================== */
async function bootstrap() {
  setupPwaInstall();
  wireEvents();

  ui.cart = loadCart();
  ui.session = loadSession();

  store.subscribe((snapshot, changeType) => {
    ui.snapshot = snapshot;

    // Refresh permanent customer object if updated remotely
    if (ui.session?.role === 'customer') {
      const freshCust = snapshot.customers.find((c) => c.id === ui.session.customer.id);
      if (freshCust) {
        ui.session.customer = freshCust;
        saveSession();
      }
    }

    syncCartWithStore();
    renderAllCurrent();
    const deliveredNotifs = processRealtimeNotifications();

    if (changeType === 'products-live' && ui.session?.role === 'customer' && deliveredNotifs === 0) {
      toast('Catálogo actualizado automáticamente', 'success');
    }
  });

  await store.init();

  if (ui.session) {
    // Re-sync customer record on startup if customer session exists
    if (ui.session.role === 'customer' && ui.session.customer?.phone) {
      store.upsertCustomer({
        name: ui.session.customer.name,
        phone: ui.session.customer.phone
      }).catch(() => {});
    }
    enterApp();
  }
}

bootstrap();
