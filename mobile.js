(function () {
  let state = loadWarehouseData();
  let lastMatches = [];
  let lastQuery = "";

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s ?? "").replace(/[&<>"']/g, m => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[m]));
  }

  function fallbackDownload(blob, filename) {
    if (typeof downloadBlob === "function") {
      downloadBlob(blob, filename);
      return;
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function flashBtn(btn) {
    if (!btn) return;
    btn.classList.remove("btn-clicked");
    void btn.offsetWidth;
    btn.classList.add("btn-clicked");
    setTimeout(() => btn.classList.remove("btn-clicked"), 420);
  }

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

  function collectArticleMatches(query) {
    const q = String(query || "").trim().toLowerCase();
    if (!q) return [];
    const matches = [];
    for (const rack of state.racks || []) {
      const shelves = rack.shelves || [];
      const cap = rack.capacity || shelves.length || 6;
      for (const shelf of shelves) {
        const it = shelf.item;
        if (!it) continue;
        const sku = String(it.sku || "");
        const name = String(it.name || "");
        const art = String(it.articleType || "");
        const hay = `${sku} ${name} ${art}`.toLowerCase();
        if (hay.includes(q)) {
          matches.push({
            sku: sku || name,
            name: name || sku,
            articleType: art || "DBM",
            plant: rack.plant || "Plant 1 - Jaipur",
            location: rack.location || "Bay 01",
            zone: rack.zone || "ZONE -A",
            rackNo: rack.id,
            shelfNo: shelf.id,
            capacity: cap,
            qty: Number(it.qty || 0)
          });
        }
      }
    }
    return matches;
  }

  function renderReport(query) {
    const q = String(query || "").trim();
    lastQuery = q;
    const statusEl = $("reportStatus");
    const listEl = $("reportList");
    const sumRow = $("summaryRow");
    const actRow = $("reportActions");

    if (!q) {
      if (sumRow) sumRow.style.display = "none";
      if (actRow) actRow.style.display = "none";
      if (statusEl) statusEl.textContent = "Article ka SKU, naam ya type daaliye aur ARTICLE SEARCH dabayein.";
      if (listEl) listEl.innerHTML = "";
      return;
    }

    const matches = collectArticleMatches(q);
    lastMatches = matches;

    const totalQty = matches.reduce((acc, m) => acc + m.qty, 0);
    if ($("sumQuery")) $("sumQuery").textContent = q.toUpperCase();
    if ($("sumLocations")) $("sumLocations").textContent = String(matches.length);
    if ($("sumQty")) $("sumQty").textContent = totalQty.toLocaleString();
    if (sumRow) sumRow.style.display = "grid";
    if (actRow) actRow.style.display = matches.length ? "flex" : "none";

    if (!matches.length) {
      if (statusEl) statusEl.textContent = `No locations found for "${q}".`;
      if (listEl) listEl.innerHTML = "";
      return;
    }

    if (statusEl) statusEl.textContent = `Report: "${q}" — ${matches.length} shelf locations found.`;
    if (listEl) {
      listEl.innerHTML = matches.map(m => `
        <article class="m-card">
          <div class="m-card-top">
            <span class="m-sku">${esc(m.sku)}</span>
            <span class="m-qty-badge">QTY: ${m.qty}</span>
          </div>
          <div class="m-name">${esc(m.name)} (${esc(m.articleType)})</div>
          <div class="m-loc-grid">
            <div>PLANT: <strong>${esc(m.plant)}</strong></div>
            <div>LOCATION: <strong>${esc(m.location)}</strong></div>
            <div>ZONE: <strong>${esc(m.zone)}</strong></div>
            <div>RACK / SHELF: <strong>${esc(m.rackNo)} / ${esc(m.shelfNo)}</strong></div>
          </div>
        </article>
      `).join("");
    }
  }

  function buildChips() {
    const chipsEl = $("quickChips");
    if (!chipsEl) return;
    const seen = new Set();
    const skus = [];
    for (const rack of state.racks || []) {
      for (const shelf of rack.shelves || []) {
        const sku = shelf.item?.sku;
        if (sku && !seen.has(sku)) {
          seen.add(sku);
          skus.push(sku);
          if (skus.length >= 6) break;
        }
      }
      if (skus.length >= 6) break;
    }
    chipsEl.innerHTML = skus.map(s => `<button type="button" class="m-chip" data-sku="${esc(s)}">${esc(s)}</button>`).join("");
  }

  let masterTargetMode = "shelf"; // "shelf" | "master"
  let masterFilterQuery = "";

  function renderBarcodeMasterReport() {
    const listEl = $("masterReportList");
    const statusEl = $("masterReportStatus");
    if (!listEl) return;
    const all = loadBarcodeMaster();
    const q = String(masterFilterQuery || "").trim().toLowerCase();
    const filtered = q
      ? all.filter(m => `${m.barcode} ${m.name} ${m.articleType} ${m.unit} ${m.notes || ""}`.toLowerCase().includes(q))
      : all;

    if (statusEl) {
      statusEl.textContent = `Master Report: ${filtered.length} of ${all.length} scanned barcodes.`;
    }
    if (!filtered.length) {
      listEl.innerHTML = `<div class="m-card"><div class="m-name">No master barcode records found.</div></div>`;
      return;
    }
    listEl.innerHTML = filtered.map(m => `
      <article class="m-card">
        <div class="m-card-top">
          <span class="m-sku">${esc(m.barcode)}</span>
          <span class="m-qty-badge">${esc(m.articleType)} &bull; ${esc(m.unit || "PCS")}</span>
        </div>
        <div class="m-name"><strong>${esc(m.name)}</strong> — Default Qty: ${Number(m.defaultQty || 0)}</div>
        ${m.notes ? `<div class="m-status" style="padding:0;">${esc(m.notes)}</div>` : ""}
        <div style="display:flex;gap:6px;margin-top:6px;flex-wrap:wrap;">
          <button type="button" class="m-mini-btn js-master-use" data-code="${esc(m.barcode)}" style="padding:6px 8px;font-size:0.76rem;">Use in Shelf</button>
          <button type="button" class="m-mini-btn js-master-edit" data-code="${esc(m.barcode)}" style="padding:6px 8px;font-size:0.76rem;">Edit</button>
          <button type="button" class="m-mini-btn js-master-del" data-code="${esc(m.barcode)}" style="padding:6px 8px;font-size:0.76rem;border-color:#dc2626;color:#fca5a5;">Delete</button>
        </div>
      </article>
    `).join("");
  }

  function openMasterModal(existingCode = "", prefillBarcode = "") {
    const modal = $("masterModal");
    if (!modal) return;
    const rec = existingCode ? findBarcodeMaster(existingCode) : null;
    if ($("masterModalTitle")) $("masterModalTitle").textContent = rec ? `Edit Barcode Master (${rec.barcode})` : "Add Barcode Master";
    if ($("masterOrigCode")) $("masterOrigCode").value = rec ? rec.barcode : "";
    if ($("masterBarcode")) $("masterBarcode").value = rec ? rec.barcode : (prefillBarcode || "");
    if ($("masterName")) $("masterName").value = rec ? rec.name : "";
    if ($("masterArticleType")) $("masterArticleType").value = rec ? rec.articleType : "DBM";
    if ($("masterUnit")) $("masterUnit").value = rec ? (rec.unit || "PCS") : "PCS";
    if ($("masterDefaultQty")) $("masterDefaultQty").value = rec ? Number(rec.defaultQty ?? 0) : 10;
    if ($("masterNotes")) $("masterNotes").value = rec ? (rec.notes || "") : "";
    modal.classList.remove("hidden");
    modal.style.display = "block";
  }

  function closeMasterModal() {
    const modal = $("masterModal");
    if (modal) {
      modal.classList.add("hidden");
      modal.style.display = "none";
    }
  }

  function initMenuToggle() {
    const menuBtn =
      $("toggleOperatorMenuBtn") ||
      $("menuToggleBtn") ||
      $("mobileMenuBtn") ||
      document.querySelector("[data-menu-toggle], .js-menu-toggle");

    const layoutEl =
      document.querySelector(".operator-report-layout") ||
      $("operatorReportLayout");

    const sidebarEl =
      document.querySelector(".operator-sidebar") ||
      $("operatorSidebar") ||
      $("mobileNavDrawer") ||
      $("navDrawer");

    const mainEl =
      document.querySelector(".operator-report-main") ||
      $("operatorReportMain");

    if (!menuBtn) return;

    function applyMenuState(collapsed) {
      if (layoutEl) {
        layoutEl.classList.toggle("sidebar-collapsed", collapsed);
      }
      if (sidebarEl) {
        sidebarEl.classList.toggle("collapsed", collapsed);
        sidebarEl.classList.toggle("hidden", collapsed);
        sidebarEl.setAttribute("aria-hidden", String(collapsed));
        sidebarEl.style.display = collapsed ? "none" : "";
      }
      if (mainEl) {
        mainEl.classList.remove("hidden");
        mainEl.style.display = "";
      }
      menuBtn.setAttribute("aria-expanded", String(!collapsed));
    }

    // Initialize in expanded/visible state without hiding main content
    applyMenuState(false);

    menuBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      flashBtn(menuBtn);
      const isCollapsed = layoutEl
        ? !layoutEl.classList.contains("sidebar-collapsed")
        : !(sidebarEl && !sidebarEl.classList.contains("hidden"));
      applyMenuState(isCollapsed);
    });
  }

  function init() {
    initMenuToggle();

    const btn = $("articleSearchBtn");
    const input = $("articleSearchInput");

    btn?.addEventListener("pointerdown", () => flashBtn(btn));
    btn?.addEventListener("click", () => renderReport(input?.value || ""));
    input?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        flashBtn(btn);
        renderReport(input.value);
      }
    });

    const chipsEl = $("quickChips");
    chipsEl?.addEventListener("click", (e) => {
      const chip = e.target.closest(".m-chip");
      if (!chip) return;
      flashBtn(chip);
      if ($("articleSearchInput")) $("articleSearchInput").value = chip.dataset.sku;
      renderReport(chip.dataset.sku);
    });

    const runCopyReport = async (btnEl) => {
      flashBtn(btnEl);
      if (!lastMatches.length) {
        if ($("reportStatus")) $("reportStatus").textContent = "Pehle koi article search karein, phir Copy Report dabayein.";
        return;
      }
      const lines = [
        `C9 WAREHOUSE — ARTICLE REPORT (${lastQuery})`,
        ...lastMatches.map(m => `${m.plant} | ${m.location} | ${m.zone} | Rack ${m.rackNo} | Shelf ${m.shelfNo} | Qty ${m.qty}`)
      ];
      const text = lines.join("\n");
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(text);
          if ($("reportStatus")) $("reportStatus").textContent = "Report copied to clipboard.";
          return;
        }
      } catch {}
      try {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        document.execCommand("copy");
        ta.remove();
        if ($("reportStatus")) $("reportStatus").textContent = "Report copied to clipboard.";
      } catch {
        if ($("reportStatus")) $("reportStatus").textContent = "Copy not supported on this browser.";
      }
    };
    $("copyReportBtn")?.addEventListener("click", (e) => runCopyReport(e.currentTarget));

    $("csvReportBtn")?.addEventListener("click", (e) => {
      flashBtn(e.currentTarget);
      if (!lastMatches.length) {
        if ($("reportStatus")) $("reportStatus").textContent = "Pehle koi article search karein, phir Export CSV dabayein.";
        return;
      }
      const rows = [
        ["article_query", "sku", "item_name", "article_type", "plant", "location", "zone", "rack_no", "shelf_no", "qty"],
        ...lastMatches.map(m => [lastQuery, m.sku, m.name, m.articleType, m.plant, m.location, m.zone, m.rackNo, m.shelfNo, String(m.qty)])
      ];
      const csv = rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
      fallbackDownload(new Blob([csv], { type: "text/csv;charset=utf-8;" }), `article-report-${lastQuery.replace(/[^a-zA-Z0-9_-]/g, "_")}.csv`);
    });

    let barcodeStream = null;
    let barcodeScanTimer = null;
    let barcodeDetector = null;

    function stopBarcodeCamera() {
      if (barcodeScanTimer) {
        clearInterval(barcodeScanTimer);
        barcodeScanTimer = null;
      }
      if (barcodeStream) {
        barcodeStream.getTracks().forEach(t => t.stop());
        barcodeStream = null;
      }
      const video = $("barcodeVideo");
      if (video) video.srcObject = null;
    }

    function openAddFormWithSku(prefillSku = "") {
      const addModal = $("mobileAddModal");
      if (!addModal) return;
      const first = (state.racks || [])[0];
      if ($("mPlant")) $("mPlant").value = first?.plant || "Plant 1 - Jaipur";
      if ($("mLocation")) $("mLocation").value = first?.location || "Bay 01";
      if ($("mZone")) $("mZone").value = "ZONE -A";
      if ($("mArticleType")) $("mArticleType").value = "DBM";
      if ($("mRackNo")) $("mRackNo").value = "";
      if ($("mShelfNo")) $("mShelfNo").value = "S-01";
      if ($("mSku")) $("mSku").value = prefillSku;
      if ($("mItemName")) $("mItemName").value = "";
      if ($("mCapacity")) $("mCapacity").value = first?.capacity || 6;
      if ($("mQty")) $("mQty").value = 10;
      addModal.classList.remove("hidden");
      addModal.style.display = "block";
    }

    function applyScannedSku(code) {
      const clean = String(code || "").trim().toUpperCase();
      if (!clean) return;
      stopBarcodeCamera();
      const scannerModal = $("barcodeScannerModal");
      if (scannerModal) {
        scannerModal.classList.add("hidden");
        scannerModal.style.display = "none";
      }
      const existingMaster = findBarcodeMaster(clean);
      if (masterTargetMode === "master") {
        openMasterModal(existingMaster ? existingMaster.barcode : "", clean);
        return;
      }
      if (!existingMaster) {
        upsertBarcodeMaster({ barcode: clean, name: clean, articleType: "DBM", unit: "PCS", defaultQty: 10, notes: "Scanned via barcode scanner" });
        renderBarcodeMasterReport();
      }
      openAddFormWithSku(clean);
      if (existingMaster) {
        if ($("mItemName")) $("mItemName").value = existingMaster.name || clean;
        if ($("mArticleType")) $("mArticleType").value = existingMaster.articleType || "DBM";
        if ($("mQty")) $("mQty").value = Number(existingMaster.defaultQty ?? 10);
      }
      if ($("mobileUploadStatus")) {
        $("mobileUploadStatus").textContent = `Barcode scanned: ${clean}${existingMaster ? ` (${existingMaster.name})` : " — added to Master Report"}.`;
      }
    }

    async function startBarcodeScanner() {
      const scannerModal = $("barcodeScannerModal");
      const statusEl = $("barcodeScannerStatus");
      const manualEl = $("manualBarcodeInput");
      if (!scannerModal) return;
      if (manualEl) manualEl.value = "";
      scannerModal.classList.remove("hidden");
      scannerModal.style.display = "block";
      if (statusEl) statusEl.textContent = "Camera open ho raha hai... Barcode frame mein rakhein.";

      if ("BarcodeDetector" in window) {
        try {
          barcodeDetector = new window.BarcodeDetector({
            formats: ["ean_13", "ean_8", "code_128", "code_39", "upc_a", "upc_e", "qr_code", "codabar", "itf"]
          });
        } catch {
          barcodeDetector = null;
        }
      }

      if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
        try {
          barcodeStream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: "environment" } },
            audio: false
          });
          const video = $("barcodeVideo");
          if (video) {
            video.srcObject = barcodeStream;
            await video.play();
          }
          if (barcodeDetector && video) {
            barcodeScanTimer = setInterval(async () => {
              if (video.readyState < 2) return;
              try {
                const codes = await barcodeDetector.detect(video);
                if (codes && codes.length && codes[0].rawValue) {
                  applyScannedSku(codes[0].rawValue);
                }
              } catch {}
            }, 350);
          } else if (statusEl) {
            statusEl.textContent = "Is browser mein live camera detector nahi hai — Scan Photo ya manual SKU use karein.";
          }
        } catch {
          if (statusEl) {
            statusEl.textContent = "Camera permission nahi mili — Scan Photo ya manual SKU daal kar Use SKU dabayein.";
          }
        }
      } else if (statusEl) {
        statusEl.textContent = "Camera available nahi — Scan Photo ya manual SKU daal kar Use SKU dabayein.";
      }
    }

    $("addShelfStockBtn")?.addEventListener("click", (e) => {
      flashBtn(e.currentTarget);
      masterTargetMode = "shelf";
      startBarcodeScanner();
    });

    $("rescanBarcodeBtn")?.addEventListener("click", (e) => {
      flashBtn(e.currentTarget);
      const currentSku = $("mSku")?.value || "";
      startBarcodeScanner();
      if ($("manualBarcodeInput") && currentSku) $("manualBarcodeInput").value = currentSku;
    });

    $("closeBarcodeScannerBtn")?.addEventListener("click", () => {
      stopBarcodeCamera();
      const scannerModal = $("barcodeScannerModal");
      if (scannerModal) {
        scannerModal.classList.add("hidden");
        scannerModal.style.display = "none";
      }
    });

    $("skipBarcodeToFormBtn")?.addEventListener("click", () => {
      stopBarcodeCamera();
      const scannerModal = $("barcodeScannerModal");
      if (scannerModal) {
        scannerModal.classList.add("hidden");
        scannerModal.style.display = "none";
      }
      openAddFormWithSku($("manualBarcodeInput")?.value || "");
    });

    $("useBarcodeSkuBtn")?.addEventListener("click", () => {
      const val = $("manualBarcodeInput")?.value || "";
      if (!val.trim()) return;
      applyScannedSku(val);
    });

    $("barcodeImageInput")?.addEventListener("change", async () => {
      const file = $("barcodeImageInput").files?.[0];
      if (!file) return;
      const statusEl = $("barcodeScannerStatus");
      if ("BarcodeDetector" in window) {
        try {
          const det = barcodeDetector || new window.BarcodeDetector({
            formats: ["ean_13", "ean_8", "code_128", "code_39", "upc_a", "upc_e", "qr_code"]
          });
          const bmp = await createImageBitmap(file);
          const res = await det.detect(bmp);
          if (res && res.length && res[0].rawValue) {
            applyScannedSku(res[0].rawValue);
            return;
          }
        } catch {}
      }
      if (statusEl) statusEl.textContent = "Photo se barcode auto-read nahi hua — SKU manually type karke Use SKU dabayein.";
    });

    const addModal = $("mobileAddModal");
    const closeAddModal = () => {
      if (addModal) {
        addModal.classList.add("hidden");
        addModal.style.display = "none";
      }
    };
    $("closeMobileAddModal")?.addEventListener("click", closeAddModal);
    $("cancelMobileAddModal")?.addEventListener("click", closeAddModal);

    $("mobileAddForm")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const rackNo = ($("mRackNo")?.value || "").trim().toUpperCase();
      const shelfNo = ($("mShelfNo")?.value || "S-01").trim().toUpperCase();
      const sku = ($("mSku")?.value || "").trim().toUpperCase();
      const name = ($("mItemName")?.value || sku).trim();
      const plant = ($("mPlant")?.value || "Plant 1 - Jaipur").trim();
      const location = ($("mLocation")?.value || "Bay 01").trim();
      const zone = ($("mZone")?.value || "ZONE -A").trim();
      const articleType = ($("mArticleType")?.value || "DBM").trim();
      const capacity = Math.max(1, Number($("mCapacity")?.value || 6));
      const qty = Math.max(0, Number($("mQty")?.value || 0));
      if (!rackNo || !sku) return;

      const racks = state.racks || [];
      let rack = racks.find(r => String(r.id).toUpperCase() === rackNo);
      if (!rack) {
        rack = { id: rackNo, plant, location, zone, capacity, shelves: [] };
        racks.unshift(rack);
      } else {
        rack.plant = plant; rack.location = location; rack.zone = zone; rack.capacity = capacity;
      }

      const conflictSku = shelfHasDifferentSku(rack, shelfNo, sku);
      if (conflictSku) {
        alert(`Ek shelf (${shelfNo}) mein sirf ek hi SKU aa sakta hai. Rack ${rackNo} / ${shelfNo} mein pehle se SKU "${conflictSku}" hai.`);
        return;
      }
      const item = { sku, name, articleType, qty };
      const shelf = rack.shelves.find(s => String(s.id).toUpperCase() === shelfNo);
      if (shelf) shelf.item = item;
      else rack.shelves.push({ id: shelfNo, item });

      state = { racks };
      saveWarehouseData(state);
      closeAddModal();
      buildChips();
      if ($("articleSearchInput")) $("articleSearchInput").value = sku;
      renderReport(sku);
      if ($("mobileUploadStatus")) {
        $("mobileUploadStatus").textContent = `Added Shelf ${shelfNo} in Rack ${rackNo} (${sku}, Cap ${capacity}, Qty ${qty}).`;
      }
    });

    $("scanToMasterBtn")?.addEventListener("click", (e) => {
      flashBtn(e.currentTarget);
      masterTargetMode = "master";
      startBarcodeScanner();
    });
    $("addMasterBtn")?.addEventListener("click", (e) => {
      flashBtn(e.currentTarget);
      openMasterModal("", "");
    });
    $("closeMasterModalBtn")?.addEventListener("click", closeMasterModal);
    $("cancelMasterModalBtn")?.addEventListener("click", closeMasterModal);
    $("masterSearchInput")?.addEventListener("input", (e) => {
      masterFilterQuery = e.target.value || "";
      renderBarcodeMasterReport();
    });
    $("masterForm")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const origCode = ($("masterOrigCode")?.value || "").trim().toUpperCase();
      const barcode = ($("masterBarcode")?.value || "").trim().toUpperCase();
      const name = ($("masterName")?.value || barcode).trim();
      const articleType = ($("masterArticleType")?.value || "DBM").trim().toUpperCase();
      const unit = ($("masterUnit")?.value || "PCS").trim().toUpperCase();
      const defaultQty = Math.max(0, Number($("masterDefaultQty")?.value || 0));
      const notes = ($("masterNotes")?.value || "").trim();
      if (!barcode) return;
      if (origCode && origCode !== barcode) {
        deleteBarcodeMaster(origCode);
      }
      upsertBarcodeMaster({ barcode, name, articleType, unit, defaultQty, notes });
      closeMasterModal();
      renderBarcodeMasterReport();
      if ($("mobileUploadStatus")) {
        $("mobileUploadStatus").textContent = `Master saved: ${barcode} (${name}).`;
      }
    });
    $("masterReportList")?.addEventListener("click", (e) => {
      const useBtn = e.target.closest(".js-master-use");
      if (useBtn) {
        const rec = findBarcodeMaster(useBtn.dataset.code);
        openAddFormWithSku(useBtn.dataset.code);
        if (rec) {
          if ($("mItemName")) $("mItemName").value = rec.name || rec.barcode;
          if ($("mArticleType")) $("mArticleType").value = rec.articleType || "DBM";
          if ($("mQty")) $("mQty").value = Number(rec.defaultQty ?? 10);
        }
        return;
      }
      const editBtn = e.target.closest(".js-master-edit");
      if (editBtn) {
        openMasterModal(editBtn.dataset.code, "");
        return;
      }
      const delBtn = e.target.closest(".js-master-del");
      if (delBtn) {
        const code = delBtn.dataset.code;
        if (confirm(`Delete barcode master "${code}"?`)) {
          deleteBarcodeMaster(code);
          renderBarcodeMasterReport();
          if ($("mobileUploadStatus")) $("mobileUploadStatus").textContent = `Master deleted: ${code}.`;
        }
      }
    });
    $("exportMasterCsvBtn")?.addEventListener("click", (e) => {
      flashBtn(e.currentTarget);
      const list = loadBarcodeMaster();
      const rows = [
        ["barcode", "item_name", "article_type", "unit", "default_qty", "notes"],
        ...list.map(m => [m.barcode, m.name, m.articleType, m.unit || "PCS", String(m.defaultQty ?? 0), m.notes || ""])
      ];
      const csv = rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
      fallbackDownload(new Blob([csv], { type: "text/csv;charset=utf-8;" }), "scanned-barcode-master-report.csv");
    });
    renderBarcodeMasterReport();

    buildChips();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();


