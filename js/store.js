import { APP_CONFIG, getActiveFirebaseConfig } from './config.js?v=20261224c';

const DB_NAME = 'OutleteandoConNosotrosDB';
const DB_VERSION = 2;
const STORES = ['products', 'sales', 'auditLogs', 'customers'];
const IDB_STORES = [...STORES, 'adminProfiles'];
const ADMIN_PW_STORAGE_KEY = 'ocn_admin_passwords_v1';

function readCachedAdminPasswords() {
  try {
    const raw = localStorage.getItem(ADMIN_PW_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function writeCachedAdminPassword(adminId, passwordHash, updatedAt = Date.now()) {
  try {
    const current = readCachedAdminPasswords();
    const prevTs = current[adminId]?.updatedAt || 0;
    if (updatedAt >= prevTs) {
      current[adminId] = { passwordHash, updatedAt };
      localStorage.setItem(ADMIN_PW_STORAGE_KEY, JSON.stringify(current));
    }
  } catch {
    // ignore storage errors
  }
}

function uid(prefix = 'id') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function normalizePhone(phone) {
  return String(phone || '').replace(/\D/g, '');
}

export function formatPhoneDisplay(phone) {
  const digits = normalizePhone(phone);
  if (digits.length === 8) {
    return `${digits.slice(0, 4)}-${digits.slice(4)}`;
  }
  return phone;
}

function generateOrderCode() {
  const d = new Date();
  const yy = String(d.getFullYear()).slice(-2);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const rand = String(Math.floor(1000 + Math.random() * 9000));
  return `OCN-${yy}${mm}${dd}-${rand}`;
}

function makeSampleSvg(bg1, bg2, emoji, label) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600" viewBox="0 0 600 600">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${bg1}"/>
        <stop offset="100%" stop-color="${bg2}"/>
      </linearGradient>
    </defs>
    <rect width="600" height="600" fill="url(#g)"/>
    <circle cx="300" cy="255" r="120" fill="rgba(255,255,255,0.45)"/>
    <text x="300" y="295" font-size="115" text-anchor="middle">${emoji}</text>
    <text x="300" y="455" font-family="sans-serif" font-weight="700" font-size="28" fill="#3B2B33" text-anchor="middle">${label}</text>
  </svg>`;
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}

const SAMPLE_PRODUCTS = [
  {
    id: 'demo_prod_1',
    name: 'Bolso Crossbody Rosa Boutique',
    price: 18500,
    description: 'Bolso liviano con correa ajustable, cierre dorado y compartimentos internos. Nuevo con etiqueta.',
    category: 'Bolsos y Accesorios',
    image: makeSampleSvg('#FDE8EF', '#F8D4C5', '👜', 'Bolso Crossbody'),
    available: true,
    createdBy: 'Nidia',
    createdAt: Date.now() - 86400000 * 2,
    updatedAt: Date.now() - 86400000 * 2
  },
  {
    id: 'demo_prod_2',
    name: 'Tenis Urbanas Blancas Premium',
    price: 29900,
    description: 'Suela acolchada ultra cómoda, estilo minimalista ideal para uso diario. Varias tallas.',
    category: 'Calzado',
    image: makeSampleSvg('#F4EFEF', '#E6ECE7', '👟', 'Tenis Urbanas'),
    available: true,
    createdBy: 'Nathalia',
    createdAt: Date.now() - 86400000,
    updatedAt: Date.now() - 86400000
  },
  {
    id: 'demo_prod_3',
    name: 'Set de Fragancia & Crema Floral',
    price: 14500,
    description: 'Dúo aroma floral suave con notas de vainilla y frutos rojos. Perfecto para regalo.',
    category: 'Belleza',
    image: makeSampleSvg('#FDF0EC', '#F9DCE6', '🌸', 'Set Floral'),
    available: true,
    createdBy: 'Ismael',
    createdAt: Date.now() - 43200000,
    updatedAt: Date.now() - 43200000
  },
  {
    id: 'demo_prod_4',
    name: 'Blusa Casual Lino Suave',
    price: 12000,
    description: 'Tela fresca y ligera, corte elegante y favorecedor. Disponible para entrega inmediata.',
    category: 'Ropa',
    image: makeSampleSvg('#FBF4E8', '#F2E5EC', '👚', 'Blusa Lino'),
    available: true,
    createdBy: 'Nidia',
    createdAt: Date.now() - 21600000,
    updatedAt: Date.now() - 21600000
  }
];

/* ==================== IndexedDB Helper (Local Engine) ==================== */
function openLocalDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      IDB_STORES.forEach((storeName) => {
        if (!db.objectStoreNames.contains(storeName)) {
          db.createObjectStore(storeName, { keyPath: 'id' });
        }
      });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGetAll(db, storeName) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

async function idbPut(db, storeName, item) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).put(item);
    tx.oncomplete = () => resolve(item);
    tx.onerror = () => reject(tx.error);
  });
}

async function idbDelete(db, storeName, id) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/* ==================== Unified Real-Time Store ==================== */
class DataStore {
  constructor() {
    this.mode = 'local'; // 'firebase' | 'local'
    this.state = {
      products: [],
      sales: [],
      auditLogs: [],
      customers: [],
      adminProfiles: []
    };
    this.listeners = new Set();
    this.idb = null;
    this.channel = null;
    this.firestore = null;
    this.fsApi = null;
    this.unsubscribes = [];
    this.ready = false;
    this.initPromise = null;
    this.lastWriteAt = 0;
  }

  subscribe(callback) {
    this.listeners.add(callback);
    if (this.ready) callback(this.getSnapshot());
    return () => this.listeners.delete(callback);
  }

  getSnapshot() {
    return {
      mode: this.mode,
      products: [...this.state.products].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)),
      sales: [...this.state.sales].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)),
      auditLogs: [...this.state.auditLogs].sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0)),
      customers: this.state.customers
        .filter((c) => !c.isAdminProfile && !String(c.id || '').startsWith('__admin_profile_'))
        .sort((a, b) => (b.lastLoginAt || b.createdAt || 0) - (a.lastLoginAt || a.createdAt || 0))
    };
  }

  emit(changeType = 'update') {
    const snap = this.getSnapshot();
    this.listeners.forEach((cb) => cb(snap, changeType));
  }

  async init() {
    if (this.initPromise) return this.initPromise;
    this.initPromise = this._doInit();
    return this.initPromise;
  }

  async _doInit() {
    const fbConfig = getActiveFirebaseConfig();
    if (fbConfig) {
      try {
        await this.initFirebase(fbConfig);
        this.mode = 'firebase';
        this.ready = true;
        this.emit('init');
        return;
      } catch (err) {
        console.warn('No se pudo conectar a Firebase, usando modo local:', err);
      }
    }

    await this.initLocal();
    this.mode = 'local';
    this.ready = true;
    this.emit('init');
  }

  async initFirebase(fbConfig) {
    const [{ initializeApp, getApps }, fsModule] = await Promise.all([
      import('https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js'),
      import('https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js')
    ]);

    const app = getApps().length ? getApps()[0] : initializeApp(fbConfig);
    const db = fsModule.getFirestore(app);
    this.firestore = db;
    this.fsApi = fsModule;

    // Real-time listeners for every collection so clients and admins stay automatically updated
    let initialLoaded = 0;
    const totalCollections = STORES.length;

    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => resolve(), 5000);

      STORES.forEach((colName) => {
        const colRef = fsModule.collection(db, colName);
        const unsub = fsModule.onSnapshot(
          colRef,
          (snapshot) => {
            const items = [];
            snapshot.forEach((docSnap) => {
              const docData = { id: docSnap.id, ...docSnap.data() };
              items.push(docData);
              if (colName === 'customers' && docData.isAdminProfile && docData.adminId && docData.passwordHash) {
                writeCachedAdminPassword(docData.adminId, docData.passwordHash, docData.updatedAt || 0);
              }
            });
            const hadProducts = this.state.products.length > 0;
            this.state[colName] = items;

            if (initialLoaded < totalCollections) {
              initialLoaded += 1;
              if (initialLoaded >= totalCollections) {
                clearTimeout(timeout);
                resolve();
              }
            } else {
              const isRemoteLive =
                colName === 'products' && hadProducts && Date.now() - this.lastWriteAt > 1800;
              this.emit(isRemoteLive ? 'products-live' : 'update');
            }
          },
          (error) => {
            clearTimeout(timeout);
            reject(error);
          }
        );
        this.unsubscribes.push(unsub);
      });
    });

    // Optional real-time listener for adminProfiles (graceful fallback if old Firestore rules are active)
    try {
      const adminColRef = fsModule.collection(db, 'adminProfiles');
      const unsubAdmins = fsModule.onSnapshot(
        adminColRef,
        (snapshot) => {
          const items = [];
          snapshot.forEach((docSnap) => {
            const data = { id: docSnap.id, ...docSnap.data() };
            items.push(data);
            if (data.adminId && data.passwordHash) {
              writeCachedAdminPassword(data.adminId, data.passwordHash, data.updatedAt || 0);
            }
          });
          this.state.adminProfiles = items;
          if (this.ready) this.emit('update');
        },
        (err) => {
          console.warn('Colección adminProfiles sin permisos directos, usando respaldo compatible:', err);
        }
      );
      this.unsubscribes.push(unsubAdmins);
    } catch {
      // ignore optional listener error
    }
  }

  async initLocal() {
    this.idb = await openLocalDb();
    await this.refreshLocalState();

    // Seed sample products once in Local Demo mode so the user can test immediately
    if (this.state.products.length === 0 && !localStorage.getItem('ocn_local_seeded')) {
      for (const prod of SAMPLE_PRODUCTS) {
        await idbPut(this.idb, 'products', prod);
        await idbPut(this.idb, 'auditLogs', {
          id: uid('log'),
          action: 'AGREGADO',
          adminName: prod.createdBy,
          productId: prod.id,
          productName: prod.name,
          productPrice: prod.price,
          details: 'Producto de ejemplo inicial',
          timestamp: prod.createdAt
        });
      }
      localStorage.setItem('ocn_local_seeded', '1');
      await this.refreshLocalState();
    }

    // Real-time cross-tab sync in Local mode
    if (typeof BroadcastChannel !== 'undefined') {
      this.channel = new BroadcastChannel('outleteando-live-sync');
      this.channel.onmessage = async (event) => {
        await this.refreshLocalState();
        this.emit(event.data?.type || 'products-live');
      };
    }

    window.addEventListener('storage', async (e) => {
      if (e.key === 'ocn_local_ping') {
        await this.refreshLocalState();
        this.emit('products-live');
      }
    });
  }

  async refreshLocalState() {
    if (!this.idb) return;
    const [products, sales, auditLogs, customers, adminProfiles] = await Promise.all([
      idbGetAll(this.idb, 'products'),
      idbGetAll(this.idb, 'sales'),
      idbGetAll(this.idb, 'auditLogs'),
      idbGetAll(this.idb, 'customers'),
      this.idb.objectStoreNames.contains('adminProfiles')
        ? idbGetAll(this.idb, 'adminProfiles')
        : Promise.resolve([])
    ]);
    this.state = { products, sales, auditLogs, customers, adminProfiles };
  }

  notifyLocalPeers(type = 'update') {
    if (this.channel) {
      this.channel.postMessage({ type, ts: Date.now() });
    }
    try {
      localStorage.setItem('ocn_local_ping', String(Date.now()));
    } catch {
      // ignore storage quota errors
    }
  }

  async saveDoc(colName, item) {
    this.lastWriteAt = Date.now();
    if (this.mode === 'firebase') {
      const ref = this.fsApi.doc(this.firestore, colName, item.id);
      await this.fsApi.setDoc(ref, item, { merge: true });
      return item;
    }
    await idbPut(this.idb, colName, item);
    await this.refreshLocalState();
    this.notifyLocalPeers(colName === 'products' ? 'products-live' : 'update');
    this.emit('update');
    return item;
  }

  async removeDoc(colName, id) {
    if (this.mode === 'firebase') {
      const ref = this.fsApi.doc(this.firestore, colName, id);
      await this.fsApi.deleteDoc(ref);
      return;
    }
    await idbDelete(this.idb, colName, id);
    await this.refreshLocalState();
    this.notifyLocalPeers(colName === 'products' ? 'products-live' : 'update');
    this.emit('update');
  }

  /* ==================== Domain Operations ==================== */

  async upsertCustomer({ name, phone }) {
    const cleanPhone = normalizePhone(phone);
    if (!/^\d{8}$/.test(cleanPhone)) {
      throw new Error('El número de teléfono debe tener exactamente 8 dígitos.');
    }
    const cleanName = String(name || '').trim();
    if (cleanName.length < 2) {
      throw new Error('Ingresá tu nombre completo.');
    }

    const existing = this.state.customers.find((c) => c.id === cleanPhone);
    const now = Date.now();
    const customer = existing
      ? {
          ...existing,
          name: cleanName,
          phoneFormatted: formatPhoneDisplay(cleanPhone),
          lastLoginAt: now
        }
      : {
          id: cleanPhone,
          name: cleanName,
          phone: cleanPhone,
          phoneFormatted: formatPhoneDisplay(cleanPhone),
          createdAt: now,
          lastLoginAt: now
        };

    await this.saveDoc('customers', customer);
    return customer;
  }

  async addProduct(data, adminName) {
    const now = Date.now();
    const regularPrice = Number(data.regularPrice || data.price);
    const rawSalePrice = Number(data.salePrice || 0);
    const isOnSale = Boolean(data.onSale && rawSalePrice > 0 && rawSalePrice < regularPrice);
    const effectivePrice = isOnSale ? rawSalePrice : regularPrice;

    const product = {
      id: uid('prod'),
      name: data.name.trim(),
      price: effectivePrice,
      originalPrice: isOnSale ? regularPrice : null,
      salePrice: isOnSale ? rawSalePrice : null,
      onSale: isOnSale,
      saleActivatedAt: isOnSale ? now : null,
      description: data.description.trim(),
      category: data.category || 'Otros',
      image: data.image || makeSampleSvg('#FBEBF0', '#F4DDD4', '🛍️', data.name.slice(0, 16)),
      available: data.available !== false,
      inCatalog: true,
      createdBy: adminName,
      createdAt: now,
      updatedBy: adminName,
      updatedAt: now
    };

    await this.saveDoc('products', product);
    await this.saveDoc('auditLogs', {
      id: uid('log'),
      action: 'AGREGADO',
      adminName,
      productId: product.id,
      productName: product.name,
      productPrice: product.price,
      details: `Categoría: ${product.category}${isOnSale ? ` · En oferta (antes ₡${regularPrice.toLocaleString('es-CR')})` : ''} · ${product.available ? 'Disponible' : 'Agotado'}`,
      timestamp: now
    });
    return product;
  }

  async updateProduct(id, data, adminName) {
    const existing = this.state.products.find((p) => p.id === id);
    if (!existing) throw new Error('Producto no encontrado.');

    const now = Date.now();
    const regularPrice = Number(data.regularPrice || data.price);
    const rawSalePrice = Number(data.salePrice || 0);
    const isOnSale = Boolean(data.onSale && rawSalePrice > 0 && rawSalePrice < regularPrice);
    const effectivePrice = isOnSale ? rawSalePrice : regularPrice;

    const becameOffer =
      isOnSale && (!existing.onSale || Number(existing.price) !== effectivePrice);
    const saleActivatedAt = becameOffer
      ? now
      : isOnSale
        ? existing.saleActivatedAt || now
        : null;

    const updated = {
      ...existing,
      name: data.name.trim(),
      price: effectivePrice,
      originalPrice: isOnSale ? regularPrice : null,
      salePrice: isOnSale ? rawSalePrice : null,
      onSale: isOnSale,
      saleActivatedAt,
      description: data.description.trim(),
      category: data.category || existing.category || 'Otros',
      image: data.image || existing.image,
      available: data.available !== false,
      updatedBy: adminName,
      updatedAt: now
    };

    const changes = [];
    if (becameOffer) {
      const pct = Math.round(((regularPrice - effectivePrice) / regularPrice) * 100);
      changes.push(
        `En oferta (-${pct}%): ₡${regularPrice.toLocaleString('es-CR')} → ₡${effectivePrice.toLocaleString('es-CR')}`
      );
    } else if (existing.onSale && !isOnSale) {
      changes.push(`Oferta desactivada · Precio regular: ₡${effectivePrice.toLocaleString('es-CR')}`);
    } else if (existing.price !== updated.price) {
      changes.push(`Precio: ₡${existing.price.toLocaleString('es-CR')} → ₡${updated.price.toLocaleString('es-CR')}`);
    }
    if (existing.available !== updated.available) {
      changes.push(updated.available ? 'Marcado Disponible' : 'Marcado Agotado');
    }
    if (existing.name !== updated.name) {
      changes.push(`Nombre anterior: ${existing.name}`);
    }

    await this.saveDoc('products', updated);
    await this.saveDoc('auditLogs', {
      id: uid('log'),
      action: becameOffer ? 'OFERTA' : 'EDITADO',
      adminName,
      productId: updated.id,
      productName: updated.name,
      productPrice: updated.price,
      details: changes.length ? changes.join(' · ') : 'Información actualizada',
      timestamp: now
    });
    return updated;
  }

  async deleteProduct(product, adminName) {
    const now = Date.now();
    await this.removeDoc('products', product.id);
    await this.saveDoc('auditLogs', {
      id: uid('log'),
      action: 'ELIMINADO',
      adminName,
      productId: product.id,
      productName: product.name,
      productPrice: product.price,
      details: `Producto eliminado del catálogo (creado por ${product.createdBy || 'Admin'})`,
      timestamp: now
    });
  }

  buildProductSnapshot(prod) {
    return {
      id: prod.id,
      name: prod.name,
      price: Number(prod.price),
      originalPrice: prod.originalPrice ? Number(prod.originalPrice) : null,
      salePrice: prod.salePrice ? Number(prod.salePrice) : null,
      onSale: Boolean(prod.onSale),
      saleActivatedAt: prod.saleActivatedAt || null,
      description: prod.description || '',
      category: prod.category || 'Otros',
      image: prod.image || '',
      createdBy: prod.createdBy || 'Admin',
      createdAt: prod.createdAt || Date.now()
    };
  }

  async reserveProductForCart({ customer, productId, qty = 1 }) {
    const prod = this.state.products.find((p) => p.id === productId);
    if (!prod || prod.available === false) {
      throw new Error('Este producto no está disponible.');
    }
    if (prod.inCatalog === false && prod.reservedByCustomerId !== customer.id) {
      throw new Error('Este producto ya fue apartado del catálogo.');
    }

    const now = Date.now();
    let cartSale = this.state.sales.find(
      (s) => s.customerId === customer.id && s.status === 'En carrito'
    );

    const snapshot = this.buildProductSnapshot(prod);

    if (cartSale) {
      const items = cartSale.items.map((it) => ({ ...it }));
      const existingItem = items.find((it) => it.productId === prod.id && !it.reincorporated);
      if (existingItem) {
        existingItem.qty = Number(existingItem.qty) + Number(qty);
        existingItem.subtotal = Number(existingItem.price) * existingItem.qty;
        existingItem.productSnapshot = existingItem.productSnapshot || snapshot;
      } else {
        items.push({
          productId: prod.id,
          name: prod.name,
          price: Number(prod.price),
          qty: Number(qty),
          subtotal: Number(prod.price) * Number(qty),
          image: prod.image || '',
          reincorporated: false,
          productSnapshot: snapshot
        });
      }
      const activeItems = items.filter((it) => !it.reincorporated);
      cartSale = {
        ...cartSale,
        customerName: customer.name,
        customerPhone: customer.phone,
        customerPhoneFormatted: customer.phoneFormatted || formatPhoneDisplay(customer.phone),
        items,
        total: activeItems.reduce((sum, it) => sum + Number(it.subtotal || 0), 0),
        lastCartEventAt: now,
        lastCartProductName: prod.name,
        updatedAt: now
      };
    } else {
      const item = {
        productId: prod.id,
        name: prod.name,
        price: Number(prod.price),
        qty: Number(qty),
        subtotal: Number(prod.price) * Number(qty),
        image: prod.image || '',
        reincorporated: false,
        productSnapshot: snapshot
      };
      cartSale = {
        id: uid('sale'),
        orderCode: generateOrderCode(),
        customerId: customer.id,
        customerName: customer.name,
        customerPhone: customer.phone,
        customerPhoneFormatted: customer.phoneFormatted || formatPhoneDisplay(customer.phone),
        items: [item],
        total: item.subtotal,
        notes: '',
        paymentMethod: 'SINPE Móvil',
        sinpeNumber: '61370422',
        sinpeHolder: 'Nidia Guerrero Jiménez',
        status: 'En carrito',
        isCartOnly: true,
        lastCartEventAt: now,
        lastCartProductName: prod.name,
        createdAt: now,
        updatedAt: now
      };
    }

    const updatedProd = {
      ...prod,
      inCatalog: false,
      reservedByCustomerId: customer.id,
      reservedByCustomerName: customer.name,
      reservedByCustomerPhone: customer.phoneFormatted || formatPhoneDisplay(customer.phone),
      reservedSaleId: cartSale.id,
      reservedAt: now,
      updatedAt: now
    };

    // Optimistic in-memory update so UI removes from catalog and keeps in cart immediately
    this.state.products = this.state.products.map((p) => (p.id === prod.id ? updatedProd : p));
    const saleIdx = this.state.sales.findIndex((s) => s.id === cartSale.id);
    if (saleIdx >= 0) {
      this.state.sales[saleIdx] = cartSale;
    } else {
      this.state.sales.push(cartSale);
    }
    this.emit('update');

    await Promise.all([
      this.saveDoc('products', updatedProd),
      this.saveDoc('sales', cartSale)
    ]);

    return { product: updatedProd, sale: cartSale };
  }

  async updateCartReservationQty({ customer, productId, newQty }) {
    const cartSale = this.state.sales.find(
      (s) => s.customerId === customer.id && s.status === 'En carrito'
    );
    if (!cartSale) return;

    if (newQty <= 0) {
      await this.removeCartReservationItem({ customer, productId });
      return;
    }

    const now = Date.now();
    const items = cartSale.items.map((it) => {
      if (it.productId === productId && !it.reincorporated) {
        return {
          ...it,
          qty: Number(newQty),
          subtotal: Number(it.price) * Number(newQty)
        };
      }
      return it;
    });
    const total = items
      .filter((it) => !it.reincorporated)
      .reduce((sum, it) => sum + Number(it.subtotal || 0), 0);

    const updatedSale = {
      ...cartSale,
      items,
      total,
      updatedAt: now
    };
    this.state.sales = this.state.sales.map((s) => (s.id === updatedSale.id ? updatedSale : s));
    this.emit('update');
    await this.saveDoc('sales', updatedSale);
  }

  async removeCartReservationItem({ customer, productId }) {
    const cartSale = this.state.sales.find(
      (s) => s.customerId === customer.id && s.status === 'En carrito'
    );
    const prod = this.state.products.find((p) => p.id === productId);
    const now = Date.now();

    if (!cartSale) {
      if (prod && prod.reservedByCustomerId === customer.id) {
        const updatedProd = { ...prod, reservedByCustomerId: null, updatedAt: now };
        this.state.products = this.state.products.map((p) => (p.id === prod.id ? updatedProd : p));
        await this.saveDoc('products', updatedProd);
      }
      return;
    }

    const activeItems = cartSale.items.filter((it) => !it.reincorporated);
    const removedItem = activeItems.find((it) => it.productId === productId);
    const remainingItems = cartSale.items.filter((it) => it.productId !== productId);

    if (remainingItems.filter((it) => !it.reincorporated).length === 0) {
      // Only item in cart -> turn this cart reservation into a Cancelado pedido so Admin can reincorporate it
      const cancelledSale = {
        ...cartSale,
        status: 'Cancelado',
        isCartOnly: true,
        notes: cartSale.notes || 'Cliente quitó el producto del carrito',
        updatedAt: now
      };
      this.state.sales = this.state.sales.map((s) => (s.id === cancelledSale.id ? cancelledSale : s));

      const saves = [this.saveDoc('sales', cancelledSale)];
      if (prod) {
        const updatedProd = {
          ...prod,
          inCatalog: false,
          reservedByCustomerId: null,
          reservedSaleId: cancelledSale.id,
          updatedAt: now
        };
        this.state.products = this.state.products.map((p) => (p.id === prod.id ? updatedProd : p));
        saves.push(this.saveDoc('products', updatedProd));
      }
      this.emit('update');
      await Promise.all(saves);
      return;
    }

    // Multiple items in cart -> keep remaining items in active cartSale and split removed item into Cancelado pedido
    const updatedCartSale = {
      ...cartSale,
      items: remainingItems,
      total: remainingItems
        .filter((it) => !it.reincorporated)
        .reduce((sum, it) => sum + Number(it.subtotal || 0), 0),
      updatedAt: now
    };

    const discardedSale = {
      id: uid('sale'),
      orderCode: generateOrderCode(),
      customerId: customer.id,
      customerName: customer.name,
      customerPhone: customer.phone,
      customerPhoneFormatted: customer.phoneFormatted || formatPhoneDisplay(customer.phone),
      items: removedItem ? [removedItem] : [],
      total: removedItem ? Number(removedItem.subtotal || 0) : 0,
      notes: 'Cliente quitó el producto del carrito',
      paymentMethod: 'SINPE Móvil',
      sinpeNumber: '61370422',
      sinpeHolder: 'Nidia Guerrero Jiménez',
      status: 'Cancelado',
      isCartOnly: true,
      createdAt: now,
      updatedAt: now
    };

    this.state.sales = this.state.sales
      .map((s) => (s.id === updatedCartSale.id ? updatedCartSale : s))
      .concat(discardedSale);

    const saves = [
      this.saveDoc('sales', updatedCartSale),
      this.saveDoc('sales', discardedSale)
    ];

    if (prod) {
      const updatedProd = {
        ...prod,
        inCatalog: false,
        reservedByCustomerId: null,
        reservedSaleId: discardedSale.id,
        updatedAt: now
      };
      this.state.products = this.state.products.map((p) => (p.id === prod.id ? updatedProd : p));
      saves.push(this.saveDoc('products', updatedProd));
    }

    this.emit('update');
    await Promise.all(saves);
  }

  async discardCustomerCart(customer) {
    if (!customer) return;
    const cartSale = this.state.sales.find(
      (s) => s.customerId === customer.id && s.status === 'En carrito'
    );
    const now = Date.now();
    const saves = [];

    if (cartSale) {
      const cancelledSale = {
        ...cartSale,
        status: 'Cancelado',
        isCartOnly: true,
        notes: cartSale.notes || 'Cliente vació el carrito',
        updatedAt: now
      };
      this.state.sales = this.state.sales.map((s) => (s.id === cancelledSale.id ? cancelledSale : s));
      saves.push(this.saveDoc('sales', cancelledSale));

      for (const it of cartSale.items) {
        const prod = this.state.products.find((p) => p.id === it.productId);
        if (prod && prod.reservedByCustomerId === customer.id) {
          const updatedProd = {
            ...prod,
            inCatalog: false,
            reservedByCustomerId: null,
            reservedSaleId: cancelledSale.id,
            updatedAt: now
          };
          this.state.products = this.state.products.map((p) => (p.id === prod.id ? updatedProd : p));
          saves.push(this.saveDoc('products', updatedProd));
        }
      }
    } else {
      // Clear any lingering reservation flags for this customer
      for (const prod of this.state.products) {
        if (prod.reservedByCustomerId === customer.id) {
          const updatedProd = { ...prod, reservedByCustomerId: null, updatedAt: now };
          this.state.products = this.state.products.map((p) => (p.id === prod.id ? updatedProd : p));
          saves.push(this.saveDoc('products', updatedProd));
        }
      }
    }

    if (saves.length) {
      this.emit('update');
      await Promise.all(saves);
    }
  }

  async createSale({ customer, items, notes, fromCart = false }) {
    const now = Date.now();
    const total = items.reduce((sum, it) => sum + Number(it.price) * Number(it.qty), 0);

    const existingCartSale = fromCart
      ? this.state.sales.find((s) => s.customerId === customer.id && s.status === 'En carrito')
      : null;

    const saleId = existingCartSale ? existingCartSale.id : uid('sale');
    const orderCode = existingCartSale ? existingCartSale.orderCode : generateOrderCode();

    const enrichedItems = items.map((it) => {
      const prod = this.state.products.find((p) => p.id === it.productId);
      const prevCartItem = existingCartSale?.items?.find((ci) => ci.productId === it.productId);
      return {
        productId: it.productId,
        name: it.name,
        price: Number(it.price),
        qty: Number(it.qty),
        subtotal: Number(it.price) * Number(it.qty),
        image: prod?.image || prevCartItem?.image || it.image || '',
        reincorporated: false,
        productSnapshot:
          (prod ? this.buildProductSnapshot(prod) : null) ||
          prevCartItem?.productSnapshot ||
          {
            id: it.productId,
            name: it.name,
            price: Number(it.price),
            description: '',
            category: 'Otros',
            image: it.image || '',
            createdBy: 'Admin',
            createdAt: now
          }
      };
    });

    const sale = {
      id: saleId,
      orderCode,
      customerId: customer.id,
      customerName: customer.name,
      customerPhone: customer.phone,
      customerPhoneFormatted: customer.phoneFormatted || formatPhoneDisplay(customer.phone),
      items: enrichedItems,
      total,
      notes: (notes || '').trim(),
      paymentMethod: 'SINPE Móvil',
      sinpeNumber: '61370422',
      sinpeHolder: 'Nidia Guerrero Jiménez',
      status: 'Pendiente',
      isCartOnly: false,
      confirmedAt: now,
      createdAt: now,
      updatedAt: now
    };

    const saves = [this.saveDoc('sales', sale)];

    for (const it of enrichedItems) {
      const prod = this.state.products.find((p) => p.id === it.productId);
      if (prod) {
        const updatedProd = {
          ...prod,
          inCatalog: false,
          reservedByCustomerId: null,
          reservedByCustomerName: customer.name,
          reservedByCustomerPhone: customer.phoneFormatted || formatPhoneDisplay(customer.phone),
          reservedSaleId: sale.id,
          reservedAt: prod.reservedAt || now,
          updatedAt: now
        };
        this.state.products = this.state.products.map((p) => (p.id === prod.id ? updatedProd : p));
        saves.push(this.saveDoc('products', updatedProd));
      }
    }

    if (existingCartSale) {
      this.state.sales = this.state.sales.map((s) => (s.id === sale.id ? sale : s));
    } else {
      this.state.sales.push(sale);
    }
    this.emit('update');

    await Promise.all(saves);
    return sale;
  }

  async reincorporateProductFromSale(saleId, productId, adminName) {
    const sale = this.state.sales.find((s) => s.id === saleId);
    if (!sale) throw new Error('Pedido no encontrado.');

    const saleItem = sale.items.find((it) => it.productId === productId);
    if (!saleItem) throw new Error('Producto no encontrado en este pedido.');

    const now = Date.now();
    const existingProd = this.state.products.find((p) => p.id === productId);
    const snap = saleItem.productSnapshot || {};

    const restoredProduct = existingProd
      ? {
          ...existingProd,
          inCatalog: true,
          available: true,
          reservedByCustomerId: null,
          reservedByCustomerName: null,
          reservedByCustomerPhone: null,
          reservedSaleId: null,
          reservedAt: null,
          updatedBy: adminName,
          updatedAt: now
        }
      : {
          id: productId,
          name: snap.name || saleItem.name,
          price: Number(snap.price || saleItem.price || 0),
          originalPrice: snap.originalPrice || null,
          salePrice: snap.salePrice || null,
          onSale: Boolean(snap.onSale),
          saleActivatedAt: snap.saleActivatedAt || null,
          description: snap.description || 'Producto reincorporado al catálogo.',
          category: snap.category || 'Otros',
          image:
            snap.image ||
            saleItem.image ||
            makeSampleSvg('#FBEBF0', '#F4DDD4', '🛍️', (saleItem.name || 'Producto').slice(0, 16)),
          available: true,
          inCatalog: true,
          reservedByCustomerId: null,
          reservedByCustomerName: null,
          reservedByCustomerPhone: null,
          reservedSaleId: null,
          reservedAt: null,
          createdBy: snap.createdBy || adminName,
          createdAt: snap.createdAt || now,
          updatedBy: adminName,
          updatedAt: now
        };

    let updatedSale;
    const otherActiveItems = sale.items.filter(
      (it) => it.productId !== productId && !it.reincorporated
    );

    if (sale.status === 'En carrito' && otherActiveItems.length > 0) {
      // Remove reincorporated item from customer's active cart sale so remaining items stay accurate
      updatedSale = {
        ...sale,
        items: otherActiveItems,
        total: otherActiveItems.reduce((sum, it) => sum + Number(it.subtotal || 0), 0),
        updatedByAdmin: adminName,
        updatedAt: now
      };
    } else {
      const updatedItems = sale.items.map((it) =>
        it.productId === productId
          ? {
              ...it,
              reincorporated: true,
              reincorporatedAt: now,
              reincorporatedBy: adminName
            }
          : it
      );
      const activeRemainingItems = updatedItems.filter((it) => !it.reincorporated);
      const anyRemainingActive = activeRemainingItems.length > 0;
      const nextStatus =
        !anyRemainingActive && (sale.status === 'En carrito' || sale.status === 'Pendiente')
          ? 'Cancelado'
          : sale.status;
      const nextTotal = anyRemainingActive
        ? activeRemainingItems.reduce((sum, it) => sum + Number(it.subtotal || 0), 0)
        : sale.total;

      updatedSale = {
        ...sale,
        items: updatedItems,
        total: nextTotal,
        status: nextStatus,
        updatedByAdmin: adminName,
        updatedAt: now
      };
    }

    if (existingProd) {
      this.state.products = this.state.products.map((p) =>
        p.id === restoredProduct.id ? restoredProduct : p
      );
    } else {
      this.state.products.push(restoredProduct);
    }
    this.state.sales = this.state.sales.map((s) => (s.id === updatedSale.id ? updatedSale : s));
    this.emit('update');

    await Promise.all([
      this.saveDoc('products', restoredProduct),
      this.saveDoc('sales', updatedSale),
      this.saveDoc('auditLogs', {
        id: uid('log'),
        action: 'REINCORPORADO',
        adminName,
        productId: restoredProduct.id,
        productName: restoredProduct.name,
        productPrice: restoredProduct.price,
        details: `Reincorporado al catálogo desde Pedido #${sale.orderCode} (${sale.customerName})`,
        timestamp: now
      })
    ]);

    return restoredProduct;
  }

  getAdminPasswordHash(adminName) {
    const adminCfg = APP_CONFIG.admins.find(
      (a) => a.name.toLowerCase() === String(adminName || '').trim().toLowerCase()
    );
    if (!adminCfg) return null;

    const candidates = [];

    const directDoc = (this.state.adminProfiles || []).find(
      (p) => p.id === adminCfg.id || p.adminId === adminCfg.id
    );
    if (directDoc?.passwordHash) {
      candidates.push({ hash: directDoc.passwordHash, ts: directDoc.updatedAt || 1 });
    }

    const fallbackDoc = (this.state.customers || []).find(
      (c) => c.id === `__admin_profile_${adminCfg.id}` && c.passwordHash
    );
    if (fallbackDoc?.passwordHash) {
      candidates.push({ hash: fallbackDoc.passwordHash, ts: fallbackDoc.updatedAt || 1 });
    }

    const cached = readCachedAdminPasswords()[adminCfg.id];
    if (cached?.passwordHash) {
      candidates.push({ hash: cached.passwordHash, ts: cached.updatedAt || 1 });
    }

    if (candidates.length > 0) {
      candidates.sort((a, b) => b.ts - a.ts);
      return candidates[0].hash;
    }

    return adminCfg.passwordHash;
  }

  async updateAdminPassword(adminName, newPasswordHash) {
    const adminCfg = APP_CONFIG.admins.find(
      (a) => a.name.toLowerCase() === String(adminName || '').trim().toLowerCase()
    );
    if (!adminCfg) {
      throw new Error('Perfil de administrador no válido.');
    }
    if (!newPasswordHash) {
      throw new Error('Ingresá la nueva contraseña.');
    }

    const now = Date.now();
    const profileDoc = {
      id: adminCfg.id,
      adminId: adminCfg.id,
      adminName: adminCfg.name,
      passwordHash: newPasswordHash,
      updatedAt: now
    };

    writeCachedAdminPassword(adminCfg.id, newPasswordHash, now);

    if (this.mode === 'firebase') {
      try {
        const ref = this.fsApi.doc(this.firestore, 'adminProfiles', profileDoc.id);
        await this.fsApi.setDoc(ref, profileDoc, { merge: true });
      } catch (err) {
        console.warn('Usando colección de respaldo para guardar contraseña de admin:', err);
        const fallbackDoc = {
          ...profileDoc,
          id: `__admin_profile_${adminCfg.id}`,
          isAdminProfile: true
        };
        const fallbackRef = this.fsApi.doc(this.firestore, 'customers', fallbackDoc.id);
        await this.fsApi.setDoc(fallbackRef, fallbackDoc, { merge: true });
      }
      const idx = this.state.adminProfiles.findIndex((p) => p.id === adminCfg.id);
      if (idx >= 0) {
        this.state.adminProfiles[idx] = profileDoc;
      } else {
        this.state.adminProfiles.push(profileDoc);
      }
      this.emit('update');
      return profileDoc;
    }

    await idbPut(this.idb, 'adminProfiles', profileDoc);
    await this.refreshLocalState();
    this.notifyLocalPeers('update');
    this.emit('update');
    return profileDoc;
  }

  async updateSaleStatus(saleId, status, adminName) {
    const existing = this.state.sales.find((s) => s.id === saleId);
    if (!existing) return;
    const updated = {
      ...existing,
      status,
      updatedByAdmin: adminName,
      updatedAt: Date.now()
    };
    await this.saveDoc('sales', updated);
    return updated;
  }
}

export const store = new DataStore();

/**
 * Comprime y redimensiona una foto desde el celular/PC a JPEG ligero (~50-90 KB)
 * para carga instantánea y compatibilidad gratuita con Firestore.
 */
export function compressImageFile(file, maxDimension = 760, quality = 0.78) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('No se pudo leer la imagen.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Archivo de imagen no válido.'));
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDimension || height > maxDimension) {
          if (width >= height) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          } else {
            width = Math.round((width * maxDimension) / height);
            height = maxDimension;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}
