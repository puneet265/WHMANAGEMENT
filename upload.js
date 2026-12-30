(function () {
  let state = loadWarehouseData();
  let previewQuery = "";

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s ?? "").replace(/[&<>"']/g, m => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[m]));
  }

  function showStatus(msg, isError = false) {
    const el = $("uploadStatus");
    if (!el) return;
    el.textContent = msg;
    el.className = isError ? "status-box error" : "status-box";
    el.classList.remove("hidden");
  }

  function nextRackCode(racks) {
    let maxNum = 0;
    for (const r of racks || []) {
      const m = String(r.id || "").match(/(\d+)/);
      if (m) maxNum = Math.max(maxNum, Number(m[1]));
    }
    return `R-${String(maxNum + 1).padStart(3, "0")}`;
  }

  function upsertRow(racks, { plant, location, zone, rackNo, shelfNo, capacity, item }) {
    let rack = racks.find(r => String(r.id).toUpperCase() === rackNo);
    if (!rack) {
      rack = { id: rackNo, plant, location, zone, capacity, shelves: [] };
      racks.unshift(rack);
    } else {
      rack.plant = plant; rack.location = location; rack.zone = zone; rack.capacity = capacity;
    }
    let shelf = rack.shelves.find(s => String(s.id).toUpperCase() === shelfNo);
    if (!shelf) rack.shelves.push({ id: shelfNo, item });
    else shelf.item = item;
  }

  function renderExcelReport(fileName, racks) {
    const card = $("excelReportCard");
    if (!card) return;
    const k = computeKPIs(racks || []);
    const under80 = computeUnder80Racks(racks || []).length;
    const emptyRacks = computeEmptyRacks(racks || []).length;
    $("excelReportTitle").textContent = `Excel Report Updated — ${fileName}`;
    $("excelReportSummary").textContent =
      `Racks: ${k.totalRacks} | Shelves: ${k.totalShelves} | Occupied Racks: ${k.occupiedRacks} | Empty Racks: ${emptyRacks} | Under 80%: ${under80} | Total Qty: ${k.totalStock.toLocaleString()}`;
    card.classList.remove("hidden");
  }

  async function handleExcelOnly(file) {
    const lower = file.name.toLowerCase();
    if (!lower.endsWith(".xlsx") && !lower.endsWith(".xls")) {
      showStatus("Sirf Excel file (.xlsx ya .xls) upload karein.", true);
      return;
    }
    await handleFile(file);
  }

  function renderPreview() {
    const body = $("previewBody");
    if (!body) return;
    const q = previewQuery.trim().toLowerCase();
    const rows = [];
    for (const rack of state.racks || []) {
      const shelves = rack.shelves || [];
      const cap = rack.capacity || shelves.length || 6;
      for (const shelf of shelves) {
        const hay = `${rack.plant} ${rack.location} ${rack.zone} ${rack.id} ${shelf.id} ${shelf.item?.sku || ""} ${shelf.item?.articleType || ""}`.toLowerCase();
        if (q && !hay.includes(q)) continue;
        rows.push({ rack, shelf, cap });
      }
    }
    $("previewSummary").textContent = `Total racks: ${(state.racks || []).length} | Showing first 120 of ${rows.length} shelf rows`;
    body.innerHTML = rows.slice(0, 120).map(({ rack, shelf, cap }) => `
      <tr>
        <td>${esc(rack.plant || "")}</td>
        <td>${esc(rack.location || "")}</td>
        <td>${esc(rack.zone || "ZONE -A")}</td>
        <td><strong>${esc(rack.id)}</strong></td>
        <td>${esc(shelf.id)}</td>
        <td>${esc(shelf.item?.sku || "-")}</td>
        <td>${esc(shelf.item?.articleType || "-")}</td>
        <td>${shelf.item ? `₹${Number(getItemMrp(shelf.item)).toLocaleString()}` : "-"}</td>
        <td>${cap}</td>
        <td>${shelf.item ? Number(shelf.item.qty || 0) : 0}</td>
        <td>${esc(shelf.lastUpdated || shelf.item?.lastUpdated || rack.lastUpdated || "-")}</td>
        <td style="display:flex;gap:4px;">
          <button type="button" class="btn btn-primary btn-sm js-edit-row" data-rack="${esc(rack.id)}" data-shelf="${esc(shelf.id)}">Edit</button>
          <button type="button" class="btn btn-danger btn-sm js-clear-row" data-rack="${esc(rack.id)}" data-shelf="${esc(shelf.id)}">Clear</button>
        </td>
      </tr>
    `).join("");
  }

  function openRowModal(rackId = "", shelfId = "") {
    const modal = $("rowModal");
    if (!modal) return;
    const isEdit = Boolean(rackId);
    $("rowModalTitle").textContent = isEdit ? "Edit Warehouse Row" : "Add Warehouse Row";
    $("rowOrigRackId").value = rackId;
    $("rowOrigShelfId").value = shelfId;

    if (isEdit) {
      const rack = (state.racks || []).find(r => r.id === rackId);
      const shelf = rack?.shelves?.find(s => s.id === shelfId);
      if (!rack || !shelf) return;
      $("rowPlant").value = rack.plant || "Plant 1 - Jaipur";
      $("rowLocation").value = rack.location || "Bay 01";
      $("rowZone").value = rack.zone || "ZONE -A";
      $("rowRackNo").value = rack.id;
      $("rowShelfNo").value = shelf.id;
      $("rowSku").value = shelf.item?.sku || "";
      $("rowItemName").value = shelf.item?.name || "";
      $("rowArticle").value = shelf.item?.articleType || "DBM";
      $("rowTotalShelves").value = rack.capacity || rack.shelves.length || 6;
      $("rowQty").value = shelf.item ? Number(shelf.item.qty || 0) : 0;
    } else {
      const first = (state.racks || [])[0];
      $("rowPlant").value = first?.plant || "Plant 1 - Jaipur";
      $("rowLocation").value = first?.location || "Bay 01";
      $("rowZone").value = "ZONE -A";
      $("rowRackNo").value = nextRackCode(state.racks || []);
      $("rowShelfNo").value = "S-01";
      $("rowSku").value = "";
      $("rowItemName").value = "";
      $("rowArticle").value = "DBM";
      $("rowTotalShelves").value = 6;
      $("rowQty").value = 0;
    }
    modal.classList.add("open");
  }

  function closeRowModal() {
    $("rowModal")?.classList.remove("open");
  }

  function detectDelimiter(headerLine) {
    return (headerLine.match(/;/g) || []).length > (headerLine.match(/,/g) || []).length ? ";" : ",";
  }

  function splitLine(line, sep = ",") {
    const out = []; let cur = ""; let q = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') { if (q && line[i + 1] === '"') { cur += '"'; i++; } else q = !q; }
      else if (ch === sep && !q) { out.push(cur); cur = ""; }
      else cur += ch;
    }
    out.push(cur);
    return out;
  }

  function parseCSV(text) {
    const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    if (lines.length < 2) throw new Error("CSV has no rows.");
    const sep = detectDelimiter(lines[0]);
    const hdr = splitLine(lines[0], sep).map(h => h.trim().toLowerCase());
    const idx = (k) => hdr.indexOf(k);
    const map = new Map();

    for (let i = 1; i < lines.length; i++) {
      const c = splitLine(lines[i], sep);
      const rackId = (c[idx("rack_no")] || c[idx("rack_id")] || "").trim().toUpperCase();
      const shelfId = (c[idx("shelf_no")] || c[idx("shelf_id")] || "S-01").trim().toUpperCase();
      if (!rackId) continue;
      const plant = (c[idx("plant")] || "Plant 1 - Jaipur").trim();
      const location = (c[idx("location")] || "Bay 01").trim();
      const zone = (c[idx("zone")] || "ZONE -A").trim().toUpperCase();
      const cap = Math.max(1, Number(c[idx("total_shelves_capacity")] || c[idx("total_shelves")] || 6));
      const sku = (c[idx("sku")] || "").trim();
      const art = (c[idx("article_type")] || "DBM").trim().toUpperCase();
      const name = (c[idx("item_name")] || sku).trim();
      const qty = Number(c[idx("physical_qty")] || 0);
      if (!map.has(rackId)) map.set(rackId, { id: rackId, plant, location, zone, capacity: cap, shelves: [] });
      const item = (sku || name) ? { sku: sku || name, name: name || sku, articleType: art, qty } : null;
      map.get(rackId).shelves.push({ id: shelfId, item });
    }
    return { racks: [...map.values()] };
  }

  function parseRowsToRacks(rows) {
    const map = new Map();
    for (const row of rows || []) {
      const norm = {};
      for (const [k, v] of Object.entries(row || {})) {
        norm[String(k).trim().toLowerCase().replace(/[^a-z0-9]+/g, "_")] = v;
      }
      const rackId = String(norm.rack_no || norm.rack_id || norm.racks_no || "").trim().toUpperCase();
      if (!rackId) continue;
      const shelfId = String(norm.shelf_no || norm.shelf_id || norm.shevels_no || "S-01").trim().toUpperCase();
      const plant = String(norm.plant || "Plant 1 - Jaipur").trim();
      const location = String(norm.location || "Bay 01").trim();
      const zone = String(norm.zone || "ZONE -A").trim().toUpperCase();
      const cap = Math.max(1, Number(norm.total_shelves_capacity || norm.total_shevels_capasity || norm.total_shelves || 6));
      const sku = String(norm.sku || "").trim();
      const art = String(norm.article_type || norm.article || "DBM").trim().toUpperCase();
      const name = String(norm.item_name || sku).trim();
      const qty = Number(norm.physical_qty || norm.qty || 0);
      if (!map.has(rackId)) map.set(rackId, { id: rackId, plant, location, zone, capacity: cap, shelves: [] });
      const item = (sku || name) ? { sku: sku || name, name: name || sku, articleType: art, qty } : null;
      map.get(rackId).shelves.push({ id: shelfId, item });
    }
    return { racks: [...map.values()] };
  }

  async function parseExcelFile(file) {
    if (typeof XLSX === "undefined") {
      throw new Error("Excel parser (SheetJS) load nahi hua. Internet check karein ya .csv upload karein.");
    }
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type: "array" });
    const firstSheetName = wb.SheetNames[0];
    if (!firstSheetName) throw new Error("Excel workbook mein koi sheet nahi mili.");
    const sheet = wb.Sheets[firstSheetName];
    const jsonRows = XLSX.utils.sheet_to_json(sheet, { defval: "" });
    if (!jsonRows.length) throw new Error("Excel sheet khali hai.");
    return parseRowsToRacks(jsonRows);
  }

  async function handleFile(file) {
    $("selectedFileName").textContent = `Selected: ${file.name}`;
    const mode = $("importMode")?.value || "replace";
    const lower = file.name.toLowerCase();
    try {
      let incoming;
      if (lower.endsWith(".xlsx") || lower.endsWith(".xls")) {
        incoming = await parseExcelFile(file);
      } else if (lower.endsWith(".json")) {
        const text = (await file.text()).replace(/^\uFEFF/, "");
        incoming = JSON.parse(text);
        if (!Array.isArray(incoming.racks)) throw new Error("JSON must have racks array.");
      } else if (lower.endsWith(".csv") || lower.endsWith(".txt")) {
        const text = (await file.text()).replace(/^\uFEFF/, "");
        incoming = parseCSV(text);
      } else {
      }
      if (mode === "replace") {
        state = { racks: incoming.racks };
      } else {
        const map = new Map((state.racks || []).map(r => [String(r.id).toUpperCase(), JSON.parse(JSON.stringify(r))]));
        let updatedRacks = 0;
        let updatedShelves = 0;
        for (const incRack of incoming.racks) {
          const rid = String(incRack.id).toUpperCase();
          const existing = map.get(rid);
          if (!existing) {
            map.set(rid, JSON.parse(JSON.stringify(incRack)));
            updatedRacks++;
            updatedShelves += (incRack.shelves || []).length;
          } else {
            if (incRack.plant) existing.plant = incRack.plant;
            if (incRack.location) existing.location = incRack.location;
            if (incRack.zone) existing.zone = incRack.zone;
            if (incRack.capacity) existing.capacity = incRack.capacity;
            existing.shelves = Array.isArray(existing.shelves) ? existing.shelves : [];
            for (const incShelf of (incRack.shelves || [])) {
              const sid = String(incShelf.id || "S-01").toUpperCase();
              const idx = existing.shelves.findIndex(s => String(s.id).toUpperCase() === sid);
              if (idx >= 0) existing.shelves[idx] = JSON.parse(JSON.stringify(incShelf));
              else existing.shelves.push(JSON.parse(JSON.stringify(incShelf)));
              updatedShelves++;
            }
            updatedRacks++;
          }
        }
        state = { racks: [...map.values()], _lastIncremental: { updatedRacks, updatedShelves } };
      }
      const shelfConflicts = enforceSingleSkuPerShelf(state.racks, { mode: "merge_qty" });
      const stampedImport = nowStamp();
      for (const r of (state.racks || [])) {
        if (!r.lastUpdated) r.lastUpdated = stampedImport;
        for (const s of (r.shelves || [])) {
          if (!s.lastUpdated) s.lastUpdated = stampedImport;
          if (s.item && !s.item.lastUpdated) s.item.lastUpdated = stampedImport;
        }
      }
      saveWarehouseData(state);
      const conflictNote = shelfConflicts.length
        ? ` (${shelfConflicts.length} multi-SKU shelf rows merged into 1 SKU per shelf)`
        : "";
      const incInfo = state._lastIncremental
        ? ` — Incremental update: ${state._lastIncremental.updatedRacks} racks, ${state._lastIncremental.updatedShelves} shelves updated`
        : "";
      showStatus(`Imported ${file.name} (${state.racks.length} total racks)${incInfo}${conflictNote}.`);
      renderExcelReport(file.name, incoming.racks);
      renderPreview();
    } catch (err) {
      showStatus(`Error: ${err.message}`, true);
    }
  }


  let masterUploadQuery = "";
  function renderMasterUploadTable() {
    const body = $("masterUploadBody");
    if (!body) return;
    const all = loadBarcodeMaster();
    const q = masterUploadQuery.trim().toLowerCase();
    const list = q ? all.filter(m => `${m.barcode} ${m.name} ${m.articleType} ${m.unit} ${m.notes || ""}`.toLowerCase().includes(q)) : all;
    if ($("masterUploadSummary")) $("masterUploadSummary").textContent = `Showing ${list.length} of ${all.length} barcode master rows`;
    body.innerHTML = list.map(m => `
      <tr>
        <td><strong>${esc(m.barcode)}</strong></td>
        <td>${esc(m.name)}</td>
        <td>${esc(m.articleType)}</td>
        <td>${esc(m.unit || "PCS")}</td>
        <td>${Number(m.defaultQty || 0)}</td>
        <td>${esc(m.notes || "-")}</td>
        <td style="display:flex;gap:4px;">
          <button type="button" class="btn btn-primary btn-sm js-mu-edit" data-code="${esc(m.barcode)}">Edit</button>
          <button type="button" class="btn btn-danger btn-sm js-mu-del" data-code="${esc(m.barcode)}">Delete</button>
        </td>
      </tr>
    `).join("") || `<tr><td colspan="7" class="muted">No barcode master records.</td></tr>`;
  }
  function openMasterUploadModal(code = "") {
    const rec = code ? findBarcodeMaster(code) : null;
    $("masterUploadModalTitle").textContent = rec ? `Edit Barcode Master (${rec.barcode})` : "Add Barcode Master";
    $("muOrigCode").value = rec ? rec.barcode : "";
    $("muBarcode").value = rec ? rec.barcode : "";
    $("muName").value = rec ? rec.name : "";
    $("muArticle").value = rec ? rec.articleType : "DBM";
    $("muUnit").value = rec ? (rec.unit || "PCS") : "PCS";
    $("muQty").value = rec ? Number(rec.defaultQty ?? 0) : 10;
    $("muNotes").value = rec ? (rec.notes || "") : "";
    $("masterUploadModal")?.classList.add("open");
  }
  function closeMasterUploadModal() {
    $("masterUploadModal")?.classList.remove("open");
  }


  let mrpMasterQuery = "";
  function renderMrpMasterTable() {
    const body = $("mrpMasterBody");
    if (!body) return;
    const all = loadMrpMaster();
    const q = mrpMasterQuery.trim().toLowerCase();
    const list = q ? all.filter(m => `${m.sku} ${m.name} ${m.articleType} ${m.unit || ""}`.toLowerCase().includes(q)) : all;
    if ($("mrpMasterSummary")) $("mrpMasterSummary").textContent = `Showing ${list.length} of ${all.length} MRP master SKUs`;
    body.innerHTML = list.map(m => `
      <tr>
        <td><strong>${esc(m.sku)}</strong></td>
        <td>${esc(m.name)}</td>
        <td>${esc(m.articleType)}</td>
        <td>₹${Number(m.mrp || 0).toLocaleString()}</td>
        <td>${esc(m.unit || "PCS")}</td>
        <td>${esc(m.lastUpdated || "-")}</td>
        <td style="display:flex;gap:4px;">
          <button type="button" class="btn btn-primary btn-sm js-mrp-edit" data-sku="${esc(m.sku)}">Edit</button>
          <button type="button" class="btn btn-danger btn-sm js-mrp-del" data-sku="${esc(m.sku)}">Delete</button>
        </td>
      </tr>
    `).join("") || `<tr><td colspan="7" class="muted">No MRP master rows.</td></tr>`;
  }
  function openMrpMasterModal(sku = "") {
    const rec = sku ? findMrpMaster(sku) : null;
    $("mrpMasterModalTitle").textContent = rec ? `Edit MRP Master (${rec.sku})` : "Add MRP Master";
    $("mrpOrigSku").value = rec ? rec.sku : "";
    $("mrpSku").value = rec ? rec.sku : "";
    $("mrpName").value = rec ? rec.name : "";
    $("mrpArticle").value = rec ? rec.articleType : "DBM";
    $("mrpValue").value = rec ? Number(rec.mrp ?? 0) : 0;
    $("mrpUnit").value = rec ? (rec.unit || "PCS") : "PCS";
    $("mrpMasterModal")?.classList.add("open");
  }
  function closeMrpMasterModal() {
    $("mrpMasterModal")?.classList.remove("open");
  }
  async function handleMrpMasterFile(file) {
    const st = $("mrpMasterStatus");
    const showMrpStatus = (msg, isErr = false) => {
      if (!st) return;
      st.textContent = msg;
      st.className = isErr ? "status-box error" : "status-box";
      st.classList.remove("hidden");
    };
    try {
      const lower = file.name.toLowerCase();
      let entries = [];
      if (lower.endsWith(".xlsx") || lower.endsWith(".xls")) {
        if (typeof XLSX === "undefined") throw new Error("SheetJS load nahi hua.");
        const buf = await file.arrayBuffer();
        const wb = XLSX.read(buf, { type: "array" });
        const sheet = wb.Sheets[wb.SheetNames[0]];
        const rows = XLSX.utils.sheet_to_json(sheet, { defval: "" });
        entries = rows.map(r => {
          const norm = {};
          for (const [k, v] of Object.entries(r || {})) norm[String(k).trim().toLowerCase().replace(/[^a-z0-9]+/g, "_")] = v;
          return {
            sku: norm.sku || norm.barcode || norm.item_code || "",
            name: norm.name || norm.item_name || norm.sku || "",
            articleType: norm.article_type || norm.article || "DBM",
            mrp: Number(norm.mrp || norm.price || 0),
            unit: norm.unit || "PCS",
            lastUpdated: nowStamp()
          };
        });
      } else if (lower.endsWith(".json")) {
        const parsed = JSON.parse((await file.text()).replace(/^﻿/, ""));
        const arr = Array.isArray(parsed) ? parsed : (parsed.items || parsed.mrp_master || []);
        entries = arr.map(r => ({
          sku: r.sku || r.barcode || "",
          name: r.name || r.item_name || r.sku || "",
          articleType: r.article_type || r.article || "DBM",
          mrp: Number(r.mrp || r.price || 0),
          unit: r.unit || "PCS",
          lastUpdated: nowStamp()
        }));
      } else {
        const text = (await file.text()).replace(/^﻿/, "");
        const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
        const sep = detectDelimiter(lines[0] || ",");
        const hdr = splitLine(lines[0] || "", sep).map(h => h.trim().toLowerCase());
        const idx = k => hdr.indexOf(k);
        for (let i = 1; i < lines.length; i++) {
          const c = splitLine(lines[i], sep);
          entries.push({
            sku: c[idx("sku")] || c[idx("barcode")] || "",
            name: c[idx("name")] || c[idx("item_name")] || c[idx("sku")] || "",
            articleType: c[idx("article_type")] || c[idx("article")] || "DBM",
            mrp: Number(c[idx("mrp")] || c[idx("price")] || 0),
            unit: c[idx("unit")] || "PCS",
            lastUpdated: nowStamp()
          });
        }
      }
      let count = 0;
      for (const e of entries) {
        if (!String(e.sku || "").trim()) continue;
        upsertMrpMaster(e);
        count++;
      }
      renderMrpMasterTable();
      renderPreview();
      showMrpStatus(`MRP Master updated from ${file.name}: ${count} SKUs synced.`);
    } catch (err) {
      showMrpStatus(`MRP Master error: ${err.message}`, true);
    }
  }

  function init() {
    document.addEventListener("pointerdown", (e) => {
      const btn = e.target.closest("button");
      if (!btn || btn.disabled) return;
      btn.classList.remove("btn-clicked");
      void btn.offsetWidth;
      btn.classList.add("btn-clicked");
      setTimeout(() => btn.classList.remove("btn-clicked"), 420);
    });
    document.addEventListener("click", (e) => {
      const btn = e.target.closest("button");
      if (!btn) return;
      if (btn.id === "addRowBtn") { openRowModal("", ""); return; }
      if (btn.id === "closeRowModalBtn" || btn.id === "cancelRowModalBtn") { closeRowModal(); return; }
      if (btn.classList.contains("js-edit-row")) { openRowModal(btn.dataset.rack, btn.dataset.shelf); return; }
      if (btn.classList.contains("js-clear-row")) {
        const rack = (state.racks || []).find(r => r.id === btn.dataset.rack);
        const shelf = rack?.shelves?.find(s => s.id === btn.dataset.shelf);
        if (shelf) shelf.item = null;
        saveWarehouseData(state);
        renderPreview();
      }
    });

    const openPicker = (inputId) => {
      let fi = $(inputId);
      if (!fi) return;
      const fresh = fi.cloneNode(true);
      fi.parentNode.replaceChild(fresh, fi);
      fi = fresh;
      fi.value = "";
      fi.addEventListener("change", () => {
        const f = fi.files?.[0];
        if (!f) return;
        if (inputId === "excelFileInput") handleExcelOnly(f);
        else handleFile(f);
      });
      try {
        if (typeof fi.showPicker === "function") {
          fi.showPicker();
          return;
        }
      } catch {}
      fi.click();
    };
    const triggerExcelPicker = () => openPicker("excelFileInput");
    const triggerFilePicker = () => openPicker("fileInput");
    $("uploadExcelBtn")?.addEventListener("click", triggerExcelPicker);
    $("browseBtn")?.addEventListener("click", triggerFilePicker);

    $("excelFileInput")?.addEventListener("change", () => {
      const f = $("excelFileInput").files?.[0];
      if (f) handleExcelOnly(f);
    });

    $("fileInput")?.addEventListener("change", () => {
      const f = $("fileInput").files?.[0];
      if (f) handleFile(f);
    });

    const dz = $("dropZone");
    dz?.addEventListener("dragover", (e) => { e.preventDefault(); dz.classList.add("dragover"); });
    dz?.addEventListener("dragleave", () => dz.classList.remove("dragover"));
    dz?.addEventListener("drop", (e) => {
      e.preventDefault(); dz.classList.remove("dragover");
      const f = e.dataTransfer.files?.[0];
      if (f) handleFile(f);
    });

    $("rowForm")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const origRackId = $("rowOrigRackId").value;
      const origShelfId = $("rowOrigShelfId").value;
      const plant = $("rowPlant").value.trim() || "Plant 1 - Jaipur";
      const location = $("rowLocation").value.trim() || "Bay 01";
      const zone = $("rowZone").value || "ZONE -A";
      const rackNo = $("rowRackNo").value.trim().toUpperCase();
      const shelfNo = $("rowShelfNo").value.trim().toUpperCase() || "S-01";
      const sku = $("rowSku").value.trim();
      const name = $("rowItemName").value.trim();
      const articleType = $("rowArticle").value || "DBM";
      const capacity = Math.max(1, Number($("rowTotalShelves").value || 6));
      const qty = Math.max(0, Number($("rowQty").value || 0));

    function shelfHasDifferentSku(rack, shelfId, sku) {
      const targetSku = String(sku || "").trim().toUpperCase();
      if (!targetSku || !rack || !Array.isArray(rack.shelves)) return null;
      const existing = rack.shelves.find(s =>
        String(s.id).toUpperCase() === String(shelfId).toUpperCase() &&
        s.item &&
        String(s.item.sku || "").trim().toUpperCase() !== "" &&
        String(s.item.sku || "").trim().toUpperCase() !== targetSku
      );
      return existing ? String(existing.item.sku || "").trim().toUpperCase() : null;
    }

      if (sku) {
        const targetRack = (state.racks || []).find(r => String(r.id).toUpperCase() === rackNo);
        const conflictSku = shelfHasDifferentSku(targetRack, shelfNo, sku);
        if (conflictSku && !(origRackId && origRackId.toUpperCase() === rackNo && origShelfId.toUpperCase() === shelfNo)) {
          showStatus(`Ek shelf (${shelfNo}) mein sirf ek hi SKU aa sakta hai. ${rackNo} / ${shelfNo} mein pehle se "${conflictSku}" hai.`, true);
          return;
        }
      }
      const item = (sku || name) ? { sku: sku || name, name: name || sku, articleType, qty } : null;

      if (origRackId && origShelfId) {
        const oldRack = (state.racks || []).find(r => r.id === origRackId);
        const oldShelf = oldRack?.shelves?.find(s => s.id === origShelfId);
        if (oldRack && oldShelf) {
          if (oldRack.id === rackNo) {
            oldRack.plant = plant; oldRack.location = location; oldRack.zone = zone; oldRack.capacity = capacity;
            oldShelf.id = shelfNo; oldShelf.item = item;
          } else {
            oldRack.shelves = oldRack.shelves.filter(s => s.id !== origShelfId);
            if (!oldRack.shelves.length) state.racks = state.racks.filter(r => r.id !== origRackId);
            upsertRow(state.racks, { plant, location, zone, rackNo, shelfNo, capacity, item });
          }
        }
      } else {
        upsertRow(state.racks, { plant, location, zone, rackNo, shelfNo, capacity, item });
      }
      saveWarehouseData(state);
      closeRowModal();
      showStatus(origRackId ? `Updated ${rackNo} / ${shelfNo}.` : `Added ${rackNo} / ${shelfNo}.`);
      renderPreview();
    });

    $("batchForm")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const count = Number($("batchCount").value);
      const shelves = Number($("batchShelves").value);
      const plants = $("batchPlants").value.split(",").map(s => s.trim()).filter(Boolean);
      const locations = $("batchLocations").value.split(",").map(s => s.trim()).filter(Boolean);
      const zones = $("batchZones").value.split(",").map(s => s.trim().toUpperCase()).filter(Boolean);
      state = generateExcelPreset(count, shelves, plants, locations, zones);
      saveWarehouseData(state);
      showStatus(`Generated ${state.racks.length} racks across ${zones.join(", ")}.`);
      renderPreview();
    });

    $("downloadTemplateBtn")?.addEventListener("click", () => {
      const sample = [
        "plant,location,zone,rack_no,shelf_no,sku,article_type,item_name,total_shelves_capacity,physical_qty",
        "Plant 1 - Jaipur,Bay 01,ZONE -A,R-001,S-01,SKU-CWR-10,DBM,Copper Wire 10mm,6,45",
        "Plant 1 - Jaipur,Bay 01,ZONE -B,R-002,S-01,SKU-PVC-25,NON_BM,PVC Conduit,6,20",
        "Plant 2 - Pune,Bay 02,ZONE -C,R-003,S-01,SKU-LED-100,TOS,LED Floodlight,6,12"
      ].join("\n");
      downloadBlob(new Blob([sample], { type: "text/csv;charset=utf-8;" }), "racktrack-upload-template.csv");
    });

    const ps = $("previewSearch");
    $("previewSearchBtn")?.addEventListener("click", () => { previewQuery = ps?.value || ""; renderPreview(); });
    ps?.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); previewQuery = ps.value; renderPreview(); } });

    $("addMasterUploadBtn")?.addEventListener("click", () => openMasterUploadModal(""));
    $("closeMasterUploadModalBtn")?.addEventListener("click", closeMasterUploadModal);
    $("cancelMasterUploadModalBtn")?.addEventListener("click", closeMasterUploadModal);
    $("masterUploadSearch")?.addEventListener("input", (e) => { masterUploadQuery = e.target.value || ""; renderMasterUploadTable(); });
    $("masterUploadForm")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const orig = ($("muOrigCode").value || "").trim().toUpperCase();
      const barcode = ($("muBarcode").value || "").trim().toUpperCase();
      if (!barcode) return;
      if (orig && orig !== barcode) deleteBarcodeMaster(orig);
      upsertBarcodeMaster({
        barcode,
        name: ($("muName").value || barcode).trim(),
        articleType: $("muArticle").value || "DBM",
        unit: ($("muUnit").value || "PCS").trim().toUpperCase(),
        defaultQty: Math.max(0, Number($("muQty").value || 0)),
        notes: ($("muNotes").value || "").trim()
      });
      closeMasterUploadModal();
      renderMasterUploadTable();
      showStatus(`Saved Barcode Master: ${barcode}`);
    });
    $("masterUploadBody")?.addEventListener("click", (e) => {
      const editBtn = e.target.closest(".js-mu-edit");
      if (editBtn) { openMasterUploadModal(editBtn.dataset.code); return; }
      const delBtn = e.target.closest(".js-mu-del");
      if (delBtn) {
        const code = delBtn.dataset.code;
        if (confirm(`Delete barcode master "${code}"?`)) {
          deleteBarcodeMaster(code);
          renderMasterUploadTable();
          showStatus(`Deleted Barcode Master: ${code}`);
        }
      }
    });
    $("exportMasterUploadCsvBtn")?.addEventListener("click", () => {
      const list = loadBarcodeMaster();
      const rows = [["barcode", "item_name", "article_type", "unit", "default_qty", "notes"], ...list.map(m => [m.barcode, m.name, m.articleType, m.unit || "PCS", String(m.defaultQty ?? 0), m.notes || ""])];
      const csv = rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
      downloadBlob(new Blob([csv], { type: "text/csv;charset=utf-8;" }), "scanned-barcode-master-report.csv");
    });
    renderMasterUploadTable();

    $("uploadMrpMasterBtn")?.addEventListener("click", () => {
      const fi = $("mrpMasterFileInput");
      if (!fi) return;
      fi.value = "";
      fi.click();
    });
    $("mrpMasterFileInput")?.addEventListener("change", () => {
      const f = $("mrpMasterFileInput").files?.[0];
      if (f) handleMrpMasterFile(f);
    });
    $("downloadMrpTemplateBtn")?.addEventListener("click", () => {
      const sample = [
        "sku,name,article_type,mrp,unit",
        "SKU-CWR-10,Copper Wire 10mm,DBM,1450,ROLL",
        "SKU-PVC-25,PVC Conduit 25mm,NON_BM,320,PCS",
        "SKU-LED-100,LED Floodlight 100W,TOS,2850,BOX"
      ].join("\n");
      downloadBlob(new Blob([sample], { type: "text/csv;charset=utf-8;" }), "racktrack-mrp-master-template.csv");
    });
    $("addMrpMasterBtn")?.addEventListener("click", () => openMrpMasterModal(""));
    $("closeMrpMasterModalBtn")?.addEventListener("click", closeMrpMasterModal);
    $("cancelMrpMasterModalBtn")?.addEventListener("click", closeMrpMasterModal);
    $("mrpMasterSearch")?.addEventListener("input", (e) => { mrpMasterQuery = e.target.value || ""; renderMrpMasterTable(); });
    $("mrpMasterForm")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const orig = ($("mrpOrigSku").value || "").trim().toUpperCase();
      const sku = ($("mrpSku").value || "").trim().toUpperCase();
      if (!sku) return;
      if (orig && orig !== sku) deleteMrpMaster(orig);
      upsertMrpMaster({
        sku,
        name: ($("mrpName").value || sku).trim(),
        articleType: $("mrpArticle").value || "DBM",
        mrp: Math.max(0, Number($("mrpValue").value || 0)),
        unit: ($("mrpUnit").value || "PCS").trim().toUpperCase(),
        lastUpdated: nowStamp()
      });
      closeMrpMasterModal();
      renderMrpMasterTable();
      renderPreview();
      showStatus(`Saved MRP Master: ${sku}`);
    });
    $("mrpMasterBody")?.addEventListener("click", (e) => {
      const editBtn = e.target.closest(".js-mrp-edit");
      if (editBtn) { openMrpMasterModal(editBtn.dataset.sku); return; }
      const delBtn = e.target.closest(".js-mrp-del");
      if (delBtn) {
        const sku = delBtn.dataset.sku;
        if (confirm(`Delete MRP master "${sku}"?`)) {
          deleteMrpMaster(sku);
          renderMrpMasterTable();
          renderPreview();
          showStatus(`Deleted MRP Master: ${sku}`);
        }
      }
    });
    $("exportMrpMasterCsvBtn")?.addEventListener("click", () => {
      const list = loadMrpMaster();
      const rows = [["sku", "name", "article_type", "mrp", "unit", "last_updated"], ...list.map(m => [m.sku, m.name, m.articleType, String(m.mrp ?? 0), m.unit || "PCS", m.lastUpdated || ""])];
      const csv = rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
      downloadBlob(new Blob([csv], { type: "text/csv;charset=utf-8;" }), "racktrack-mrp-master.csv");
    });
    renderMrpMasterTable();

    renderPreview();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
