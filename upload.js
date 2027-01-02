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


;(function () {
  if (window.__rtUploadEanColV101) return;
  window.__rtUploadEanColV101 = true;

  var EAN_MAP_KEY = "rt_c9_upload_ean_map_v101";

  function loadMap() {
    try {
      var raw = window.__rtSafeStorage ? window.__rtSafeStorage.get(EAN_MAP_KEY) : localStorage.getItem(EAN_MAP_KEY);
      var obj = raw ? JSON.parse(raw) : {};
      return (obj && typeof obj === "object") ? obj : {};
    } catch (e) {
      return {};
    }
  }

  function saveMap(obj) {
    try {
      var raw = JSON.stringify(obj);
      if (window.__rtSafeStorage) window.__rtSafeStorage.set(EAN_MAP_KEY, raw);
      else localStorage.setItem(EAN_MAP_KEY, raw);
    } catch (e) {}
  }

  function rowKey(tr, cells) {
    var rack = (cells[3] || "").trim();
    var shelf = (cells[4] || "").trim();
    var sku = (cells[5] || "").trim();
    return (rack + "|" + shelf + "|" + sku).toUpperCase();
  }

  function addEanColumnToUploadTable() {
    // Update visible "Columns: ..." hint line if present
    document.querySelectorAll("p, div, span").forEach(function (el) {
      if (el.children.length === 0 && /Columns:\s*plant,\s*location,\s*zone,\s*rack_no/i.test(el.textContent || "")) {
        if (!/ean_number/i.test(el.textContent)) {
          el.textContent = (el.textContent || "").trim() + ", ean_number";
        }
      }
    });

    var tables = Array.from(document.querySelectorAll("table"));
    var targetTable = null;
    for (var i = 0; i < tables.length; i++) {
      var txt = (tables[i].textContent || "").toUpperCase();
      if (txt.indexOf("RACK NO") !== -1 && txt.indexOf("SKU") !== -1 && txt.indexOf("PHYSICAL QTY") !== -1) {
        targetTable = tables[i];
        break;
      }
    }
    if (!targetTable) return;

    var theadRow = targetTable.querySelector("thead tr");
    if (!theadRow) return;

    var ths = Array.from(theadRow.children);
    var skuIdx = ths.findIndex(function (th) { return /^sku$/i.test((th.textContent || "").trim()); });
    if (skuIdx === -1) skuIdx = 5;

    var existingEanIdx = ths.findIndex(function (th) { return /ean/i.test((th.textContent || "").trim()); });
    if (existingEanIdx === -1) {
      var th = document.createElement("th");
      th.id = "rtUploadEanColHeader";
      th.textContent = "EAN NUMBER";
      var refTh = ths[skuIdx + 1] || null;
      theadRow.insertBefore(th, refTh);
      existingEanIdx = skuIdx + 1;
    }

    var map = loadMap();
    var tbody = targetTable.querySelector("tbody");
    if (!tbody) return;

    Array.from(tbody.querySelectorAll("tr")).forEach(function (tr) {
      if (tr.querySelector("td[colspan]")) return;
      if (tr.querySelector(".rt-upload-ean-cell")) return;

      var cells = Array.from(tr.children).map(function (td) { return (td.textContent || "").trim(); });
      var key = rowKey(tr, cells);
      var savedVal = (key && map[key]) || "";

      var td = document.createElement("td");
      td.className = "rt-upload-ean-cell";
      var inp = document.createElement("input");
      inp.type = "text";
      inp.className = "rt-upload-ean-input";
      inp.placeholder = "Enter EAN";
      inp.value = savedVal;
      inp.setAttribute("data-rt-ean-key", key);
      inp.addEventListener("input", function () {
        var m = loadMap();
        m[key] = inp.value.trim();
        saveMap(m);
      });
      td.appendChild(inp);

      var refTd = tr.children[existingEanIdx] || null;
      tr.insertBefore(td, refTd);
    });
  }

  function init() {
    addEanColumnToUploadTable();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () { setTimeout(init, 180); });
  } else {
    setTimeout(init, 180);
  }
  setTimeout(init, 700);
  setTimeout(init, 1600);

  if (typeof MutationObserver !== "undefined") {
    var obs = new MutationObserver(function () {
      setTimeout(addEanColumnToUploadTable, 80);
    });
    if (document.body) obs.observe(document.body, { childList: true, subtree: true });
  }
})();



;(function () {
  if (window.__rtMatRemoveStockV102) return;
  window.__rtMatRemoveStockV102 = true;

  function removeMaterialMasterStockColumn() {
    var tables = Array.from(document.querySelectorAll("table"));
    tables.forEach(function (tbl) {
      var headRow = tbl.querySelector("thead tr");
      if (!headRow) return;
      var ths = Array.from(headRow.children);
      var headerText = ths.map(function (th) { return (th.textContent || "").trim().toUpperCase(); });
      var hasMatMarker = headerText.some(function (t) {
        return t.indexOf("EAN") !== -1 || t.indexOf("PART OF DBM") !== -1 || t.indexOf("MATERIAL CODE") !== -1;
      });
      if (!hasMatMarker) return;

      var stockIdx = headerText.findIndex(function (t) { return /^STOCK$/.test(t); });
      if (stockIdx === -1) return;

      var th = ths[stockIdx];
      if (th) {
        th.setAttribute("data-rt-mat-stock-col", "1");
        th.style.setProperty("display", "none", "important");
      }

      var tbody = tbl.querySelector("tbody");
      if (!tbody) return;
      Array.from(tbody.querySelectorAll("tr")).forEach(function (tr) {
        if (tr.querySelector("td[colspan]")) return;
        var td = tr.children[stockIdx];
        if (td) {
          td.setAttribute("data-rt-mat-stock-cell", "1");
          td.style.setProperty("display", "none", "important");
        }
      });
    });
  }

  function init() {
    removeMaterialMasterStockColumn();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () { setTimeout(init, 160); });
  } else {
    setTimeout(init, 160);
  }
  setTimeout(init, 700);
  setTimeout(init, 1600);

  if (typeof MutationObserver !== "undefined") {
    var obs = new MutationObserver(function () {
      setTimeout(removeMaterialMasterStockColumn, 80);
    });
    if (document.body) obs.observe(document.body, { childList: true, subtree: true });
  }
})();



