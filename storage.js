let __MEMORY_WAREHOUSE_DATA__ = null;
function safeGetStorage(key) {
  try { return window.localStorage.getItem(key); } catch (e) { return null; }
}
function safeSetStorage(key, val) {
  try { window.localStorage.setItem(key, val); } catch (e) {}
}
function safeRemoveStorage(key) {
  try { window.localStorage.removeItem(key); } catch (e) {}
}
const STORAGE_KEY = "racktrack_excel_v2";
const ZONES_DEFAULT = ["ZONE -A", "ZONE -B", "ZONE -C", "ZONE -D"];

function generateExcelPreset(
  rackCount = 200,
  shelvesPerRack = 6,
  plants = ["Plant 1 - Jaipur", "Plant 2 - Pune"],
  locations = ["Bay 01", "Bay 02", "Bay 03", "Bay 04"],
  zones = ZONES_DEFAULT
) {
  const sampleSkus = [
    { sku: "SKU-CWR-10", name: "Copper Wire 10mm", article: "DBM" },
    { sku: "SKU-PVC-25", name: "PVC Conduit 25mm", article: "NON_BM" },
    { sku: "SKU-LED-100", name: "LED Floodlight 100W", article: "TOS" },
    { sku: "SKU-BLT-M12", name: "Anchor Bolts M12", article: "DBM" },
    { sku: "SKU-MCB-32", name: "MCB Breaker 32A", article: "NON_BM" },
    { sku: "SKU-GLV-L", name: "Safety Gloves L", article: "TOS" }
  ];

  const safePlants = plants && plants.length ? plants : ["Plant 1 - Jaipur"];
  const safeLocs = locations && locations.length ? locations : ["Bay 01"];
  const safeZones = zones && zones.length ? zones : ZONES_DEFAULT;

  const racks = [];
  for (let r = 1; r <= rackCount; r++) {
    const rackId = `R-${String(r).padStart(3, "0")}`;
    const plant = safePlants[(r - 1) % safePlants.length];
    const location = safeLocs[(r - 1) % safeLocs.length];
    const zone = safeZones[(r - 1) % safeZones.length];
    const shelves = [];

    for (let s = 1; s <= shelvesPerRack; s++) {
      const shelfId = `S-${String(s).padStart(2, "0")}`;
      const rackMod = r % 7;
      const targetOcc = rackMod === 0 ? Math.max(1, shelvesPerRack - 3) : (rackMod % 2 === 0 ? Math.max(1, shelvesPerRack - 1) : shelvesPerRack);
      const isOccupied = s <= targetOcc;
      const sample = sampleSkus[(r + s) % sampleSkus.length];
      const item = isOccupied
        ? {
            sku: sample.sku,
            name: sample.name,
            articleType: sample.article,
            qty: 10 + ((r * s * 3) % 55)
          }
        : null;
      shelves.push({ id: shelfId, item: item ? { ...item, mrp: 0, lastUpdated: "2026-12-21 09:53" } : null, lastUpdated: "2026-12-21 09:53" });
    }

    racks.push({
      id: rackId,
      plant,
      location,
      zone,
      capacity: shelvesPerRack,
      shelves
    });
  }
  return { racks };
}

function loadWarehouseData() {
  try {
    const raw = safeGetStorage(STORAGE_KEY) || (__MEMORY_WAREHOUSE_DATA__ ? JSON.stringify(__MEMORY_WAREHOUSE_DATA__) : null);
    if (!raw) {
      const preset = generateExcelPreset(200, 6);
      saveWarehouseData(preset);
      return preset;
    }
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.racks)) {
      const preset = generateExcelPreset(200, 6);
      saveWarehouseData(preset);
      return preset;
    }
    return parsed;
  } catch (err) {
    const preset = generateExcelPreset(200, 6);
    saveWarehouseData(preset);
    return preset;
  }
}

