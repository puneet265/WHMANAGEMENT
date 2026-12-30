(function(global) {
  var STORAGE_KEY = "racktrack_admin_settings_v1";
  var AUDIT_KEY = "racktrack_admin_audit_v1";
  var DEFAULTS = {
    lowStockPct: 25,
    criticalStockPct: 10,
    targetUtilPct: 85,
    formulaMode: "physical",
    safetyBufferPct: 5,
    multiplier: 1.0,
    defaultImportMode: "incremental",
    autoSyncDashboard: true,
    strictPanelLock: true,
    reports: { "1": true, "4": true, "5": true, "6": true }
  };

  function getSettings() {
    try {
      var raw = global.localStorage.getItem(STORAGE_KEY);
      if (!raw) return Object.assign({}, DEFAULTS, { reports: Object.assign({}, DEFAULTS.reports) });
      var parsed = JSON.parse(raw);
      return Object.assign({}, DEFAULTS, parsed, {
        reports: Object.assign({}, DEFAULTS.reports, (parsed && parsed.reports) || {})
      });
    } catch (e) {
      return Object.assign({}, DEFAULTS, { reports: Object.assign({}, DEFAULTS.reports) });
    }
  }

  function getAuditLog() {
    try {
      var raw = global.localStorage.getItem(AUDIT_KEY);
      var arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch (e) {
      return [];
    }
  }

  function appendAudit(action, summary) {
    try {
      var log = getAuditLog();
      log.unshift({
        ts: new Date().toISOString(),
        action: action,
        summary: summary
      });
      if (log.length > 25) log = log.slice(0, 25);
      global.localStorage.setItem(AUDIT_KEY, JSON.stringify(log));
    } catch (e) {}
  }

  function saveSettings(nextCfg, actionLabel) {
    var merged = Object.assign({}, DEFAULTS, nextCfg, {
      reports: Object.assign({}, DEFAULTS.reports, (nextCfg && nextCfg.reports) || {})
    });
    try {
      global.localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
      appendAudit(
        actionLabel || "UPDATE_CONFIG",
        "Mode=" + merged.formulaMode + " ×" + merged.multiplier + " | Low≤" + merged.lowStockPct + "% | Crit≤" + merged.criticalStockPct + "% | Target=" + merged.targetUtilPct + "%"
      );
      global.dispatchEvent(new CustomEvent("racktrack:admin-settings-updated", { detail: merged }));
    } catch (e) {}
    return merged;
  }

  function resetSettings() {
    return saveSettings(DEFAULTS, "RESET_DEFAULTS");
  }

  function computeEffectiveQty(qty, capacity, cfg) {
    var s = cfg || getSettings();
    var q = Number(qty) || 0;
    var cap = Number(capacity) || 0;
    var mult = Number(s.multiplier) || 1;
    var buf = Math.max(0, Math.min(95, Number(s.safetyBufferPct) || 0)) / 100;

    if (s.formulaMode === "buffer") {
      return q * (1 - buf) * mult;
    }
    if (s.formulaMode === "cap_ratio") {
      return cap > 0 ? (q / cap) * 100 * mult : 0;
    }
    return q * mult;
  }

  function classifyStock(utilPct, cfg) {
    var s = cfg || getSettings();
    var u = Number(utilPct) || 0;
    if (u <= (Number(s.criticalStockPct) || 10)) return "critical";
    if (u <= (Number(s.lowStockPct) || 25)) return "low";
    if (u >= (Number(s.targetUtilPct) || 85)) return "high";
    return "healthy";
  }

  function applyToUploadPage() {
    var s = getSettings();
    var bar = document.getElementById("uploadReportButtonsBar");
    if (bar && s.reports) {
      var btns = bar.querySelectorAll("[data-report-target]");
      var firstVisible = null;
      for (var i = 0; i < btns.length; i++) {
        var b = btns[i];
        var key = b.getAttribute("data-report-target");
        var allowed = (s.reports[key] !== false);
        b.style.display = allowed ? "" : "none";
        if (allowed && !firstVisible) firstVisible = key;
      }
      var activeBtn = bar.querySelector("[data-report-target].is-active");
      var activeKey = activeBtn ? activeBtn.getAttribute("data-report-target") : null;
      if ((!activeKey || s.reports[activeKey] === false) && firstVisible && typeof global.openUploadReport === "function") {
        global.openUploadReport(firstVisible);
      }
    }

    var imp = document.getElementById("importMode");
    if (imp && s.defaultImportMode && !imp.dataset.userTouched) {
      if (s.defaultImportMode === "replace" && imp.options.length > 1) {
        imp.selectedIndex = imp.options.length - 1;
      }
    }

    var header = document.querySelector("header.topbar");
    if (header) {
      var badge = document.getElementById("rtAdminFormulaBadge");
      if (!badge) {
        badge = document.createElement("span");
        badge.id = "rtAdminFormulaBadge";
        badge.style.cssText = "font-size:10px;padding:4px 9px;border-radius:999px;background:rgba(15,23,42,0.9);border:1px solid rgba(56,189,248,0.35);color:#7dd3fc;white-space:nowrap;";
        var userWrap = header.querySelector(".rt-header-user");
        if (userWrap) header.insertBefore(badge, userWrap);
        else header.appendChild(badge);
      }
      badge.textContent = "Formula: " + s.formulaMode + " ×" + (Number(s.multiplier) || 1) + " | Low≤" + s.lowStockPct + "%";
    }
  }

  function applyToDashboardPage() {
    var s = getSettings();
    var header = document.querySelector("header.topbar");
    if (!header) return;
    var badge = document.getElementById("rtAdminFormulaBadge");
    if (!badge) {
      badge = document.createElement("span");
      badge.id = "rtAdminFormulaBadge";
      badge.style.cssText = "font-size:10px;padding:4px 9px;border-radius:999px;background:rgba(15,23,42,0.9);border:1px solid rgba(56,189,248,0.35);color:#7dd3fc;white-space:nowrap;";
      var userWrap = header.querySelector(".rt-header-user");
      if (userWrap) header.insertBefore(badge, userWrap);
      else header.appendChild(badge);
    }
    badge.textContent = "Admin: Low≤" + s.lowStockPct + "% | Crit≤" + s.criticalStockPct + "% | Target " + s.targetUtilPct + "%";
  }


  var USERS_KEY = "racktrack_admin_users_v1";
  var ACTIVE_USER_KEY = "racktrack_admin_active_user_id_v1";

  var DEFAULT_USERS = [
    {
      id: "USR-01",
      name: "Admin Manager",
      role: "Admin",
      plant: "Plant 1 - Jaipur",
      status: "Active",
      formulaMode: "physical",
      multiplier: 1.0,
      safetyBufferPct: 5,
      lowStockPct: 25,
      criticalStockPct: 10,
      targetUtilPct: 85,
      defaultImportMode: "incremental",
      reports: { "1": true, "4": true, "5": true, "6": true }
    },
    {
      id: "USR-02",
      name: "Ramesh Kumar",
      role: "Warehouse Operator",
      plant: "Plant 1 - Jaipur",
      status: "Active",
      formulaMode: "buffer",
      multiplier: 1.0,
      safetyBufferPct: 10,
      lowStockPct: 25,
      criticalStockPct: 10,
      targetUtilPct: 85,
      defaultImportMode: "incremental",
      reports: { "1": true, "4": true, "5": false, "6": true }
    },
    {
      id: "USR-03",
      name: "Priya Sharma",
      role: "Auditor",
      plant: "Plant 2 - Pune",
      status: "Active",
      formulaMode: "cap_ratio",
      multiplier: 1.0,
      safetyBufferPct: 0,
      lowStockPct: 20,
      criticalStockPct: 8,
      targetUtilPct: 80,
      defaultImportMode: "incremental",
      reports: { "1": false, "4": true, "5": true, "6": true }
    }
  ,
    {
      id: "USR-04",
      name: "Vikram Singh",
      role: "Picker",
      plant: "Plant 1 - Jaipur",
      status: "Active",
      formulaMode: "physical",
      multiplier: 1.0,
      safetyBufferPct: 5,
      lowStockPct: 25,
      criticalStockPct: 10,
      targetUtilPct: 85,
      defaultImportMode: "incremental",
      reports: { "1": true, "4": false, "5": false, "6": true }
    },
    {
      id: "USR-05",
      name: "Anjali Verma",
      role: "Supervisor",
      plant: "Plant 2 - Pune",
      status: "Active",
      formulaMode: "buffer",
      multiplier: 1.1,
      safetyBufferPct: 8,
      lowStockPct: 22,
      criticalStockPct: 9,
      targetUtilPct: 88,
      defaultImportMode: "incremental",
      reports: { "1": true, "4": true, "5": true, "6": true }
    }
  ,
    {
      id: "USR-06",
      name: "Neha Gupta",
      role: "Inventory Analyst",
      plant: "Plant 1 - Jaipur",
      status: "Active",
      formulaMode: "physical",
      multiplier: 1.0,
      safetyBufferPct: 5,
      lowStockPct: 25,
      criticalStockPct: 10,
      targetUtilPct: 85,
      defaultImportMode: "incremental",
      reports: { "1": true, "4": true, "5": true, "6": true }
    },
    {
      id: "USR-07",
      name: "Rahul Yadav",
      role: "Dispatch Lead",
      plant: "Plant 2 - Pune",
      status: "Active",
      formulaMode: "buffer",
      multiplier: 1.0,
      safetyBufferPct: 6,
      lowStockPct: 22,
      criticalStockPct: 10,
      targetUtilPct: 85,
      defaultImportMode: "incremental",
      reports: { "1": true, "4": false, "5": true, "6": true }
    },
    {
      id: "USR-08",
      name: "Pooja Joshi",
      role: "Quality Checker",
      plant: "Plant 1 - Jaipur",
      status: "Active",
      formulaMode: "physical",
      multiplier: 1.0,
      safetyBufferPct: 4,
      lowStockPct: 25,
      criticalStockPct: 10,
      targetUtilPct: 85,
      defaultImportMode: "incremental",
      reports: { "1": true, "4": true, "5": false, "6": true }
    }
  ];

  function getUsers() {
    try {
      var raw = global.localStorage.getItem(USERS_KEY);
      if (!raw) {
        global.localStorage.setItem(USERS_KEY, JSON.stringify(DEFAULT_USERS));
        return DEFAULT_USERS.slice();
      }
      var arr = JSON.parse(raw);
      return Array.isArray(arr) && arr.length ? arr : DEFAULT_USERS.slice();
    } catch (e) {
      return DEFAULT_USERS.slice();
    }
  }

  function saveUsers(users) {
    var list = Array.isArray(users) && users.length ? users : DEFAULT_USERS.slice();
    try {
      global.localStorage.setItem(USERS_KEY, JSON.stringify(list));
      global.dispatchEvent(new CustomEvent("racktrack:admin-users-updated", { detail: list }));
    } catch (e) {}
    return list;
  }

  function getActiveUserId() {
    try {
      var id = global.localStorage.getItem(ACTIVE_USER_KEY);
      var users = getUsers();
      if (id && users.some(function(u) { return u.id === id; })) return id;
      return users[0].id;
    } catch (e) {
      return "USR-01";
    }
  }

  function setActiveUserId(id) {
    try {
      global.localStorage.setItem(ACTIVE_USER_KEY, String(id));
      var users = getUsers();
      var u = users.find(function(x) { return x.id === id; });
      if (u) {
        saveSettings({
          lowStockPct: u.lowStockPct,
          criticalStockPct: u.criticalStockPct,
          targetUtilPct: u.targetUtilPct,
          formulaMode: u.formulaMode,
          safetyBufferPct: u.safetyBufferPct,
          multiplier: u.multiplier,
          defaultImportMode: u.defaultImportMode,
          reports: Object.assign({ "1": true, "4": true, "5": true, "6": true }, u.reports || {})
        }, "SWITCH_USER:" + u.name);
        try {
          global.localStorage.setItem("racktrack_user_profile_v1", JSON.stringify({ name: u.name, role: u.role + " · " + u.plant }));
        } catch (e) {}
      }
      global.dispatchEvent(new CustomEvent("racktrack:active-user-changed", { detail: u || null }));
    } catch (e) {}
  }

  function upsertUser(userObj) {
    var users = getUsers();
    var idx = users.findIndex(function(u) { return u.id === userObj.id; });
    if (idx >= 0) {
      users[idx] = Object.assign({}, users[idx], userObj);
    } else {
      users.push(Object.assign({
        id: "USR-" + String(Date.now()).slice(-4),
        status: "Active",
        reports: { "1": true, "4": true, "5": true, "6": true }
      }, userObj));
    }
    saveUsers(users);
    if (getActiveUserId() === userObj.id) {
      setActiveUserId(userObj.id);
    }
    return users;
  }

  function deleteUser(id) {
    var users = getUsers().filter(function(u) { return u.id !== id; });
    if (!users.length) users = DEFAULT_USERS.slice();
    saveUsers(users);
    if (getActiveUserId() === id) {
      setActiveUserId(users[0].id);
    }
    return users;
  }


  var SECURITY_KEY = "racktrack_admin_security_v1";
  var SESSION_KEY = "racktrack_admin_unlocked_v1";

  function fallbackHash(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return "fnv_" + (h >>> 0).toString(16);
  }

  function hashPin(pin) {
    var clean = String(pin || "").trim();
    if (!clean) return Promise.resolve("");
    if (global.crypto && global.crypto.subtle && global.TextEncoder) {
      var data = new TextEncoder().encode("racktrack_v63_salt::" + clean);
      return global.crypto.subtle.digest("SHA-256", data).then(function(buf) {
        var bytes = new Uint8Array(buf);
        var hex = "";
        for (var i = 0; i < bytes.length; i++) {
          hex += bytes[i].toString(16).padStart(2, "0");
        }
        return "sha256_" + hex;
      }).catch(function() {
        return fallbackHash(clean);
      });
    }
    return Promise.resolve(fallbackHash(clean));
  }

  var DEFAULT_SECURITY = {
    enabled: true,
    pinHash: "", // initialized lazily with default "1234"
    locks: {
      adminPanel: true,
      uploadImport: true,
      userCrud: true,
      jsonConfig: true,
      ordersDelete: true
    },
    sessionMinutes: 30
  };

  function getSecurity() {
    var sec = Object.assign({}, DEFAULT_SECURITY, {
      locks: Object.assign({}, DEFAULT_SECURITY.locks)
    });
    try {
      var raw = global.localStorage.getItem(SECURITY_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        sec = Object.assign({}, DEFAULT_SECURITY, parsed, {
          locks: Object.assign({}, DEFAULT_SECURITY.locks, (parsed && parsed.locks) || {})
        });
      }
    } catch (e) {}
    if (!sec.pinHash) {
      // Default PIN: 1234 (change anytime in Admin Panel)
      sec.pinHash = fallbackHash("1234");
      try { global.localStorage.setItem(SECURITY_KEY, JSON.stringify(sec)); } catch (e) {}
      hashPin("1234").then(function(h) {
        if (h) {
          sec.pinHash = h;
          try { global.localStorage.setItem(SECURITY_KEY, JSON.stringify(sec)); } catch (e) {}
        }
      });
    }
    return sec;
  }

  function saveSecurity(nextSec) {
    var cur = getSecurity();
    var merged = Object.assign({}, cur, nextSec, {
      locks: Object.assign({}, cur.locks, (nextSec && nextSec.locks) || {})
    });
    try {
      global.localStorage.setItem(SECURITY_KEY, JSON.stringify(merged));
      appendAudit("SECURITY_UPDATE", "PasswordLock=" + (merged.enabled ? "ON" : "OFF") + " | Locks=" + JSON.stringify(merged.locks));
      global.dispatchEvent(new CustomEvent("racktrack:security-updated", { detail: merged }));
    } catch (e) {}
    return merged;
  }

  function setPassword(newPin) {
    var clean = String(newPin || "").trim();
    if (clean.length < 4) return Promise.resolve({ ok: false, reason: "PIN must be at least 4 characters." });
    return hashPin(clean).then(function(h) {
      var sec = saveSecurity({ pinHash: h, enabled: true });
      markUnlocked();
      return { ok: true, security: sec };
    });
  }

  function verifyPassword(pin) {
    var clean = String(pin || "").trim();
    var sec = getSecurity();
    if (!sec.enabled) return Promise.resolve(true);
    return hashPin(clean).then(function(h) {
      var ok = (h === sec.pinHash) || (fallbackHash(clean) === sec.pinHash);
      if (ok) markUnlocked();
      return ok;
    });
  }

  function markUnlocked() {
    var sec = getSecurity();
    var exp = Date.now() + (Number(sec.sessionMinutes) || 30) * 60 * 1000;
    try { global.sessionStorage.setItem(SESSION_KEY, String(exp)); } catch (e) {}
  }

  function lockSession() {
    try { global.sessionStorage.removeItem(SESSION_KEY); } catch (e) {}
    global.dispatchEvent(new CustomEvent("racktrack:security-locked"));
  }

  function isUnlocked() {
    var sec = getSecurity();
    if (!sec.enabled) return true;
    try {
      var exp = Number(global.sessionStorage.getItem(SESSION_KEY) || "0");
      return exp > Date.now();
    } catch (e) {
      return false;
    }
  }

  function ensureGateModal() {
    if (document.getElementById("rtPinGateModal")) return;
    var wrap = document.createElement("div");
    wrap.id = "rtPinGateModal";
    wrap.style.cssText = "position:fixed;inset:0;z-index:20000;display:none;align-items:center;justify-content:center;background:rgba(4,7,13,0.82);padding:14px;";
    wrap.innerHTML =
      '<div style="width:100%;max-width:340px;background:#0d121c;border:1px solid #2b3547;border-radius:12px;padding:16px;color:#f8fafc;box-shadow:0 20px 48px rgba(0,0,0,0.7);">' +
        '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">' +
          '<h3 id="rtPinGateTitle" style="margin:0;font-size:13.5px;font-weight:700;">Password Required</h3>' +
          '<button type="button" id="rtPinGateClose" style="background:#161b26;border:1px solid #374151;color:#e5e7eb;border-radius:6px;padding:2px 7px;cursor:pointer;font-size:11px;">✕</button>' +
        '</div>' +
        '<p id="rtPinGateDesc" style="margin:0 0 10px 0;font-size:11px;color:#94a3b8;">Is action/page ke liye Admin PIN enter karein (Default: 1234).</p>' +
        '<input type="password" id="rtPinGateInput" placeholder="Enter PIN / Password" autocomplete="current-password" style="width:100%;box-sizing:border-box;background:#080c13;border:1px solid #2b3547;border-radius:8px;padding:8px 10px;color:#f8fafc;font-size:12px;" />' +
        '<div id="rtPinGateErr" style="display:none;margin-top:6px;font-size:10.5px;color:#fca5a5;">Galat PIN / Password. Dobara try karein.</div>' +
        '<div style="display:flex;justify-content:flex-end;gap:8px;margin-top:12px;">' +
          '<button type="button" id="rtPinGateCancel" style="background:#161b26;border:1px solid #374151;color:#cbd5e1;border-radius:8px;padding:5px 11px;font-size:11px;cursor:pointer;">Cancel</button>' +
          '<button type="button" id="rtPinGateSubmit" style="background:#dc2626;border:1px solid #ef4444;color:#fff;border-radius:8px;padding:5px 13px;font-size:11px;font-weight:600;cursor:pointer;">Unlock</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(wrap);
  }

  function requirePassword(lockKey, label) {
    var sec = getSecurity();
    if (!sec.enabled) return Promise.resolve(true);
    if (lockKey && sec.locks && sec.locks[lockKey] === false) return Promise.resolve(true);
    if (isUnlocked()) return Promise.resolve(true);

    ensureGateModal();
    return new Promise(function(resolve) {
      var modal = document.getElementById("rtPinGateModal");
      var titleEl = document.getElementById("rtPinGateTitle");
      var descEl = document.getElementById("rtPinGateDesc");
      var inp = document.getElementById("rtPinGateInput");
      var err = document.getElementById("rtPinGateErr");
      var btnOk = document.getElementById("rtPinGateSubmit");
      var btnCancel = document.getElementById("rtPinGateCancel");
      var btnClose = document.getElementById("rtPinGateClose");

      titleEl.textContent = label ? ("Unlock: " + label) : "Password Required";
      descEl.textContent = "Admin PIN / Password enter karein (Default: 1234).";
      inp.value = "";
      err.style.display = "none";
      modal.style.display = "flex";
      setTimeout(function() { inp.focus(); }, 30);

      function cleanup(result) {
        modal.style.display = "none";
        btnOk.removeEventListener("click", onOk);
        btnCancel.removeEventListener("click", onCancel);
        btnClose.removeEventListener("click", onCancel);
        inp.removeEventListener("keydown", onKey);
        resolve(result);
      }

      function onOk() {
        verifyPassword(inp.value).then(function(ok) {
          if (ok) cleanup(true);
          else err.style.display = "block";
        });
      }
      function onCancel() { cleanup(false); }
      function onKey(e) {
        if (e.key === "Enter") { e.preventDefault(); onOk(); }
        if (e.key === "Escape") { e.preventDefault(); onCancel(); }
      }

      btnOk.addEventListener("click", onOk);
      btnCancel.addEventListener("click", onCancel);
      btnClose.addEventListener("click", onCancel);
      inp.addEventListener("keydown", onKey);
    });
  }

  function installPageGuards() {
    var path = (global.location && global.location.pathname || "").toLowerCase();
    var isAdminPage = path.indexOf("admin.html") !== -1;

    // 1. Admin page lock
    if (isAdminPage) {
      var sec = getSecurity();
      if (sec.enabled && sec.locks.adminPanel !== false && !isUnlocked()) {
        requirePassword("adminPanel", "Admin Panel").then(function(ok) {
          if (!ok) {
            global.location.href = "index.html";
          }
        });
      }
    }

    // 2. Upload / Import lock (capture phase)
    document.addEventListener("click", function(e) {
      var uploadBtn = e.target && e.target.closest ? e.target.closest("#uploadExcelBtn, #modalPickExcelBtn, #modalPickCsvBtn") : null;
      if (uploadBtn && !uploadBtn.dataset.rtAuthBypass) {
        var sec2 = getSecurity();
        if (sec2.enabled && sec2.locks.uploadImport !== false && !isUnlocked()) {
          e.preventDefault();
          e.stopPropagation();
          requirePassword("uploadImport", "Upload Racks Sheet").then(function(ok) {
            if (ok) {
              uploadBtn.dataset.rtAuthBypass = "1";
              uploadBtn.click();
              setTimeout(function() { delete uploadBtn.dataset.rtAuthBypass; }, 200);
            }
          });
        }
      }

      // 3. User CRUD lock in Admin
      var userCrudBtn = e.target && e.target.closest ? e.target.closest("#addUserBtn, #editUserBtn, #deleteUserBtn") : null;
      if (userCrudBtn && !userCrudBtn.dataset.rtAuthBypass) {
        var sec3 = getSecurity();
        if (sec3.enabled && sec3.locks.userCrud !== false && !isUnlocked()) {
          e.preventDefault();
          e.stopPropagation();
          requirePassword("userCrud", "User Management").then(function(ok) {
            if (ok) {
              userCrudBtn.dataset.rtAuthBypass = "1";
              userCrudBtn.click();
              setTimeout(function() { delete userCrudBtn.dataset.rtAuthBypass; }, 200);
            }
          });
        }
      }


    // 5. Per-report tab PIN guard on uploadReportButtonsBar
    document.addEventListener("click", function(e) {
      var repBtn = e.target && e.target.closest ? e.target.closest("#uploadReportButtonsBar [data-report-target]") : null;
      if (!repBtn || repBtn.dataset.rtRepBypass) return;
      var repId = repBtn.getAttribute("data-report-target");
      var pins = getGranularPins();
      var activeUid = getActiveUserId();
      var hasRepPin = !!(pins.reportPins && pins.reportPins[repId]);
      var hasUserPin = !!(activeUid && pins.userPins && pins.userPins[activeUid]);
      if (!hasRepPin && !hasUserPin) return;

      e.preventDefault();
      e.stopPropagation();
      requireScopedPassword({
        reportId: repId,
        userId: hasUserPin ? activeUid : "",
        label: "Report " + repId
      }).then(function(ok) {
        if (ok) {
          repBtn.dataset.rtRepBypass = "1";
          repBtn.click();
          setTimeout(function() { delete repBtn.dataset.rtRepBypass; }, 200);
        }
      });
    }, true);

      // 4. JSON config apply lock
      var jsonBtn = e.target && e.target.closest ? e.target.closest("#applyAdminJsonBtn") : null;
      if (jsonBtn && !jsonBtn.dataset.rtAuthBypass) {
        var sec4 = getSecurity();
        if (sec4.enabled && sec4.locks.jsonConfig !== false && !isUnlocked()) {
          e.preventDefault();
          e.stopPropagation();
          requirePassword("jsonConfig", "Import JSON Config").then(function(ok) {
            if (ok) {
              jsonBtn.dataset.rtAuthBypass = "1";
              jsonBtn.click();
              setTimeout(function() { delete jsonBtn.dataset.rtAuthBypass; }, 200);
            }
          });
        }
      }
    }, true);
  }


  var GRANULAR_KEY = "racktrack_admin_granular_pins_v1";

  function getGranularPins() {
    var base = {
      reportPins: { "1": "", "4": "", "5": "", "6": "" },
      buttonPins: { adminPanel: "", uploadImport: "", userCrud: "", jsonConfig: "", ordersDelete: "" },
      userPins: {}
    };
    try {
      var raw = global.localStorage.getItem(GRANULAR_KEY);
      if (!raw) return base;
      var parsed = JSON.parse(raw);
      return {
        reportPins: Object.assign({}, base.reportPins, (parsed && parsed.reportPins) || {}),
        buttonPins: Object.assign({}, base.buttonPins, (parsed && parsed.buttonPins) || {}),
        userPins: Object.assign({}, (parsed && parsed.userPins) || {})
      };
    } catch (e) {
      return base;
    }
  }

  function saveGranularPins(nextPins) {
    var cur = getGranularPins();
    var merged = {
      reportPins: Object.assign({}, cur.reportPins, (nextPins && nextPins.reportPins) || {}),
      buttonPins: Object.assign({}, cur.buttonPins, (nextPins && nextPins.buttonPins) || {}),
      userPins: Object.assign({}, cur.userPins, (nextPins && nextPins.userPins) || {})
    };
    try {
      global.localStorage.setItem(GRANULAR_KEY, JSON.stringify(merged));
      appendAudit("GRANULAR_PIN_UPDATE", "Updated report/button/user password rules");
      global.dispatchEvent(new CustomEvent("racktrack:security-updated", { detail: getSecurity() }));
    } catch (e) {}
    return merged;
  }

  function setTargetPassword(scopeType, scopeId, newPin) {
    var clean = String(newPin || "").trim();
    var pins = getGranularPins();
    return hashPin(clean).then(function(h) {
      if (scopeType === "master") {
        if (clean.length < 4) return { ok: false, reason: "PIN must be at least 4 characters." };
        setDisplayPinValue("master", "global", clean);
        var sec = saveSecurity({ pinHash: h, enabled: true });
        markUnlocked();
        return { ok: true, security: sec };
      }
      if (scopeType === "report") {
        pins.reportPins[String(scopeId)] = h;
        setDisplayPinValue("report", scopeId, clean);
        saveGranularPins(pins);
        appendAudit("REPORT_PIN_SET", "Report " + scopeId + (h ? " password updated" : " password cleared"));
        return { ok: true, pins: pins };
      }
      if (scopeType === "button") {
        pins.buttonPins[String(scopeId)] = h;
        setDisplayPinValue("button", scopeId, clean);
        saveGranularPins(pins);
        appendAudit("BUTTON_PIN_SET", "Button " + scopeId + (h ? " password updated" : " password cleared"));
        return { ok: true, pins: pins };
      }
      if (scopeType === "user") {
        pins.userPins[String(scopeId)] = h;
        setDisplayPinValue("user", scopeId, clean);
        saveGranularPins(pins);
        var users = getUsers().map(function(u) {
          if (u.id === scopeId) return Object.assign({}, u, { hasPin: !!h });
          return u;
        });
        saveUsers(users);
        appendAudit("USER_PIN_SET", "User " + scopeId + (h ? " password updated" : " password cleared"));
        return { ok: true, pins: pins };
      }
      return { ok: false, reason: "Unknown scope." };
    });
  }

  function matchesHash(pin, expectedHash) {
    if (!expectedHash) return Promise.resolve(false);
    var clean = String(pin || "").trim();
    return hashPin(clean).then(function(h) {
      return h === expectedHash || fallbackHash(clean) === expectedHash;
    });
  }

  function getScopedHash(lockKey, reportId, userId) {
    var sec = getSecurity();
    var pins = getGranularPins();
    if (userId && pins.userPins && pins.userPins[userId]) {
      return { hash: pins.userPins[userId], source: "User (" + userId + ")" };
    }
    if (reportId && pins.reportPins && pins.reportPins[String(reportId)]) {
      return { hash: pins.reportPins[String(reportId)], source: "Report " + reportId };
    }
    if (lockKey && pins.buttonPins && pins.buttonPins[lockKey]) {
      return { hash: pins.buttonPins[lockKey], source: "Button (" + lockKey + ")" };
    }
    return { hash: sec.pinHash || "", source: "Master Admin" };
  }

  function isScopedUnlocked(scopeTag) {
    try {
      var exp = Number(global.sessionStorage.getItem(SESSION_KEY + "::" + scopeTag) || "0");
      return exp > Date.now();
    } catch (e) {
      return false;
    }
  }

  function markScopedUnlocked(scopeTag) {
    var sec = getSecurity();
    var exp = Date.now() + (Number(sec.sessionMinutes) || 30) * 60 * 1000;
    try { global.sessionStorage.setItem(SESSION_KEY + "::" + scopeTag, String(exp)); } catch (e) {}
  }

  function requireScopedPassword(opts) {
    var cfg = opts || {};
    var lockKey = cfg.lockKey || "";
    var reportId = cfg.reportId || "";
    var userId = cfg.userId || "";
    var label = cfg.label || "Protected Action";

    var sec = getSecurity();
    var scoped = getScopedHash(lockKey, reportId, userId);
    var hasCustomPin = !!(userId || reportId || (lockKey && getGranularPins().buttonPins[lockKey]));

    if (!sec.enabled && !hasCustomPin) return Promise.resolve(true);
    if (!hasCustomPin && lockKey && sec.locks && sec.locks[lockKey] === false) return Promise.resolve(true);

    var scopeTag = [lockKey || "any", reportId || "all", userId || "all"].join("|");
    if (isScopedUnlocked(scopeTag) || (!hasCustomPin && isUnlocked())) return Promise.resolve(true);

    ensureGateModal();
    return new Promise(function(resolve) {
      var modal = document.getElementById("rtPinGateModal");
      var titleEl = document.getElementById("rtPinGateTitle");
      var descEl = document.getElementById("rtPinGateDesc");
      var inp = document.getElementById("rtPinGateInput");
      var err = document.getElementById("rtPinGateErr");
      var btnOk = document.getElementById("rtPinGateSubmit");
      var btnCancel = document.getElementById("rtPinGateCancel");
      var btnClose = document.getElementById("rtPinGateClose");

      titleEl.textContent = "Unlock: " + label;
      descEl.textContent = scoped.source + " password enter karein.";
      inp.value = "";
      err.style.display = "none";
      modal.style.display = "flex";
      setTimeout(function() { inp.focus(); }, 30);

      function cleanup(result) {
        modal.style.display = "none";
        btnOk.removeEventListener("click", onOk);
        btnCancel.removeEventListener("click", onCancel);
        btnClose.removeEventListener("click", onCancel);
        inp.removeEventListener("keydown", onKey);
        resolve(result);
      }

      function onOk() {
        var val = inp.value;
        matchesHash(val, scoped.hash).then(function(okScoped) {
          if (okScoped) {
            markScopedUnlocked(scopeTag);
            cleanup(true);
            return;
          }
          // Allow master PIN as fallback override if scoped PIN was set
          matchesHash(val, sec.pinHash).then(function(okMaster) {
            if (okMaster) {
              markUnlocked();
              markScopedUnlocked(scopeTag);
              cleanup(true);
            } else {
              err.style.display = "block";
            }
          });
        });
      }
      function onCancel() { cleanup(false); }
      function onKey(e) {
        if (e.key === "Enter") { e.preventDefault(); onOk(); }
        if (e.key === "Escape") { e.preventDefault(); onCancel(); }
      }

      btnOk.addEventListener("click", onOk);
      btnCancel.addEventListener("click", onCancel);
      btnClose.addEventListener("click", onCancel);
      inp.addEventListener("keydown", onKey);
    });
  }


  function ensureUserAccess(u) {
    var base = u || {};
    var reports = Object.assign({ "1": true, "4": true, "5": true, "6": true }, base.reports || {});
    var passwordScopes = Object.assign({
      master: true,
      report_1: false,
      report_4: false,
      report_5: false,
      report_6: false,
      btn_uploadImport: true,
      btn_userCrud: true,
      btn_jsonConfig: true,
      btn_ordersDelete: true,
      btn_adminPanel: true
    }, base.passwordScopes || {});
    return Object.assign({}, base, {
      reports: reports,
      passwordScopes: passwordScopes
    });
  }

  function applyUserAccessConfig(userId, nextReports, nextPasswordScopes, customPin) {
    var users = getUsers();
    var target = null;
    var updated = users.map(function(u) {
      if (u.id !== userId) return u;
      var norm = ensureUserAccess(u);
      var mergedReports = Object.assign({}, norm.reports, nextReports || {});
      var mergedScopes = Object.assign({}, norm.passwordScopes, nextPasswordScopes || {});
      target = Object.assign({}, norm, {
        reports: mergedReports,
        passwordScopes: mergedScopes
      });
      return target;
    });
    if (!target) return null;

    saveUsers(updated);

    // Sync granular button/report lock toggles for active user
    var sec = getSecurity();
    var nextLocks = Object.assign({}, sec.locks || {}, {
      adminPanel: !!mergedScopes.btn_adminPanel,
      uploadImport: !!mergedScopes.btn_uploadImport,
      userCrud: !!mergedScopes.btn_userCrud,
      jsonConfig: !!mergedScopes.btn_jsonConfig,
      ordersDelete: !!mergedScopes.btn_ordersDelete
    });
    saveSecurity({ enabled: !!mergedScopes.master || sec.enabled, locks: nextLocks });

    var finalize = function() {
      if (getActiveUserId() === userId) {
        saveSettings({
          lowStockPct: target.lowStockPct,
          criticalStockPct: target.criticalStockPct,
          targetUtilPct: target.targetUtilPct,
          formulaMode: target.formulaMode,
          safetyBufferPct: target.safetyBufferPct,
          multiplier: target.multiplier,
          defaultImportMode: target.defaultImportMode,
          reports: Object.assign({}, target.reports)
        }, "APPLY_USER_ACCESS:" + target.name);
      }
      appendAudit("USER_ACCESS_APPLIED", "User=" + target.id + " | Reports=" + JSON.stringify(target.reports) + " | PwScopes=" + JSON.stringify(target.passwordScopes));
      global.dispatchEvent(new CustomEvent("racktrack:admin-users-updated", { detail: updated }));
      return target;
    };

    if (typeof setTargetPassword === "function" && customPin && String(customPin).trim().length >= 4) {
      return setTargetPassword("user", userId, String(customPin).trim()).then(finalize);
    }
    return Promise.resolve(finalize());
  }


  var PIN_DISPLAY_KEY = "racktrack_admin_pin_display_v1";

  function getPinDisplayMap() {
    var base = {
      master: "1234",
      reports: { "1": "", "4": "", "5": "", "6": "" },
      buttons: { adminPanel: "", uploadImport: "", userCrud: "", jsonConfig: "", ordersDelete: "" },
      users: {}
    };
    try {
      var raw = global.localStorage.getItem(PIN_DISPLAY_KEY);
      if (!raw) return base;
      var parsed = JSON.parse(raw);
      return {
        master: (parsed && parsed.master) || "1234",
        reports: Object.assign({}, base.reports, (parsed && parsed.reports) || {}),
        buttons: Object.assign({}, base.buttons, (parsed && parsed.buttons) || {}),
        users: Object.assign({}, (parsed && parsed.users) || {})
      };
    } catch (e) {
      return base;
    }
  }

  function savePinDisplayMap(nextMap) {
    var cur = getPinDisplayMap();
    var merged = {
      master: nextMap.master !== undefined ? nextMap.master : cur.master,
      reports: Object.assign({}, cur.reports, nextMap.reports || {}),
      buttons: Object.assign({}, cur.buttons, nextMap.buttons || {}),
      users: Object.assign({}, cur.users, nextMap.users || {})
    };
    try {
      global.localStorage.setItem(PIN_DISPLAY_KEY, JSON.stringify(merged));
      global.dispatchEvent(new CustomEvent("racktrack:pin-display-updated", { detail: merged }));
    } catch (e) {}
    return merged;
  }

  function setDisplayPinValue(scopeType, scopeId, value) {
    var cur = getPinDisplayMap();
    var clean = String(value || "").trim();
    if (scopeType === "master") {
      cur.master = clean || "1234";
    } else if (scopeType === "report") {
      cur.reports[String(scopeId)] = clean;
    } else if (scopeType === "button") {
      cur.buttons[String(scopeId)] = clean;
    } else if (scopeType === "user") {
      cur.users[String(scopeId)] = clean;
    }
    return savePinDisplayMap(cur);
  }

  global.RTAdminEngine = {
    STORAGE_KEY: STORAGE_KEY,
    AUDIT_KEY: AUDIT_KEY,
    DEFAULTS: DEFAULTS,
    getSettings: getSettings,
    getAuditLog: getAuditLog,
    saveSettings: saveSettings,
    resetSettings: resetSettings,
    computeEffectiveQty: computeEffectiveQty,
    classifyStock: classifyStock,
    applyToUploadPage: applyToUploadPage,
    applyToDashboardPage: applyToDashboardPage,
    getUsers: getUsers,
    saveUsers: saveUsers,
    getActiveUserId: getActiveUserId,
    setActiveUserId: setActiveUserId,
    upsertUser: upsertUser,
    deleteUser: deleteUser,
    getSecurity: getSecurity,
    saveSecurity: saveSecurity,
    setPassword: setPassword,
    verifyPassword: verifyPassword,
    lockSession: lockSession,
    isUnlocked: isUnlocked,
    requirePassword: requirePassword,
    getGranularPins: getGranularPins,
    saveGranularPins: saveGranularPins,
    setTargetPassword: setTargetPassword,
    requireScopedPassword: requireScopedPassword,
    ensureUserAccess: ensureUserAccess,
    applyUserAccessConfig: applyUserAccessConfig,
    getPinDisplayMap: getPinDisplayMap,
    savePinDisplayMap: savePinDisplayMap,
    setDisplayPinValue: setDisplayPinValue
  };

  global.addEventListener("DOMContentLoaded", function() {
    installPageGuards();
    applyToUploadPage();
    applyToDashboardPage();
  });
  global.addEventListener("racktrack:admin-settings-updated", function() {
    applyToUploadPage();
    applyToDashboardPage();
  });
  global.addEventListener("storage", function(e) {
    if (e && e.key === STORAGE_KEY) {
      applyToUploadPage();
      applyToDashboardPage();
    }
  });
})(window);