;(function () {
  if (window.__rtMatActionFixV103) return;
  window.__rtMatActionFixV103 = true;

  function fixMaterialMasterActionLayout() {
    var tables = Array.from(document.querySelectorAll("table"));
    tables.forEach(function (tbl) {
      var headRow = tbl.querySelector("thead tr");
      if (!headRow) return;
      var ths = Array.from(headRow.children);
      var headers = ths.map(function (th) { return (th.textContent || "").trim().toUpperCase(); });
      var isMat = headers.some(function (h) { return h.indexOf("EAN") !== -1 || h.indexOf("PART OF DBM") !== -1; });
      if (!isMat) return;

      tbl.setAttribute("data-rt-mat-table", "1");

      // Ensure STOCK column stays hidden
      var stockIdx = headers.findIndex(function (h) { return /^STOCK$/.test(h); });
      if (stockIdx !== -1) {
        ths[stockIdx].style.setProperty("display", "none", "important");
      }

      var actionIdx = headers.findIndex(function (h) { return /^ACTION/.test(h); });
      if (actionIdx === -1) return;

      var tbody = tbl.querySelector("tbody");
      if (!tbody) return;

      Array.from(tbody.querySelectorAll("tr")).forEach(function (tr) {
        if (tr.querySelector("td[colspan]")) return;
        if (stockIdx !== -1 && tr.children[stockIdx]) {
          tr.children[stockIdx].style.setProperty("display", "none", "important");
        }

        var tds = Array.from(tr.children);
        // Find buttons (Edit/Delete) wherever they shifted (often in td after ACTION)
        var actionButtons = [];
        tds.forEach(function (td) {
          var btns = Array.from(td.querySelectorAll("button"));
          btns.forEach(function (b) {
            var bt = (b.textContent || "").trim().toLowerCase();
            if (bt === "edit" || bt === "delete" || bt === "clear") {
              actionButtons.push(b);
            }
          });
        });

        // Remove extra trailing empty cells beyond header count
        while (tr.children.length > ths.length) {
          var last = tr.lastElementChild;
          if (last && !(last.textContent || "").trim() && !last.querySelector("button, input")) {
            last.remove();
          } else {
            break;
          }
        }

        // Pad missing cells up to actionIdx
        while (tr.children.length <= actionIdx) {
          tr.appendChild(document.createElement("td"));
        }

        var targetTd = tr.children[actionIdx];
        if (actionButtons.length) {
          var wrap = targetTd.querySelector(".rt-mat-action-wrap");
          if (!wrap) {
            wrap = document.createElement("div");
            wrap.className = "rt-mat-action-wrap";
            targetTd.innerHTML = "";
            targetTd.appendChild(wrap);
          }
          actionButtons.forEach(function (b) {
            if (b.parentElement !== wrap) wrap.appendChild(b);
          });
        }

        // Hide any stray extra column after ACTION
        for (var i = actionIdx + 1; i < tr.children.length; i++) {
          var extraTd = tr.children[i];
          if (!(extraTd.textContent || "").trim() && !extraTd.querySelector("input")) {
            extraTd.style.setProperty("display", "none", "important");
          }
        }
      });

      // Also hide stray header after ACTION if empty
      for (var hIdx = actionIdx + 1; hIdx < ths.length; hIdx++) {
        if (!(ths[hIdx].textContent || "").trim()) {
          ths[hIdx].style.setProperty("display", "none", "important");
        }
      }
    });
  }

  function init() {
    fixMaterialMasterActionLayout();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () { setTimeout(init, 160); });
  } else {
    setTimeout(init, 160);
  }
  setTimeout(init, 650);
  setTimeout(init, 1500);

  if (typeof MutationObserver !== "undefined") {
    var obs = new MutationObserver(function () {
      setTimeout(fixMaterialMasterActionLayout, 80);
    });
    if (document.body) obs.observe(document.body, { childList: true, subtree: true });
  }
})();