;(function () {
  if (window.__rtGrnMobileCamFixV84) return;
  window.__rtGrnMobileCamFixV84 = true;

  var activeStream = null;
  var rafId = null;

  function stopGrnCamera() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (activeStream) {
      try {
        activeStream.getTracks().forEach(function (t) { t.stop(); });
      } catch (e) {}
      activeStream = null;
    }
  }

  async function openGrnCamera(videoEl, onDetected) {
    stopGrnCamera();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error("Camera API available nahi hai (HTTPS check karein).");
    }
    var constraintsList = [
      { video: { facingMode: { ideal: "environment" } }, audio: false },
      { video: true, audio: false }
    ];
    var stream = null;
    for (var i = 0; i < constraintsList.length; i++) {
      try {
        stream = await navigator.mediaDevices.getUserMedia(constraintsList[i]);
        if (stream) break;
      } catch (e) {}
    }
    if (!stream) throw new Error("Camera permission denied ya device busy hai.");

    activeStream = stream;
    videoEl.setAttribute("playsinline", "true");
    videoEl.muted = true;
    videoEl.srcObject = stream;
    videoEl.style.display = "block";
    await videoEl.play();

    if ("BarcodeDetector" in window) {
      var detector = new BarcodeDetector({
        formats: ["ean_13", "ean_8", "code_128", "code_39", "upc_a", "upc_e", "qr_code"]
      });
      var tick = async function () {
        if (!activeStream || videoEl.readyState < 2) {
          rafId = requestAnimationFrame(tick);
          return;
        }
        try {
          var codes = await detector.detect(videoEl);
          if (codes && codes.length && codes[0].rawValue) {
            onDetected(String(codes[0].rawValue).trim());
            stopGrnCamera();
            return;
          }
        } catch (e) {}
        rafId = requestAnimationFrame(tick);
      };
      rafId = requestAnimationFrame(tick);
    }
  }

  document.addEventListener("click", async function (e) {
    var t = e.target;
    if (!t || !t.closest) return;
    var btn = t.closest("#btnGrnScanEan, #btnMobileScanEan, #btnToggleCameraScan, [data-action='grn-scan'], [data-grn-scan]");
    if (!btn) return;

    var videoEl =
      document.getElementById("grnCameraVideo") ||
      document.getElementById("retNativeVideo") ||
      document.querySelector("video");
    var targetInput =
      document.getElementById("grnEanInput") ||
      document.getElementById("retManualEanInput");

    if (!videoEl) return;
    try {
      await openGrnCamera(videoEl, function (code) {
        if (targetInput) {
          targetInput.value = code;
          targetInput.dispatchEvent(new Event("input", { bubbles: true }));
          targetInput.dispatchEvent(new Event("change", { bubbles: true }));
        }
      });
    } catch (err) {
      alert(err && err.message ? err.message : "Camera open nahi ho saka.");
    }
  }, true);

  window.addEventListener("pagehide", stopGrnCamera);
})();