function saveWarehouseData(data) {
  try {
    __MEMORY_WAREHOUSE_DATA__ = data;
    safeSetStorage(STORAGE_KEY, JSON.stringify(data));
    try {
      window.dispatchEvent(new CustomEvent("racktrack:warehouse-updated", { detail: { racksCount: Array.isArray(data?.racks) ? data.racks.length : 0 } }));
      if (typeof BroadcastChannel !== "undefined") {
        const ch = new BroadcastChannel("racktrack_warehouse_sync");
        ch.postMessage({ type: "warehouse-updated", ts: Date.now() });
        ch.close();
      }
    } catch {}
  } catch (err) {
    console.warn("Storage save failed:", err);
  }
}

function computeKPIs(racks) {
  let totalShelves = 0;
  let occupiedShelves = 0;
  let occupiedRacks = 0;
  let blankRacks = 0;
  let totalStock = 0;
  const locations = new Set();
  let dbmCount = 0;
  let nonBmCount = 0;
  let tosCount = 0;

  for (const rack of racks || []) {
    locations.add(`${rack.plant || ""}||${rack.location || ""}`);
    let rackHasItem = false;
    for (const shelf of rack.shelves || []) {
      totalShelves++;
      if (shelf.item) {
        occupiedShelves++;
        rackHasItem = true;
        totalStock += Number(shelf.item.qty || 0);
        const art = String(shelf.item.articleType || "DBM").toUpperCase();
        if (art === "DBM") dbmCount++;
        else if (art === "NON_BM" || art === "NON BM") nonBmCount++;
        else if (art === "TOS") tosCount++;
      }
    }
    if (rackHasItem) occupiedRacks++;
    else blankRacks++;
  }

  return {
    totalRacks: (racks || []).length,
    totalShelves,
    occupiedRacks,
    blankRacks,
    totalStock,
    totalLocations: locations.size,
    dbmCount,
    nonBmCount,
    tosCount,
    occupiedShelves
  };
}

function computeUnder80Racks(racks) {
  const list = [];
  for (const rack of racks || []) {
    const shelves = rack.shelves || [];
    const cap = Math.max(1, Number(rack.capacity || shelves.length || 6));
    const occShelves = shelves.filter(s => s.item);
    const rackRatio = Math.round((occShelves.length / cap) * 100);
    if (!occShelves.length || rackRatio >= 80) continue;

    const byShelf = new Map();
    for (const s of occShelves) {
      const sid = normalizeSkuCode(s.id) || "S-01";
      const sku = normalizeSkuCode(s.item.sku || s.item.name) || "-";
      const qty = Number(s.item.qty || 0);
      if (!byShelf.has(sid)) {
        byShelf.set(sid, { shelfId: sid, skus: new Set([sku]), qty });
      } else {
        const cur = byShelf.get(sid);
        cur.skus.add(sku);
        cur.qty += qty;
      }
    }

    for (const entry of byShelf.values()) {
      const shelfRatio = Math.round((entry.qty / cap) * 100);
      list.push({
        rackId: rack.id,
        shelfId: entry.shelfId,
        shelvesLabel: entry.shelfId,
        sku: [...entry.skus].join(", ") || "-",
        totalShelvesQty: cap,
        physicalQty: entry.qty,
        rackRatio,
        ratio: shelfRatio
      });
    }
  }
  return list;
}

