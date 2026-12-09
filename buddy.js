// The study buddy: on every page of the site, loaded from the site root (edit here, push, no page rebuild).
// Select a passage to ask about it or keep it as a note; Ask opens a conversation about the page; Sketch attaches a drawing.
// Two modes: "Explain" (default: example, then picture in words, then formula, every step justified) and "Check my working"
// (goes through a derivation she pastes, step by step; no grading).
// The Claude key, the GitHub token and the model stay in this browser (localStorage). Conversations and notes are kept per page
// in this browser and, with a GitHub token, synced to the private repo at study/buddy/<page path>.json, where the study skill reads them.
(function () {
  "use strict";
  if (window.__rkBuddy) return; window.__rkBuddy = 1;
  var doc = document, API = "https://api.anthropic.com/v1/messages";
  var path = (doc.querySelector('meta[name="rk-path"]') || {}).content || location.pathname;
  var LS = {
    get: function (k, d) { try { var v = localStorage.getItem("rb." + k); return v === null ? d : v; } catch (e) { return d; } },
    set: function (k, v) { try { localStorage.setItem("rb." + k, v); } catch (e) {} }
  };
  var DEFAULT_MODEL = "claude-sonnet-5-5";
  var uid = function () { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); };
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };

  // ---------------------------------------------------------------- state: one record per page, merged item by item
  var key = "page." + path;
  var state = (function () { try { return JSON.parse(LS.get(key, "") || "null"); } catch (e) { return null; } })() || { items: [] };
  function save() { LS.set(key, JSON.stringify(state)); schedulePush(); }
  function live(kind) { return state.items.filter(function (i) { return i.kind === kind && !i.deleted; }); }
  function add(item) { item.id = item.id || uid(); item.at = Date.now(); state.items.push(item); save(); return item; }

  // ---------------------------------------------------------------- styles
  var css = doc.createElement("style");
  css.textContent = [
    ".rb-fab{position:fixed;right:1.1rem;bottom:1.1rem;z-index:40;font:600 15px/1 var(--sans);color:var(--paper);background:var(--accent);border:0;border-radius:999px;padding:.8rem 1.15rem;cursor:pointer;box-shadow:0 6px 20px rgba(0,0,0,.18)}",
    ".rb-chip{position:absolute;z-index:45;display:none;gap:.3rem;background:var(--ink);border-radius:8px;padding:.3rem;box-shadow:0 6px 18px rgba(0,0,0,.25)}",
    ".rb-chip button{font:500 14px/1 var(--sans);color:var(--paper);background:none;border:0;padding:.5rem .7rem;border-radius:5px;cursor:pointer}",
    ".rb-chip button:hover{background:rgba(255,255,255,.14)}",
    ".rb-panel{position:fixed;z-index:46;right:0;top:var(--bar);bottom:0;width:min(27rem,100vw);display:none;flex-direction:column;background:var(--paper);border-left:1px solid var(--rule);box-shadow:-10px 0 30px rgba(0,0,0,.08);font:15px/1.5 var(--sans)}",
    ".rb-panel.on{display:flex}",
    "@media (max-width:700px){.rb-panel{top:auto;height:78vh;width:100vw;border-left:0;border-top:1px solid var(--rule);border-radius:12px 12px 0 0}}",
    ".rb-head{display:flex;align-items:center;gap:.5rem;padding:.6rem .8rem;border-bottom:1px solid var(--rule)}",
    ".rb-head .rb-tabs{display:flex;gap:.2rem;flex:1}",
    ".rb-head button{font:500 14px/1 var(--sans);color:var(--muted);background:none;border:0;padding:.5rem .6rem;border-radius:6px;cursor:pointer}",
    ".rb-head button[aria-pressed=true]{color:var(--ink);background:var(--panel)}",
    ".rb-mode{display:flex;gap:.3rem;align-items:center;padding:.5rem .8rem;border-bottom:1px solid var(--rule);font-size:13px;color:var(--muted)}",
    ".rb-mode button{font:500 13px/1 var(--sans);border:1px solid var(--rule);background:var(--paper);color:var(--muted);border-radius:999px;padding:.35rem .7rem;cursor:pointer}",
    ".rb-mode button[aria-pressed=true]{border-color:var(--accent);color:var(--ink);background:var(--accent-tint)}",
    ".rb-body{flex:1;overflow:auto;padding:.8rem}",
    ".rb-msg{margin:0 0 .9rem}.rb-msg.me{background:var(--panel);border-radius:8px;padding:.55rem .75rem}",
    ".rb-msg .rb-who{font-size:12px;color:var(--faint);margin-bottom:.15rem}",
    ".rb-msg p{margin:.3rem 0;max-width:none}.rb-msg img{max-width:100%;border:1px solid var(--rule);border-radius:6px}",
    ".rb-quote{border-left:3px solid var(--pencil-line);padding:.1rem .6rem;color:var(--muted);font-size:14px;margin:.2rem 0 .4rem}",
    ".rb-acts{display:flex;gap:.6rem;margin-top:.2rem}.rb-acts button{font:13px/1 var(--sans);color:var(--accent);background:none;border:0;padding:.2rem 0;cursor:pointer}",
    ".rb-foot{border-top:1px solid var(--rule);padding:.6rem .8rem}",
    ".rb-foot textarea{width:100%;min-height:4.2rem;max-height:12rem;resize:vertical;font:15px/1.45 var(--sans);color:var(--ink);background:var(--paper);border:1px solid var(--rule);border-radius:8px;padding:.55rem .65rem}",
    ".rb-row{display:flex;gap:.5rem;align-items:center;margin-top:.45rem;flex-wrap:wrap}.rb-row .rb-grow{flex:1;font-size:12px;color:var(--faint)}",
    ".rb-btn{font:500 14px/1 var(--sans);color:var(--ink);background:var(--panel);border:1px solid var(--rule);border-radius:6px;padding:.55rem .8rem;cursor:pointer}",
    ".rb-btn.primary{background:var(--accent);color:var(--paper);border-color:var(--accent)}",
    ".rb-sketch{display:none;margin-top:.5rem}.rb-sketch.on{display:block}",
    ".rb-sketch canvas{width:100%;height:11rem;background:#fff;border:1px solid var(--rule);border-radius:6px;touch-action:none;cursor:crosshair}",
    ".rb-set label{display:block;font-size:13px;color:var(--muted);margin:.8rem 0 .25rem}",
    ".rb-set input,.rb-set textarea,.rb-set select{width:100%;font:14px/1.4 var(--sans);color:var(--ink);background:var(--paper);border:1px solid var(--rule);border-radius:6px;padding:.45rem .55rem}",
    ".rb-set p{font-size:13px;color:var(--muted);max-width:none}",
    ".rb-empty{color:var(--muted);font-size:14px}",
    ".rb-err{color:var(--warn);font-size:14px}"
  ].join("\n");
  doc.head.appendChild(css);

  // ---------------------------------------------------------------- the pieces on the page
  var fab = el("button", { className: "rb-fab", type: "button", textContent: "Ask" });
  var chip = el("div", { className: "rb-chip", role: "toolbar" });
  chip.innerHTML = '<button type="button" data-a="ask">Ask about this</button><button type="button" data-a="note">Keep as note</button>';
  var panel = el("aside", { className: "rb-panel", "aria-label": "Study buddy" });
  panel.innerHTML =
    '<div class="rb-head"><div class="rb-tabs"><button type="button" data-v="chat" aria-pressed="true">Ask</button>' +
    '<button type="button" data-v="notes" aria-pressed="false">Notes</button><button type="button" data-v="set" aria-pressed="false">Settings</button></div>' +
    '<button type="button" data-a="close" aria-label="Close">Close</button></div>' +
    '<div class="rb-mode">Mode <button type="button" data-m="explain">Explain</button><button type="button" data-m="check">Check my working</button></div>' +
    '<div class="rb-body" aria-live="polite"></div>' +
    '<div class="rb-foot"><div class="rb-quote" hidden></div><textarea placeholder="Your question, or your working to check"></textarea>' +
    '<div class="rb-sketch"><canvas width="760" height="300"></canvas></div>' +
    '<div class="rb-row"><button type="button" class="rb-btn" data-a="sketch">Sketch</button><span class="rb-grow"></span>' +
    '<button type="button" class="rb-btn primary" data-a="send">Send</button></div></div>';
  doc.body.appendChild(fab); doc.body.appendChild(chip); doc.body.appendChild(panel);
  var body = panel.querySelector(".rb-body"), foot = panel.querySelector(".rb-foot"), ta = foot.querySelector("textarea");
  var quoteBox = foot.querySelector(".rb-quote"), status = foot.querySelector(".rb-grow");
  var view = "chat", pendingQuote = "", busy = false;

  function el(tag, props) { var e = doc.createElement(tag); for (var k in props) { if (k in e) e[k] = props[k]; else e.setAttribute(k, props[k]); } return e; }
  // on a wide screen the page makes room for the panel, so the pinned figure stays in view
  function room(on) { doc.body.style.marginRight = on && innerWidth >= 1200 ? panel.offsetWidth + "px" : ""; }
  function open(v) { panel.classList.add("on"); fab.style.display = "none"; show(v || view); room(true); if (view === "chat") ta.focus(); }
  function close() { panel.classList.remove("on"); fab.style.display = ""; room(false); }
  window.addEventListener("resize", function () { room(panel.classList.contains("on")); });
  fab.addEventListener("click", function () { open("chat"); });
  panel.querySelector('[data-a="close"]').addEventListener("click", close);
  doc.addEventListener("keydown", function (e) { if (e.key === "Escape" && panel.classList.contains("on")) close(); });
  [].forEach.call(panel.querySelectorAll("[data-v]"), function (b) { b.addEventListener("click", function () { show(b.dataset.v); }); });

  function mode() { return LS.get("mode", "explain"); }
  function paintMode() { [].forEach.call(panel.querySelectorAll("[data-m]"), function (b) { b.setAttribute("aria-pressed", b.dataset.m === mode() ? "true" : "false"); }); }
  [].forEach.call(panel.querySelectorAll("[data-m]"), function (b) { b.addEventListener("click", function () { LS.set("mode", b.dataset.m); paintMode(); pushSettingsSoon(); }); });
  paintMode();

  // ---------------------------------------------------------------- selection: ask or keep
  doc.addEventListener("mouseup", placeChip); doc.addEventListener("touchend", function () { setTimeout(placeChip, 50); });
  function placeChip(e) {
    if (e && (panel.contains(e.target) || chip.contains(e.target))) return;
    var sel = window.getSelection(), txt = sel ? String(sel).trim() : "";
    var main = doc.querySelector("main");
    if (!txt || txt.length < 3 || !main || !sel.rangeCount || !main.contains(sel.anchorNode)) { chip.style.display = "none"; return; }
    var r = sel.getRangeAt(0).getBoundingClientRect();
    chip.style.display = "flex";
    chip.style.top = (window.scrollY + r.bottom + 8) + "px";
    chip.style.left = Math.max(8, Math.min(window.scrollX + r.left, window.scrollX + innerWidth - chip.offsetWidth - 8)) + "px";
    chip.dataset.text = txt.slice(0, 1500);
  }
  chip.addEventListener("mousedown", function (e) { e.preventDefault(); });
  chip.addEventListener("click", function (e) {
    var a = e.target.dataset.a, txt = chip.dataset.text; chip.style.display = "none";
    if (a === "ask") { pendingQuote = txt; open("chat"); paintQuote(); }
    if (a === "note") { add({ kind: "note", quote: txt, text: "", section: sectionOf() }); open("notes"); }
  });
  function paintQuote() { quoteBox.hidden = !pendingQuote; quoteBox.textContent = pendingQuote ? "About: " + pendingQuote.slice(0, 220) + (pendingQuote.length > 220 ? "…" : "") : ""; }
  function sectionOf() { var t = doc.querySelector("section[data-tab].on"); return t ? t.dataset.tab : ""; }

  // ---------------------------------------------------------------- sketch
  var sk = foot.querySelector(".rb-sketch"), cv = sk.querySelector("canvas"), cx = cv.getContext("2d"), drawn = false, drawing = false;
  function clearSketch() { cx.fillStyle = "#fff"; cx.fillRect(0, 0, cv.width, cv.height); drawn = false; }
  clearSketch();
  foot.querySelector('[data-a="sketch"]').addEventListener("click", function (e) {
    var on = sk.classList.toggle("on"); e.target.textContent = on ? "Clear sketch" : "Sketch"; if (!on) clearSketch();
  });
  function pt(e) { var r = cv.getBoundingClientRect(); return [(e.clientX - r.left) * cv.width / r.width, (e.clientY - r.top) * cv.height / r.height]; }
  cv.addEventListener("pointerdown", function (e) { drawing = true; cv.setPointerCapture(e.pointerId); var p = pt(e); cx.beginPath(); cx.moveTo(p[0], p[1]); });
  cv.addEventListener("pointermove", function (e) { if (!drawing) return; var p = pt(e); cx.lineTo(p[0], p[1]); cx.strokeStyle = "#1B2733"; cx.lineWidth = 3; cx.lineCap = "round"; cx.stroke(); drawn = true; });
  cv.addEventListener("pointerup", function () { drawing = false; });

  // ---------------------------------------------------------------- views
  function md(s) {   // a little markdown: paragraphs, **bold**, `code`, lists
    return esc(s).split(/\n{2,}/).map(function (p) {
      p = p.replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/`([^`]+)`/g, "<code>$1</code>");
      if (/^(\s*[-*] .+\n?)+$/.test(p)) return "<ul>" + p.split(/\n/).map(function (l) { return "<li>" + l.replace(/^\s*[-*] /, "") + "</li>"; }).join("") + "</ul>";
      return "<p>" + p.replace(/\n/g, "<br>") + "</p>";
    }).join("");
  }
  function show(v) {
    view = v;
    [].forEach.call(panel.querySelectorAll("[data-v]"), function (b) { b.setAttribute("aria-pressed", b.dataset.v === v ? "true" : "false"); });
    foot.style.display = v === "chat" ? "" : "none";
    panel.querySelector(".rb-mode").style.display = v === "chat" ? "" : "none";
    if (v === "chat") paintChat(); else if (v === "notes") paintNotes(); else paintSettings();
  }
  function paintChat() {
    var msgs = live("msg");
    body.innerHTML = msgs.length ? "" : '<p class="rb-empty">' + (LS.get("key", "") ? "Ask about this page or any passage you select. Explain goes step by step: example, picture, formula. Check my working goes through a derivation you paste." : "Add your Claude API key in Settings to start.") + "</p>";
    msgs.forEach(function (m) {
      var d = el("div", { className: "rb-msg" + (m.role === "user" ? " me" : "") });
      d.innerHTML = '<div class="rb-who">' + (m.role === "user" ? "You" : "Buddy") + "</div>" +
        (m.quote ? '<div class="rb-quote">' + esc(m.quote.slice(0, 300)) + "</div>" : "") +
        (m.img ? '<img alt="your sketch" src="' + esc(m.img) + '">' : "") + md(m.text || "");
      if (m.role === "assistant" && m.text) {
        var acts = el("div", { className: "rb-acts" });
        acts.innerHTML = '<button type="button">Keep as note</button>';
        acts.firstChild.addEventListener("click", function () { add({ kind: "note", quote: m.quote || "", text: m.text, section: m.section || "" }); acts.firstChild.textContent = "Kept"; });
        d.appendChild(acts);
      }
      body.appendChild(d);
    });
    if (msgs.length) {
      var clear = el("div", { className: "rb-acts" }); clear.innerHTML = '<button type="button">Start a new conversation on this page</button>';
      clear.firstChild.addEventListener("click", function () { live("msg").forEach(function (m) { m.deleted = true; m.at = Date.now(); }); save(); paintChat(); });
      body.appendChild(clear);
    }
    body.scrollTop = body.scrollHeight;
  }
  function paintNotes() {
    var notes = live("note");
    body.innerHTML = notes.length ? "" : '<p class="rb-empty">Select a passage and choose Keep as note, or keep an answer from Ask. Notes sync to study/buddy/ in your private repo.</p>';
    notes.slice().reverse().forEach(function (n) {
      var d = el("div", { className: "rb-msg me" });
      d.innerHTML = (n.quote ? '<div class="rb-quote">' + esc(n.quote.slice(0, 400)) + "</div>" : "") +
        '<textarea style="width:100%;min-height:3.5rem;font:14px/1.45 var(--sans);border:1px solid var(--rule);border-radius:6px;padding:.4rem;background:var(--paper);color:var(--ink)" placeholder="Your note"></textarea>' +
        '<div class="rb-acts"><button type="button">Delete</button></div>';
      var t = d.querySelector("textarea"); t.value = n.text || "";
      t.addEventListener("change", function () { n.text = t.value; n.at = Date.now(); save(); });
      d.querySelector("button").addEventListener("click", function () { n.deleted = true; n.at = Date.now(); save(); paintNotes(); });
      body.appendChild(d);
    });
  }
  function paintSettings() {
    body.innerHTML = '<div class="rb-set">' +
      '<label for="rb-key">Claude API key</label><input id="rb-key" type="password" autocomplete="off" placeholder="' + (LS.get("key", "") ? "saved, ending " + esc(LS.get("key", "").slice(-4)) : "sk-ant-...") + '">' +
      '<label for="rb-model">Model</label><input id="rb-model" value="' + esc(LS.get("model", DEFAULT_MODEL)) + '">' +
      '<label for="rb-about">About me (how I learn; synced, never published)</label><textarea id="rb-about" rows="5">' + esc(LS.get("about", "")) + "</textarea>" +
      '<label for="rb-repo">Private repo for notes (owner/name)</label><input id="rb-repo" placeholder="you/research-kb" value="' + esc(LS.get("repo", "")) + '">' +
      '<label for="rb-gh">GitHub token</label><input id="rb-gh" type="password" autocomplete="off" placeholder="' + (LS.get("gh", "") ? "saved, ending " + esc(LS.get("gh", "").slice(-4)) : "github_pat_...") + '">' +
      '<p>The key and the token stay in this browser only. Make the token at github.com/settings/personal-access-tokens: only the private repo above, Contents read and write. Conversations, notes and About me sync to study/buddy/ in that repo. Anything on this site\'s domain can read this browser\'s storage, so publish nothing else on it.</p>' +
      '<div class="rb-row"><button type="button" class="rb-btn primary">Save</button><span class="rb-grow" id="rb-sync-state">' + esc(syncState) + "</span></div></div>";
    body.querySelector(".primary").addEventListener("click", function () {
      var k = body.querySelector("#rb-key").value.trim(), g = body.querySelector("#rb-gh").value.trim();
      if (k) LS.set("key", k); if (g) LS.set("gh", g);
      LS.set("model", body.querySelector("#rb-model").value.trim() || DEFAULT_MODEL);
      LS.set("about", body.querySelector("#rb-about").value);
      LS.set("repo", body.querySelector("#rb-repo").value.trim());
      pushSettingsSoon(); pull(); paintSettings();
    });
  }

  // ---------------------------------------------------------------- talking to Claude
  function pageContext() {
    var title = (doc.querySelector("h1") || {}).textContent || doc.title;
    var tab = doc.querySelector("section[data-tab].on") || doc.querySelector("main");
    var clone = tab.cloneNode(true);
    [].forEach.call(clone.querySelectorAll("script,style,annotation,svg"), function (n) { n.remove(); });
    var gates = [].map.call(tab.querySelectorAll("details.gate"), function (g, i) {
      return "Derivation " + (i + 1) + ": " + ((g.closest("article,section.idea") || g).querySelector("h2") || {}).textContent;
    });
    return "Page: " + title + "\nPath: " + path + "\nOpen tab: " + (tab.dataset.tab || "page") +
      "\n\n<page_text>\n" + clone.textContent.replace(/\s+\n/g, "\n").replace(/[ \t]+/g, " ").slice(0, 60000) + "\n</page_text>" +
      (gates.length ? "\n\nWorked derivations on this tab:\n" + gates.join("\n") : "");
  }
  function system() {
    var rules = [
      "You are a study partner for a PhD student in computational neuroscience reading her own knowledge-base page. Be direct and specific. No praise, no filler.",
      "Ground every claim in the page text you are given. Use the page's notation exactly. If the page does not contain something, say so before adding outside knowledge, and label outside knowledge as such. Never invent numbers, citations or results.",
      "Write math in plain Unicode (τ_m dV/dt = −(V − E_L) + RI), not LaTeX. Keep answers short: a few short paragraphs at most.",
      mode() === "check"
        ? "MODE: Check my working. She has pasted her own derivation or reasoning. Go through it step by step: say which steps hold and why, and at the first step that does not, show exactly where it goes wrong and what the correct step is, with the reason. Do not score or grade her; the goal is that she understands."
        : "MODE: Explain. Explain in this order: a concrete example with small numbers, then the picture in words, then the formula with the same symbols. Say where the explanation is heading first. Justify every step. If she says she is confused, do not repeat yourself: start again from the goal with a different angle.",
      "If something on the page looks wrong (a number, a step, a claim the evidence does not support), say so plainly and say how to check it."
    ];
    var about = LS.get("about", "");
    return rules.join("\n") + (about ? "\n\nHer own notes on how she learns:\n" + about : "");
  }
  function history() {
    return live("msg").filter(function (m) { return m.text; }).slice(-16).map(function (m) {
      var c = [];
      if (m.img && m.role === "user") c.push({ type: "image", source: { type: "base64", media_type: "image/png", data: m.img.split(",")[1] } });
      c.push({ type: "text", text: (m.quote ? "About this passage: \"" + m.quote + "\"\n\n" : "") + m.text });
      return { role: m.role, content: c };
    });
  }
  function send() {
    var text = ta.value.trim();
    if (busy || (!text && !drawn)) return;
    if (!LS.get("key", "")) { show("set"); return; }
    var img = drawn ? cv.toDataURL("image/png") : "";
    add({ kind: "msg", role: "user", text: text || "(see my sketch)", quote: pendingQuote, img: img, section: sectionOf() });
    ta.value = ""; pendingQuote = ""; paintQuote();
    if (drawn) { clearSketch(); sk.classList.remove("on"); foot.querySelector('[data-a="sketch"]').textContent = "Sketch"; }
    var reply = add({ kind: "msg", role: "assistant", text: "", section: sectionOf() });
    paintChat(); ask(reply);
  }
  foot.querySelector('[data-a="send"]').addEventListener("click", send);
  ta.addEventListener("keydown", function (e) { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); send(); } });

  function ask(reply) {
    busy = true; status.textContent = "Thinking…";
    var msgs = history();
    while (msgs.length && msgs[0].role !== "user") msgs.shift();   // the API needs the first turn to be hers
    msgs[0].content.unshift({ type: "text", text: pageContext() });
    fetch(API, {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": LS.get("key", ""), "anthropic-version": "2023-06-01", "anthropic-dangerous-direct-browser-access": "true" },
      body: JSON.stringify({ model: LS.get("model", DEFAULT_MODEL), max_tokens: 2000, stream: true, system: system(), messages: msgs })
    }).then(function (res) {
      if (!res.ok) return res.text().then(function (t) { throw new Error(res.status + ": " + t.slice(0, 200)); });
      var reader = res.body.getReader(), dec = new TextDecoder(), buf = "";
      var all = body.querySelectorAll(".rb-msg"), last = all[all.length - 1];
      function pump() {
        return reader.read().then(function (r) {
          if (r.done) return;
          buf += dec.decode(r.value, { stream: true });
          var lines = buf.split("\n"); buf = lines.pop();
          lines.forEach(function (l) {
            if (l.indexOf("data:") !== 0) return;
            try { var ev = JSON.parse(l.slice(5)); } catch (e) { return; }
            if (ev.type === "content_block_delta" && ev.delta && ev.delta.text) {
              reply.text += ev.delta.text;
              if (last) last.innerHTML = '<div class="rb-who">Buddy</div>' + md(reply.text);
              body.scrollTop = body.scrollHeight;
            }
            if (ev.type === "error") throw new Error(ev.error && ev.error.message);
          });
          return pump();
        });
      }
      return pump();
    }).then(function () { reply.at = Date.now(); save(); status.textContent = ""; })
      .catch(function (e) {
        reply.deleted = true; save();
        status.innerHTML = '<span class="rb-err">' + esc(/401|authentication/i.test(e.message) ? "The Claude key was refused. Check it in Settings." : "Could not reach Claude: " + e.message) + "</span>";
      })
      .then(function () { busy = false; paintChat(); });
  }

  // ---------------------------------------------------------------- sync through the private repo (GitHub contents API)
  var syncState = "", pushTimer = null, settingsTimer = null;
  function gh() { return LS.get("gh", "") && LS.get("repo", "") ? { tok: LS.get("gh", ""), repo: LS.get("repo", "") } : null; }
  function ghUrl(g, file) { return "https://api.github.com/repos/" + g.repo + "/contents/" + file.split("/").map(encodeURIComponent).join("/"); }
  function ghHead(g) { return { Authorization: "Bearer " + g.tok, Accept: "application/vnd.github+json" }; }
  function b64(s) { return btoa(unescape(encodeURIComponent(s))); }
  function unb64(s) { return decodeURIComponent(escape(atob(s.replace(/\n/g, "")))); }
  function fileFor() { return "study/buddy/" + path.replace(/\.html$/, "").replace(/[^a-zA-Z0-9/_-]/g, "_") + ".json"; }
  function getFile(g, file) {
    return fetch(ghUrl(g, file), { headers: ghHead(g), cache: "no-store" }).then(function (r) {
      if (r.status === 404) return { sha: null, data: null };
      if (!r.ok) throw new Error("GitHub " + r.status);
      return r.json().then(function (j) { return { sha: j.sha, data: JSON.parse(unb64(j.content)) }; });
    });
  }
  function putFile(g, file, data, sha, msg) {
    return fetch(ghUrl(g, file), { method: "PUT", headers: ghHead(g), body: JSON.stringify({ message: msg, content: b64(JSON.stringify(data, null, 1)), sha: sha || undefined }) })
      .then(function (r) { if (!r.ok) { var e = new Error("GitHub " + r.status); e.status = r.status; throw e; } });
  }
  function merge(remote) {
    if (!remote || !remote.items) return false;
    var byId = {}, changed = false;
    state.items.forEach(function (i) { byId[i.id] = i; });
    remote.items.forEach(function (r) {
      var l = byId[r.id];
      if (!l) { state.items.push(r); byId[r.id] = r; changed = true; }
      else if ((r.at || 0) > (l.at || 0)) { Object.assign(l, r); changed = true; }
    });
    return changed;
  }
  function pull() {
    var g = gh(); if (!g) return;
    getFile(g, fileFor()).then(function (f) {
      if (merge(f.data)) { LS.set(key, JSON.stringify(state)); if (panel.classList.contains("on")) show(view); }
      syncState = "Synced";
    }).catch(function (e) { syncState = "Sync failed: " + e.message; });
    getFile(g, "study/buddy/settings.json").then(function (f) {
      if (f.data && (f.data.at || 0) > +LS.get("settingsAt", "0")) {
        if (f.data.about != null) LS.set("about", f.data.about);
        if (f.data.mode) LS.set("mode", f.data.mode);
        LS.set("settingsAt", String(f.data.at)); paintMode();
      }
    }).catch(function () {});
  }
  function schedulePush() { clearTimeout(pushTimer); pushTimer = setTimeout(push, 4000); }
  function push(retry) {
    var g = gh(); if (!g) return;
    var file = fileFor();
    getFile(g, file).then(function (f) {
      merge(f.data); LS.set(key, JSON.stringify(state));
      return putFile(g, file, { page: path, items: state.items }, f.sha, "buddy: " + path);
    }).then(function () { syncState = "Synced"; })
      .catch(function (e) { if (e.status === 409 && !retry) return push(true); syncState = "Sync failed: " + e.message; });
  }
  function pushSettingsSoon() {
    clearTimeout(settingsTimer);
    settingsTimer = setTimeout(function () {
      var g = gh(); if (!g) return; var at = Date.now(); LS.set("settingsAt", String(at));
      getFile(g, "study/buddy/settings.json").then(function (f) {
        return putFile(g, "study/buddy/settings.json", { about: LS.get("about", ""), mode: mode(), at: at }, f.sha, "buddy: settings");
      }).catch(function () {});
    }, 2000);
  }
  window.addEventListener("pagehide", function () { if (pushTimer) { clearTimeout(pushTimer); push(); } });
  pull();
})();