;(function () {
  if (window.__rtUploadReadonlyV104) return;
  window.__rtUploadReadonlyV104 = true;

  var EAN_MAP_KEY = "rt_c9_upload_ean_map_v101";
  var activeEditRow = null;

  function loadMap() {
    try {
      var raw = window.__rtSafeStorage ? window.__rtSafeStorage.get(EAN_MAP_KEY) : localStorage.getItem(EAN_MAP_KEY);
      var obj = raw ? JSON.parse(raw) : {};
      return (obj && typeof obj === "object") ? obj : {};
    } catch (e) {
      return {};
    }
  }

  function saveMap(obj) {
    try {
      var raw = JSON.stringify(obj);
      if (window.__rtSafeStorage) window.__rtSafeStorage.set(EAN_MAP_KEY, raw);
      else localStorage.setItem(EAN_MAP_KEY, raw);
    } catch (e) {}
  }

  function findUploadTable() {
    var tables = Array.from(document.querySelectorAll("table"));
    for (var i = 0; i < tables.length; i++) {
      var txt = (tables[i].textContent || "").toUpperCase();
      if (txt.indexOf("RACK NO") !== -1 && txt.indexOf("SKU") !== -1 && txt.indexOf("PHYSICAL QTY") !== -1) {
        return tables[i];
      }
    }
    return null;
  }

  function lockRowsReadOnly() {
    var tbl = findUploadTable();
    if (!tbl) return;
    tbl.setAttribute("data-rt-upload-readonly", "1");

    var tbody = tbl.querySelector("tbody");
    if (!tbody) return;

    Array.from(tbody.querySelectorAll("tr")).forEach(function (tr) {
      if (tr.querySelector("td[colspan]")) return;
      var isEditing = tr.getAttribute("data-rt-row-editing") === "1";

      tr.removeAttribute("contenteditable");
      Array.from(tr.children).forEach(function (td) {
        if (!isEditing) {
          td.removeAttribute("contenteditable");
          if (td.getAttribute("data-rt-was-ce") === "1") {
            td.setAttribute("data-rt-locked-ce", "1");
          }
        }
        td.querySelectorAll("input:not(.rt-upload-ean-input), select, textarea").forEach(function (ctrl) {
          if (!isEditing) {
            ctrl.setAttribute("disabled", "disabled");
            ctrl.setAttribute("readonly", "readonly");
          } else {
            ctrl.removeAttribute("disabled");
            ctrl.removeAttribute("readonly");
          }
        });
      });

      var eanInp = tr.querySelector(".rt-upload-ean-input");
      if (eanInp) {
        if (isEditing) {
          eanInp.removeAttribute("readonly");
        } else {
          eanInp.setAttribute("readonly", "readonly");
        }
      }
    });
  }

  function openEditModalForRow(tr) {
    if (!tr) return;
    activeEditRow = tr;
    var cells = Array.from(tr.children);
    var eanInp = tr.querySelector(".rt-upload-ean-input");
    var eanVal = eanInp ? eanInp.value : (cells[6] ? cells[6].textContent.trim() : "");
    var skuVal = cells[5] ? cells[5].textContent.trim() : "";
    var capVal = cells[9] ? cells[9].textContent.trim() : "";
    var physVal = cells[10] ? cells[10].textContent.trim() : "";

    var modal = document.getElementById("rtUploadEditModal");
    if (!modal) {
      modal = document.createElement("div");
      modal.id = "rtUploadEditModal";
      modal.innerHTML =
        '<div style="width:100%;max-width:400px;background:#0b1322;border:1px solid #2a4163;border-radius:12px;padding:18px;color:#f8fafc;display:flex;flex-direction:column;gap:12px;">' +
          '<div style="display:flex;align-items:center;justify-content:space-between;">' +
            '<strong style="font-size:15px;">Edit Row</strong>' +
            '<button id="rtUpEditCancel" type="button" style="padding:4px 10px;border-radius:7px;border:1px solid #475569;background:#1e293b;color:#fff;cursor:pointer;">Cancel</button>' +
          '</div>' +
          '<label style="display:flex;flex-direction:column;gap:4px;font-size:12px;color:#cbd5e1;">SKU' +
            '<input id="rtUpEditSku" type="text" style="padding:8px 10px;border-radius:8px;border:1px solid #334155;background:#060d18;color:#f8fafc;" />' +
          '</label>' +
          '<label style="display:flex;flex-direction:column;gap:4px;font-size:12px;color:#cbd5e1;">EAN Number' +
            '<input id="rtUpEditEan" type="text" style="padding:8px 10px;border-radius:8px;border:1px solid #334155;background:#060d18;color:#f8fafc;" />' +
          '</label>' +
          '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">' +
            '<label style="display:flex;flex-direction:column;gap:4px;font-size:12px;color:#cbd5e1;">Capacity' +
              '<input id="rtUpEditCap" type="text" style="padding:8px 10px;border-radius:8px;border:1px solid #334155;background:#060d18;color:#f8fafc;" />' +
            '</label>' +
            '<label style="display:flex;flex-direction:column;gap:4px;font-size:12px;color:#cbd5e1;">Physical Qty' +
              '<input id="rtUpEditPhys" type="text" style="padding:8px 10px;border-radius:8px;border:1px solid #334155;background:#060d18;color:#f8fafc;" />' +
            '</label>' +
          '</div>' +
          '<button id="rtUpEditSave" type="button" style="padding:9px 14px;border-radius:8px;border:1px solid #16a34a;background:#15803d;color:#fff;font-weight:700;cursor:pointer;">Save Changes</button>' +
        '</div>';
      document.body.appendChild(modal);
    }

    document.getElementById("rtUpEditSku").value = skuVal;
    document.getElementById("rtUpEditEan").value = eanVal;
    document.getElementById("rtUpEditCap").value = capVal;
    document.getElementById("rtUpEditPhys").value = physVal;
    modal.classList.add("is-open");
  }

  document.addEventListener("click", function (e) {
    var t = e.target;
    if (!t || !t.closest) return;

    var tbl = findUploadTable();
    if (tbl && tbl.contains(t)) {
      var btn = t.closest("button");
      if (btn && /^edit$/i.test((btn.textContent || "").trim())) {
        e.preventDefault();
        if (typeof e.stopImmediatePropagation === "function") e.stopImmediatePropagation();
        var tr = btn.closest("tr");
        openEditModalForRow(tr);
        return;
      }
      var trCell = t.closest("tbody tr");
      if (trCell && trCell.getAttribute("data-rt-row-editing") !== "1" && !btn) {
        // Prevent accidental inline editing on row click
        if (t.tagName === "INPUT" || t.getAttribute("contenteditable")) {
          e.preventDefault();
        }
      }
    }

    if (t.closest("#rtUpEditCancel")) {
      e.preventDefault();
      var m = document.getElementById("rtUploadEditModal");
      if (m) m.classList.remove("is-open");
      activeEditRow = null;
      return;
    }

    if (t.closest("#rtUpEditSave")) {
      e.preventDefault();
      if (activeEditRow) {
        var cells = Array.from(activeEditRow.children);
        var skuNew = document.getElementById("rtUpEditSku").value.trim();
        var eanNew = document.getElementById("rtUpEditEan").value.trim();
        var capNew = document.getElementById("rtUpEditCap").value.trim();
        var physNew = document.getElementById("rtUpEditPhys").value.trim();

        if (cells[5]) cells[5].textContent = skuNew;
        var eanInp = activeEditRow.querySelector(".rt-upload-ean-input");
        if (eanInp) {
          eanInp.value = eanNew;
          var key = eanInp.getAttribute("data-rt-ean-key");
          if (key) {
            var map = loadMap();
            map[key] = eanNew;
            saveMap(map);
          }
        }
        if (cells[9]) cells[9].textContent = capNew;
        if (cells[10]) cells[10].textContent = physNew;
      }
      var m2 = document.getElementById("rtUploadEditModal");
      if (m2) m2.classList.remove("is-open");
      activeEditRow = null;
      lockRowsReadOnly();
    }
  }, true);

  document.addEventListener("keydown", function (e) {
    var tbl = findUploadTable();
    if (!tbl || !tbl.contains(e.target)) return;
    var tr = e.target.closest && e.target.closest("tbody tr");
    if (tr && tr.getAttribute("data-rt-row-editing") !== "1") {
      if (e.target.tagName === "INPUT" || e.target.getAttribute("contenteditable")) {
        e.preventDefault();
      }
    }
  }, true);

  function init() {
    lockRowsReadOnly();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () { setTimeout(init, 200); });
  } else {
    setTimeout(init, 200);
  }
  setTimeout(init, 800);
  setTimeout(init, 1800);

  if (typeof MutationObserver !== "undefined") {
    var obs = new MutationObserver(function () {
      setTimeout(lockRowsReadOnly, 90);
    });
    if (document.body) obs.observe(document.body, { childList: true, subtree: true });
  }
})();