function computeEmptyRacks(racks) {
  const list = [];
  for (const rack of racks || []) {
    const shelves = rack.shelves || [];
    const cap = Math.max(1, Number(rack.capacity || shelves.length || 6));
    const occShelves = shelves.filter(s => s.item);
    const emptyShelves = shelves.filter(s => !s.item);
    if (occShelves.length === 0) {
      list.push({
        plant: rack.plant || "Plant 1 - Jaipur",
        location: rack.location || "Bay 01",
        zone: rack.zone || "ZONE -A",
        rackId: rack.id,
        emptyCount: Math.max(emptyShelves.length, cap),
        capacity: cap,
        status: "EMPTY"
      });
    }
  }
  return list;
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportWarehouseCSV(data) {
  const rows = [[
    "plant", "location", "zone", "rack_no", "shelf_no",
    "sku", "article_type", "item_name", "mrp", "total_shelves_capacity", "physical_qty", "status", "last_updated"
  ]];
  for (const rack of data.racks || []) {
    const shelves = rack.shelves || [];
    const cap = rack.capacity || shelves.length || 6;
    for (const shelf of shelves) {
      const it = shelf.item;
      rows.push([
        rack.plant || "", rack.location || "", rack.zone || "ZONE -A",
        rack.id, shelf.id,
        it ? it.sku || "" : "",
        it ? it.articleType || "DBM" : "",
        it ? it.name || "" : "",
        String(getItemMrp(it)),
        String(cap),
        it ? String(it.qty ?? 0) : "0",
        it ? "OCCUPIED" : "EMPTY",
        String(shelf.lastUpdated || it?.lastUpdated || rack.lastUpdated || "")
      ]);
    }
  }
  const csv = rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
  downloadBlob(new Blob([csv], { type: "text/csv;charset=utf-8;" }), "racktrack-dashboard-export.csv");
}

function exportWarehouseJSON(data) {
  downloadBlob(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }), "racktrack-dashboard-export.json");
}

const MASTER_STORAGE_KEY = "racktrack_barcode_master_v1";
let __MEMORY_MASTER_DATA__ = null;

function defaultBarcodeMaster() {
  return [
    { barcode: "SKU-CWR-10", name: "Copper Wire 10mm", articleType: "DBM", unit: "ROLL", defaultQty: 25, notes: "Primary power cable" },
    { barcode: "SKU-PVC-25", name: "PVC Conduit 25mm", articleType: "NON_BM", unit: "PCS", defaultQty: 50, notes: "Standard conduit pipe" },
    { barcode: "SKU-LED-100", name: "LED Floodlight 100W", articleType: "TOS", unit: "BOX", defaultQty: 12, notes: "Outdoor lighting" },
    { barcode: "SKU-BLT-M12", name: "Anchor Bolts M12", articleType: "DBM", unit: "PACK", defaultQty: 100, notes: "Fasteners" },
    { barcode: "SKU-MCB-32", name: "MCB Breaker 32A", articleType: "NON_BM", unit: "PCS", defaultQty: 30, notes: "Switchgear" },
    { barcode: "SKU-GLV-L", name: "Safety Gloves L", articleType: "TOS", unit: "PAIR", defaultQty: 40, notes: "PPE gear" }
  ];
}

function loadBarcodeMaster() {
  try {
    const raw = safeGetStorage(MASTER_STORAGE_KEY) || (__MEMORY_MASTER_DATA__ ? JSON.stringify(__MEMORY_MASTER_DATA__) : null);
    if (!raw) {
      const seed = defaultBarcodeMaster();
      saveBarcodeMaster(seed);
      return seed;
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      const seed = defaultBarcodeMaster();
      saveBarcodeMaster(seed);
      return seed;
    }
    return parsed;
  } catch (err) {
    const seed = defaultBarcodeMaster();
    saveBarcodeMaster(seed);
    return seed;
  }
}

function saveBarcodeMaster(list) {
  try {
    const clean = Array.isArray(list) ? list : [];
    __MEMORY_MASTER_DATA__ = clean;
    safeSetStorage(MASTER_STORAGE_KEY, JSON.stringify(clean));
  } catch (err) {
    console.warn("Master storage save failed:", err);
  }
}

function findBarcodeMaster(barcode) {
  const target = String(barcode || "").trim().toUpperCase();
  if (!target) return null;
  const list = loadBarcodeMaster();
  return list.find(m => String(m.barcode || "").trim().toUpperCase() === target) || null;
}

