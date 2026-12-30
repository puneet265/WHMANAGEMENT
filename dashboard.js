(function () {
  let state = loadWarehouseData();
  let activeQuery = "";
  let zoneViewFilter = "all";
  const collapsedZones = new Set();
  let leftPage = 1;
  const LEFT_PAGE_SIZE = 28;
  let rightPage = 1;
  const RIGHT_PAGE_SIZE = 14;
  let under80Query = "";
  let emptyPage = 1;
  const EMPTY_PAGE_SIZE = 12;
  let selectedOperator = "ALL";

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s ?? "").replace(/[&<>"']/g, m => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[m]));
  }

  function populateDropdowns() {
    const pf = $("plantFilter"), lf = $("locationFilter");
    if (!pf || !lf) return;
    const curP = pf.value, curL = lf.value;
    const plants = [...new Set((state.racks || []).map(r => r.plant || "Plant 1 - Jaipur"))];
    const locs = [...new Set((state.racks || []).map(r => r.location || "Bay 01"))];
    pf.innerHTML = '<option value="all">All Plants</option>' + plants.map(p => `<option value="${esc(p)}">${esc(p)}</option>`).join("");
    lf.innerHTML = '<option value="all">All Locations</option>' + locs.map(l => `<option value="${esc(l)}">${esc(l)}</option>`).join("");
    if (plants.includes(curP)) pf.value = curP;
    if (locs.includes(curL)) lf.value = curL;
  }

  function renderKPIs() {
    const k = computeKPIs(state.racks || []);
    const cards = [
      ["TOTAL RACKS", k.totalRacks], ["TOTAL SHEVELS", k.totalShelves],
      ["OCCUPIED RACKS", k.occupiedRacks], ["BLANK RACKS", k.blankRacks],
      ["TOTAL STOCK", k.totalStock], ["TOTAL LOCATIONS", k.totalLocations],
      ["DBM ARTICLE", k.dbmCount], ["NON BM ARTICLE", k.nonBmCount], ["TOS ARTICLE", k.tosCount]
    ];
    $("kpiStrip").innerHTML = cards.map(([label, val]) => `
      <div class="kpi-box"><div class="kpi-title">${label}</div><div class="kpi-val">${Number(val).toLocaleString()}</div></div>
    `).join("");
    renderOrdersTopOperatorButtons(loadOrders());
  }

  function getFilteredRows() {
    const q = activeQuery.trim().toLowerCase();
    const pf = $("plantFilter").value;
    const lf = $("locationFilter").value;
    const af = $("articleFilter").value;
    const sf = $("statusFilter").value;
    const zf = zoneViewFilter || "all";
    const rows = [];

    for (const rack of state.racks || []) {
      if (pf !== "all" && (rack.plant || "Plant 1 - Jaipur") !== pf) continue;
      if (lf !== "all" && (rack.location || "Bay 01") !== lf) continue;
      if (zf !== "all" && (rack.zone || "ZONE -A") !== zf) continue;
      const shelves = rack.shelves || [];
      const cap = rack.capacity || shelves.length || 6;

      for (const shelf of shelves) {
        const isOcc = Boolean(shelf.item);
        const status = isOcc ? "OCCUPIED" : "EMPTY";
        const art = String(shelf.item?.articleType || "DBM").toUpperCase();
        if (sf !== "all" && status !== sf) continue;
        if (af !== "all" && (!isOcc || art !== af)) continue;

        const hay = [rack.plant, rack.location, rack.zone, rack.id, shelf.id, shelf.item?.sku, shelf.item?.name, art].join(" ").toLowerCase();
        if (q && !hay.includes(q)) continue;

        rows.push({
          plant: rack.plant || "Plant 1 - Jaipur",
          location: rack.location || "Bay 01",
          zone: rack.zone || "ZONE -A",
          rackId: rack.id,
          shelfId: shelf.id,
          sku: shelf.item?.sku || "-",
          articleType: isOcc ? art : "-",
          mrp: isOcc ? getItemMrp(shelf.item) : 0,
          qty: isOcc ? Number(shelf.item.qty || 0) : 0,
          capacity: cap,
          status,
          lastUpdated: shelf.lastUpdated || shelf.item?.lastUpdated || rack.lastUpdated || "-"
        });
      }
    }
    return rows;
  }

  function renderZoneTables(rows) {
    $("matchBadge").textContent = `${rows.length} rows`;
    const totalPages = Math.max(1, Math.ceil(rows.length / LEFT_PAGE_SIZE));
    if (leftPage > totalPages) leftPage = totalPages;
    const pageRows = rows.slice((leftPage - 1) * LEFT_PAGE_SIZE, leftPage * LEFT_PAGE_SIZE);

    $("leftPageInfo").textContent = `Page ${leftPage} / ${totalPages}`;
    $("leftPrevBtn").disabled = leftPage <= 1;
    $("leftNextBtn").disabled = leftPage >= totalPages;

    const normZone = (z) => String(z || "").replace(/\s+/g, "").toUpperCase();
    const qNorm = normZone(activeQuery);
    const zoneQueryMatch = ["ZONE-A", "ZONE-B", "ZONE-C", "ZONE-D"].find(z => qNorm === z || qNorm === z.replace("-", "") || qNorm.includes(z));
    const allZones = ["ZONE -A", "ZONE -B", "ZONE -C", "ZONE -D"];

    let zoneOrder;
    if (zoneViewFilter && zoneViewFilter !== "all") {
      zoneOrder = [zoneViewFilter];
    } else if (zoneQueryMatch) {
      zoneOrder = [allZones.find(z => normZone(z) === zoneQueryMatch) || activeQuery.trim().toUpperCase()];
    } else if (activeQuery.trim()) {
      const present = [...new Set(pageRows.map(r => r.zone).filter(Boolean))];
      zoneOrder = present.length ? present : allZones;
    } else {
      zoneOrder = allZones;
    }

    const grouped = new Map(zoneOrder.map(z => [normZone(z), []]));
    for (const r of pageRows) {
      const key = normZone(r.zone);
      if (grouped.has(key)) grouped.get(key).push(r);
      else if (zoneOrder.length === 1) grouped.get(normZone(zoneOrder[0])).push(r);
    }

    $("zoneTablesContainer").innerHTML = zoneOrder.map(zone => {
      const zRows = grouped.get(normZone(zone)) || [];
      const isCollapsed = collapsedZones.has(zone);
      return `
        <div class="zone-block">
          <div class="zone-banner">
            <span>LOCATIONS &bull; ${esc(zone)}</span>
            <span style="display:flex;align-items:center;gap:8px;">
              <span>${zRows.length} rows</span>
              <button type="button" class="btn btn-secondary btn-sm js-zone-toggle" data-zone="${esc(zone)}" style="padding:1px 7px;font-size:0.72rem;">${isCollapsed ? "Show &#9662;" : "Hide &#9652;"}</button>
            </span>
          </div>
          <div class="table-wrap ${isCollapsed ? "hidden" : ""}">
            <table class="sheet-table">
              <thead>
                <tr>
                  <th>PLANT / LOCATION</th><th>RACK NO</th><th>SHEVELS NO</th><th>SKU</th>
                  <th>ARTICLE</th><th>MRP</th><th>TOTAL QTY CAPACITY IN RACKS</th><th>PHYSICAL QTY</th><th>STATUS</th><th>LAST UPDATE</th>
                </tr>
              </thead>
              <tbody>
                ${zRows.length ? zRows.map(r => `
                  <tr class="js-dash-edit" data-rack="${esc(r.rackId)}" data-shelf="${esc(r.shelfId)}" style="cursor:pointer;">
                    <td>${esc(r.plant)} / ${esc(r.location)}</td>
                    <td><strong>${esc(r.rackId)}</strong></td>
                    <td>${esc(r.shelfId)}</td>
                    <td>${esc(r.sku)}</td>
                    <td>${r.articleType === "-" ? "-" : `<span class="pill pill-art">${esc(r.articleType)}</span>`}</td>
                    <td>${r.mrp ? `₹${Number(r.mrp).toLocaleString()}` : "-"}</td>
                    <td>${r.capacity}</td>
                    <td>${r.qty}</td>
                    <td><span class="pill ${r.status === "OCCUPIED" ? "pill-occ" : "pill-empty"}">${r.status}</span></td>
                    <td>${esc(r.lastUpdated)}</td>
                  </tr>
                `).join("") : `<tr><td colspan="8" class="muted">No matching rows in ${esc(zone)} on this page.</td></tr>`}
              </tbody>
            </table>
          </div>
        </div>
      `;
    }).join("");
  }

  function renderUnder80() {
    const q = under80Query.trim().toLowerCase();
    const allList = computeUnder80Racks(state.racks || []);
    const list = q
      ? allList.filter(item =>
          [item.rackId, item.shelfId, item.shelvesLabel, item.sku, item.physicalQty, item.totalShelvesQty, item.ratio, item.rackRatio]
            .join(" ").toLowerCase().includes(q)
        )
      : allList;
    const totalPages = Math.max(1, Math.ceil(list.length / RIGHT_PAGE_SIZE));
    if (rightPage > totalPages) rightPage = totalPages;
    const pageList = list.slice((rightPage - 1) * RIGHT_PAGE_SIZE, rightPage * RIGHT_PAGE_SIZE);

    $("rightPageInfo").textContent = `Page ${rightPage} / ${totalPages}`;
    $("rightPrevBtn").disabled = rightPage <= 1;
    $("rightNextBtn").disabled = rightPage >= totalPages;

    $("under80Body").innerHTML = pageList.length ? pageList.map(item => `
      <tr class="js-dash-edit" data-rack="${esc(item.rackId)}" data-shelf="${esc(item.shelfId || "S-01")}" style="cursor:pointer;">
        <td><strong>${esc(item.rackId)}</strong></td>
        <td>${esc(item.shelvesLabel)}</td>
        <td>${esc(item.sku)}</td>
        <td>${item.totalShelvesQty}</td>
        <td>${item.physicalQty}</td>
        <td>${item.ratio}% (R:${item.rackRatio}%)</td>
      </tr>
    `).join("") : `<tr><td colspan="6" class="muted">${q ? "No matching under 80% shelves found." : "All racks are at or above 80%."}</td></tr>`;
  }

  function renderEmptyRacks() {
    const body = $("emptyRacksBody");
    if (!body) return;
    const list = computeEmptyRacks(state.racks || []);
    const totalPages = Math.max(1, Math.ceil(list.length / EMPTY_PAGE_SIZE));
    if (emptyPage > totalPages) emptyPage = totalPages;
    const pageList = list.slice((emptyPage - 1) * EMPTY_PAGE_SIZE, emptyPage * EMPTY_PAGE_SIZE);

    $("emptyPageInfo").textContent = `Page ${emptyPage} / ${totalPages} (${list.length})`;
    $("emptyPrevBtn").disabled = emptyPage <= 1;
    $("emptyNextBtn").disabled = emptyPage >= totalPages;

    body.innerHTML = pageList.length ? pageList.map(item => `
      <tr class="js-dash-edit" data-rack="${esc(item.rackId)}" data-shelf="S-01" style="cursor:pointer;">
        <td>${esc(item.plant)} / ${esc(item.location)}</td>
        <td>${esc(item.zone)}</td>
        <td><strong>${esc(item.rackId)}</strong></td>
        <td>${item.emptyCount}</td>
        <td>${item.capacity}</td>
        <td><span class="pill pill-empty">${esc(item.status)}</span></td>
      </tr>
    `).join("") : `<tr><td colspan="6" class="muted">No completely empty racks found.</td></tr>`;
  }

  function renderAll() {
    populateDropdowns();
    renderKPIs();
    renderZoneTables(getFilteredRows());
    renderUnder80();
    renderEmptyRacks();
    renderOrderWiseUserWiseReport();
  }

  function openEditModal(rackId, shelfId) {
    const rack = (state.racks || []).find(r => r.id === rackId);
    const shelf = rack?.shelves?.find(s => s.id === shelfId) || rack?.shelves?.[0];
    if (!rack || !shelf) return;
    $("editRackId").value = rack.id;
    $("editShelfId").value = shelf.id;
    $("editPlant").value = rack.plant || "Plant 1 - Jaipur";
    $("editLocation").value = rack.location || "Bay 01";
    $("editZone").value = rack.zone || "ZONE -A";
    $("editArticleType").value = shelf.item?.articleType || "DBM";
    $("editSku").value = shelf.item?.sku || "";
    $("editItemName").value = shelf.item?.name || "";
    $("editQty").value = shelf.item ? Number(shelf.item.qty || 0) : 0;
    $("editCapacity").value = rack.capacity || rack.shelves.length || 6;
    if ($("editMrp")) $("editMrp").value = getItemMrp(shelf.item);
    $("editModal").classList.add("open");
  }

  function closeEditModal() {
    $("editModal").classList.remove("open");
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
      const zToggle = e.target.closest(".js-zone-toggle");
      if (zToggle) {
        const z = zToggle.dataset.zone;
        if (collapsedZones.has(z)) collapsedZones.delete(z);
        else collapsedZones.add(z);
        renderZoneTables(getFilteredRows());
        return;
      }
      const opBtn = e.target.closest(".operator-menu-btn");
      if (opBtn) {
        saveCurrentUserBulkDraft();
        selectedOperator = opBtn.dataset.operator || "ALL";
        const opData = getOperatorExcelData(selectedOperator);
        if ($("ordersExcelFileName")) {
          $("ordersExcelFileName").textContent = opData.rows.length
            ? `[${opKey(selectedOperator)}] Uploaded: ${opData.fileName} (${opData.rows.length} rows, ${opData.headers.length} columns)`
            : `[${opKey(selectedOperator)}] No Excel file uploaded yet.`;
        }
        renderOrdersModal();
        return;
      }
      const tr = e.target.closest(".js-dash-edit");
      if (tr) { openEditModal(tr.dataset.rack, tr.dataset.shelf); return; }
      const btn = e.target.closest("button");
      if (!btn) return;
      if (btn.id === "closeModalBtn" || btn.id === "cancelModalBtn") closeEditModal();
      if (btn.id === "clearItemBtn") {
        const rack = (state.racks || []).find(r => r.id === $("editRackId").value);
        const shelf = rack?.shelves?.find(s => s.id === $("editShelfId").value);
        if (shelf) shelf.item = null;
        saveWarehouseData(state);
        closeEditModal();
    
    $("ordersTabUploadBtn")?.addEventListener("click", () => setOrdersModalTab("upload"));
    $("ordersTopOperatorButtons")?.addEventListener("click", (e) => {
      const btn = e.target.closest(".operator-menu-btn[data-operator]");
          $("ordersTopOperatorButtons")?.addEventListener("click", (e) => {
      const btn = e.target.closest(".operator-menu-btn[data-operator]");
      if (!btn) return;
      const opName = String(btn.dataset.operator || "").trim().toUpperCase();
      if (!opName) return;
      selectOperator(opName);
      setOrdersModalTab("upload");
      renderOrdersTopOperatorButtons(loadOrders());
    });

    // v49: Ensure MATERIAL MASTER navigation links/buttons always work cleanly
    document.querySelectorAll('a[href*="upload.html"], [data-action="open-upload"], #openUploadBtn, #uploadDataBtn').forEach(el => {
      if (el.dataset.v49Bound) return;
      el.dataset.v49Bound = "1";
      el.addEventListener("click", (ev) => {
        if (el.tagName === "A" && el.getAttribute("href")) return;
        ev.preventDefault();
        window.location.href = "upload.html";
      });
    });
    document.querySelectorAll('[data-action="open-setup"], #openSetupBtn, #setupBtn').forEach(el => {
      if (el.dataset.v49Bound) return;
      el.dataset.v49Bound = "1";
      el.addEventListener("click", (ev) => {
        ev.preventDefault();
        const modal = $("setupModal") || $("settingsModal");
        if (modal) {
          modal.classList.remove("hidden");
          modal.style.display = "flex";
        }
      });
    });
if (!btn) return;
      const opName = String(btn.dataset.operator || "").trim().toUpperCase();
      if (!opName) return;
      selectOperator(opName);
      setOrdersModalTab("upload");
      renderOrdersTopOperatorButtons(loadOrders());
    });
    $("ordersTabReportBtn")?.addEventListener("click", () => setOrdersModalTab("report"));
    $("ordersTabOrdersBtn")?.addEventListener("click", () => setOrdersModalTab("orders"));
    $("ordersGoReportBtn")?.addEventListener("click", () => setOrdersModalTab("report"));
    $("ordersUploadOperatorSelect")?.addEventListener("change", (e) => {
      saveCurrentUserBulkDraft();
      const chosen = opKey(e.target.value || selectedOperator);
      selectedOperator = chosen;
      const opData = getOperatorExcelData(chosen);
      if ($("ordersExcelFileName")) {
        $("ordersExcelFileName").textContent = opData.rows.length
          ? `[${chosen}] Uploaded: ${opData.fileName} (${opData.rows.length} rows, ${opData.headers.length} columns)`
          : `[${chosen}] No Excel file uploaded yet.`;
      }
      renderOrdersModal();
    });
    const bindOrdersExcelInput = (inputEl) => {
      if (!inputEl) return;
      inputEl.addEventListener("change", () => {
        const f = inputEl.files?.[0];
        if (f) handleOrdersExcelUpload(f);
      });
    };
    bindOrdersExcelInput($("ordersExcelFileInput"));

    $("ordersUploadExcelBtn")?.addEventListener("click", (e) => {
      const sel = $("ordersUploadOperatorSelect");
      if (sel && sel.value) {
        selectedOperator = opKey(sel.value);
      }
      const fi = $("ordersExcelFileInput");
      if (!fi) return;
      try {
        if (typeof fi.showPicker === "function") {
          e.preventDefault();
          fi.showPicker();
        }
      } catch {}
    });
    $("ordersUploadExcelBtn")?.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        $("ordersExcelFileInput")?.click();
      }
    });
    const ordDz = $("ordersDropZone");
    ordDz?.addEventListener("dragover", (e) => { e.preventDefault(); ordDz.classList.add("dragover"); });
    ordDz?.addEventListener("dragleave", () => ordDz.classList.remove("dragover"));
    ordDz?.addEventListener("drop", (e) => {
      e.preventDefault();
      ordDz.classList.remove("dragover");
      const f = e.dataTransfer.files?.[0];
      if (f) handleOrdersExcelUpload(f);
    });
    $("ordersExcelSearchInput")?.addEventListener("input", renderUploadedExcelReport);
    $("mfRequireEanScan")?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        scanRequireEanBarcode(e.target.value);
      }
    });
    $("ordersExportExcelReportCsvBtn")?.addEventListener("click", () => {
      const currentOp = opKey(selectedOperator);
      const { headers, rows, fileName } = getOperatorExcelData(currentOp);
      if (!rows.length) return;
      const csvRows = [headers, ...rows.map(r => headers.map(h => r[h] ?? ""))];
      const csv = csvRows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
      downloadBlob(new Blob([csv], { type: "text/csv;charset=utf-8;" }), `uploaded-report-${currentOp.replace(/[^a-zA-Z0-9_-]/g, "_")}-${(fileName || "sheet").replace(/[^a-zA-Z0-9_-]/g, "_")}.csv`);
    });

        renderAll();
      }
      if (btn.id === "quickAssignBtn") {
        for (const rack of state.racks || []) {
          const empty = (rack.shelves || []).find(s => !s.item);
          if (empty) { openEditModal(rack.id, empty.id); return; }
        }
        alert("No empty shelves found.");
      }
      if (btn.id === "exportUserWiseCsvBtn") {
        const rows = [
          ["user_name", "order_no", "distributor_name", "order_qty", "scan_qty", "pending_qty", "time"],
          ...buildUserWiseSummaryRows().map(r => [r.userName, r.orderNo, r.distributorName, String(r.orderQty), String(r.scanQty), String(r.pendingQty), r.time])
        ];
        const csv = rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
        downloadBlob(new Blob([csv], { type: "text/csv;charset=utf-8;" }), "order-wise-user-wise-report.csv");
        return;
      }
      if (btn.id === "dashExportUserWiseCsvBtn") {
        const rows = [
          ["user_name", "order_no", "distributor_name", "order_qty", "scan_qty", "pending_qty", "time"],
          ...buildUserWiseSummaryRows().map(r => [r.userName, r.orderNo, r.distributorName, String(r.orderQty), String(r.scanQty), String(r.pendingQty), r.time])
        ];
        const csv = rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
        downloadBlob(new Blob([csv], { type: "text/csv;charset=utf-8;" }), "order-wise-user-wise-report.csv");
        return;
      }
      if (btn.id === "dashAddOrderBtn") {
        $("dashOrdersForm")?.reset();
        if ($("dashOrdQty")) $("dashOrdQty").value = 10;
        $("dashOrdersFormBox")?.classList.toggle("hidden");
        return;
      }
      if (btn.id === "dashCancelOrderBtn") { $("dashOrdersFormBox")?.classList.add("hidden"); return; }
      if (btn.id === "dashExportOrdersCsvBtn") {
        const list = loadOrders();
        const rows = [["order_id", "date", "customer", "sku", "qty", "rack_shelf", "status", "notes"], ...list.map(o => [o.id, o.date, o.customer, o.sku, String(o.qty), o.rackShelf, o.status, o.notes || ""])];
        const csv = rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
        downloadBlob(new Blob([csv], { type: "text/csv;charset=utf-8;" }), "racktrack-orders-report.csv");
        return;
      }
      if (btn.classList.contains("js-dash-ord-del")) {
        deleteOrderRecord(btn.dataset.id);
            renderOrderWiseUserWiseReport();
        return;
      }
      if (btn.id === "toggleOperatorSidebarBtn") {
        const layout = document.querySelector(".operator-report-layout");
        if (layout) {
          const pinned = layout.classList.toggle("sidebar-pinned");
          layout.classList.toggle("sidebar-collapsed", !pinned);
          btn.setAttribute("aria-expanded", String(pinned));
        }
        return;
      }
      if (btn.id === "newOperatorBtn") {
        const box = $("newOperatorBox");
        if (box) {
          box.classList.toggle("hidden");
          if (!box.classList.contains("hidden")) $("newOperatorNameInput")?.focus();
        }
        return;
      }
      if (btn.id === "cancelNewOperatorBtn") {
        $("newOperatorBox")?.classList.add("hidden");
        if ($("newOperatorNameInput")) $("newOperatorNameInput").value = "";
        return;
      }
      if (btn.id === "saveNewOperatorBtn") {
        const inp = $("newOperatorNameInput");
        const val = (inp?.value || "").trim().toUpperCase();
        if (!val) return;
        addOperatorName(val);
        selectedOperator = val;
        if ($("ordOperator")) $("ordOperator").value = val;
        if (inp) inp.value = "";
        $("newOperatorBox")?.classList.add("hidden");
        renderOrdersModal();
        return;
      }
      if (btn.id === "ordersReportBtn") { openOrdersModal(); return; }
      if (btn.id === "openOperatorOrderAppBtn") {
        saveCurrentUserBulkDraft();
        const op = encodeURIComponent(opKey(selectedOperator));
        window.open(`operator-orders-app.html?operator=${op}`, "_blank", "noopener");
        return;
      }
      if (btn.id === "closeOrdersModalBtn") { closeOrdersModal(); return; }
      if (btn.id === "addOrderBtn") {
        $("ordersForm")?.reset();
        if ($("ordQty")) $("ordQty").value = 10;
        $("ordersFormBox")?.classList.toggle("hidden");
        return;
      }
      if (btn.id === "cancelOrderFormBtn") { $("ordersFormBox")?.classList.add("hidden"); return; }
      if (btn.id === "exportOrdersCsvBtn") {
        const list = loadOrders();
        const rows = [["order_id", "date", "customer", "sku", "qty", "rack_shelf", "status", "notes"], ...list.map(o => [o.id, o.date, o.customer, o.sku, String(o.qty), o.rackShelf, o.status, o.notes || ""])];
        const csv = rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
        downloadBlob(new Blob([csv], { type: "text/csv;charset=utf-8;" }), "racktrack-orders-report.csv");
        return;
      }
      if (btn.id === "manualFeedPasteBulkBtn") {
        ensureBulkFeedRows(false);
        if ($("bulkPasteTextarea")) $("bulkPasteTextarea").value = "";
        $("bulkPasteModal")?.classList.add("open");
        $("bulkPasteTextarea")?.focus();
        return;
      }
      if (btn.id === "closeBulkPasteModalBtn" || btn.id === "cancelBulkPasteBtn") {
        $("bulkPasteModal")?.classList.remove("open");
        return;
      }
      if (btn.id === "applyBulkPasteBtn") {
        const firstInput = document.querySelector("#manualFeedBulkBody tr.mf-bulk-row .mf-b-so");
        const txt = $("bulkPasteTextarea")?.value || "";
        if (firstInput && pasteMatrixIntoBulkTable(firstInput, txt)) {
          $("bulkPasteModal")?.classList.remove("open");
        } else {
          showManualFeedStatus("Paste box mein valid rows (tab/comma separated) dalein.", true);
        }
        return;
      }
                  if (btn.id === "manualFeedCompleteOrderBtn") {
        completeAndResetCurrentOperatorOrder();
        return;
      }
      if (btn.id === "manualFeedScanBtn") {
        const val = $("mfRequireEanScan")?.value || "";
        processTopEanScan(val);
        return;
      }
      if (btn.id === "manualFeedAdd50RowsBtn") {
        ensureBulkFeedRows(true);
        showManualFeedStatus("50 blank rows ready hain — ek saath data fill karke SUBMIT ALL (50) dabayein.");
        return;
      }
      if (btn.id === "manualFeedBulkSubmitBtn") {
        submitBulkManualFeedRows();
        return;
      }
      if (btn.id === "manualFeedUnlockBtn") {
        const lockOp = getActiveOperatorFreezeKey(selectedOperator);
        if (!lockOp) {
          showManualFeedStatus("Pehle kisi specific operator ko select karein.", true);
          return;
        }
        setOperatorScanLocked(lockOp, false);
        applyBulkTableFreezeState();
        showManualFeedStatus(`[${lockOp}] operator unlock ho gaya.`);
        return;
      }
      if (btn.id === "manualFeedClearBulkBtn") {
        if (isOperatorScanLocked(selectedOperator)) {
          showManualFeedStatus("Scan active hai — table freeze hai, clear nahi ho sakti.", true);
          return;
        }
        ensureBulkFeedRows(true);
        showManualFeedStatus("50-row table clear ho gayi.");
        return;
      }
      if (btn.classList.contains("js-mf-bulk-submit-row")) {
        submitSingleBulkRow(btn.closest("tr.mf-bulk-row"));
        return;
      }
      if (btn.classList.contains("js-mf-bulk-clear-row")) {
        if (isOperatorScanLocked(selectedOperator)) {
          showManualFeedStatus("Scan active hai — row freeze hai.", true);
          return;
        }
        const tr = btn.closest("tr.mf-bulk-row");
        tr?.querySelectorAll("input").forEach(inp => { inp.value = ""; });
        return;
      }
      if (btn.id === "manualFeedSubmitBtn" || btn.id === "manualFeedRowSubmitBtn") {
        submitManualFeedRow();
        return;
      }
      if (btn.id === "manualFeedClearFormBtn") {
        clearManualFeedInputs();
        return;
      }
      if (btn.id === "manualFeedExportCsvBtn") {
        const currentOp = opKey(selectedOperator);
        const all = loadManualFeed();
        const list = currentOp === "ALL"
          ? all
          : all.filter(r => opKey(r.operator || r.operatorKey || "") === currentOp);
        const rows = [
          ["operator", "sale_order_no", "distributor_name", "material_code", "material_description", "ean_number", "quantity", "scan_qty", "time"],
          ...list.map(r => [r.operator || currentOp, r.saleOrderNo, r.distributorName, r.materialCode, r.materialDesc, r.eanNumber, String(r.qty), String(r.scanQty || 0), r.time])
        ];
        const csv = rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
        const safeOp = currentOp.replace(/[^a-zA-Z0-9_-]/g, "_");
        downloadBlob(new Blob([csv], { type: "text/csv;charset=utf-8;" }), `manual-order-feed-${safeOp}.csv`);
        return;
      }
      if (btn.classList.contains("js-mf-delete")) {
        const id = btn.dataset.id || "";
        const tr = btn.closest("tr");
        const feedAll = loadManualFeed();
        const targetRec = feedAll.find(r => r.id === id) || null;
        const so = btn.dataset.so || targetRec?.saleOrderNo || id || "Row";
        const ok = confirm(`Kya aap Sale Order "${so}" ki row ko delete karna chahte hain?`);
        if (!ok) return;

        const updatedFeed = feedAll.filter(r => {
          if (id && r.id === id) return false;
          if (!id && targetRec && r === targetRec) return false;
          return true;
        });
        saveManualFeed(updatedFeed);

        // Also remove matching draft row for active/all operators so re-render never brings it back
        const draftsMap = loadManualFeedDraftsMap();
        const matchSo = String(targetRec?.saleOrderNo || so || "").trim().toUpperCase();
        const matchCode = String(targetRec?.materialCode || "").trim().toUpperCase();
        const matchEan = normalizeEanValue(targetRec?.eanNumber || "");
        let draftsChanged = false;
        Object.keys(draftsMap).forEach(opK => {
          const arr = Array.isArray(draftsMap[opK]) ? draftsMap[opK] : [];
          const filtered = arr.filter(d => {
            if (!d) return false;
            const dSo = String(d.so || "").trim().toUpperCase();
            const dCode = String(d.code || "").trim().toUpperCase();
            const dEan = normalizeEanValue(d.ean || "");
            const sameRow = (matchSo && dSo === matchSo && (!matchCode || dCode === matchCode) && (!matchEan || dEan === matchEan));
            return !sameRow;
          });
          if (filtered.length !== arr.length) {
            draftsMap[opK] = filtered;
            draftsChanged = true;
          }
        });
        if (draftsChanged) saveManualFeedDraftsMap(draftsMap);

        if (tr && tr.parentElement) tr.remove();
        renderManualFeedTable();
        renderOrderWiseUserWiseReport();
        renderOrdersTable();
        syncCompleteOrderButtonVisibility();
        showManualFeedStatus(`Sale Order "${so}" ka data delete ho gaya.`);
        return;
      }
            if (btn.classList.contains("js-ord-del")) {
        deleteOrderRecord(btn.dataset.id);
        renderOrdersModal();
        renderOrderWiseUserWiseReport();
        return;
      }
      if (btn.id === "exportCsvBtn") exportWarehouseCSV(state);
      if (btn.id === "exportJsonBtn") exportWarehouseJSON(state);
      if (btn.id === "resetPresetBtn") {
        if (confirm("Reset to 200 racks x 6 shelves preset?")) {
          state = generateExcelPreset(200, 6);
          saveWarehouseData(state);
          leftPage = 1; rightPage = 1;
          renderAll();
        }
      }
    });

    $("editForm")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const rack = (state.racks || []).find(r => r.id === $("editRackId").value);
      const shelf = rack?.shelves?.find(s => s.id === $("editShelfId").value);
      if (!rack || !shelf) return;
      rack.plant = $("editPlant").value.trim() || rack.plant;
      rack.location = $("editLocation").value.trim() || rack.location;
      rack.zone = $("editZone").value;
      rack.capacity = Math.max(1, Number($("editCapacity").value || 6));
      const sku = $("editSku").value.trim();
      const name = $("editItemName").value.trim();
      const qty = Math.max(0, Number($("editQty").value || 0));
      const articleType = $("editArticleType").value;
      const mrp = Math.max(0, Number($("editMrp")?.value || 0));
      const stamped = nowStamp();
      rack.lastUpdated = stamped;
      shelf.lastUpdated = stamped;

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
        const conflictSku = shelfHasDifferentSku(rack, shelf.id, sku);
        if (conflictSku) {
          alert(`Ek shelf (${shelf.id}) mein sirf ek hi SKU aa sakta hai. Rack ${rack.id} / ${shelf.id} mein pehle se "${conflictSku}" hai.`);
          return;
        }
      }
      shelf.item = (sku || name) ? { sku: sku || name, name: name || sku, articleType, mrp, qty, lastUpdated: stamped } : null;
      saveWarehouseData(state);
      closeEditModal();
      renderAll();
    });

    function runSearch() {
      activeQuery = $("searchInput").value;
      $("clearSearchBtn").classList.toggle("hidden", !activeQuery.trim());
      leftPage = 1;
      renderAll();
    }
    $("searchBtn")?.addEventListener("click", runSearch);
    $("searchInput")?.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); runSearch(); } });
    $("clearSearchBtn")?.addEventListener("click", () => { $("searchInput").value = ""; activeQuery = ""; $("clearSearchBtn").classList.add("hidden"); leftPage = 1; renderAll(); });

    $("zoneViewFilter")?.addEventListener("change", (e) => {
      zoneViewFilter = e.target.value || "all";
      leftPage = 1;
      renderAll();
    });
    ["plantFilter", "locationFilter", "articleFilter", "statusFilter"].forEach(id => {
      $(id)?.addEventListener("change", () => { leftPage = 1; renderAll(); });
    });

    $("leftPrevBtn")?.addEventListener("click", () => { leftPage--; renderAll(); });
    $("leftNextBtn")?.addEventListener("click", () => { leftPage++; renderAll(); });
    function runUnder80Search() {
      under80Query = $("under80SearchInput")?.value || "";
      $("under80ClearBtn")?.classList.toggle("hidden", !under80Query.trim());
      rightPage = 1;
      renderUnder80();
    }
    $("under80SearchBtn")?.addEventListener("click", runUnder80Search);
    $("under80SearchInput")?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); runUnder80Search(); }
    });
    $("under80ClearBtn")?.addEventListener("click", () => {
      if ($("under80SearchInput")) $("under80SearchInput").value = "";
      under80Query = "";
      $("under80ClearBtn")?.classList.add("hidden");
      rightPage = 1;
      renderUnder80();
    });
    $("rightPrevBtn")?.addEventListener("click", () => { rightPage--; renderAll(); });
    $("rightNextBtn")?.addEventListener("click", () => { rightPage++; renderAll(); });
    $("emptyPrevBtn")?.addEventListener("click", () => { emptyPage--; renderAll(); });
    $("emptyNextBtn")?.addEventListener("click", () => { emptyPage++; renderAll(); });

        $("manualFeedBulkBody")?.addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      const inp = e.target?.closest(".mf-b-scan");
      if (!inp) return;
      e.preventDefault();
      const val = (inp.value || "").trim();
      if (!val) return;
      const feedId = inp.dataset.feedId;
      if (feedId) {
        const all = loadManualFeed();
        const idx = all.findIndex(r => r.id === feedId);
        if (idx >= 0) {
          const target = all[idx];
          const ordQty = Math.max(1, Number(target.qty || 0));
          const prevScan = Math.max(0, Number(target.scanQty || 0));
          target.scanQty = Math.min(ordQty, prevScan + 1);
          target.time = (nowStamp().split(" ")[1]) || target.time;
          saveManualFeed(all);
          inp.value = "";
          renderManualFeedTable();
          renderOrderWiseUserWiseReport();
          document.querySelectorAll("#manualFeedBulkBody .mf-b-scan, #opAppBulkBody .mf-b-scan").forEach(el => { el.value = ""; });
          const done = target.scanQty >= ordQty;
          showManualFeedStatus(done
            ? `Order ${target.saleOrderNo} 100% COMPLETE — niche COMPLETED ORDERS mein move ho gaya!`
            : `Order ${target.saleOrderNo} scanned: ${target.scanQty}/${ordQty}`);
          setTimeout(() => {
            const nextInp = document.querySelector(`#manualFeedBulkBody .mf-b-scan[data-feed-id="${feedId}"]`) || inp;
            if (nextInp) {
              nextInp.value = "";
              nextInp.focus();
            }
          }, 0);
          return;
        }
      }
      scanRequireEanBarcode(val, inp);
    });
        $("manualFeedBulkBody")?.addEventListener("keydown", (e) => {
      const inp = e.target?.closest("input, textarea, select");
      if (!inp || inp.classList.contains("mf-b-scan")) return;
      const tr = inp.closest("tr.mf-bulk-row");
      if (!(tr?.classList.contains("mf-frozen-row") || tr?.classList.contains("mf-uneditable-row") || isOperatorScanLocked(selectedOperator))) return;
      if (["Tab", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)) return;
      if ((e.ctrlKey || e.metaKey) && ["c", "a"].includes(e.key.toLowerCase())) return;
      e.preventDefault();
    });
    $("manualFeedBulkBody")?.addEventListener("paste", (e) => {
      const inp = e.target?.closest("input");
      if (!inp) return;
      const text = e.clipboardData?.getData("text/plain") || "";
      if (pasteMatrixIntoBulkTable(inp, text)) {
        e.preventDefault();
      }
    });
    window.addEventListener("pageshow", () => {
      state = loadWarehouseData();
      renderAll();
    });
    const reloadWarehouseOnDashboard = () => {
      try {
        state = loadWarehouseData();
        if (typeof renderAll === "function") renderAll();
        else {
          if (typeof renderKPIs === "function") renderKPIs();
          if (typeof renderZoneSummary === "function") renderZoneSummary();
          if (typeof renderRackGrid === "function") renderRackGrid();
          if (typeof renderOrderWiseUserWiseReport === "function") renderOrderWiseUserWiseReport();
        }
      } catch (err) {
        console.warn("Dashboard warehouse sync failed:", err);
      }
    };

    window.addEventListener("storage", (e) => {
      if (e.key === STORAGE_KEY || e.key === null) reloadWarehouseOnDashboard();
      if (e.key === ORDERS_STORAGE_KEY || e.key === STORAGE_KEY || e.key === null) {
        renderOrderWiseUserWiseReport();
      }
    });
    window.addEventListener("racktrack:warehouse-updated", reloadWarehouseOnDashboard);
    window.addEventListener("focus", reloadWarehouseOnDashboard);
    try {
      if (typeof BroadcastChannel !== "undefined") {
        const syncCh = new BroadcastChannel("racktrack_warehouse_sync");
        syncCh.onmessage = (ev) => {
          if (ev?.data?.type === "warehouse-updated") reloadWarehouseOnDashboard();
        };
      }
    } catch {}
    $("userWiseSearch")?.addEventListener("input", renderOrderWiseUserWiseReport);
    $("dashUserWiseSearch")?.addEventListener("input", renderOrderWiseUserWiseReport);

    $("ordersNavBtn")?.addEventListener("click", (e) => {
      e.preventDefault();
      openOrdersModal();
    });
    $("dashOrdersBody")?.addEventListener("change", (e) => {
      const sel = e.target.closest(".js-dash-ord-status");
      if (!sel) return;
      updateOrderStatus(sel.dataset.id, sel.value);
        renderOrderWiseUserWiseReport();
    });
    $("ordersSearchInput")?.addEventListener("input", renderOrdersModal);
    $("ordersStatusFilter")?.addEventListener("change", renderOrdersModal);
    $("ordersTableBody")?.addEventListener("change", (e) => {
      const sel = e.target.closest(".js-ord-status");
      if (!sel) return;
      updateOrderStatus(sel.dataset.id, sel.value);
      renderOrdersModal();
    });
    $("ordersForm")?.addEventListener("submit", (e) => {
      e.preventDefault();
      addOrderRecord({
        userName: $("ordOperator")?.value || (selectedOperator !== "ALL" ? selectedOperator : "Operator"),
        sku: $("ordSku")?.value || "",
        customer: $("ordCustomer")?.value || "",
        distributorName: $("ordCustomer")?.value || "",
        qty: Number($("ordQty")?.value || 1),
        rackShelf: $("ordRack")?.value || "-",
        status: $("ordStatus")?.value || "OPEN",
        notes: $("ordNotes")?.value || ""
      });
      $("ordersFormBox")?.classList.add("hidden");
      renderOrdersModal();
      renderOrderWiseUserWiseReport();
    });

    renderAll();
  }




  function buildUserWiseSummaryRows() {
    const orders = loadOrders();
    const map = new Map();
    for (const o of orders) {
      const userName = String(o.userName || "Operator").trim() || "Operator";
      const orderNo = String(o.id || "-").trim() || "-";
      const distributorName = String(o.distributorName || o.customer || "-").trim() || "-";
      const orderQty = Math.max(0, Number(o.qty || 0));
      const scanQty = Math.max(0, Number(o.scanQty ?? 0));
      const timeVal = String(o.time || (String(o.date || "").split(" ")[1]) || "-");
      const key = `${userName.toUpperCase()}||${orderNo.toUpperCase()}||${distributorName.toUpperCase()}`;
      if (!map.has(key)) {
        map.set(key, {
          userName,
          orderNo,
          distributorName,
          orderQty,
          scanQty,
          time: timeVal
        });
      } else {
        const cur = map.get(key);
        cur.orderQty += orderQty;
        cur.scanQty += scanQty;
        if (timeVal && timeVal !== "-") cur.time = timeVal;
      }
    }
    return [...map.values()].map(r => ({
      ...r,
      pendingQty: Math.max(0, r.orderQty - r.scanQty)
    }));
  }

  function renderOrderWiseUserWiseReport() {
    const allRows = buildUserWiseSummaryRows();
    const qDash = ($("dashUserWiseSearch")?.value || "").trim().toLowerCase();
    const dashRows = allRows.filter(r => {
      if (!qDash) return true;
      return `${r.userName} ${r.orderNo} ${r.distributorName} ${r.time}`.toLowerCase().includes(qDash);
    });
    const dashBody = $("dashUserWiseReportBody");
    if (dashBody) {
      if ($("dashUserWiseBadge")) {
        const totOrd = dashRows.reduce((s, r) => s + r.orderQty, 0);
        const totScan = dashRows.reduce((s, r) => s + r.scanQty, 0);
        const totPend = dashRows.reduce((s, r) => s + r.pendingQty, 0);
        $("dashUserWiseBadge").textContent = `${dashRows.length} rows | Ord:${totOrd} Scan:${totScan} Pend:${totPend}`;
      }
      dashBody.innerHTML = dashRows.length ? dashRows.map(r => `
        <tr>
          <td><strong>${esc(r.userName)}</strong></td>
          <td>${esc(r.orderNo)}</td>
          <td>${esc(r.distributorName)}</td>
          <td>${r.orderQty.toLocaleString()}</td>
          <td>${r.scanQty.toLocaleString()}</td>
          <td>${r.pendingQty.toLocaleString()}</td>
          <td>${esc(r.time)}</td>
        </tr>
      `).join("") : `<tr><td colspan="7" class="muted">No user-wise order summary found.</td></tr>`;
    }

    const tbody = $("userWiseReportBody");
    if (!tbody) return;
    const q = ($("userWiseSearch")?.value || "").trim().toLowerCase();
    const rows = allRows.filter(r => {
      if (!q) return true;
      return `${r.userName} ${r.orderNo} ${r.distributorName} ${r.time}`.toLowerCase().includes(q);
    });
    if ($("userWiseBadge")) {
      const totOrd = rows.reduce((s, r) => s + r.orderQty, 0);
      const totScan = rows.reduce((s, r) => s + r.scanQty, 0);
      const totPend = rows.reduce((s, r) => s + r.pendingQty, 0);
      $("userWiseBadge").textContent = `${rows.length} rows | Ord:${totOrd} Scan:${totScan} Pend:${totPend}`;
    }
    tbody.innerHTML = rows.length ? rows.map(r => `
      <tr>
        <td><strong>${esc(r.userName)}</strong></td>
        <td>${esc(r.orderNo)}</td>
        <td>${esc(r.distributorName)}</td>
        <td>${r.orderQty.toLocaleString()}</td>
        <td>${r.scanQty.toLocaleString()}</td>
        <td>${r.pendingQty.toLocaleString()}</td>
        <td>${esc(r.time)}</td>
      </tr>
    `).join("") : `<tr><td colspan="7" class="muted">No user-wise order summary found.</td></tr>`;
  }


  function renderOrdersTopOperatorButtons(allOrders) {
    let container = $("ordersTopOperatorButtons");
    if (!container) {
      const hdr = document.querySelector("#ordersModal .modal-header");
      if (!hdr) return;
      container = document.createElement("div");
      container.id = "ordersTopOperatorButtons";
      container.className = "orders-top-operator-btns";
      container.setAttribute("role", "group");
      container.setAttribute("aria-label", "Operators");
      const rightBox = hdr.lastElementChild;
      hdr.insertBefore(container, rightBox || null);
    }
    const ordersList = Array.isArray(allOrders) ? allOrders : loadOrders();
    const counts = new Map();
    for (const o of ordersList) {
      const name = String(o.userName || "Operator").trim().toUpperCase();
      counts.set(name, (counts.get(name) || 0) + 1);
    }
    const baseOps = (typeof loadOperatorsList === "function") ? loadOperatorsList() : [];
    const extraOps = [...counts.keys()].filter(n => !baseOps.includes(n));
    const operators = [...new Set([...baseOps, ...extraOps])].filter(n => opKey(n) !== "ALL");
    const current = opKey(selectedOperator);

    container.style.display = "inline-flex";
    container.style.alignItems = "center";
    container.style.flexWrap = "wrap";
    container.style.gap = "6px";

    container.innerHTML = operators.map(name => {
      const key = opKey(name);
      const isActive = current === key;
      const cnt = key === "ALL" ? ordersList.length : (counts.get(name) || 0);
      return `<button type="button" class="operator-menu-btn ${isActive ? "active" : ""}" data-operator="${esc(name)}" title="Switch to ${esc(name)}">
        <span>${esc(name)}</span>
        <span class="operator-menu-count">${cnt}</span>
      </button>`;
    }).join("");
  }

  function renderOperatorSidebar(allOrders) {
    const listEl = $("operatorSidebarList");
    if (!listEl) return;
    const counts = new Map();
    for (const o of allOrders) {
      const name = String(o.userName || "Operator").trim().toUpperCase();
      counts.set(name, (counts.get(name) || 0) + 1);
    }
    const baseOps = loadOperatorsList();
    const extraOrderOps = [...counts.keys()].filter(n => !baseOps.includes(n));
    const operators = [...baseOps, ...extraOrderOps];

    listEl.innerHTML = operators.map(name => `
      <button type="button" class="operator-menu-btn ${selectedOperator === name ? "active" : ""}" data-operator="${esc(name)}">
        <span>${esc(name)}</span>
        <span class="operator-menu-count">${counts.get(name) || 0}</span>
      </button>
    `).join("");
  }

  function populateUploadOperatorSelect(allOrders) {
    const sel = $("ordersUploadOperatorSelect");
    if (!sel) return;
    const counts = new Map();
    for (const o of allOrders) {
      const name = String(o.userName || "Operator").trim().toUpperCase();
      counts.set(name, (counts.get(name) || 0) + 1);
    }
    const baseOps = loadOperatorsList();
    const extraOps = [...counts.keys()].filter(n => !baseOps.includes(n));
    const ops = [...baseOps, ...extraOps];
    const current = opKey(selectedOperator);
    sel.innerHTML = ops.map(op => `<option value="${esc(op)}" ${op === current ? "selected" : ""}>Operator: ${esc(op)}</option>`).join("");
  }




  const MANUAL_FEED_DRAFTS_KEY = "racktrack_manual_feed_drafts_by_op_v1";
  let __MEMORY_MF_DRAFTS__ = {};

  function loadManualFeedDraftsMap() {
    try {
      const raw = safeGetStorage(MANUAL_FEED_DRAFTS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") {
          __MEMORY_MF_DRAFTS__ = parsed;
          return parsed;
        }
      }
    } catch {}
    return __MEMORY_MF_DRAFTS__;
  }

  function saveManualFeedDraftsMap(mapObj) {
    __MEMORY_MF_DRAFTS__ = mapObj || {};
    safeSetStorage(MANUAL_FEED_DRAFTS_KEY, JSON.stringify(__MEMORY_MF_DRAFTS__));
  }

  function readBulkRowsFromDom() {
    const body = $("manualFeedBulkBody");
    if (!body) return [];
    return [...body.querySelectorAll("tr.mf-bulk-row")].map(tr => ({
      so: tr.querySelector(".mf-b-so")?.value || "",
      dist: tr.querySelector(".mf-b-dist")?.value || "",
      code: tr.querySelector(".mf-b-code")?.value || "",
      desc: tr.querySelector(".mf-b-desc")?.value || "",
      ean: tr.querySelector(".mf-b-ean")?.value || "",
      qty: tr.querySelector(".mf-b-qty")?.value || "",
      scan: tr.querySelector(".mf-b-scan")?.value || ""
    }));
  }

  function rowHasAnyValue(r) {
    if (!r) return false;
    return Boolean(
      String(r.so || r.saleOrderNo || "").trim() ||
      String(r.dist || r.distributorName || "").trim() ||
      String(r.code || r.materialCode || "").trim() ||
      String(r.desc || r.materialDesc || "").trim() ||
      String(r.ean || r.eanNumber || "").trim() ||
      String(r.qty ?? "").trim() !== ""
    );
  }

  function saveCurrentUserBulkDraft() {
    const op = opKey(selectedOperator);
    const rows = readBulkRowsFromDom();
    if (!rows.length) return;
    const nonEmpty = rows.filter(rowHasAnyValue);
    const mapObj = loadManualFeedDraftsMap();
    if (!nonEmpty.length) {
      // Do not wipe existing draft/feed when DOM rows are blank
      return;
    }
    mapObj[op] = rows;
    saveManualFeedDraftsMap(mapObj);
  }

  function applyBulkRowsToDom(rows) {
    const body = $("manualFeedBulkBody");
    if (!body) return;
    const trs = [...body.querySelectorAll("tr.mf-bulk-row")];
    trs.forEach((tr, i) => {
      const r = rows?.[i] || {};
      if (tr.querySelector(".mf-b-so")) tr.querySelector(".mf-b-so").value = r.so || "";
      if (tr.querySelector(".mf-b-dist")) tr.querySelector(".mf-b-dist").value = r.dist || "";
      if (tr.querySelector(".mf-b-code")) tr.querySelector(".mf-b-code").value = r.code || "";
      if (tr.querySelector(".mf-b-desc")) tr.querySelector(".mf-b-desc").value = r.desc || "";
      if (tr.querySelector(".mf-b-ean")) tr.querySelector(".mf-b-ean").value = r.ean || "";
      if (tr.querySelector(".mf-b-qty")) tr.querySelector(".mf-b-qty").value = r.qty || "";
      if (tr.querySelector(".mf-b-scan")) tr.querySelector(".mf-b-scan").value = r.scan || "";
    });
  }

  const BULK_ROWS_COUNT = 50;

  function buildBulkFeedRowsHtml(count = BULK_ROWS_COUNT) {
    const currentOp = opKey(selectedOperator);
    const allFeed = loadManualFeed();
    const opFeed = (currentOp === "ALL" ? allFeed : allFeed.filter(r => opKey(r.operator || r.operatorKey || "") === currentOp))
      .filter(r => Math.min(Math.max(1, Number(r.qty || 0)), Math.max(0, Number(r.scanQty || 0))) < Math.max(1, Number(r.qty || 0)));

    const rows = [];
    opFeed.forEach((r, idx) => {
      const ordQty = Math.max(1, Number(r.qty || 0));
      const scanQty = Math.min(ordQty, Math.max(0, Number(r.scanQty || 0)));
      const balQty = Math.max(0, ordQty - scanQty);
      const pct = Math.min(100, Math.round((scanQty / ordQty) * 100));
      rows.push(`
        <tr class="mf-bulk-row mf-frozen-row" data-feed-id="${esc(r.id)}" data-row-index="${idx}">
          <td><strong>${idx + 1}</strong></td>
          <td><input type="text" class="mf-b-so" value="${esc(r.saleOrderNo)}" readonly disabled style="width:110px;padding:4px 6px;border-radius:4px;border:1px solid var(--gridline);background:#121b29;color:#e6edf7;" /></td>
          <td><input type="text" class="mf-b-dist" value="${esc(r.distributorName)}" readonly disabled style="width:135px;padding:4px 6px;border-radius:4px;border:1px solid var(--gridline);background:#121b29;color:#e6edf7;" /></td>
          <td><input type="text" class="mf-b-code" value="${esc(r.materialCode)}" readonly disabled style="width:100px;padding:4px 6px;border-radius:4px;border:1px solid var(--gridline);background:#121b29;color:#e6edf7;" /></td>
          <td><input type="text" class="mf-b-desc" value="${esc(r.materialDesc)}" readonly disabled style="width:140px;padding:4px 6px;border-radius:4px;border:1px solid var(--gridline);background:#121b29;color:#e6edf7;" /></td>
          <td><input type="text" class="mf-b-ean" value="${esc(r.eanNumber)}" readonly disabled style="width:120px;padding:4px 6px;border-radius:4px;border:1px solid var(--gridline);background:#121b29;color:#e6edf7;" /></td>
          <td><input type="number" class="mf-b-qty" value="${ordQty}" readonly disabled style="width:74px;padding:4px 6px;border-radius:4px;border:1px solid var(--gridline);background:#121b29;color:#e6edf7;" /></td>
          <td><strong class="mf-scan-val">${scanQty}</strong></td>
          <td><strong class="mf-bal-val">${balQty}</strong></td>
          <td><span class="pill pill-occ mf-pct-pill">${pct}%</span></td>
          <td style="white-space:nowrap;"><button type="button" class="btn btn-danger btn-sm js-mf-delete" data-id="${esc(r.id)}" data-so="${esc(r.saleOrderNo)}">Del</button></td>
        </tr>
      `);
    });

    const baseIdx = opFeed.length;
    for (let i = 0; i < count; i++) {
      const rNum = baseIdx + i + 1;
      rows.push(`
        <tr class="mf-bulk-row" data-row-index="${baseIdx + i}">
          <td><strong>${rNum}</strong></td>
          <td><input type="text" class="mf-b-so" placeholder="SO-${rNum}" style="width:110px;padding:4px 6px;border-radius:4px;border:1px solid var(--gridline);background:var(--panel);color:var(--text);" /></td>
          <td><input type="text" class="mf-b-dist" placeholder="Distributor Name" style="width:135px;padding:4px 6px;border-radius:4px;border:1px solid var(--gridline);background:var(--panel);color:var(--text);" /></td>
          <td><input type="text" class="mf-b-code" placeholder="SKU / Code" style="width:100px;padding:4px 6px;border-radius:4px;border:1px solid var(--gridline);background:var(--panel);color:var(--text);" /></td>
          <td><input type="text" class="mf-b-desc" placeholder="Material Description" style="width:140px;padding:4px 6px;border-radius:4px;border:1px solid var(--gridline);background:var(--panel);color:var(--text);" /></td>
          <td><input type="text" class="mf-b-ean" placeholder="EAN Number" style="width:120px;padding:4px 6px;border-radius:4px;border:1px solid var(--gridline);background:var(--panel);color:var(--text);" /></td>
          <td><input type="number" class="mf-b-qty" min="1" placeholder="Qty" style="width:74px;padding:4px 6px;border-radius:4px;border:1px solid var(--gridline);background:var(--panel);color:var(--text);" /></td>
          <td><span class="muted">0</span></td>
          <td><span class="muted">-</span></td>
          <td><span class="muted">0%</span></td>
          <td style="white-space:nowrap;"><button type="button" class="btn btn-ghost btn-sm js-mf-bulk-clear-row" data-row-index="${baseIdx + i}">Clear</button></td>
        </tr>
      `);
    }
    return rows.join("");
  }

  
  function normalizeEanValue(val) {
    let s = String(val ?? "").trim().toUpperCase();
    if (/^\d+\.0+$/.test(s)) s = s.replace(/\.0+$/, "");
    return s.replace(/[^0-9A-Z]/g, "");
  }

  

  const PENDING_COMPLETE_KEY = "racktrack_pending_complete_by_op_v1";
  let __MEMORY_PENDING_COMPLETE__ = {};

  function loadPendingCompleteMap() {
    try {
      const raw = safeGetStorage(PENDING_COMPLETE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") {
          __MEMORY_PENDING_COMPLETE__ = parsed;
          return { ...parsed };
        }
      }
    } catch {}
    return { ...__MEMORY_PENDING_COMPLETE__ };
  }

  function savePendingCompleteMap(mapObj) {
    const clean = (mapObj && typeof mapObj === "object") ? mapObj : {};
    __MEMORY_PENDING_COMPLETE__ = { ...clean };
    try {
      safeSetStorage(PENDING_COMPLETE_KEY, JSON.stringify(clean));
    } catch {}
  }

  function setOperatorPendingComplete(op, pendingItem) {
    const k = opKey(op);
    if (!k || k === "ALL") return;
    const mapObj = loadPendingCompleteMap();
    if (pendingItem) {
      mapObj[k] = pendingItem;
    } else {
      delete mapObj[k];
    }
    savePendingCompleteMap(mapObj);
  }

  function getOperatorPendingComplete(op = selectedOperator) {
    const k = opKey(op);
    if (!k || k === "ALL") return null;
    const mapObj = loadPendingCompleteMap();
    const item = mapObj[k];
    return (item && typeof item === "object") ? item : null;
  }

  function isCurrentOperatorOrder100Complete() {
    const currentOp = opKey(selectedOperator);
    const all = loadManualFeed();
    const list = currentOp === "ALL"
      ? all
      : all.filter(r => opKey(r.operator || r.operatorKey || "") === currentOp);

    if (!list.length) {
      if (currentOp !== "ALL" && getOperatorPendingComplete(currentOp)) {
        return true;
      }
      return false;
    }

    const totOrd = list.reduce((s, r) => s + Math.max(0, Number(r.qty || 0)), 0);
    if (totOrd <= 0) return false;

    const allRowsComplete = list.every(r => {
      const ordQty = Math.max(1, Number(r.qty || 0));
      const scanQty = Math.min(ordQty, Math.max(0, Number(r.scanQty || 0)));
      return scanQty >= ordQty;
    });
    const totScan = list.reduce((s, r) => s + Math.min(Number(r.qty || 0), Math.max(0, Number(r.scanQty || 0))), 0);
    return allRowsComplete && totScan >= totOrd;
  }

  function syncCompleteOrderButtonVisibility() {
    const btn = $("manualFeedCompleteOrderBtn");
    if (!btn) return;
    const ready = isCurrentOperatorOrder100Complete();
    btn.classList.toggle("hidden", !ready);
    btn.style.display = ready ? "inline-flex" : "none";
    btn.style.visibility = ready ? "visible" : "hidden";
    btn.style.opacity = ready ? "1" : "0";
  }


  function deductOrderQtyFromDashboardStock(orderRows, stamp) {
    if (!Array.isArray(orderRows) || !orderRows.length) {
      return { deductedQty: 0, matchedItems: 0, shortfallQty: 0 };
    }
    const currentData = (typeof loadWarehouseData === "function") ? loadWarehouseData() : state;
    if (!currentData || !Array.isArray(currentData.racks)) {
      return { deductedQty: 0, matchedItems: 0, shortfallQty: 0 };
    }

    const normCode = (v) => String(v || "").trim().toUpperCase();
    const normEan = (v) => normalizeEanValue(v || "");
    let totalDeducted = 0;
    let totalShortfall = 0;
    let matchedItems = 0;

    for (const row of orderRows) {
      const targetSku = normCode(row.materialCode || row.sku || "");
      const targetEan = normEan(row.eanNumber || row.ean || "");
      const targetDesc = normCode(row.materialDesc || row.desc || "");
      let needQty = Math.max(0, Number(row.scanQty || row.qty || 0));
      if (needQty <= 0) continue;

      let rowMatched = false;
      for (const rack of currentData.racks) {
        if (needQty <= 0) break;
        const shelves = Array.isArray(rack.shelves) ? rack.shelves : [];
        for (const shelf of shelves) {
          if (needQty <= 0) break;
          const item = shelf && shelf.item;
          if (!item) continue;

          const itemSku = normCode(item.sku || "");
          const itemEan = normEan(item.ean || item.eanNumber || item.barcode || "");
          const itemName = normCode(item.name || "");
          const isMatch =
            (targetSku && itemSku === targetSku) ||
            (targetEan && itemEan && itemEan === targetEan) ||
            (targetDesc && itemName && itemName === targetDesc);

          if (!isMatch) continue;
          rowMatched = true;

          const curQty = Math.max(0, Number(item.qty || 0));
          if (curQty <= 0) continue;

          const take = Math.min(curQty, needQty);
          const nextQty = Math.max(0, curQty - take);
          needQty -= take;
          totalDeducted += take;

          shelf.lastUpdated = stamp;
          rack.lastUpdated = stamp;
          if (nextQty <= 0) {
            shelf.item = null;
          } else {
            item.qty = nextQty;
            item.lastUpdated = stamp;
          }
        }
      }
      if (rowMatched) matchedItems++;
      if (needQty > 0) totalShortfall += needQty;
    }

    state = currentData;
    if (typeof saveWarehouseData === "function") {
      saveWarehouseData(state);
    }
    if (typeof renderAll === "function") {
      renderAll();
    } else {
      try { renderKPIs(); } catch {}
      try { renderZoneTables(getFilteredRows()); } catch {}
      try { renderUnder80(); } catch {}
      try { renderEmptyRacks(); } catch {}
    }

    return { deductedQty: totalDeducted, matchedItems, shortfallQty: totalShortfall };
  }

  function completeAndResetCurrentOperatorOrder() {
    const currentOp = opKey(selectedOperator);
    const all = loadManualFeed();
    const list = currentOp === "ALL"
      ? all
      : all.filter(r => opKey(r.operator || r.operatorKey || "") === currentOp);

    const pendingItem = (currentOp !== "ALL") ? getOperatorPendingComplete(currentOp) : null;
    const hasRealFeedRows = list.length > 0;
    if (!hasRealFeedRows && !pendingItem) {
      showScanPopup("COMPLETE ORDER", "Submit karne ke liye koi order data nahi mila.", true);
      return false;
    }

    const stamp = nowStamp();
    const timePart = stamp.split(" ")[1] || "00:00";
    let stockSummary = { deductedQty: 0, matchedItems: 0, shortfallQty: 0 };

    if (hasRealFeedRows) {
      const orders = loadOrders();

      // Mark matching orders as COMPLETED and ensure summary report reflects submission
      const matchedSoSet = new Set(list.map(r => String(r.saleOrderNo || "").trim().toUpperCase()).filter(Boolean));
      let updatedExisting = false;
      orders.forEach(o => {
        const soKey = String(o.id || "").trim().toUpperCase();
        const opMatch = currentOp === "ALL" || opKey(o.userName || "") === currentOp;
        if (opMatch && matchedSoSet.has(soKey)) {
          o.status = "COMPLETED";
          o.scanQty = Math.max(Number(o.qty || 0), Number(o.scanQty || 0));
          o.time = timePart;
          updatedExisting = true;
        }
      });

      if (!updatedExisting) {
        const grouped = new Map();
        for (const r of list) {
          const so = String(r.saleOrderNo || "ORDER").trim() || "ORDER";
          const opName = opKey(r.operator || r.operatorKey || (currentOp === "ALL" ? "OPERATOR" : currentOp));
          const key = `${opName}||${so}`;
          const ordQty = Math.max(0, Number(r.qty || 0));
          const scanQty = Math.max(ordQty, Number(r.scanQty || 0));
          if (!grouped.has(key)) {
            grouped.set(key, {
              id: so,
              date: stamp,
              time: timePart,
              userName: opName,
              customer: r.distributorName || "-",
              distributorName: r.distributorName || "-",
              sku: r.materialCode || "-",
              qty: ordQty,
              scanQty,
              rackShelf: r.eanNumber ? `EAN:${r.eanNumber}` : "-",
              status: "COMPLETED",
              notes: "100% Fulfilled & Submitted"
            });
          } else {
            const cur = grouped.get(key);
            cur.qty += ordQty;
            cur.scanQty += scanQty;
          }
        }
        for (const rec of grouped.values()) {
          orders.unshift(rec);
        }
      }
      saveOrders(orders);

      // Deduct completed order quantities from dashboard rack/shelf stock
      stockSummary = deductOrderQtyFromDashboardStock(list, stamp);
    }

    // Remove submitted operator rows from active manual feed
    const remainingFeed = currentOp === "ALL"
      ? []
      : all.filter(r => opKey(r.operator || r.operatorKey || "") !== currentOp);
    saveManualFeed(remainingFeed);

    // Clear draft & lock state for this operator so table resets cleanly
    const draftsMap = loadManualFeedDraftsMap();
    if (currentOp === "ALL") {
      Object.keys(draftsMap).forEach(k => delete draftsMap[k]);
    } else {
      delete draftsMap[currentOp];
    }
    saveManualFeedDraftsMap(draftsMap);
    if (currentOp !== "ALL") {
      setOperatorScanLocked(currentOp, false);
      setOperatorPendingComplete(currentOp, null);
    } else {
      savePendingCompleteMap({});
    }

    // Clear uploaded Excel report for this operator if present
    const excelMap = loadOrdersExcelMap();
    if (currentOp === "ALL") {
      Object.keys(excelMap).forEach(k => delete excelMap[k]);
    } else {
      delete excelMap[currentOp];
    }
    saveOrdersExcelMap(excelMap);

    // Reset bulk table rows & scan input
    ensureBulkFeedRows(true);
    if ($("mfRequireEanScan")) $("mfRequireEanScan").value = "";
    if ($("ordersExcelFileName")) {
      $("ordersExcelFileName").textContent = `[${currentOp}] No Excel file uploaded yet.`;
    }

    updateManualFeedSummaryMeta();
    renderManualFeedTable();
    renderOrderWiseUserWiseReport();
    renderOrdersTable();
    syncCompleteOrderButtonVisibility();

    const msg = `[${currentOp}] ka order 100% COMPLETE hokar submit ho gaya, dashboard stock se ${stockSummary.deductedQty.toLocaleString()} qty minus ho gayi${stockSummary.shortfallQty > 0 ? ` (shortfall: ${stockSummary.shortfallQty.toLocaleString()})` : ""}, aur table reset ho gayi hai.`;
    showScanPopup("ORDER SUBMITTED", msg, false);
    try { window.alert(`ORDER SUBMITTED\n${msg}`); } catch {}
    return true;
  }

  function updateManualFeedSummaryMeta() {
    const currentOp = opKey(selectedOperator);
    const all = loadManualFeed();
    const list = currentOp === "ALL"
      ? all
      : all.filter(r => opKey(r.operator || r.operatorKey || "") === currentOp);

    const completedList = list.filter(r => {
      const ordQty = Math.max(1, Number(r.qty || 0));
      const scanQty = Math.min(ordQty, Math.max(0, Number(r.scanQty || 0)));
      return scanQty >= ordQty;
    });

    if ($("manualFeedOperatorBadge")) {
      $("manualFeedOperatorBadge").textContent = `OPERATOR: ${currentOp}`;
    }
    if ($("manualFeedMeta")) {
      const totOrd = list.reduce((s, r) => s + Math.max(0, Number(r.qty || 0)), 0);
      const totScan = list.reduce((s, r) => s + Math.min(Math.max(0, Number(r.qty || 0)), Math.max(0, Number(r.scanQty || 0))), 0);
      const totBal = list.reduce((s, r) => {
        const oq = Math.max(0, Number(r.qty || 0));
        const sq = Math.min(oq, Math.max(0, Number(r.scanQty || 0)));
        return s + Math.max(0, oq - sq);
      }, 0);
      const pct = totOrd > 0 ? Math.round((totScan / totOrd) * 100) : 0;
      $("manualFeedMeta").textContent = `Operator: ${currentOp} | Active: ${list.length - completedList.length} | Completed (100%): ${completedList.length} | Order Qty: ${totOrd.toLocaleString()} | Scan Qty: ${totScan.toLocaleString()} | Balance: ${totBal.toLocaleString()} | Fulfillment: ${pct}%`;
    }
  }

  function showScanPopup(title, message, isError = false) {
    showManualFeedStatus(`${title}: ${message}`, isError);
    try {
      const existing = document.getElementById("mfScanPopupToast");
      if (existing) existing.remove();
      const toast = document.createElement("div");
      toast.id = "mfScanPopupToast";
      toast.setAttribute("role", "alert");
      toast.style.cssText = [
        "position:fixed",
        "top:18px",
        "right:18px",
        "z-index:99999",
        "max-width:420px",
        "padding:14px 18px",
        "border-radius:10px",
        "font-weight:700",
        "font-size:0.86rem",
        "box-shadow:0 12px 32px rgba(0,0,0,0.55)",
        "border:1px solid " + (isError ? "#fb7185" : "#ff2a55"),
        "background:" + (isError ? "#2a0c14" : "#071a10"),
        "color:" + (isError ? "#ffe4e6" : "#ecfccb")
      ].join(";");
      toast.innerHTML = `<div style="font-size:0.75rem;letter-spacing:0.06em;text-transform:uppercase;opacity:0.85;margin-bottom:4px;">${esc(title)}</div><div>${esc(message)}</div>`;
      document.body.appendChild(toast);
      setTimeout(() => toast.remove(), 3500);
    } catch {}
    if (isError && typeof window.alert === "function") {
      try { window.alert(`${title}\n${message}`); } catch {}
    }
  }

  function syncRowDomFromRecord(rec) {
    if (!rec) return;
    const body = $("manualFeedBulkBody");
    if (!body) return;
    const tr = body.querySelector(`tr.mf-bulk-row[data-feed-id="${CSS && CSS.escape ? CSS.escape(rec.id) : rec.id}"]`)
      || [...body.querySelectorAll("tr.mf-bulk-row")].find(r => r.dataset.feedId === rec.id);
    if (!tr) return;
    const ordQty = Math.max(1, Number(rec.qty || 0));
    const scanQty = Math.min(ordQty, Math.max(0, Number(rec.scanQty || 0)));
    const balQty = Math.max(0, ordQty - scanQty);
    const pct = Math.min(100, Math.round((scanQty / ordQty) * 100));
    const scanEl = tr.querySelector(".mf-scan-val");
    const balEl = tr.querySelector(".mf-bal-val");
    const pctEl = tr.querySelector(".mf-pct-pill");
    if (scanEl) scanEl.textContent = String(scanQty);
    if (balEl) balEl.textContent = String(balQty);
    if (pctEl) {
      pctEl.textContent = `${pct}%`;
      if (pct >= 100) pctEl.classList.add("pill-complete-neon");
    }
    tr.classList.add("mf-scan-matched-flash");
    setTimeout(() => tr.classList.remove("mf-scan-matched-flash"), 900);
  }

  function processTopEanScan(rawEan) {
    const scannedNorm = normalizeEanValue(rawEan);
    const inp = $("mfRequireEanScan");
    if (!scannedNorm) {
      showScanPopup("SCAN ALERT", "Pehle EAN number scan karein ya enter karein.", true);
      if (inp) inp.focus();
      return false;
    }

    const op = opKey(selectedOperator);
    const feed = loadManualFeed();

    const belongsToSelectedOp = (r) => {
      if (op === "ALL") return true;
      return opKey(r.operator || r.operatorKey || "") === op;
    };

    let matchedFeedIdx = feed.findIndex(r => {
      if (!belongsToSelectedOp(r)) return false;
      const sameEan = normalizeEanValue(r.eanNumber || "") === scannedNorm;
      if (!sameEan) return false;
      const ordQty = Math.max(1, Number(r.qty || 0));
      const curScan = Math.max(0, Number(r.scanQty || 0));
      return curScan < ordQty;
    });
    if (matchedFeedIdx < 0 && op === "ALL") {
      matchedFeedIdx = feed.findIndex(r => normalizeEanValue(r.eanNumber || "") === scannedNorm);
    }

    const draftsMap = loadManualFeedDraftsMap();
    const draftRows = Array.isArray(draftsMap[op]) ? draftsMap[op].map(d => ({ ...d })) : [];
    let matchedDraftIdx = -1;
    if (matchedFeedIdx < 0) {
      matchedDraftIdx = draftRows.findIndex(r => {
        const eanNorm = normalizeEanValue(r.ean || r.eanNumber || "");
        if (!eanNorm || eanNorm !== scannedNorm) return false;
        const ordQty = Math.max(0, Number(r.qty || 0));
        const curScan = Math.max(0, Number(r.scan || r.scanQty || 0));
        return ordQty <= 0 || curScan < ordQty;
      });
      if (matchedDraftIdx < 0) {
        matchedDraftIdx = draftRows.findIndex(r => normalizeEanValue(r.ean || r.eanNumber || "") === scannedNorm);
      }
    }

    if (matchedFeedIdx < 0 && matchedDraftIdx < 0) {
      const msg = op === "ALL"
        ? `EAN "${rawEan}" kisi bhi row se match nahi hua.`
        : `EAN "${rawEan}" operator [${op}] ke orders mein nahi mila (dusre operator ke order se scan nahi hoga).`;
      showScanPopup("EAN NOT MATCHED", msg, true);
      if (inp) { inp.select(); inp.focus(); }
      return false;
    }

    let matchedSo = "";
    let finalOrd = 0;
    let finalScan = 0;
    let finalBal = 0;
    let finalPct = 0;
    let completedNow = false;
    let matchedRec = null;

    if (matchedFeedIdx >= 0) {
      const rec = feed[matchedFeedIdx];
      const ordQty = Math.max(1, Number(rec.qty || 0));
      const prevScan = Math.max(0, Number(rec.scanQty || 0));
      const nextScan = Math.min(ordQty, prevScan + 1);
      rec.scanQty = nextScan;
      rec.balanceQty = Math.max(0, ordQty - nextScan);
      rec.fulfillmentPct = Math.min(100, Math.round((nextScan / ordQty) * 100));
      rec.status = nextScan >= ordQty ? "COMPLETE" : "PARTIAL";
      rec.time = (nowStamp().split(" ")[1]) || rec.time;

      const recSo = String(rec.saleOrderNo || "").trim().toUpperCase();
      let dIdx = draftRows.findIndex(d =>
        normalizeEanValue(d.ean || d.eanNumber || "") === scannedNorm &&
        String(d.so || "").trim().toUpperCase() === recSo
      );
      if (dIdx < 0) {
        dIdx = draftRows.findIndex(d => normalizeEanValue(d.ean || d.eanNumber || "") === scannedNorm);
      }

      const orders = loadOrders();
      orders.forEach(o => {
        const sameSo = String(o.id || "").trim().toUpperCase() === String(rec.saleOrderNo || "").trim().toUpperCase();
        const sameSku = String(o.sku || "").trim().toUpperCase() === String(rec.materialCode || "").trim().toUpperCase();
        if (sameSo && sameSku) {
          o.scanQty = nextScan;
          if (nextScan >= ordQty) o.status = "COMPLETED";
        }
      });
      saveOrders(orders);

      matchedRec = { ...rec };
      matchedSo = rec.saleOrderNo || "";
      finalOrd = ordQty;
      finalScan = nextScan;
      finalBal = rec.balanceQty;
      finalPct = rec.fulfillmentPct;
      completedNow = nextScan >= ordQty;

      if (completedNow) {
        const completedOpKey = opKey(rec.operator || rec.operatorKey || op);
        // Remove completed row and its data from feed
        feed.splice(matchedFeedIdx, 1);
        saveManualFeed(feed);
        const remainingForOp = feed.filter(r => opKey(r.operator || r.operatorKey || "") === completedOpKey);
        if (!remainingForOp.length && completedOpKey && completedOpKey !== "ALL") {
          // Button-only 1-pc sentinel: no stock, order, report, or qty impact
          setOperatorPendingComplete(completedOpKey, { buttonOnly: true, qty: 1 });
        }

        // Remove matching draft row
        if (dIdx >= 0) {
          draftRows.splice(dIdx, 1);
          draftsMap[op] = draftRows;
          saveManualFeedDraftsMap(draftsMap);
        }

        // Remove matching uploaded Excel row for this operator if present
        const recOp = opKey(rec.operator || rec.operatorKey || op);
        const excelData = getOperatorExcelData(recOp);
        if (excelData && Array.isArray(excelData.rows) && excelData.rows.length) {
          const filteredExcel = excelData.rows.filter(er => {
            const vals = Object.values(er || {}).map(v => normalizeEanValue(v));
            const soMatch = String(er.saleOrderNo || er.SO || er.OrderNo || er.order_no || "").trim().toUpperCase() === String(rec.saleOrderNo || "").trim().toUpperCase();
            const eanMatch = vals.includes(scannedNorm);
            return !(soMatch && eanMatch);
          });
          if (filteredExcel.length !== excelData.rows.length) {
            setOperatorExcelData(recOp, { ...excelData, rows: filteredExcel });
          }
        }
      } else {
        saveManualFeed(feed);
        if (dIdx >= 0) {
          draftRows[dIdx].scan = String(nextScan);
          draftsMap[op] = draftRows;
          saveManualFeedDraftsMap(draftsMap);
        }
      }
    } else if (matchedDraftIdx >= 0) {
      const row = draftRows[matchedDraftIdx];
      const ordQty = Math.max(1, Number(row.qty || 0));
      const nextScan = Math.min(ordQty, Math.max(0, Number(row.scan || row.scanQty || 0)) + 1);
      row.scan = String(nextScan);
      row.balanceQty = Math.max(0, ordQty - nextScan);
      draftsMap[op] = draftRows;
      saveManualFeedDraftsMap(draftsMap);
      matchedSo = row.so || "";
      finalOrd = ordQty;
      finalScan = nextScan;
      finalBal = Math.max(0, ordQty - nextScan);
      finalPct = Math.min(100, Math.round((nextScan / ordQty) * 100));
      completedNow = nextScan >= ordQty;
    }

    updateManualFeedSummaryMeta();
    renderManualFeedTable();
    renderOrderWiseUserWiseReport();
    if (matchedRec) {
      syncRowDomFromRecord(matchedRec);
      const updatedDraftsMap = loadManualFeedDraftsMap();
      const opDrafts = Array.isArray(updatedDraftsMap[op]) ? updatedDraftsMap[op] : [];
      if (opDrafts.length) applyBulkRowsToDom(opDrafts);
    }

    if (inp) {
      inp.value = "";
      inp.focus();
    }

    syncCompleteOrderButtonVisibility();
    if (completedNow) {
      const msg = `EAN ${rawEan}${matchedSo ? " (SO: " + matchedSo + ")" : ""} — Scan: ${finalScan}/${finalOrd}, Balance: 0, Fulfillment: 100% COMPLETE!`;
      showScanPopup("FULFILLMENT COMPLETE", msg, false);
    } else {
      showManualFeedStatus(
        `EAN ${rawEan} matched${matchedSo ? " (SO: " + matchedSo + ")" : ""} | Scan Qty: ${finalScan}/${finalOrd} | Balance: ${finalBal} | Fulfillment: ${finalPct}%`
      );
    }
    return true;
  }

  function ensureBulkFeedRows(reset = false) {
    const body = $("manualFeedBulkBody");
    if (!body) return;
    body.innerHTML = buildBulkFeedRowsHtml(BULK_ROWS_COUNT);
    const op = opKey(selectedOperator);
    if (reset) {
      const mapObj = loadManualFeedDraftsMap();
      delete mapObj[op];
      saveManualFeedDraftsMap(mapObj);
      applyBulkRowsToDom([]);
      return;
    }
    const mapObj = loadManualFeedDraftsMap();
    let rows = Array.isArray(mapObj[op]) ? mapObj[op] : [];
    if (!rows.length) {
      const feed = loadManualFeed();
      const filtered = op === "ALL"
        ? feed
        : feed.filter(r => opKey(r.operator || r.operatorKey || "") === op);
      if (filtered.length) {
        rows = filtered.map(r => ({
          so: r.saleOrderNo || "",
          dist: r.distributorName || "",
          code: r.materialCode || "",
          desc: r.materialDesc || "",
          ean: r.eanNumber || "",
          qty: r.qty || "",
          scan: r.scanQty || ""
        }));
      }
    }
    applyBulkRowsToDom(rows);
    applyBulkTableFreezeState();
  }

  function pasteMatrixIntoBulkTable(startInput, clipboardText) {
    
    const body = $("manualFeedBulkBody");
    if (!body || !startInput) return false;
    const raw = String(clipboardText || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
    const lines = raw.split("\n").filter((l, idx, arr) => !(idx === arr.length - 1 && l === ""));
    if (!lines.length) return false;

    const matrix = lines.map(line => {
      if (line.includes("\t")) return line.split("\t");
      return splitCsvLine(line, ",");
    });

    const isMultiCell = matrix.length > 1 || (matrix[0] && matrix[0].length > 1);
    if (!isMultiCell) return false;

    const colClasses = [".mf-b-so", ".mf-b-dist", ".mf-b-code", ".mf-b-desc", ".mf-b-ean", ".mf-b-qty", ".mf-b-scan"];
    const startTr = startInput.closest("tr.mf-bulk-row");
    const allTrs = [...body.querySelectorAll("tr.mf-bulk-row")];
    const startRowIdx = Math.max(0, allTrs.indexOf(startTr));
    const startColIdx = Math.max(0, colClasses.findIndex(cls => startInput.classList.contains(cls.slice(1))));

    let filledRows = 0;
    for (let r = 0; r < matrix.length; r++) {
      const targetRowIdx = startRowIdx + r;
      if (targetRowIdx >= allTrs.length) break;
      const tr = allTrs[targetRowIdx];
      const cells = matrix[r] || [];
      let rowHadValue = false;
      for (let c = 0; c < cells.length; c++) {
        const targetColIdx = startColIdx + c;
        if (targetColIdx >= colClasses.length) break;
        const inp = tr.querySelector(colClasses[targetColIdx]);
        if (inp) {
          const val = String(cells[c] ?? "").trim();
          inp.value = val;
          if (val !== "") rowHadValue = true;
        }
      }
      if (rowHadValue) filledRows++;
    }

    saveCurrentUserBulkDraft();
    showManualFeedStatus(`${filledRows} row(s) Excel/Sheets se paste ho gayi hain. Ab START SCAN dabayein.`);
    return true;
  }

  function submitSingleBulkRow(tr) {
    if (!tr) return;
    const so = (tr.querySelector(".mf-b-so")?.value || "").trim();
    const dist = (tr.querySelector(".mf-b-dist")?.value || "").trim();
    const code = (tr.querySelector(".mf-b-code")?.value || "").trim().toUpperCase();
    const desc = (tr.querySelector(".mf-b-desc")?.value || "").trim();
    const ean = (tr.querySelector(".mf-b-ean")?.value || "").trim();
    const qty = Number(tr.querySelector(".mf-b-qty")?.value || 0);
    if (!so || !dist || !code || !Number.isFinite(qty) || qty <= 0) {
      showManualFeedStatus("Is row mein Sale Order No, Distributor Name, Material Code aur Qty bharna zaroori hai.", true);
      return;
    }
    const currentOp = opKey(selectedOperator);
    const opName = currentOp === "ALL" ? "OPERATOR" : currentOp;
    const stamp = nowStamp();
    const timePart = stamp.split(" ")[1] || "00:00";
    const entry = {
      id: `MF-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      saleOrderNo: so,
      distributorName: dist,
      materialCode: code,
      materialDesc: desc || code,
      eanNumber: ean || "-",
      qty,
      scanQty: 0,
      operator: opName,
      operatorKey: opKey(opName),
      time: timePart,
      date: stamp
    };
    const list = loadManualFeed();
    list.unshift(entry);
    saveManualFeed(list);
    addOrderRecord({
      id: so, date: stamp, time: timePart, userName: opName,
      customer: dist, distributorName: dist, sku: code, qty, scanQty: 0,
      rackShelf: ean ? `EAN:${ean}` : "-", status: "OPEN", notes: desc || ""
    });
    tr.querySelectorAll("input").forEach(inp => { inp.value = ""; });
    renderManualFeedTable();
    renderOrderWiseUserWiseReport();
    showManualFeedStatus(`Order ${so} (${code}) submit ho gaya.`);
  }

  const SCAN_LOCK_KEY = "racktrack_scan_locked_by_op_v1";
  let __MEMORY_SCAN_LOCK__ = {};

  function loadScanLockMap() {
    try {
      const raw = safeGetStorage(SCAN_LOCK_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") {
          __MEMORY_SCAN_LOCK__ = parsed;
          return parsed;
        }
      }
    } catch {}
    return __MEMORY_SCAN_LOCK__;
  }

  function saveScanLockMap(mapObj) {
    __MEMORY_SCAN_LOCK__ = mapObj || {};
    safeSetStorage(SCAN_LOCK_KEY, JSON.stringify(__MEMORY_SCAN_LOCK__));
  }

  function getActiveOperatorFreezeKey(op = selectedOperator) {
    const k = opKey(op);
    return k && k !== "ALL" ? k : "";
  }

  function isOperatorScanLocked(op = selectedOperator) {
    const k = getActiveOperatorFreezeKey(op);
    if (!k) return false;
    const mapObj = loadScanLockMap();
    return Boolean(mapObj[k]);
  }

  function setOperatorScanLocked(op, locked) {
    const k = getActiveOperatorFreezeKey(op);
    if (!k) return;
    const mapObj = loadScanLockMap();
    mapObj[k] = Boolean(locked);
    saveScanLockMap(mapObj);
  }

  function applyBulkTableFreezeState() {
    const body = $("manualFeedBulkBody");
    const wrap = $("manualFeedUnifiedWrap");
    const btn = $("manualFeedBulkSubmitBtn");
    const pasteBtn = null;
    const add50Btn = $("manualFeedAdd50RowsBtn");
    const clear50Btn = $("manualFeedClearBulkBtn");

    const lockOp = getActiveOperatorFreezeKey(selectedOperator);
    const locked = Boolean(lockOp && isOperatorScanLocked(lockOp));

    if (body) {
      body.querySelectorAll("tr.mf-bulk-row").forEach(tr => {
        const isFeedRow = Boolean(tr.dataset.feedId);
        const freezeRow = locked || isFeedRow;

        tr.classList.toggle("mf-frozen-row", freezeRow);
        tr.classList.toggle("mf-uneditable-row", freezeRow);
        tr.style.display = "";
        tr.style.visibility = "visible";
        tr.style.opacity = "1";

        tr.querySelectorAll("input, select, textarea").forEach(el => {
          if (el.classList.contains("mf-b-scan")) {
            el.disabled = false;
            el.readOnly = false;
            el.removeAttribute("aria-readonly");
            return;
          }
          el.disabled = freezeRow;
          el.readOnly = freezeRow;
          if (freezeRow) {
            el.setAttribute("aria-readonly", "true");
            if (el.dataset.prevTabindex === undefined) {
              el.dataset.prevTabindex = String(el.tabIndex >= 0 ? el.tabIndex : 0);
            }
            el.tabIndex = -1;
          } else {
            el.removeAttribute("aria-readonly");
            if (el.dataset.prevTabindex !== undefined) {
              el.tabIndex = Number(el.dataset.prevTabindex) || 0;
              delete el.dataset.prevTabindex;
            }
          }
          el.style.opacity = "1";
          el.style.visibility = "visible";
        });

        tr.querySelectorAll(".js-mf-bulk-clear-row").forEach(actBtn => {
          actBtn.disabled = freezeRow;
        });
        tr.querySelectorAll(".js-mf-delete").forEach(actBtn => {
          actBtn.disabled = false;
        });
      });
    }

    if (wrap) {
      wrap.classList.toggle("scan-locked", locked);
      wrap.style.opacity = "1";
      wrap.style.visibility = "visible";
    }
    if (pasteBtn) pasteBtn.disabled = locked;
    if (add50Btn) add50Btn.disabled = locked;
    if (clear50Btn) clear50Btn.disabled = locked;
    if (btn) {
      btn.textContent = "START SCAN";
      btn.classList.toggle("btn-warning", locked);
      btn.classList.toggle("btn-success", !locked);
      btn.setAttribute("aria-pressed", locked ? "true" : "false");
      btn.title = locked ? `Scan locked for ${lockOp} (click to unlock)` : "Start scan and lock table";
    }
  }

  function importUploadedExcelToManualFeedIfNeeded(op) {
    const cleanOp = opKey(op);
    const excelData = getOperatorExcelData(cleanOp);
    if (!excelData || !Array.isArray(excelData.rows) || !excelData.rows.length) return 0;

    const existingFeed = loadManualFeed();
    const opExisting = existingFeed.filter(r => opKey(r.operator || r.operatorKey || "") === cleanOp);
    if (opExisting.length) return 0;

    const pick = (row, keys) => {
      for (const k of keys) {
        const foundKey = Object.keys(row || {}).find(rk => rk.toLowerCase().replace(/[^a-z0-9]/g, "") === k);
        if (foundKey && String(row[foundKey] ?? "").trim() !== "") return String(row[foundKey]).trim();
      }
      return "";
    };

    const stamp = nowStamp();
    const timePart = stamp.split(" ")[1] || "00:00";
    const opName = cleanOp === "ALL" ? "OPERATOR" : cleanOp;
    const imported = [];

    excelData.rows.forEach((r, idx) => {
      const so = pick(r, ["saleorderno", "salesorder", "orderno", "so", "orderid", "id"]) || `SO-${idx + 1}`;
      const dist = pick(r, ["distributorname", "distributor", "customer", "party", "client"]) || "-";
      const code = (pick(r, ["materialcode", "sku", "itemcode", "article", "code"]) || `MAT-${idx + 1}`).toUpperCase();
      const desc = pick(r, ["materialdescription", "description", "itemname", "name", "desc"]) || code;
      const ean = pick(r, ["eannumber", "ean", "barcode", "gtin", "upc"]) || "";
      const qtyRaw = pick(r, ["quantity", "qty", "orderqty", "orderedqty"]);
      const qty = Math.max(1, Number(String(qtyRaw || "1").replace(/,/g, "")) || 1);

      imported.push({
        id: `MF-XLS-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        saleOrderNo: so,
        distributorName: dist,
        materialCode: code,
        materialDesc: desc,
        eanNumber: ean || "-",
        qty,
        scanQty: 0,
        operator: opName,
        operatorKey: cleanOp,
        time: timePart,
        date: stamp
      });
    });

    if (!imported.length) return 0;
    saveManualFeed([...imported, ...existingFeed]);
    return imported.length;
  }

  function submitBulkManualFeedRows() {
    const body = $("manualFeedBulkBody");
    if (!body) return;
    const trs = [...body.querySelectorAll("tr.mf-bulk-row")];
    const currentOp = opKey(selectedOperator);
    const opName = currentOp === "ALL" ? "OPERATOR" : currentOp;
    const stamp = nowStamp();
    const timePart = stamp.split(" ")[1] || "00:00";

    const list = loadManualFeed();
    let savedCount = 0;
    let skippedIncomplete = 0;

    trs.forEach((tr, idx) => {
      if (tr.dataset.feedId) return; // already in manualFeed
      const so = (tr.querySelector(".mf-b-so")?.value || "").trim();
      const dist = (tr.querySelector(".mf-b-dist")?.value || "").trim();
      const code = (tr.querySelector(".mf-b-code")?.value || "").trim().toUpperCase();
      const desc = (tr.querySelector(".mf-b-desc")?.value || "").trim();
      const ean = (tr.querySelector(".mf-b-ean")?.value || "").trim();
      const qtyRaw = tr.querySelector(".mf-b-qty")?.value;
      const qty = Number(qtyRaw || 0);

      const hasAny = Boolean(so || dist || code || desc || ean || (qtyRaw && String(qtyRaw).trim() !== ""));
      if (!hasAny) return;

      if (!so || !dist || !code || !Number.isFinite(qty) || qty <= 0) {
        skippedIncomplete++;
        return;
      }

      const entry = {
        id: `MF-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        saleOrderNo: so,
        distributorName: dist,
        materialCode: code,
        materialDesc: desc || code,
        eanNumber: ean || "-",
        qty,
        scanQty: 0,
        operator: opName,
        operatorKey: currentOp,
        time: timePart,
        date: stamp
      };
      list.unshift(entry);
      addOrderRecord({
        id: so,
        date: stamp,
        time: timePart,
        userName: opName,
        customer: dist,
        distributorName: dist,
        sku: code,
        qty,
        scanQty: 0,
        rackShelf: ean ? `EAN:${ean}` : "-",
        status: "OPEN",
        notes: desc || ""
      });
      savedCount++;
    });

    if (savedCount > 0) {
      saveManualFeed(list);
    }

    const importedCount = savedCount === 0 ? importUploadedExcelToManualFeedIfNeeded(currentOp) : 0;
    const opFeedCount = loadManualFeed().filter(r => currentOp === "ALL" || opKey(r.operator || r.operatorKey || "") === currentOp).length;

    if (savedCount === 0 && importedCount === 0 && opFeedCount === 0) {
      if (skippedIncomplete) {
        showManualFeedStatus(`${skippedIncomplete} row(s) mein Sale Order No, Distributor Name, Material Code ya Qty adhoora hai.`, true);
      } else {
        showManualFeedStatus("Pehle table mein order rows bharein ya Excel upload karein — phir START SCAN dabayein.", true);
      }
      return;
    }

    if (getActiveOperatorFreezeKey(currentOp)) {
      setOperatorScanLocked(currentOp, true);
    }
    renderManualFeedTable();
    renderOrderWiseUserWiseReport();
    $("mfRequireEanScan")?.focus();
    showManualFeedStatus(
      `SCAN READY [${currentOp}]: ${savedCount ? savedCount + " new row(s) saved" : importedCount ? importedCount + " Excel row(s) loaded" : opFeedCount + " active row(s) ready"}. Ab SCAN EAN box mein barcode scan karein.`
    );
  }

  const MANUAL_FEED_KEY = "racktrack_manual_order_feed_v1";
  let __MEMORY_MANUAL_FEED__ = null;

  function loadManualFeed() {
    try {
      const raw = safeGetStorage(MANUAL_FEED_KEY) || (__MEMORY_MANUAL_FEED__ ? JSON.stringify(__MEMORY_MANUAL_FEED__) : null);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function saveManualFeed(list) {
    const clean = Array.isArray(list) ? list : [];
    __MEMORY_MANUAL_FEED__ = clean;
    safeSetStorage(MANUAL_FEED_KEY, JSON.stringify(clean));
  }

  function showManualFeedStatus(msg, isError = false) {
    const el = $("manualFeedStatus");
    if (!el) return;
    el.textContent = msg;
    el.className = isError ? "status-box error" : "status-box";
    el.classList.remove("hidden");
  }

  function clearManualFeedInputs() {
    if ($("mfSaleOrderNo")) $("mfSaleOrderNo").value = "";
    if ($("mfDistributorName")) $("mfDistributorName").value = "";
    if ($("mfMaterialCode")) $("mfMaterialCode").value = "";
    if ($("mfMaterialDesc")) $("mfMaterialDesc").value = "";
    if ($("mfEanNumber")) $("mfEanNumber").value = "";
    if ($("mfQuantity")) $("mfQuantity").value = "1";
  }

  function submitManualFeedRow() {
    const saleOrderNo = ($("mfSaleOrderNo")?.value || "").trim();
    const distributorName = ($("mfDistributorName")?.value || "").trim();
    const materialCode = ($("mfMaterialCode")?.value || "").trim().toUpperCase();
    const materialDesc = ($("mfMaterialDesc")?.value || "").trim();
    const eanNumber = ($("mfEanNumber")?.value || "").trim();
    const qty = Number($("mfQuantity")?.value || 0);

    if (!saleOrderNo || !distributorName || !materialCode) {
      showManualFeedStatus("Sale Order No, Distributor Name aur Material Code bharna zaroori hai.", true);
      return;
    }
    if (!Number.isFinite(qty) || qty <= 0) {
      showManualFeedStatus("Quantity 1 ya usse zyada honi chahiye.", true);
      return;
    }

    const currentOp = opKey(selectedOperator);
    const stamp = nowStamp();
    const timePart = stamp.split(" ")[1] || "00:00";
    const entry = {
      id: `MF-${Date.now()}`,
      saleOrderNo,
      distributorName,
      materialCode,
      materialDesc: materialDesc || materialCode,
      eanNumber: eanNumber || "-",
      qty,
      scanQty: 0,
      operator: currentOp === "ALL" ? "OPERATOR" : currentOp,
      time: timePart,
      date: stamp
    };

    const list = loadManualFeed();
    list.unshift(entry);
    saveManualFeed(list);

    addOrderRecord({
      id: saleOrderNo,
      date: stamp,
      time: timePart,
      userName: entry.operator,
      customer: distributorName,
      distributorName,
      sku: materialCode,
      qty,
      scanQty: 0,
      rackShelf: eanNumber ? `EAN:${eanNumber}` : "-",
      status: "OPEN",
      notes: materialDesc || ""
    });

    clearManualFeedInputs();
    renderManualFeedTable();
    renderOrderWiseUserWiseReport();
    showManualFeedStatus(`Manual order ${saleOrderNo} (${materialCode}) submit ho gaya.`);
  }

  function scanRequireEanBarcode(rawEan, sourceInput = null) {
    const scanned = String(rawEan || "").trim().toUpperCase();
    const clearInputs = () => {
      if ($("mfRequireEanScan")) $("mfRequireEanScan").value = "";
      if ($("opAppEanScan")) $("opAppEanScan").value = "";
      document.querySelectorAll("#manualFeedBulkBody .mf-b-scan, #opAppBulkBody .mf-b-scan").forEach(el => { el.value = ""; });
      if (sourceInput) {
        sourceInput.value = "";
        sourceInput.focus();
      } else if ($("mfRequireEanScan")) {
        $("mfRequireEanScan").focus();
      }
    };
    if (!scanned) {
      clearInputs();
      return;
    }

    const norm = (v) => String(v || "").trim().toUpperCase();
    const all = loadManualFeed();
    const currentOp = opKey(selectedOperator);

    let matchedIdx = all.findIndex(r =>
      norm(r.eanNumber) === scanned &&
      (currentOp === "ALL" || opKey(r.operator || r.operatorKey || "") === currentOp) &&
      Number(r.scanQty || 0) < Number(r.qty || 0)
    );
    if (matchedIdx < 0) {
      matchedIdx = all.findIndex(r => norm(r.eanNumber) === scanned && Number(r.scanQty || 0) < Number(r.qty || 0));
    }
    if (matchedIdx < 0) {
      matchedIdx = all.findIndex(r => norm(r.eanNumber) === scanned);
    }

    if (matchedIdx < 0) {
      clearInputs();
      showManualFeedStatus(`EAN "${scanned}" kisi order row se match nahi hua.`, true);
      return;
    }

    const target = all[matchedIdx];
    const orderQty = Math.max(1, Number(target.qty || 0));
    const prevScan = Math.max(0, Number(target.scanQty || 0));
    if (prevScan >= orderQty) {
      clearInputs();
      showManualFeedStatus(`EAN "${scanned}" (${target.saleOrderNo}) pehle hi COMPLETE hai (${prevScan}/${orderQty}, 100%).`, false);
      return;
    }

    target.scanQty = Math.min(orderQty, prevScan + 1);
    target.time = (nowStamp().split(" ")[1]) || target.time;
    saveManualFeed(all);

    const orders = loadOrders();
    let synced = false;
    orders.forEach(o => {
      const sameSo = norm(o.id) === norm(target.saleOrderNo);
      const sameSku = norm(o.sku) === norm(target.materialCode);
      if (sameSo && sameSku) {
        o.scanQty = target.scanQty;
        if (target.scanQty >= orderQty) o.status = "COMPLETED";
        synced = true;
      }
    });
    if (synced) clearOrderModalFeedSafe(); saveOrders(orders);

    renderManualFeedTable();
    renderOrderWiseUserWiseReport();
    clearInputs();

    const balQty = Math.max(0, orderQty - target.scanQty);
    const pct = Math.min(100, Math.round((target.scanQty / orderQty) * 100));
    showManualFeedStatus(
      target.scanQty >= orderQty
        ? `EAN ${scanned} matched (${target.saleOrderNo}) — COMPLETE (${target.scanQty}/${orderQty}, Balance 0, 100%)!`
        : `EAN ${scanned} matched (${target.saleOrderNo}) — Scan: ${target.scanQty}/${orderQty}, Balance: ${balQty}, Fulfillment: ${pct}%.`
    );
  }

  function renderManualFeedTable() {
    ensureBulkFeedRows(false);
    const currentOp = opKey(selectedOperator);
    const all = loadManualFeed();
    const list = currentOp === "ALL"
      ? all
      : all.filter(r => opKey(r.operator || r.operatorKey || "") === currentOp);

    const completedList = list.filter(r => {
      const ordQty = Math.max(1, Number(r.qty || 0));
      const scanQty = Math.min(ordQty, Math.max(0, Number(r.scanQty || 0)));
      return scanQty >= ordQty;
    });

    if ($("manualFeedOperatorBadge")) {
      $("manualFeedOperatorBadge").textContent = `OPERATOR: ${currentOp}`;
    }
    if ($("manualFeedMeta")) {
      const totOrd = list.reduce((s, r) => s + Math.max(0, Number(r.qty || 0)), 0);
      const totScan = list.reduce((s, r) => s + Math.min(Math.max(0, Number(r.qty || 0)), Math.max(0, Number(r.scanQty || 0))), 0);
      const totBal = list.reduce((s, r) => {
        const oq = Math.max(0, Number(r.qty || 0));
        const sq = Math.min(oq, Math.max(0, Number(r.scanQty || 0)));
        return s + Math.max(0, oq - sq);
      }, 0);
      const pct = totOrd > 0 ? Math.round((totScan / totOrd) * 100) : 0;
      $("manualFeedMeta").textContent = `Operator: ${currentOp} | Active (Frozen): ${list.length - completedList.length} | Completed (100%): ${completedList.length} | Order Qty: ${totOrd.toLocaleString()} | Scan Qty: ${totScan.toLocaleString()} | Balance: ${totBal.toLocaleString()} | Fulfillment: ${pct}%`;
    }

    const completedBody = $("manualFeedCompletedBody");
    if (completedBody) {
      completedBody.innerHTML = completedList.length ? completedList.map((r, idx) => {
        const ordQty = Math.max(1, Number(r.qty || 0));
        const scanQty = Math.min(ordQty, Math.max(0, Number(r.scanQty || 0)));
        return `
          <tr class="tr-complete-neon">
            <td>${idx + 1}</td>
            <td><strong>${esc(r.saleOrderNo)}</strong></td>
            <td>${esc(r.distributorName)}</td>
            <td>${esc(r.materialCode)}</td>
            <td>${esc(r.materialDesc)}</td>
            <td>${esc(r.eanNumber)}</td>
            <td>${ordQty.toLocaleString()}</td>
            <td><strong>${scanQty.toLocaleString()}</strong></td>
            <td>0</td>
            <td><strong>100%</strong></td>
            <td><span class="pill pill-complete-neon">COMPLETE</span></td>
            <td>${esc(r.operator || "-")}</td>
            <td>${esc(r.time || "-")}</td>
            <td><button type="button" class="btn btn-danger btn-sm js-mf-delete" data-id="${esc(r.id)}" data-so="${esc(r.saleOrderNo)}">Delete</button></td>
          </tr>
        `;
      }).join("") : `<tr><td colspan="14" class="muted">100% fulfillment hone par row aur uska data automatically remove ho jata hai.</td></tr>`;
    }
    applyBulkTableFreezeState();
  }

  
  function clearOrderModalFeedSafe() { try { if (typeof clearOrderModalFeed === "function") clearOrderModalFeed(); } catch (e) {} }

  
  const OPERATOR_PASTEL_PALETTES = [
    { key: "sky",    bg: "#bae6fd", border: "#7dd3fc", text: "#0c4a6e", tableBg: "#f0f9ff", rowAlt: "#e0f2fe", headBg: "#bae6fd", accent: "#0284c7" },
    { key: "mint",   bg: "#bbf7d0", border: "#86efac", text: "#14532d", tableBg: "#f0fdf4", rowAlt: "#dcfce7", headBg: "#bbf7d0", accent: "#16a34a" },
    { key: "peach",  bg: "#fed7aa", border: "#fdba74", text: "#7c2d12", tableBg: "#fff7ed", rowAlt: "#ffedd5", headBg: "#fed7aa", accent: "#ea580c" },
    { key: "lilac",  bg: "#e9d5ff", border: "#d8b4fe", text: "#4c1d95", tableBg: "#faf5ff", rowAlt: "#f3e8ff", headBg: "#e9d5ff", accent: "#7c3aed" },
    { key: "rose",   bg: "#fecdd3", border: "#fda4af", text: "#881337", tableBg: "#fff1f2", rowAlt: "#ffe4e6", headBg: "#fecdd3", accent: "#e11d48" },
    { key: "lemon",  bg: "#fef08a", border: "#fde047", text: "#713f12", tableBg: "#fefce8", rowAlt: "#fef9c3", headBg: "#fef08a", accent: "#ca8a04" },
    { key: "teal",   bg: "#99f6e4", border: "#5eead4", text: "#134e4a", tableBg: "#f0fdfa", rowAlt: "#ccfbf1", headBg: "#99f6e4", accent: "#0d9488" },
    { key: "indigo", bg: "#c7d2fe", border: "#a5b4fc", text: "#312e81", tableBg: "#eef2ff", rowAlt: "#e0e7ff", headBg: "#c7d2fe", accent: "#4f46e5" }
  ];

  function getOperatorPastelTheme(opName) {
    const clean = String(opName || "").trim().toUpperCase();
    if (!clean || clean === "ALL") {
      return { key: "default", bg: "#e2e8f0", border: "#cbd5e1", text: "#0f172a", tableBg: "#f8fafc", rowAlt: "#f1f5f9", headBg: "#e2e8f0", accent: "#475569" };
    }
    let hash = 0;
    for (let i = 0; i < clean.length; i++) {
      hash = ((hash << 5) - hash) + clean.charCodeAt(i);
      hash |= 0;
    }
    return OPERATOR_PASTEL_PALETTES[Math.abs(hash) % OPERATOR_PASTEL_PALETTES.length];
  }

  function applyOperatorPastelColorTheme(opName) {
    const theme = getOperatorPastelTheme(opName);
    const targets = [
      document.querySelector(".operator-report-layout"),
      document.querySelector(".operator-report-main"),
      $("ordersModal")
    ].filter(Boolean);
    targets.forEach(el => {
      el.dataset.opTheme = theme.key;
      el.style.setProperty("--op-pastel-head-bg", theme.headBg);
      el.style.setProperty("--op-pastel-text", theme.text);
      el.style.removeProperty("--op-pastel-bg");
      el.style.removeProperty("--op-pastel-border");
      el.style.removeProperty("--op-pastel-table-bg");
      el.style.removeProperty("--op-pastel-row-alt");
      el.style.removeProperty("--op-pastel-accent");
    });

    // Keep sidebar buttons neutral (no pastel color on menu buttons)
    document.querySelectorAll("#operatorSidebarList .operator-menu-btn").forEach(btn => {
      delete btn.dataset.opTheme;
      btn.style.removeProperty("background");
      btn.style.removeProperty("border-color");
      btn.style.removeProperty("color");
    });
  }

  
  (function stabilizeHeaderElements() {
    const fix = () => {
      const modal = $("ordersModal");
      if (modal) {
        const hdr = modal.querySelector(".orders-modal-header, .modal-header");
        if (hdr) {
          hdr.classList.remove("error", "hidden");
          hdr.style.display = "flex";
          hdr.style.visibility = "visible";
          hdr.style.opacity = "1";
        }
      }
      document.querySelectorAll(".topbar, .app-header").forEach(h => {
        h.classList.remove("error");
        h.style.visibility = "visible";
        h.style.opacity = "1";
      });
    };
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", fix);
    } else {
      fix();
    }
  })();

  function renderOrdersModal() {
    const allOrders = loadOrders();
    renderOperatorSidebar(allOrders);
    populateUploadOperatorSelect(allOrders);

    const count = selectedOperator === "ALL"
      ? allOrders.length
      : allOrders.filter(o => String(o.userName || "").trim().toUpperCase() === selectedOperator).length;

    if ($("selectedOperatorLabel")) $("selectedOperatorLabel").textContent = selectedOperator === "ALL" ? "ALL OPERATORS" : selectedOperator;
    if ($("selectedOperatorStats")) $("selectedOperatorStats").textContent = `Orders: ${count}`;
    if (ordersActiveTab === "manual") renderManualFeedTable();
    if (ordersActiveTab === "upload") renderManualFeedTable();
    if (ordersActiveTab === "report") renderUploadedExcelReport();
    if (ordersActiveTab === "orders") renderOrdersTable();
    applyOperatorPastelColorTheme(selectedOperator);
    const mainEl = document.querySelector(".operator-report-main");
    if (mainEl) mainEl.scrollTop = 0;
  }


  let ordersActiveTab = "upload";
  const ORDERS_EXCEL_BY_OP_KEY = "racktrack_orders_excel_by_op_v1";
  let __MEMORY_ORDERS_EXCEL_BY_OP__ = {};

  function opKey(op) {
    const clean = String(op || "").trim().toUpperCase();
    return clean || "ALL";
  }

  function loadOrdersExcelMap() {
    try {
      const raw = safeGetStorage(ORDERS_EXCEL_BY_OP_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") {
          __MEMORY_ORDERS_EXCEL_BY_OP__ = parsed;
          return parsed;
        }
      }
    } catch {}
    return __MEMORY_ORDERS_EXCEL_BY_OP__;
  }

  function saveOrdersExcelMap(mapObj) {
    __MEMORY_ORDERS_EXCEL_BY_OP__ = mapObj || {};
    safeSetStorage(ORDERS_EXCEL_BY_OP_KEY, JSON.stringify(__MEMORY_ORDERS_EXCEL_BY_OP__));
  }

  function getOperatorExcelData(op = selectedOperator) {
    const mapObj = loadOrdersExcelMap();
    const k = opKey(op);
    return mapObj[k] || { fileName: "", headers: [], rows: [], uploadedAt: "" };
  }

  function setOperatorExcelData(op, data) {
    const mapObj = loadOrdersExcelMap();
    const k = opKey(op);
    mapObj[k] = data;
    saveOrdersExcelMap(mapObj);
  }

  function setOrdersModalTab(tab) {
    ordersActiveTab = "upload";
    const map = {
      upload: { btn: "ordersTabUploadBtn", panel: "ordersUploadPanel" },
      report: { btn: "ordersTabReportBtn", panel: "ordersExcelReportPanel" },
      orders: { btn: "ordersTabOrdersBtn", panel: "ordersListPanel" }
    };
    for (const [k, cfg] of Object.entries(map)) {
      const btn = $(cfg.btn);
      const panel = $(cfg.panel);
      const isActive = k === ordersActiveTab;
      if (btn) {
        btn.classList.toggle("active", isActive);
        btn.classList.toggle("btn-primary", isActive);
        btn.classList.toggle("btn-secondary", !isActive);
      }
      if (panel) panel.classList.toggle("hidden", !isActive);
    }
    if (ordersActiveTab === "upload") renderManualFeedTable();
    if (ordersActiveTab === "report") renderUploadedExcelReport();
    if (ordersActiveTab === "orders") renderOrdersTable();
  }

  function showOrdersUploadStatus(msg, isError = false) {
    const el = $("ordersUploadStatus");
    if (!el) return;
    el.textContent = msg;
    el.className = isError ? "status-box error" : "status-box";
    el.classList.remove("hidden");
  }

  function splitCsvLine(line, sep = ",") {
    const out = [];
    let cur = "";
    let q = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (q && line[i + 1] === '"') { cur += '"'; i++; }
        else q = !q;
      } else if (ch === sep && !q) {
        out.push(cur); cur = "";
      } else cur += ch;
    }
    out.push(cur);
    return out;
  }

  async function handleOrdersExcelUpload(file) {
    if (!file) return;
    const lower = file.name.toLowerCase();
    try {
      let headers = [];
      let rows = [];
      if (lower.endsWith(".csv")) {
        const text = (await file.text()).replace(/^\uFEFF/, "");
        const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
        if (!lines.length) throw new Error("CSV file khali hai.");
        const sep = (lines[0].match(/;/g) || []).length > (lines[0].match(/,/g) || []).length ? ";" : ",";
        headers = splitCsvLine(lines[0], sep).map((h, i) => String(h || `COL_${i + 1}`).trim());
        for (let i = 1; i < lines.length; i++) {
          const vals = splitCsvLine(lines[i], sep);
          const obj = {};
          headers.forEach((h, idx) => { obj[h] = vals[idx] ?? ""; });
          rows.push(obj);
        }
      } else {
        if (typeof XLSX === "undefined") throw new Error("Excel parser (XLSX) load nahi hua.");
        const buf = await file.arrayBuffer();
        const wb = XLSX.read(buf, { type: "array" });
        const sheetName = wb.SheetNames[0];
        if (!sheetName) throw new Error("Workbook mein koi sheet nahi mili.");
        const sheet = wb.Sheets[sheetName];
        const jsonRows = XLSX.utils.sheet_to_json(sheet, { defval: "" });
        if (!jsonRows.length) throw new Error("Excel sheet khali hai.");
        headers = Object.keys(jsonRows[0]);
        rows = jsonRows;
      }
      const selOp = $("ordersUploadOperatorSelect")?.value;
      const targetOp = opKey(selOp || selectedOperator);
      selectedOperator = targetOp;
      const stamp = nowStamp();
      const opColumn = headers.find(h => /^(operator|user_?name|op_?name|employee|staff)$/i.test(String(h).trim()));
      if (opColumn && targetOp === "ALL") {
        const grouped = new Map();
        for (const r of rows) {
          const rOp = opKey(r[opColumn] || "ALL");
          if (!grouped.has(rOp)) grouped.set(rOp, []);
          grouped.get(rOp).push(r);
        }
        for (const [rOp, rRows] of grouped.entries()) {
          setOperatorExcelData(rOp, { fileName: file.name, headers, rows: rRows, uploadedAt: stamp });
          if (rOp !== "ALL") addOperatorName(rOp);
        }
      } else {
        setOperatorExcelData(targetOp, { fileName: file.name, headers, rows, uploadedAt: stamp });
      }
      const savedData = getOperatorExcelData(targetOp);
      if ($("ordersExcelFileName")) {
        $("ordersExcelFileName").textContent = `[${targetOp}] Uploaded: ${file.name} (${savedData.rows.length} rows, ${headers.length} columns)`;
      }
      showOrdersUploadStatus(`[${targetOp}] Excel sheet "${file.name}" upload ho gayi (${savedData.rows.length} rows). Tab 2 (EXCEL REPORT) mein is operator ki alag report ready hai.`);
      renderUploadedExcelReport();
      setOrdersModalTab("report");
    } catch (err) {
      showOrdersUploadStatus(`Upload error: ${err.message}`, true);
    }
  }

  function renderUploadedExcelReport() {
    const metaEl = $("ordersExcelReportMeta");
    const stripEl = $("ordersExcelSummaryStrip");
    const headEl = $("ordersExcelReportHead");
    const bodyEl = $("ordersExcelReportBody");
    if (!headEl || !bodyEl) return;

    const currentOp = opKey(selectedOperator);
    const { fileName, headers, rows, uploadedAt } = getOperatorExcelData(currentOp);
    if (!rows.length) {
      if (metaEl) metaEl.textContent = `[${currentOp}] Ke liye koi Excel sheet upload nahi hui hai. Tab 1 (UPLOAD) se sheet upload karein.`;
      if (stripEl) stripEl.innerHTML = "";
      headEl.innerHTML = "";
      bodyEl.innerHTML = `<tr><td class="muted">No uploaded Excel report data.</td></tr>`;
      return;
    }

    const q = ($("ordersExcelSearchInput")?.value || "").trim().toLowerCase();
    const filtered = q
      ? rows.filter(r => headers.some(h => String(r[h] ?? "").toLowerCase().includes(q)))
      : rows;

    let numericSum = 0;
    let numericCols = 0;
    for (const h of headers) {
      const vals = filtered.map(r => Number(String(r[h] ?? "").replace(/,/g, ""))).filter(n => !Number.isNaN(n) && String(r[h] ?? "").trim() !== "");
      if (vals.length && vals.length >= Math.max(1, Math.floor(filtered.length * 0.5))) {
        numericSum += vals.reduce((a, b) => a + b, 0);
        numericCols++;
      }
    }

    if (metaEl) metaEl.textContent = `Operator: ${currentOp} | File: ${fileName} | Uploaded: ${uploadedAt} | Showing ${filtered.length} of ${rows.length} rows`;
    if (stripEl) {
      stripEl.innerHTML = `
        <div class="orders-summary-card"><div class="orders-summary-label">Total Rows</div><div class="orders-summary-val">${rows.length.toLocaleString()}</div></div>
        <div class="orders-summary-card"><div class="orders-summary-label">Matched Rows</div><div class="orders-summary-val">${filtered.length.toLocaleString()}</div></div>
        <div class="orders-summary-card"><div class="orders-summary-label">Columns</div><div class="orders-summary-val">${headers.length}</div></div>
        <div class="orders-summary-card"><div class="orders-summary-label">Numeric Sum (${numericCols} cols)</div><div class="orders-summary-val">${numericSum.toLocaleString()}</div></div>
      `;
    }

    headEl.innerHTML = `<tr>${headers.map(h => `<th>${esc(h)}</th>`).join("")}</tr>`;
    bodyEl.innerHTML = filtered.slice(0, 250).map(r =>
      `<tr>${headers.map(h => `<td>${esc(r[h] ?? "")}</td>`).join("")}</tr>`
    ).join("") || `<tr><td colspan="${headers.length}" class="muted">No matching rows.</td></tr>`;
  }

  function renderOrdersTable() {
    const body = $("ordersTableBody");
    if (!body) return;
    const allOrders = loadOrders();
    const q = ($("ordersSearchInput")?.value || "").trim().toLowerCase();
    const st = $("ordersStatusFilter")?.value || "all";
    const rows = allOrders.filter(o => {
      const op = String(o.userName || "Operator").trim().toUpperCase();
      if (selectedOperator !== "ALL" && op !== selectedOperator) return false;
      if (st !== "all" && String(o.status || "").toUpperCase() !== st) return false;
      if (!q) return true;
      return `${o.id} ${o.date} ${op} ${o.customer || o.distributorName || ""} ${o.sku} ${o.rackShelf} ${o.status}`.toLowerCase().includes(q);
    });
    body.innerHTML = rows.length ? rows.map(o => `
      <tr>
        <td><strong>${esc(o.id)}</strong></td>
        <td>${esc(o.date || "-")}</td>
        <td>${esc(o.userName || "Operator")}</td>
        <td>${esc(o.distributorName || o.customer || "-")}</td>
        <td>${esc(o.sku || "-")}</td>
        <td>${Number(o.qty || 0).toLocaleString()}</td>
        <td>${Number(o.scanQty || 0).toLocaleString()}</td>
        <td>${esc(o.rackShelf || "-")}</td>
        <td>
          <select class="js-ord-status" data-id="${esc(o.id)}" style="background:var(--panel);color:var(--text);border:1px solid var(--gridline);border-radius:4px;padding:2px 6px;font-size:0.74rem;">
            ${["OPEN", "PICKING", "DISPATCHED", "COMPLETED"].map(s => `<option value="${s}" ${String(o.status).toUpperCase() === s ? "selected" : ""}>${s}</option>`).join("")}
          </select>
        </td>
        <td><button type="button" class="btn btn-danger btn-sm js-ord-del" data-id="${esc(o.id)}">Del</button></td>
      </tr>
    `).join("") : `<tr><td colspan="10" class="muted">No orders found for ${esc(selectedOperator)}.</td></tr>`;
  }

  
  (function initMenuButtonHoverBridge() {
    const bind = () => {
      const btn = null;
      const layout = document.querySelector(".operator-report-layout");
      if (!btn || !layout || btn.dataset.hoverBridgeBound) return;
      btn.dataset.hoverBridgeBound = "1";
      let hideTimer = null;
      const show = () => {
        clearTimeout(hideTimer);
        layout.classList.add("menu-btn-hover-open");
      };
      const scheduleHide = () => {
        clearTimeout(hideTimer);
        hideTimer = setTimeout(() => {
          layout.classList.remove("menu-btn-hover-open");
        }, 220);
      };
      btn.addEventListener("mouseenter", show);
      btn.addEventListener("mouseleave", scheduleHide);
      const sidebar = $("operatorSidebar");
      if (sidebar) {
        sidebar.addEventListener("mouseenter", show);
        sidebar.addEventListener("mouseleave", scheduleHide);
      }
    };
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", bind);
    } else {
      bind();
    }
  })();

    (function bindTopEanScanEnter() {
    const bind = () => {
      const inp = $("mfRequireEanScan");
      if (!inp || inp.dataset.topScanBound) return;
      inp.dataset.topScanBound = "1";
      inp.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          processTopEanScan(inp.value);
        }
      });
    };
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", bind);
    } else {
      bind();
    }
  })();

  function openOrdersModal() {
    $("ordersFormBox")?.classList.add("hidden");
    $("newOperatorBox")?.classList.add("hidden");
    const ops = loadOperatorsList();
    if (selectedOperator === "ALL" && ops.length) {
      selectedOperator = ops[0];
    }
    const layout = document.querySelector(".operator-report-layout");
    const toggleBtn = $("toggleOperatorSidebarBtn");
    if (layout) {
      layout.classList.remove("sidebar-collapsed");
      layout.classList.add("auto-hide-sidebar");
      toggleBtn?.setAttribute("aria-expanded", String(layout.classList.contains("sidebar-pinned")));
    }
    setOrdersModalTab(ordersActiveTab || "upload");
    renderOrdersModal();
    $("ordersModal")?.classList.add("open");
  }

  function closeOrdersModal() {
    $("ordersModal")?.classList.remove("open");
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();


;(function () {
  if (window.__rtNetBrowserCompatV88) return;
  window.__rtNetBrowserCompatV88 = true;

  var conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection || null;
  var effType = (conn && conn.effectiveType) ? String(conn.effectiveType) : "";
  var saveData = !!(conn && conn.saveData);
  var isSlowNet = saveData || effType === "slow-2g" || effType === "2g" || effType === "3g";

  window.__rtNetProfile = {
    effectiveType: effType || "unknown",
    saveData: saveData,
    isSlowNet: isSlowNet
  };

  if (isSlowNet && document.documentElement) {
    document.documentElement.setAttribute("data-rt-slow-net", "1");
  }

  // Safe storage wrapper (handles private/incognito or quota errors across browsers)
  window.__rtSafeStorage = {
    get: function (k) {
      try { return localStorage.getItem(k); } catch (e) {}
      try { return sessionStorage.getItem(k); } catch (e2) {}
      return null;
    },
    set: function (k, v) {
      try { localStorage.setItem(k, v); return true; } catch (e) {}
      try { sessionStorage.setItem(k, v); return true; } catch (e2) {}
      return false;
    }
  };

  // Safe fetch with timeout & retry for 3G/4G/5G flakiness
  window.__rtSafeFetch = function (url, opts) {
    opts = opts || {};
    var timeoutMs = opts.timeoutMs || (isSlowNet ? 18000 : 10000);
    var retries = typeof opts.retries === "number" ? opts.retries : (isSlowNet ? 2 : 1);

    function attempt(n) {
      if (typeof fetch !== "function") {
        return Promise.reject(new Error("Fetch not supported"));
      }
      var ctrl = (typeof AbortController !== "undefined") ? new AbortController() : null;
      var timer = setTimeout(function () {
        if (ctrl) { try { ctrl.abort(); } catch (e) {} }
      }, timeoutMs);

      var fetchOpts = Object.assign({}, opts);
      if (ctrl && !fetchOpts.signal) fetchOpts.signal = ctrl.signal;

      return fetch(url, fetchOpts)
        .then(function (res) {
          clearTimeout(timer);
          return res;
        })
        .catch(function (err) {
          clearTimeout(timer);
          if (n > 0) {
            return new Promise(function (r) { setTimeout(r, 600); }).then(function () {
              return attempt(n - 1);
            });
          }
          throw err;
        });
    }
    return attempt(retries);
  };

  // Throttle heavy resize/scroll work on mobile & 3G/4G devices
  var resizeTimer = null;
  window.addEventListener("resize", function () {
    if (resizeTimer) clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () {
      try { window.dispatchEvent(new Event("rt:settled-resize")); } catch (e) {}
    }, isSlowNet ? 260 : 140);
  }, { passive: true });

  // Pause non-essential background work when tab is hidden (saves battery & data)
  document.addEventListener("visibilitychange", function () {
    if (document.hidden) {
      try {
        document.querySelectorAll("video").forEach(function (v) {
          if (v.id !== "rtGrnCamVideo" && !v.paused) {
            try { v.pause(); } catch (e) {}
          }
        });
      } catch (e) {}
    }
  });
})();