;(function () {
  if (window.__rtUploadAddCsvV105) return;
  window.__rtUploadAddCsvV105 = true;

  var EAN_MAP_KEY = "rt_c9_upload_ean_map_v101";

  function loadMap() {
    try {
      var raw = window.__rtSafeStorage ? window.__rtSafeStorage.get(EAN_MAP_KEY) : localStorage.getItem(EAN_MAP_KEY);
      var obj = raw ? JSON.parse(raw) : {};
      return (obj && typeof obj === "object") ? obj : {};
    } catch (e) {
      return {};
    }
  }

  function saveMap(obj) {
    try {
      var raw = JSON.stringify(obj);
      if (window.__rtSafeStorage) window.__rtSafeStorage.set(EAN_MAP_KEY, raw);
      else localStorage.setItem(EAN_MAP_KEY, raw);
    } catch (e) {}
  }

  function csvEscape(v) {
    var s = String(v == null ? "" : v);
    if (/[",\n\r]/.test(s)) {
      return '"' + s.replace(/"/g, '""') + '"';
    }
    return s;
  }

  function findUploadTable() {
    var tables = Array.from(document.querySelectorAll("table"));
    for (var i = 0; i < tables.length; i++) {
      var txt = (tables[i].textContent || "").toUpperCase();
      if (txt.indexOf("RACK NO") !== -1 && txt.indexOf("SKU") !== -1 && txt.indexOf("PHYSICAL QTY") !== -1) {
        return tables[i];
      }
    }
    return null;
  }

  function getTableHeaders(tbl) {
    var ths = tbl && tbl.querySelector("thead tr") ? Array.from(tbl.querySelector("thead tr").children) : [];
    return ths.map(function (th) { return (th.textContent || "").trim(); });
  }

  function openAddModal() {
    var tbl = findUploadTable();
    var headers = tbl ? getTableHeaders(tbl) : [
      "PLANT", "LOCATION", "ZONE", "RACK NO", "SHEVELS NO", "SKU",
      "EAN NUMBER", "ARTICLE", "MRP", "TOTAL QTY CAPACITY IN RACKS", "PHYSICAL QTY", "LAST UPDATE"
    ];

    var modal = document.getElementById("rtUploadAddModal");
    if (!modal) {
      modal = document.createElement("div");
      modal.id = "rtUploadAddModal";
      modal.innerHTML =
        '<div id="rtUploadAddCard">' +
          '<div style="display:flex;align-items:center;justify-content:space-between;">' +
            '<strong style="font-size:15px;">+ Add Data (Revised Table)</strong>' +
            '<button id="rtUpAddCancel" type="button" style="padding:4px 10px;border-radius:7px;border:1px solid #475569;background:#1e293b;color:#fff;cursor:pointer;">Close</button>' +
          '</div>' +
          '<form id="rtUpAddForm" style="display:flex;flex-direction:column;gap:12px;">' +
            '<div id="rtUpAddFields" class="rt-up-grid"></div>' +
            '<div style="display:flex;justify-content:flex-end;gap:8px;">' +
              '<button id="rtUpAddSave" type="submit" style="padding:9px 16px;border-radius:8px;border:1px solid #16a34a;background:#15803d;color:#fff;font-weight:700;cursor:pointer;">Add Row</button>' +
            '</div>' +
          '</form>' +
        '</div>';
      document.body.appendChild(modal);
    }

    var fieldsWrap = document.getElementById("rtUpAddFields");
    if (fieldsWrap) {
      var editableHeaders = headers.filter(function (h) { return !/^action$/i.test(h) && h !== ""; });
      fieldsWrap.innerHTML = editableHeaders.map(function (h, idx) {
        var isLastUpdate = /last\s*update/i.test(h);
        var nowStr = new Date().toISOString().slice(0, 16).replace("T", " ");
        var defVal = isLastUpdate ? nowStr : "";
        return '<label class="rt-up-field">' + h +
          '<input type="text" data-rt-add-idx="' + idx + '" data-rt-add-label="' + h.replace(/"/g, "&quot;") + '" value="' + defVal + '" placeholder="Enter ' + h + '" />' +
        '</label>';
      }).join("");
    }

    modal.classList.add("is-open");
  }

  function addRowFromModal() {
    var tbl = findUploadTable();
    if (!tbl) return;
    var tbody = tbl.querySelector("tbody");
    if (!tbody) return;

    var headers = getTableHeaders(tbl);
    var inputs = Array.from(document.querySelectorAll("#rtUpAddFields input[data-rt-add-label]"));
    var valuesByLabel = {};
    inputs.forEach(function (inp) {
      valuesByLabel[(inp.getAttribute("data-rt-add-label") || "").toUpperCase()] = inp.value.trim();
    });

    var tr = document.createElement("tr");
    headers.forEach(function (h) {
      var td = document.createElement("td");
      var hu = h.toUpperCase();
      if (/^action$/i.test(h)) {
        td.innerHTML = '<div class="rt-mat-action-wrap"><button type="button" class="btn-edit">Edit</button><button type="button" class="btn-delete">Clear</button></div>';
      } else if (/ean/i.test(hu)) {
        var rack = valuesByLabel["RACK NO"] || "";
        var shelf = valuesByLabel["SHEVELS NO"] || valuesByLabel["SHELVES NO"] || "";
        var sku = valuesByLabel["SKU"] || "";
        var key = (rack + "|" + shelf + "|" + sku).toUpperCase();
        var eanVal = valuesByLabel[hu] || "";
        if (key && eanVal) {
          var map = loadMap();
          map[key] = eanVal;
          saveMap(map);
        }
        td.className = "rt-upload-ean-cell";
        var inp = document.createElement("input");
        inp.type = "text";
        inp.className = "rt-upload-ean-input";
        inp.readOnly = true;
        inp.value = eanVal;
        inp.setAttribute("data-rt-ean-key", key);
        td.appendChild(inp);
      } else {
        td.textContent = valuesByLabel[hu] || "";
      }
      tr.appendChild(td);
    });

    tbody.insertBefore(tr, tbody.firstChild);
    var modal = document.getElementById("rtUploadAddModal");
    if (modal) modal.classList.remove("is-open");
  }

  function buildUpdatedCsvText() {
    var tbl = findUploadTable();
    if (!tbl) return "";
    var headers = getTableHeaders(tbl);
    var colMap = headers.map(function (h, i) { return { h: h, i: i }; }).filter(function (x) {
      return !/^action$/i.test(x.h) && x.h !== "";
    });

    var lines = [colMap.map(function (x) { return csvEscape(x.h); }).join(",")];
    var tbody = tbl.querySelector("tbody");
    if (!tbody) return lines.join("\n");

    Array.from(tbody.querySelectorAll("tr")).forEach(function (tr) {
      if (tr.querySelector("td[colspan]")) return;
      var rowVals = colMap.map(function (x) {
        var td = tr.children[x.i];
        if (!td) return "";
        var inp = td.querySelector("input.rt-upload-ean-input");
        if (inp) return inp.value.trim();
        return (td.textContent || "").trim();
      });
      lines.push(rowVals.map(csvEscape).join(","));
    });

    return lines.join("\n");
  }

  function triggerCsvDownload(csvText) {
    if (!csvText) return;
    var blob = new Blob([csvText], { type: "text/csv;charset=utf-8;" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = "racktrack_upload_revised_ean.csv";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  document.addEventListener("click", function (e) {
    var t = e.target;
    if (!t || !t.closest) return;

    var btn = t.closest("button, a");
    if (btn && !btn.closest("#rtUploadAddModal")) {
      var txt = (btn.textContent || "").replace(/\s+/g, " ").trim();
      if (/^\+\s*add\s*data$/i.test(txt)) {
        e.preventDefault();
        if (typeof e.stopImmediatePropagation === "function") e.stopImmediatePropagation();
        openAddModal();
        return;
      }
      if (/download\s*csv/i.test(txt)) {
        e.preventDefault();
        if (typeof e.stopImmediatePropagation === "function") e.stopImmediatePropagation();
        triggerCsvDownload(buildUpdatedCsvText());
        return;
      }
    }

    if (t.closest("#rtUpAddCancel")) {
      e.preventDefault();
      var m = document.getElementById("rtUploadAddModal");
      if (m) m.classList.remove("is-open");
    }
  }, true);

  document.addEventListener("submit", function (e) {
    if (e.target && e.target.id === "rtUpAddForm") {
      e.preventDefault();
      addRowFromModal();
    }
  }, true);
})();



;(function () {
  if (window.__rtMatMrpColV106) return;
  window.__rtMatMrpColV106 = true;

  var MRP_KEY = "rt_c9_mat_master_mrp_v106";
  var editingRow = null;
  var editingKey = "";

  function loadMrpMap() {
    try {
      var raw = window.__rtSafeStorage ? window.__rtSafeStorage.get(MRP_KEY) : localStorage.getItem(MRP_KEY);
      var obj = raw ? JSON.parse(raw) : {};
      return (obj && typeof obj === "object") ? obj : {};
    } catch (e) {
      return {};
    }
  }

  function saveMrpMap(obj) {
    try {
      var raw = JSON.stringify(obj);
      if (window.__rtSafeStorage) window.__rtSafeStorage.set(MRP_KEY, raw);
      else localStorage.setItem(MRP_KEY, raw);
    } catch (e) {}
  }

  function formatMrp(val) {
    var s = String(val == null ? "" : val).trim();
    if (!s) return "";
    if (/^[₹$]/.test(s)) return s;
    var n = Number(s.replace(/,/g, ""));
    if (!isNaN(n) && isFinite(n)) {
      return "₹" + n.toLocaleString("en-IN");
    }
    return s;
  }

  function findMaterialMasterTable() {
    var tables = Array.from(document.querySelectorAll("table"));
    for (var i = 0; i < tables.length; i++) {
      var headRow = tables[i].querySelector("thead tr");
      if (!headRow) continue;
      var headers = Array.from(headRow.children).map(function (th) {
        return (th.textContent || "").trim().toUpperCase();
      });
      var hasEan = headers.some(function (h) { return h.indexOf("EAN") !== -1; });
      var hasMat = headers.some(function (h) { return h.indexOf("MATERIAL CODE") !== -1 || h.indexOf("PART OF DBM") !== -1; });
      if (hasEan && hasMat) return tables[i];
    }
    return null;
  }

  function getRowKey(tr) {
    var cells = Array.from(tr.children).map(function (td) { return (td.textContent || "").trim(); });
    var ean = cells[0] || "";
    var code = cells[1] || "";
    return (ean + "|" + code).toUpperCase();
  }

  function ensureMrpColumn() {
    var tbl = findMaterialMasterTable();
    if (!tbl) return;
    var headRow = tbl.querySelector("thead tr");
    if (!headRow) return;

    var ths = Array.from(headRow.children);
    var headers = ths.map(function (th) { return (th.textContent || "").trim().toUpperCase(); });
    var actionIdx = headers.findIndex(function (h) { return /^ACTION/.test(h); });
    if (actionIdx === -1) actionIdx = ths.length;

    var existingMrpIdx = headers.findIndex(function (h) { return /^MRP$/.test(h); });
    if (existingMrpIdx === -1) {
      var th = document.createElement("th");
      th.id = "rtMatMrpColHeader";
      th.textContent = "MRP";
      headRow.insertBefore(th, ths[actionIdx] || null);
      existingMrpIdx = actionIdx;
    }

    var map = loadMrpMap();
    var tbody = tbl.querySelector("tbody");
    if (!tbody) return;

    Array.from(tbody.querySelectorAll("tr")).forEach(function (tr) {
      if (tr.querySelector("td[colspan]")) return;
      var key = getRowKey(tr);
      var td = tr.querySelector("td.rt-mat-mrp-cell");
      if (!td) {
        td = document.createElement("td");
        td.className = "rt-mat-mrp-cell";
        var refTd = tr.children[existingMrpIdx] || null;
        tr.insertBefore(td, refTd);
      }
      var val = map[key] || td.getAttribute("data-mrp-raw") || "";
      td.setAttribute("data-mrp-raw", val);
      td.innerHTML = '<span class="rt-mat-mrp-val">' + (val ? formatMrp(val) : "—") + '</span>';
    });
  }

  function openMrpModal(tr, isNew) {
    var modal = document.getElementById("rtMatMrpModal");
    if (!modal) {
      modal = document.createElement("div");
      modal.id = "rtMatMrpModal";
      modal.innerHTML =
        '<div style="width:100%;max-width:380px;background:#0b1322;border:1px solid #2a4163;border-radius:12px;padding:18px;color:#f8fafc;display:flex;flex-direction:column;gap:12px;">' +
          '<div style="display:flex;align-items:center;justify-content:space-between;">' +
            '<strong id="rtMatMrpTitle" style="font-size:15px;">Material MRP</strong>' +
            '<button id="rtMatMrpCancel" type="button" style="padding:4px 10px;border-radius:7px;border:1px solid #475569;background:#1e293b;color:#fff;cursor:pointer;">Close</button>' +
          '</div>' +
          '<div id="rtMatMrpMeta" style="font-size:12px;color:#94a3b8;"></div>' +
          '<label style="display:flex;flex-direction:column;gap:4px;font-size:12px;color:#cbd5e1;">MRP (₹)' +
            '<input id="rtMatMrpInput" type="text" placeholder="e.g. 499" style="padding:9px 10px;border-radius:8px;border:1px solid #334155;background:#060d18;color:#f8fafc;" />' +
          '</label>' +
          '<button id="rtMatMrpSave" type="button" style="padding:9px 14px;border-radius:8px;border:1px solid #16a34a;background:#15803d;color:#fff;font-weight:700;cursor:pointer;">Save MRP</button>' +
        '</div>';
      document.body.appendChild(modal);
    }

    editingRow = tr || null;
    editingKey = tr ? getRowKey(tr) : "";
    var map = loadMrpMap();
    var cur = tr ? (map[editingKey] || (tr.querySelector("td.rt-mat-mrp-cell") && tr.querySelector("td.rt-mat-mrp-cell").getAttribute("data-mrp-raw")) || "") : "";
    var cells = tr ? Array.from(tr.children).map(function (c) { return (c.textContent || "").trim(); }) : [];

    var meta = document.getElementById("rtMatMrpMeta");
    if (meta) meta.textContent = tr ? ("EAN: " + (cells[0] || "-") + " | Code: " + (cells[1] || "-")) : "New Master Row";
    var inp = document.getElementById("rtMatMrpInput");
    if (inp) {
      inp.value = cur;
      setTimeout(function () { try { inp.focus(); } catch (e) {} }, 50);
    }
    var title = document.getElementById("rtMatMrpTitle");
    if (title) title.textContent = isNew ? "Add Master MRP" : "Edit Material MRP";
    modal.classList.add("is-open");
  }

  document.addEventListener("click", function (e) {
    var t = e.target;
    if (!t || !t.closest) return;

    if (t.closest("#rtMatMrpCancel")) {
      e.preventDefault();
      var m = document.getElementById("rtMatMrpModal");
      if (m) m.classList.remove("is-open");
      editingRow = null;
      return;
    }

    if (t.closest("#rtMatMrpSave")) {
      e.preventDefault();
      var inp = document.getElementById("rtMatMrpInput");
      var rawVal = inp ? inp.value.trim() : "";
      if (editingRow) {
        var key = getRowKey(editingRow);
        var map = loadMrpMap();
        if (rawVal) map[key] = rawVal;
        else delete map[key];
        saveMrpMap(map);
        var td = editingRow.querySelector("td.rt-mat-mrp-cell");
        if (td) {
          td.setAttribute("data-mrp-raw", rawVal);
          td.innerHTML = '<span class="rt-mat-mrp-val">' + (rawVal ? formatMrp(rawVal) : "—") + '</span>';
        }
      }
      var m2 = document.getElementById("rtMatMrpModal");
      if (m2) m2.classList.remove("is-open");
      editingRow = null;
      return;
    }

    var tbl = findMaterialMasterTable();
    if (tbl && tbl.contains(t)) {
      var btn = t.closest("button");
      if (btn && /^edit$/i.test((btn.textContent || "").trim())) {
        var tr = btn.closest("tr");
        if (tr) {
          setTimeout(function () {
            ensureMrpColumn();
            openMrpModal(tr, false);
          }, 120);
        }
      }
    }
  }, true);

  function init() {
    ensureMrpColumn();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () { setTimeout(init, 180); });
  } else {
    setTimeout(init, 180);
  }
  setTimeout(init, 700);
  setTimeout(init, 1600);

  if (typeof MutationObserver !== "undefined") {
    var obs = new MutationObserver(function () {
      setTimeout(ensureMrpColumn, 90);
    });
    if (document.body) obs.observe(document.body, { childList: true, subtree: true });
  }
})();



;(function(){
if(window.__rtMatAddCsvV118)return;window.__rtMatAddCsvV118=true;
var MRP_KEY="rt_c9_mat_master_mrp_v106";
var MAT_STORE_KEY="rt_c9_material_master_v1";
function safeParse(raw,fb){if(!raw)return fb;try{return JSON.parse(raw)}catch(e){return fb}}
function loadMrpMap(){
try{var raw=window.__rtSafeStorage?window.__rtSafeStorage.get(MRP_KEY):localStorage.getItem(MRP_KEY);var o=safeParse(raw,{});return(o&&typeof o==="object")?o:{}}catch(e){return{}}
}
function saveMrpMap(o){
try{var raw=JSON.stringify(o);if(window.__rtSafeStorage)window.__rtSafeStorage.set(MRP_KEY,raw);else localStorage.setItem(MRP_KEY,raw)}catch(e){}
}
function csvEsc(v){var s=String(v==null?"":v);return/[",\n\r]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s}
function formatMrp(val){
var s=String(val==null?"":val).trim();if(!s)return"—";if(/^[₹$]/.test(s))return s;
var n=Number(s.replace(/,/g,""));return(!isNaN(n)&&isFinite(n))?("₹"+n.toLocaleString("en-IN")):s;
}
function findMatTable(){
var tables=Array.from(document.querySelectorAll("table"));
for(var i=0;i<tables.length;i++){
var hr=tables[i].querySelector("thead tr");if(!hr)continue;
var hs=Array.from(hr.children).map(function(th){return(th.textContent||"").trim().toUpperCase()});
if(hs.some(function(h){return h.indexOf("EAN")!==-1})&&hs.some(function(h){return h.indexOf("MATERIAL CODE")!==-1||h.indexOf("PART OF DBM")!==-1}))return tables[i];
}
return null;
}
function getHeaders(tbl){
var ths=tbl&&tbl.querySelector("thead tr")?Array.from(tbl.querySelector("thead tr").children):[];
return ths.map(function(th){return(th.textContent||"").trim()});
}
function openMatAddModal(){
var modal=document.getElementById("rtMatAddModal");
if(!modal){
modal=document.createElement("div");modal.id="rtMatAddModal";
modal.innerHTML='<div id="rtMatAddCard">'+
'<div style="display:flex;align-items:center;justify-content:space-between;"><strong style="font-size:15px;">+ Add Material Master</strong><button id="rtMatAddClose" type="button" style="padding:4px 10px;border-radius:7px;border:1px solid #475569;background:#1e293b;color:#fff;cursor:pointer;">Close</button></div>'+
'<form id="rtMatAddForm" style="display:flex;flex-direction:column;gap:12px;">'+
'<div class="rt-mat-grid">'+
'<label class="rt-mat-field">EAN NUMBER<input id="rtMatF_ean" type="text" required placeholder="e.g. 8907282292289"/></label>'+
'<label class="rt-mat-field">MATERIAL CODE<input id="rtMatF_code" type="text" required placeholder="e.g. SKU-LED-100"/></label>'+
'<label class="rt-mat-field">DESCRIPTION<input id="rtMatF_desc" type="text" placeholder="Item description"/></label>'+
'<label class="rt-mat-field">PART OF DBM<select id="rtMatF_dbm"><option value="DBM">DBM</option><option value="NON_BM">NON_BM</option><option value="TOS">TOS</option></select></label>'+
'<label class="rt-mat-field">UOM<input id="rtMatF_uom" type="text" placeholder="e.g. PCS / BOX"/></label>'+
'<label class="rt-mat-field">PLANT<input id="rtMatF_plant" type="text" placeholder="e.g. Plant 1 - Jaipur"/></label>'+
'<label class="rt-mat-field">MRP (₹)<input id="rtMatF_mrp" type="text" placeholder="e.g. 499"/></label>'+
'</div>'+
'<div style="display:flex;justify-content:flex-end;gap:8px;"><button type="submit" style="padding:9px 16px;border-radius:8px;border:1px solid #16a34a;background:#15803d;color:#fff;font-weight:700;cursor:pointer;">Save Master</button></div>'+
'</form></div>';
document.body.appendChild(modal);
}
["rtMatF_ean","rtMatF_code","rtMatF_desc","rtMatF_uom","rtMatF_plant","rtMatF_mrp"].forEach(function(id){
var el=document.getElementById(id);if(el)el.value="";
});
var dbm=document.getElementById("rtMatF_dbm");if(dbm)dbm.value="DBM";
modal.classList.add("is-open");
var first=document.getElementById("rtMatF_ean");if(first)setTimeout(function(){try{first.focus()}catch(e){}},40);
}
function persistMatRows(tbl){
var tbody=tbl&&tbl.querySelector("tbody");if(!tbody)return;
var rows=[];
Array.from(tbody.querySelectorAll("tr")).forEach(function(tr){
if(tr.querySelector("td[colspan]"))return;
var tds=tr.children;
var mrpCell=tr.querySelector("td.rt-mat-mrp-cell");
var mrpRaw=mrpCell?(mrpCell.getAttribute("data-mrp-raw")||""):"";
rows.push({
ean_number:(tds[0]?tds[0].textContent:"").trim(),
material_code:(tds[1]?tds[1].textContent:"").trim(),
description:(tds[2]?tds[2].textContent:"").trim(),
part_of_dbm:(tds[3]?tds[3].textContent:"").trim(),
uom:(tds[4]?tds[4].textContent:"").trim(),
plant:(tds[5]?tds[5].textContent:"").trim(),
mrp:mrpRaw
});
});
try{localStorage.setItem(MAT_STORE_KEY,JSON.stringify(rows))}catch(e){}
}
function addMatRowFromModal(){
var tbl=findMatTable();if(!tbl)return;
var tbody=tbl.querySelector("tbody");if(!tbody)return;
var placeholder=tbody.querySelector("tr td[colspan]");
if(placeholder&&placeholder.parentElement)placeholder.parentElement.remove();
var ean=(document.getElementById("rtMatF_ean").value||"").trim();
var code=(document.getElementById("rtMatF_code").value||"").trim();
var desc=(document.getElementById("rtMatF_desc").value||"").trim();
var dbm=(document.getElementById("rtMatF_dbm").value||"DBM").trim();
var uom=(document.getElementById("rtMatF_uom").value||"").trim();
var plant=(document.getElementById("rtMatF_plant").value||"").trim();
var mrp=(document.getElementById("rtMatF_mrp").value||"").trim();
var headers=getHeaders(tbl);
var tr=document.createElement("tr");
headers.forEach(function(h){
var hu=h.toUpperCase();
var td=document.createElement("td");
if(hu.indexOf("EAN")!==-1)td.textContent=ean;
else if(hu.indexOf("MATERIAL CODE")!==-1)td.textContent=code;
else if(hu.indexOf("DESCRIPTION")!==-1)td.textContent=desc;
else if(hu.indexOf("PART OF DBM")!==-1)td.textContent=dbm;
else if(hu==="UOM")td.textContent=uom;
else if(hu==="PLANT")td.textContent=plant;
else if(hu==="MRP"){
td.className="rt-mat-mrp-cell";
td.setAttribute("data-mrp-raw",mrp);
td.innerHTML='<span class="rt-mat-mrp-val">'+formatMrp(mrp)+'</span>';
}else if(/^ACTION/.test(hu)){
td.innerHTML='<div class="rt-mat-action-wrap"><button type="button" class="btn-edit">Edit</button><button type="button" class="btn-delete">Delete</button></div>';
}
tr.appendChild(td);
});
if(ean||code){
var map=loadMrpMap();
map[(ean+"|"+code).toUpperCase()]=mrp;
saveMrpMap(map);
}
tbody.insertBefore(tr,tbody.firstChild);
persistMatRows(tbl);
var modal=document.getElementById("rtMatAddModal");
if(modal)modal.classList.remove("is-open");
}
function exportMaterialMasterCsv(){
var tbl=findMatTable();if(!tbl)return;
var headers=getHeaders(tbl);
var map=loadMrpMap();
var cols=headers.map(function(h,i){return{h:h,i:i}}).filter(function(c){return!/^ACTION/i.test(c.h)&&c.h!==""});
var lines=[cols.map(function(c){return csvEsc(c.h)}).join(",")];
var tbody=tbl.querySelector("tbody");
if(tbody){
Array.from(tbody.querySelectorAll("tr")).forEach(function(tr){
if(tr.querySelector("td[colspan]"))return;
var tds=tr.children;
var ean=(tds[0]?tds[0].textContent:"").trim();
var code=(tds[1]?tds[1].textContent:"").trim();
var key=(ean+"|"+code).toUpperCase();
var rowVals=cols.map(function(c){
var hu=c.h.toUpperCase();
if(hu==="MRP"){
var mc=tr.querySelector("td.rt-mat-mrp-cell");
var raw=mc?(mc.getAttribute("data-mrp-raw")||""):"";
if(!raw&&map[key])raw=map[key];
return raw;
}
return tds[c.i]?(tds[c.i].textContent||"").trim():"";
});
lines.push(rowVals.map(csvEsc).join(","));
});
}
var blob=new Blob([lines.join("\n")],{type:"text/csv;charset=utf-8;"});
var url=URL.createObjectURL(blob);
var a=document.createElement("a");
a.href=url;a.download="material_master_updated.csv";
document.body.appendChild(a);a.click();document.body.removeChild(a);
setTimeout(function(){URL.revokeObjectURL(url)},1000);
}
document.addEventListener("click",function(e){
var t=e.target;if(!t||!t.closest)return;
if(t.closest("#rtMatAddClose")){e.preventDefault();var m=document.getElementById("rtMatAddModal");if(m)m.classList.remove("is-open");return}
var btn=t.closest("button,a");
if(btn&&!btn.closest("#rtMatAddModal")){
var txt=(btn.textContent||"").replace(/\s+/g," ").trim();
if(/^\+\s*add\s*master$/i.test(txt)){e.preventDefault();if(typeof e.stopImmediatePropagation==="function")e.stopImmediatePropagation();openMatAddModal();return}
if(/export\s*master\s*csv/i.test(txt)){e.preventDefault();if(typeof e.stopImmediatePropagation==="function")e.stopImmediatePropagation();exportMaterialMasterCsv();return}
}
},true);
document.addEventListener("submit",function(e){
if(e.target&&e.target.id==="rtMatAddForm"){e.preventDefault();addMatRowFromModal()}
},true);
})();