function upsertBarcodeMaster(entry) {
  const code = String(entry.barcode || "").trim().toUpperCase();
  if (!code) return loadBarcodeMaster();
  const list = loadBarcodeMaster();
  const record = {
    barcode: code,
    name: String(entry.name || code).trim(),
    articleType: String(entry.articleType || "DBM").trim().toUpperCase(),
    unit: String(entry.unit || "PCS").trim().toUpperCase(),
    defaultQty: Math.max(0, Number(entry.defaultQty ?? 0)),
    notes: String(entry.notes || "").trim()
  };
  const idx = list.findIndex(m => String(m.barcode || "").trim().toUpperCase() === code);
  if (idx >= 0) list[idx] = record;
  else list.unshift(record);
  saveBarcodeMaster(list);
  return list;
}

function deleteBarcodeMaster(barcode) {
  const code = String(barcode || "").trim().toUpperCase();
  const list = loadBarcodeMaster().filter(m => String(m.barcode || "").trim().toUpperCase() !== code);
  saveBarcodeMaster(list);
  return list;
}

function normalizeSkuCode(val) {
  return String(val ?? "").trim().toUpperCase();
}

function shelfConflictSku(rack, shelfId, incomingSku) {
  const targetSku = normalizeSkuCode(incomingSku);
  if (!targetSku || !rack || !Array.isArray(rack.shelves)) return null;
  const targetShelf = normalizeSkuCode(shelfId);
  const existing = rack.shelves.find(s =>
    normalizeSkuCode(s.id) === targetShelf &&
    s.item &&
    normalizeSkuCode(s.item.sku) !== "" &&
    normalizeSkuCode(s.item.sku) !== targetSku
  );
  return existing ? normalizeSkuCode(existing.item.sku) : null;
}

function enforceSingleSkuPerShelf(racks, { mode = "reject" } = {}) {
  const conflicts = [];
  for (const rack of racks || []) {
    if (!Array.isArray(rack.shelves)) continue;
    const seenByShelf = new Map();
    const cleaned = [];
    for (const shelf of rack.shelves) {
      const sid = normalizeSkuCode(shelf.id) || "S-01";
      const item = shelf.item || null;
      const sku = item ? normalizeSkuCode(item.sku || item.name) : "";
      if (!seenByShelf.has(sid)) {
        seenByShelf.set(sid, sku || null);
        cleaned.push({ ...shelf, id: sid, item });
      } else {
        const prevSku = seenByShelf.get(sid);
        if (sku && prevSku && sku !== prevSku) {
          conflicts.push({ rackId: rack.id, shelfId: sid, existingSku: prevSku, incomingSku: sku });
          if (mode === "merge_qty") {
            const target = cleaned.find(c => normalizeSkuCode(c.id) === sid);
            if (target && target.item) {
              target.item.qty = Number(target.item.qty || 0) + Number(item.qty || 0);
            }
          }
        } else if (sku && !prevSku) {
          seenByShelf.set(sid, sku);
          const target = cleaned.find(c => normalizeSkuCode(c.id) === sid);
          if (target) target.item = item;
          else cleaned.push({ ...shelf, id: sid, item });
        } else if (sku && prevSku === sku && mode === "merge_qty") {
          const target = cleaned.find(c => normalizeSkuCode(c.id) === sid);
          if (target && target.item) {
            target.item.qty = Number(target.item.qty || 0) + Number(item.qty || 0);
          }
        }
      }
    }
    rack.shelves = cleaned;
  }
  return conflicts;
}

const MRP_MASTER_KEY = "racktrack_mrp_master_v1";
let __MEMORY_MRP_DATA__ = null;

