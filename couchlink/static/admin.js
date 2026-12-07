(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };

  function show(which) {
    $("message").hidden = which !== "message";
    $("setup").hidden = which !== "setup";
    $("login").hidden = which !== "login";
    $("panels").hidden = which !== "panels";
    $("logout").hidden = which !== "panels";
  }
  function message(text) {
    $("messageText").textContent = text;
    show("message");
  }

  // Every change is a POST from this page. The server only accepts them from here.
  function post(path, body) {
    return fetch(path, {
      method: "POST", cache: "no-store", credentials: "same-origin",
      headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {})
    }).then(function (r) {
      return r.json().catch(function () { return { ok: false, message: "CouchLink answered " + r.status }; })
        .then(function (j) { j.status = r.status; return j; });
    });
  }

  function load() {
    fetch("/admin/api/state", { cache: "no-store", credentials: "same-origin" })
      .then(function (r) { return r.json().then(function (j) { j.status = r.status; return j; }); })
      .then(function (j) {
        if (j.result === "login_needed") { show("login"); $("password").focus(); return; }
        if (j.result === "setup") { show("setup"); $("setupCode").focus(); return; }
        if (!j.ok) { message(j.message || "CouchLink answered " + j.status); return; }
        drawSettings(j.fields);
        drawKeys(j.keys);
        drawTodo(j.todo || [], j.todo_keys || []);
        piLogical = j.pi_logical_address;
        drawFinder(!!j.cec);
        show("panels");
        if (!shownOnce) {      // the link's #tab, else the first thing to fill in, else the last tab used
          shownOnce = true;
          var first = (j.todo_keys || []).map(tabOfKey).filter(Boolean)[0];
          showTab(location.hash.slice(1) || first || savedTab() || "pc");
        }
      })
      .catch(function () { message("Could not reach CouchLink. Check that the Pi is on."); });
  }

  // ---- tabs: The PC, TV and inputs, Behavior hold the settings form. API keys and Password
  // have their own buttons, so the Save bar only shows on the first three.
  var TABS = ["pc", "tv", "behavior", "keys", "password"];
  var SETTINGS_TABS = ["pc", "tv", "behavior"];
  var GROUP_TABS = { "The PC": "pc", "TV and HDMI inputs": "tv" };
  var TAB_KEY = "couchlink-settings-tab";
  function tabOfGroup(group) { return GROUP_TABS[group] || "behavior"; }
  function tabOfKey(key) {
    var f = fields.filter(function (x) { return x.key === key; })[0];
    return f ? tabOfGroup(f.group) : null;
  }
  function eachEl(selector, fn) { Array.prototype.forEach.call(document.querySelectorAll(selector), fn); }
  function showTab(name, focusTab) {
    if (TABS.indexOf(name) < 0) name = "pc";
    eachEl(".page-tabs .tab", function (b) {
      var on = b.getAttribute("data-tab") === name;
      b.setAttribute("aria-selected", on ? "true" : "false");
      b.tabIndex = on ? 0 : -1;
      if (on && focusTab) b.focus();
      if (on) scrollTabIntoView(b);
    });
    eachEl(".tabpanel", function (p) { p.hidden = p.getAttribute("data-tab") !== name; });
    $("savebar").hidden = SETTINGS_TABS.indexOf(name) < 0;
    try { window.localStorage.setItem(TAB_KEY, name); } catch (e) { /* private browsing */ }
    if (window.history && history.replaceState) history.replaceState(null, "", "#" + name);
  }
  // On a phone the tab bar scrolls sideways. Keep the chosen tab in sight, and fade the
  // edge that has more tabs past it.
  var tabBar = document.querySelector(".page-tabs");
  function scrollTabIntoView(b) {
    var bar = tabBar.getBoundingClientRect(), tab = b.getBoundingClientRect();
    if (tab.left < bar.left) tabBar.scrollLeft -= bar.left - tab.left + 24;
    else if (tab.right > bar.right) tabBar.scrollLeft += tab.right - bar.right + 24;
    fadeTabEdges();
  }
  function fadeTabEdges() {
    tabBar.classList.toggle("more-left", tabBar.scrollLeft > 2);
    tabBar.classList.toggle("more-right", tabBar.scrollLeft + tabBar.clientWidth < tabBar.scrollWidth - 2);
  }
  tabBar.addEventListener("scroll", fadeTabEdges);
  window.addEventListener("resize", fadeTabEdges);
  function savedTab() {
    try { return window.localStorage.getItem(TAB_KEY); } catch (e) { return null; }
  }
  eachEl(".page-tabs .tab", function (b) {
    b.addEventListener("click", function () { showTab(b.getAttribute("data-tab")); });
    b.addEventListener("keydown", function (e) {     // arrow keys move between tabs
      var i = TABS.indexOf(b.getAttribute("data-tab"));
      if (e.key === "ArrowRight") i = (i + 1) % TABS.length;
      else if (e.key === "ArrowLeft") i = (i + TABS.length - 1) % TABS.length;
      else if (e.key === "Home") i = 0;
      else if (e.key === "End") i = TABS.length - 1;
      else return;
      e.preventDefault();
      showTab(TABS[i], true);
    });
  });
  // A dot on a tab that holds unsaved changes (amber) or problems from the last save (red)
  function markTabs(cls, keys) {
    eachEl(".page-tabs .tab", function (b) {
      var tab = b.getAttribute("data-tab");
      b.classList.toggle(cls, keys.some(function (k) { return tabOfKey(k) === tab; }));
    });
  }
  var shownOnce = false;

  // ---- settings
  var fields = [];
  function el(tag, attrs, text) {
    var e = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) { e.setAttribute(k, attrs[k]); });
    if (text !== undefined) e.textContent = text;
    return e;
  }
  function drawSettings(list) {
    fields = list;
    SETTINGS_TABS.forEach(function (tab) { $("group-" + tab).textContent = ""; });
    var group = null, box = null;
    list.forEach(function (f) {
      if (f.group !== group) {
        group = f.group;
        box = el("fieldset");
        box.appendChild(el("legend", {}, group));
        $("group-" + tabOfGroup(group)).appendChild(box);
      }
      var id = "f_" + f.key, input;
      var wrap = el("div", { "class": f.kind === "bool" ? "field check" : "field" });
      if (f.kind === "select") {
        input = el("select", { id: id });
        f.options.forEach(function (o) {
          var opt = el("option", { value: o[0] }, o[1]);
          if (o[0] === f.value) opt.selected = true;
          input.appendChild(opt);
        });
      } else if (f.kind === "bool") {
        input = el("input", { id: id, type: "checkbox" });
        input.checked = !!f.value;
      } else {
        input = el("input", { id: id, type: f.kind === "number" ? "number" : "text", spellcheck: "false",
                              autocomplete: "off" });
        if (f.kind === "number") input.step = "any";
        input.value = f.value === null || f.value === undefined ? "" : String(f.value);
        if (f.blank) input.placeholder = f.blank;
      }
      var label = el("label", { "for": id }, f.label);
      if (f.kind === "bool") { wrap.appendChild(input); wrap.appendChild(label); }
      else { wrap.appendChild(label); wrap.appendChild(input); }
      if (f.key === "pc_mac") wrap.appendChild(findMacRow());
      box.appendChild(wrap);
    });
    markTabs("has-problems", []);
    markChanged();
  }
  function values() {
    var out = {};
    fields.forEach(function (f) {
      var input = $("f_" + f.key);
      if (f.kind === "bool") out[f.key] = input.checked;
      else if (f.kind === "number") out[f.key] = input.value === "" ? null : Number(input.value);
      else out[f.key] = input.value;
    });
    return out;
  }
  // The settings form and the finder both save all general settings.
  function saveSettings(note, button) {
    var problems = $("problems");
    problems.hidden = true;
    button.disabled = true;
    note.textContent = "Saving";
    post("/admin/settings", { values: values() }).then(function (j) {
      button.disabled = false;
      note.textContent = j.message || "";
      if (j.result === "login_needed") { show("login"); return; }
      markTabs("has-problems", (j.problems || []).map(function (p) { return p.split(" ")[0]; }));
      if (j.problems && j.problems.length) {
        problems.textContent = "";
        j.problems.forEach(function (p) { problems.appendChild(el("li", {}, p)); });
        problems.hidden = false;
        if (note !== $("saveNote")) note.textContent += ". See the list at the bottom of the screen";
      }
      if (j.result === "saved") setTimeout(function () { waitForRestart(note); }, 2500);
    }).catch(function () {
      button.disabled = false;
      note.textContent = "Could not reach CouchLink";
    });
  }
  $("settings").addEventListener("input", markChanged);
  $("settings").addEventListener("change", markChanged);
  $("settings").addEventListener("submit", function (e) {
    e.preventDefault();
    saveSettings($("saveNote"), $("save"));
  });
  function waitForRestart(note) {
    fetch("/api", { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error(); note.textContent = "Saved. CouchLink restarted with the new settings"; load(); })
      .catch(function () { setTimeout(function () { waitForRestart(note); }, 1500); });
  }

  // ---- what still has to be filled in, on a first setup
  function drawTodo(problems, keys) {
    var list = $("todoList");
    list.textContent = "";
    problems.forEach(function (p, i) {
      var tab = tabOfKey(keys[i]), li = el("li");
      if (!tab) { li.textContent = p; list.appendChild(li); return; }
      // Each item opens the tab where it is filled in, at its field
      var b = el("button", { "class": "linkish todo-item", type: "button" }, p);
      b.addEventListener("click", function () {
        showTab(tab);
        var input = $("f_" + keys[i]);
        if (input) { input.scrollIntoView({ block: "center" }); input.focus(); }
      });
      li.appendChild(b);
      list.appendChild(li);
    });
    $("todo").hidden = !problems.length;
  }

  // ---- the MAC address, read from the Pi's network table
  function findMacRow() {
    var row = el("div", { "class": "row" });
    var b = el("button", { "class": "btn", type: "button" }, "Look it up");
    var note = el("span", { "class": "note", role: "status" });
    b.addEventListener("click", function () {
      note.textContent = "Looking";
      post("/admin/find-mac", { host: $("f_pc_host").value }).then(function (j) {
        note.textContent = j.message || "";
        if (j.ok) { $("f_pc_mac").value = j.mac; markChanged(); }
      });
    });
    row.appendChild(b);
    row.appendChild(note);
    return row;
  }

  // ---- finding the HDMI inputs: scan the bus, then listen for the switch to the PC
  // Inputs are shown as the config writes them, such as 12:00, with the name the status
  // page uses, such as HDMI 1.2. Each tile says whether the input differs from the saved one.
  var piLogical = 1, found = null, listening = false;
  var FINDER_KEYS = ["pc_addresses", "pi_address", "soundbar_address", "pc_sleep_switch_to", "on_pc_sleep"];
  var NO_TV_NOTE = "Turn on \"A TV is plugged into the Pi\" below and save, to find the inputs";

  function hdmiName(addr) {
    var digits = String(addr || "").replace(":", "").replace(/0+$/, "");
    return digits ? "HDMI " + digits.split("").join(".") : "The TV itself";
  }
  function plain(value) { return String(value === null || value === undefined ? "" : value).trim().toLowerCase(); }
  function savedValue(key) {
    var f = fields.filter(function (x) { return x.key === key; })[0];
    return f ? plain(f.value) : "";
  }
  function fieldValue(key) {
    var input = $("f_" + key);
    if (!input) return "";
    return plain(input.type === "checkbox" ? input.checked : input.value);
  }
  // Light up every field that differs from the saved settings, and put a dot on its tab,
  // so changes are easy to see before saving
  function markChanged() {
    var changed = fields.map(function (f) { return f.key; })
      .filter(function (key) { return fieldValue(key) !== savedValue(key); });
    fields.forEach(function (f) {
      var input = $("f_" + f.key);
      if (input) input.classList.toggle("changed", changed.indexOf(f.key) >= 0);
    });
    $("saveInputs").hidden = !changed.some(function (key) { return FINDER_KEYS.indexOf(key) >= 0; });
    $("finderSaveScope").hidden = $("saveInputs").hidden;
    markTabs("has-changes", changed);
  }
  function setField(key, value) {
    var input = $("f_" + key);
    if (input) input.value = value;
    markChanged();
  }
  // "Same as now", "Changed from 13:00" or "Not set before", for the tile of a filled-in input
  function compared(key, addr) {
    var before = savedValue(key);
    if (before === plain(addr)) return "Same as now";
    return before ? "Changed from " + before : "Not set before";
  }

  // One tile per device, like the status page's. A lit tile is one CouchLink will use.
  function tile(label, addr, hint, color) {
    var t = el("div", { "class": "panel tile" });
    if (color) t.style.setProperty("--tile-accent", color);
    t.appendChild(el("div", { "class": "label" }, label));
    t.appendChild(el("div", { "class": "value" }, addr));
    t.appendChild(el("div", { "class": "hint" }, hint));
    return t;
  }
  function drawTiles() {
    var list = $("devices");
    list.textContent = "";
    if (!found) { list.hidden = true; return; }
    var sleepTo = fieldValue("on_pc_sleep") === "switch" ? fieldValue("pc_sleep_switch_to") : "";
    if (found.pc) {
      list.appendChild(tile("The PC", found.pc, hdmiName(found.pc) + ". " + compared("pc_addresses", found.pc),
                            "var(--green)"));
    }
    found.devices.forEach(function (d) {
      var name = hdmiName(d.address);
      if (d === found.pi) {
        list.appendChild(tile("This Pi", d.address, name + ". " + compared("pi_address", d.address), "var(--cyan)"));
      } else if (d === found.bar) {
        list.appendChild(tile("Soundbar", d.address, name + ". " + compared("soundbar_address", d.address),
                              "var(--violet)"));
      } else if (d.address === "00:00") {
        list.appendChild(tile(d.osd || d.name, d.address, name + ". Not used"));
      } else if (d.address === sleepTo) {
        list.appendChild(tile(d.osd || d.name, d.address, name + ". For when the PC sleeps. " +
                              compared("pc_sleep_switch_to", d.address), "var(--amber)"));
      } else {
        // Another device, such as a streaming box: offer it as the input for when the PC sleeps
        var t = tile(d.osd || d.name, d.address, name + ". Not used");
        var b = el("button", { "class": "btn", type: "button" }, "Use when the PC sleeps");
        b.addEventListener("click", function () {
          setField("on_pc_sleep", "switch");
          setField("pc_sleep_switch_to", d.address);
          drawTiles();
          $("finderNote").textContent = "When the PC goes to sleep by itself, the TV switches to " + d.address +
            " (" + name + "). It is on the Behavior tab. Save all changes and restart to use it";
        });
        t.appendChild(b);
        list.appendChild(t);
      }
    });
    list.hidden = false;
    markChanged();
  }
  // Called after the settings are drawn: show the finder, or why it can't work
  function drawFinder(cec) {
    $("finder").hidden = false;
    ["layout", "scan"].forEach(function (id) { $(id).disabled = !cec; });
    $("listen").disabled = !cec || !found || listening;
    if (!cec) $("finderNote").textContent = NO_TV_NOTE;
    else if ($("finderNote").textContent === NO_TV_NOTE) $("finderNote").textContent = "";
    drawTiles();
  }

  function busy(on) { $("finderOrb").classList.toggle("busy", on); }
  // The wording follows how the PC is plugged in: the PC's input is on the TV, or on a
  // soundbar or receiver, so that is what to switch, and what may not announce it.
  function switchWords() {
    if ($("layout").value === "bar") {
      return { what: "the soundbar or receiver", devices: "soundbars and receivers",
               how: "switch the soundbar or receiver to the PC with its remote. If the TV isn't on the " +
                    "soundbar's input, switch the TV to it first",
               example: "such as 12:00 for input 2 of a soundbar on TV input 1" };
    }
    return { what: "the TV", devices: "TVs", how: "switch the TV to the PC with its remote",
             example: "such as 20:00 for TV input 2" };
  }
  $("scan").addEventListener("click", function () {
    var note = $("finderNote");
    $("scan").disabled = true;
    $("listen").disabled = true;
    busy(true);
    note.textContent = "Scanning. This can take up to a minute";
    post("/admin/cec/scan").then(function (j) {
      $("scan").disabled = false;
      busy(false);
      if (!j.ok) { note.textContent = j.message || "The scan didn't work"; return; }
      var layout = $("layout").value;
      var pi = j.devices.filter(function (d) { return d.logical === piLogical; })[0];
      var bar = layout === "tv" ? null : j.devices.filter(function (d) { return d.logical === 5; })[0];
      found = { devices: j.devices, known: j.devices.map(function (d) { return d.address; }), pi: pi, bar: bar,
                pc: null };
      $("f_use_tv").checked = true;
      if (pi) setField("pi_address", pi.address);
      setField("soundbar_address", bar ? bar.address : "");
      drawTiles();
      note.textContent = (pi ? "Found the Pi" : "The Pi didn't answer, so type its input below") +
        (layout === "tv" ? "" : bar ? " and the soundbar" : ". The soundbar didn't answer, so type its input below") +
        ". Now press Listen for the PC, then " + switchWords().how;
      $("listen").disabled = false;
    }).catch(function () { $("scan").disabled = false; busy(false); note.textContent = "Could not reach CouchLink"; });
  });
  $("listen").addEventListener("click", function () {
    if (listening || !found) return;
    var note = $("finderNote"), end = Date.now() + 60000;
    var skip = found.known.concat(["00:00"]);
    var words = switchWords();
    listening = true;
    $("listen").disabled = true;
    busy(true);
    note.textContent = "Listening for a minute. Now " + words.how + ". If it is already on the PC, " +
      "switch away and back";
    post("/admin/cec/heard").then(function (start) {
      function poll() {
        post("/admin/cec/heard", { since: start.since }).then(function (j) {
          var pc = (j.heard || []).filter(function (h) { return skip.indexOf(h.address) < 0; })[0];
          if (pc) {
            listening = false;
            $("listen").disabled = false;
            busy(false);
            found.pc = pc.address;
            setField("pc_addresses", pc.address);
            drawTiles();
            note.textContent = "The PC is on " + pc.address + " (" + hdmiName(pc.address) + "). " +
              ($("saveInputs").hidden ? "These are the inputs CouchLink already uses"
                                      : "Check the lit fields below, then press Save all changes and restart");
            return;
          }
          if (Date.now() > end) {
            listening = false;
            $("listen").disabled = false;
            busy(false);
            note.textContent = "Didn't hear " + words.what + " switch. Some " + words.devices +
              " don't announce it. Type the PC's input below, " + words.example;
            return;
          }
          setTimeout(poll, 1500);
        });
      }
      poll();
    });
  });
  $("saveInputs").addEventListener("click", function () { saveSettings($("finderNote"), $("saveInputs")); });

  // ---- the first visit: setup code and a password
  $("setupForm").addEventListener("submit", function (e) {
    e.preventDefault();
    if ($("setupPassword").value !== $("setupPassword2").value) {
      $("setupNote").textContent = "The two passwords don't match";
      return;
    }
    post("/admin/setup", { code: $("setupCode").value, password: $("setupPassword").value }).then(function (j) {
      $("setupNote").textContent = j.ok ? "" : (j.message || "");
      if (j.ok) load();
    });
  });

  $("checkSsh").addEventListener("click", function () {
    $("sshNote").textContent = "Checking";
    post("/admin/check-ssh").then(function (j) { $("sshNote").textContent = j.message || ""; });
  });

  // ---- API keys
  function drawKeys(names) {
    var list = $("keys");
    list.textContent = "";
    if (!names.length) list.appendChild(el("li", { "class": "note" }, "No keys yet."));
    names.forEach(function (name) {
      var li = el("li");
      li.appendChild(el("code", {}, name));
      var b = el("button", { "class": "btn", type: "button" }, "Revoke");
      b.addEventListener("click", function () {
        if (!window.confirm("Revoke the key " + name + "? Anything that uses it stops working.")) return;
        post("/admin/keys/revoke", { name: name }).then(function (j) {
          $("keyNote").textContent = j.message || "";
          if (j.ok) load();
        });
      });
      li.appendChild(b);
      list.appendChild(li);
    });
  }
  $("newKey").addEventListener("submit", function (e) {
    e.preventDefault();
    var name = $("keyName").value.trim();
    post("/admin/keys/new", { name: name }).then(function (j) {
      $("keyNote").textContent = j.ok ? "" : (j.message || "");
      if (!j.ok) return;
      $("keyName").value = "";
      $("newKeyName").textContent = j.name;
      $("newKeyValue").textContent = j.key;
      $("newKeyBox").hidden = false;
      load();
    });
  });
  $("copyKey").addEventListener("click", function () {
    var text = $("newKeyValue").textContent;
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(function () { $("keyNote").textContent = "Copied"; });
    } else {
      var range = document.createRange();          // plain http: select it so it can be copied
      range.selectNodeContents($("newKeyValue"));
      var sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      $("keyNote").textContent = "Selected. Copy it with your device's copy command";
    }
  });

  // ---- password, login and logout
  $("passwordForm").addEventListener("submit", function (e) {
    e.preventDefault();
    post("/admin/password", { current: $("current").value, "new": $("newPassword").value }).then(function (j) {
      $("passwordNote").textContent = j.message || "";
      if (j.ok) { $("current").value = ""; $("newPassword").value = ""; }
    });
  });
  $("loginForm").addEventListener("submit", function (e) {
    e.preventDefault();
    $("loginNote").textContent = "Checking";
    post("/admin/login", { password: $("password").value }).then(function (j) {
      $("loginNote").textContent = j.ok ? "" : (j.message || "");
      if (j.ok) { $("password").value = ""; load(); }
    });
  });
  $("logout").addEventListener("click", function () {
    post("/admin/logout").then(function () { show("login"); });
  });

  load();
})();