function nowStamp() {
  const d = new Date();
  const pad = n => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function defaultMrpMaster() {
  return [
    { sku: "SKU-CWR-10", name: "Copper Wire 10mm", articleType: "DBM", mrp: 1450, unit: "ROLL", lastUpdated: "2026-12-21 09:53" },
    { sku: "SKU-PVC-25", name: "PVC Conduit 25mm", articleType: "NON_BM", mrp: 320, unit: "PCS", lastUpdated: "2026-12-21 09:53" },
    { sku: "SKU-LED-100", name: "LED Floodlight 100W", articleType: "TOS", mrp: 2850, unit: "BOX", lastUpdated: "2026-12-21 09:53" },
    { sku: "SKU-BLT-M12", name: "Anchor Bolts M12", articleType: "DBM", mrp: 540, unit: "PACK", lastUpdated: "2026-12-21 09:53" },
    { sku: "SKU-MCB-32", name: "MCB Breaker 32A", articleType: "NON_BM", mrp: 680, unit: "PCS", lastUpdated: "2026-12-21 09:53" },
    { sku: "SKU-GLV-L", name: "Safety Gloves L", articleType: "TOS", mrp: 210, unit: "PAIR", lastUpdated: "2026-12-21 09:53" }
  ];
}

function loadMrpMaster() {
  try {
    const raw = safeGetStorage(MRP_MASTER_KEY) || (__MEMORY_MRP_DATA__ ? JSON.stringify(__MEMORY_MRP_DATA__) : null);
    if (!raw) {
      const seed = defaultMrpMaster();
      saveMrpMaster(seed);
      return seed;
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      const seed = defaultMrpMaster();
      saveMrpMaster(seed);
      return seed;
    }
    return parsed;
  } catch (err) {
    const seed = defaultMrpMaster();
    saveMrpMaster(seed);
    return seed;
  }
}

function saveMrpMaster(list) {
  try {
    const clean = Array.isArray(list) ? list : [];
    __MEMORY_MRP_DATA__ = clean;
    safeSetStorage(MRP_MASTER_KEY, JSON.stringify(clean));
  } catch (err) {
    console.warn("MRP master save failed:", err);
  }
}

function findMrpMaster(sku) {
  const target = normalizeSkuCode(sku);
  if (!target) return null;
  return loadMrpMaster().find(m => normalizeSkuCode(m.sku) === target) || null;
}

function upsertMrpMaster(entry) {
  const sku = normalizeSkuCode(entry.sku);
  if (!sku) return loadMrpMaster();
  const list = loadMrpMaster();
  const rec = {
    sku,
    name: String(entry.name || sku).trim(),
    articleType: String(entry.articleType || "DBM").trim().toUpperCase(),
    mrp: Math.max(0, Number(entry.mrp ?? 0)),
    unit: String(entry.unit || "PCS").trim().toUpperCase(),
    lastUpdated: entry.lastUpdated || nowStamp()
  };
  const idx = list.findIndex(m => normalizeSkuCode(m.sku) === sku);
  if (idx >= 0) list[idx] = rec;
  else list.unshift(rec);
  saveMrpMaster(list);
  return list;
}

function deleteMrpMaster(sku) {
  const target = normalizeSkuCode(sku);
  const list = loadMrpMaster().filter(m => normalizeSkuCode(m.sku) !== target);
  saveMrpMaster(list);
  return list;
}

function getItemMrp(item) {
  if (!item) return 0;
  if (item.mrp !== undefined && item.mrp !== null && item.mrp !== "" && Number(item.mrp) > 0) {
    return Number(item.mrp);
  }
  const rec = findMrpMaster(item.sku || item.name);
  return rec ? Number(rec.mrp || 0) : 0;
}

// Order Modal Feed Data removed & auto-cleared on every update
const ORDERS_STORAGE_KEY = "racktrack_orders_v1";
let __MEMORY_ORDERS_DATA__ = null;
const ORDER_MODAL_FEED_KEYS = [
  "racktrack_order_modal_feed_v1",
  "racktrack_order_feed_v1",
  "order_modal_feed",
  "racktrack_manual_order_feed_v1",
  "racktrack_manual_feed_drafts_by_op_v1"
];

function clearOrderModalFeed() {
  for (const key of ORDER_MODAL_FEED_KEYS) {
    safeRemoveStorage(key);
  }
  if (typeof window !== "undefined") {
    try {
      window.__ORDER_MODAL_FEED__ = [];
      window.dispatchEvent(new CustomEvent("racktrack:order-feed-cleared"));
    } catch (e) {}
  }
}

function defaultOrders() {
  return [];
}

function loadOrders() {
  clearOrderModalFeed();
  return [];
}

function saveOrders(list) {
  try {
    const clean = Array.isArray(list) ? list : [];
    __MEMORY_ORDERS_DATA__ = clean;
    safeSetStorage(ORDERS_STORAGE_KEY, JSON.stringify(clean));
    clearOrderModalFeed();
  } catch (err) {
    console.warn("Orders save failed:", err);
  }
}

function addOrderRecord(entry) {
  clearOrderModalFeed();
  const list = loadOrders();
  const nextNum = list.reduce((max, o) => {
    const m = String(o.id || "").match(/(\d+)/);
    return m ? Math.max(max, Number(m[1])) : max;
  }, 1000) + 1;
  const stamp = entry.date || nowStamp();
  const timePart = entry.time || (String(stamp).split(" ")[1] || "00:00");
  const distName = String(entry.distributorName || entry.customer || "").trim();
  const rec = {
    id: entry.id || `ORD-${nextNum}`,
    date: stamp,
    time: timePart,
    userName: String(entry.userName || "Operator").trim() || "Operator",
    customer: distName,
    distributorName: distName,
    sku: normalizeSkuCode(entry.sku || ""),
    qty: Math.max(1, Number(entry.qty || 1)),
    scanQty: Math.max(0, Number(entry.scanQty ?? 0)),
    rackShelf: String(entry.rackShelf || "-").trim() || "-",
    status: String(entry.status || "OPEN").trim().toUpperCase(),
    notes: String(entry.notes || "").trim()
  };
  list.unshift(rec);
  saveOrders(list);
  return [];
}

function updateOrderStatus(orderId, status) {
  clearOrderModalFeed();
  saveOrders([]);
  return [];
}

function deleteOrderRecord(orderId) {
  clearOrderModalFeed();
  saveOrders([]);
  return [];
}

const OPERATORS_STORAGE_KEY = "racktrack_operators_v1";
let __MEMORY_OPERATORS_DATA__ = null;
const DEFAULT_OPERATORS = ["BUDHI PRAKASH", "LOKESH", "SHRAVAN", "YUVRAJ", "PRATHVIRAJ"];

function loadOperatorsList() {
  try {
    const raw = safeGetStorage(OPERATORS_STORAGE_KEY) || (__MEMORY_OPERATORS_DATA__ ? JSON.stringify(__MEMORY_OPERATORS_DATA__) : null);
    if (!raw) {
      __MEMORY_OPERATORS_DATA__ = [...DEFAULT_OPERATORS];
      safeSetStorage(OPERATORS_STORAGE_KEY, JSON.stringify(__MEMORY_OPERATORS_DATA__));
      return [...DEFAULT_OPERATORS];
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || !parsed.length) return [...DEFAULT_OPERATORS];
    const clean = [];
    for (const n of parsed) {
      const u = String(n || "").trim().toUpperCase();
      if (u && !clean.includes(u)) clean.push(u);
    }
    return clean.length ? clean : [...DEFAULT_OPERATORS];
  } catch {
    return [...DEFAULT_OPERATORS];
  }
}

function addOperatorName(name) {
  const cleanName = String(name || "").trim().toUpperCase();
  const list = loadOperatorsList();
  if (!cleanName) return list;
  if (!list.includes(cleanName)) list.push(cleanName);
  __MEMORY_OPERATORS_DATA__ = list;
  safeSetStorage(OPERATORS_STORAGE_KEY, JSON.stringify(list));
  return list;
}
