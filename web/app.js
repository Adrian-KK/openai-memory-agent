"use strict";

/* ── Helpers ─────────────────────────────────────────────────────── */
const $id = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, c =>
  ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));

/* ── State ───────────────────────────────────────────────────────── */
const state = {
  lang:            localStorage.getItem("ma_lang") || "en",
  persona:         "user-a",
  isCanned:        false,
  memCache:        {},       // id -> MemoryRecord
  lastUsage:       null,     // last /usage payload, re-rendered on language switch
  proposals:       [],       // current dream proposals
  proposalStates:  {},       // id -> "approved" | "rejected"
  knownIds:        new Set(),
  tourStep:        0,
  _cannedProposals: [],
};

/* ── i18n ────────────────────────────────────────────────────────── */
const I18N = {
  en: {
    brandName:        "MEMORY AGENT",
    brandSub:         "ARCHIVE",
    statusConnecting: "Connecting…",
    statusOk:         "Backend online",
    statusDown:       "Offline — canned demo",
    personaLabel:     "PERSONA",
    personaA:         "User A",
    personaB:         "User B",
    tourBtnLabel:     "[ TOUR ]",
    chatHeading:      "CONVERSATION",
    chatLabel:        "MESSAGE",
    chatPlaceholder:  "Tell it something to remember…",
    sessionLabel:     "SESSION",
    budgetLabel:      "TOKENS",
    sendLabel:        "SEND",
    tabStore:         "CARD CATALOG",
    tabDream:         "DREAMING LOOP",
    colMemory:        "MEMORY",
    colType:          "TYPE",
    colSalience:      "SALIENCE",
    colAccesses:      "ACCESSES",
    colStatus:        "STATUS",
    heatCold:         "Cold",
    heatHot:          "Hot",
    heatNote:         "(recent + frequent)",
    dreamRunLabel:    "RUN DREAM CYCLE",
    dreamApplyLabel:  "APPLY APPROVED",
    noProposals:      "No proposals yet — press RUN DREAM CYCLE.",
    noConsolidate:    "Nothing to consolidate right now.",
    approveBtn:       "APPROVE",
    rejectBtn:        "REJECT",
    rejectedBadge:    "REJECTED",
    approvedBadge:    "APPROVED",
    resetNote:        "Demo memories (Alice for User A, Bob for User B) load on first visit and persist across reloads.",
    memCount:         (a, s) => `${a} active · ${s} superseded`,
    memEmpty:         "No memories yet.",
    toolLabel:        "tools:",
    tokLabel:         "tokens",
    usageLabel:       "calls",
    tourPrev:         "← PREV",
    tourClose:        "CLOSE",
    tourNext:         "NEXT →",
    tourStep:         (i, n) => `STEP ${i} OF ${n}`,
    tourSteps: [
      { title: "Chat with the agent",
        body:  "Type a message below. The agent uses function-calling to remember facts, recall them in later turns, and forget outdated ones. Watch the tool chips appear after each reply." },
      { title: "Watch the store update",
        body:  "New memory cards appear in the Card Catalog as the agent stores facts. Each row shows the fact, subject, type, salience bar, access count, and heat intensity." },
      { title: "Run a dream cycle",
        body:  "Switch to the DREAMING LOOP tab and click RUN DREAM CYCLE. The agent proposes merges (combine two related facts) and retirements (expire stale ones)." },
      { title: "Audit proposals",
        body:  "Review each proposal: see the kind, rationale, target memory texts, and merged result. Approve or reject each individually, then click APPLY APPROVED. Rejected proposals stay visible, marked as rejected." },
      { title: "Switch persona",
        body:  "Use the PERSONA dropdown in the header to switch between User A and User B. Each persona's memories are fully isolated — switching reloads the store and clears the chat view." },
    ],
  },
  zh: {
    brandName:        "记忆代理",
    brandSub:         "档案馆",
    statusConnecting: "连接中…",
    statusOk:         "后端在线",
    statusDown:       "离线 — 演示模式",
    personaLabel:     "用户",
    personaA:         "用户 A",
    personaB:         "用户 B",
    tourBtnLabel:     "[ 导览 ]",
    chatHeading:      "对话",
    chatLabel:        "消息",
    chatPlaceholder:  "告诉它一些需要记住的事…",
    sessionLabel:     "会话",
    budgetLabel:      "令牌",
    sendLabel:        "发送",
    tabStore:         "卡片目录",
    tabDream:         "梦境循环",
    colMemory:        "记忆",
    colType:          "类型",
    colSalience:      "显著性",
    colAccesses:      "访问次数",
    colStatus:        "状态",
    heatCold:         "冷",
    heatHot:          "热",
    heatNote:         "（近期 + 频繁）",
    dreamRunLabel:    "运行梦境循环",
    dreamApplyLabel:  "应用已批准",
    noProposals:      "暂无提案 — 请点击运行梦境循环。",
    noConsolidate:    "目前没有需要整合的内容。",
    approveBtn:       "批准",
    rejectBtn:        "拒绝",
    rejectedBadge:    "已拒绝",
    approvedBadge:    "已批准",
    resetNote:        "首次打开自动载入演示记忆（A 是 Alice，B 是 Bob），刷新后保留。",
    memCount:         (a, s) => `${a} 条活跃 · ${s} 条已废弃`,
    memEmpty:         "暂无记忆。",
    toolLabel:        "工具：",
    tokLabel:         "令牌",
    usageLabel:       "次调用",
    tourPrev:         "← 上一步",
    tourClose:        "关闭",
    tourNext:         "下一步 →",
    tourStep:         (i, n) => `第 ${i} 步，共 ${n} 步`,
    tourSteps: [
      { title: "与代理对话",
        body:  "在下方输入消息。代理使用函数调用来记忆事实、之后回忆，以及遗忘过时内容。每次回复后观察工具标签的出现。" },
      { title: "观察记忆更新",
        body:  "代理存储事实后，新的记忆卡片会出现在卡片目录中。每行显示事实、主题、类型、显著性、访问次数和热度。" },
      { title: "运行梦境循环",
        body:  "切换到“梦境循环”标签页，点击“运行梦境循环”。代理会提出合并（合并两条相关事实）和退役（使过期事实失效）建议。" },
      { title: "审核提案",
        body:  "查看每条提案：类型、理由、目标记忆文本和合并结果。逐个批准或拒绝，然后点击“应用已批准”。被拒绝的提案仍可见，标记为已拒绝。" },
      { title: "切换用户",
        body:  "使用标题栏中的用户下拉菜单在用户 A 和用户 B 之间切换。每个用户的记忆完全隔离——切换时会重新加载记忆存储并清空当前对话视图。" },
    ],
  },
};

const t = (key, ...args) => {
  const v = I18N[state.lang][key];
  return typeof v === "function" ? v(...args) : (v ?? key);
};

function applyI18n() {
  document.documentElement.lang = state.lang === "zh" ? "zh-CN" : "en";
  document.querySelectorAll("[data-i18n]").forEach(el => {
    const v = I18N[state.lang][el.dataset.i18n];
    if (typeof v === "string") el.textContent = v;
  });
  document.querySelectorAll("[data-i18n-ph]").forEach(el => {
    const v = I18N[state.lang][el.dataset.i18nPh];
    if (typeof v === "string") el.placeholder = v;
  });
  const sel = $id("persona-select");
  if (sel.options[0]) sel.options[0].text = t("personaA");
  if (sel.options[1]) sel.options[1].text = t("personaB");
  $id("lang-btn").textContent = state.lang === "en" ? "中文" : "EN";
  // Refresh dynamic strings
  updateMemCount();
  // Content rendered earlier keeps the previous language (empty-store note,
  // usage line) — re-render it in the new language.
  renderMemories(Object.values(state.memCache));
  if (state.lastUsage) renderUsage(state.lastUsage);
  if (!state.proposals.length) {
    $id("proposals-box").innerHTML =
      `<p class="empty-note">${esc(t("noProposals"))}</p>`;
  } else {
    renderProposals();
  }
}

/* ── API ─────────────────────────────────────────────────────────── */
function apiUrl(path) {
  return (window.MEMORY_API_BASE || "") + path;
}

async function apiFetch(path, opts = {}) {
  const res = await fetch(apiUrl(path), opts);
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`${path} → HTTP ${res.status}${body ? ": " + body.slice(0, 160) : ""}`);
  }
  return res.json();
}

async function apiPost(path, data) {
  return apiFetch(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(data),
  });
}

/* ── Status indicator ────────────────────────────────────────────── */
function setStatus(mode) {
  const dot  = $id("status-dot");
  const text = $id("status-text");
  dot.className = "status-dot " + mode;
  if      (mode === "ok")     text.textContent = t("statusOk");
  else if (mode === "down")   text.textContent = t("statusDown");
  else                        text.textContent = t("statusConnecting");
}

/* ── Health check ────────────────────────────────────────────────── */
async function checkHealth(isInitial = false) {
  if (isInitial) setStatus("waking");
  try {
    await apiFetch("/health");
    setStatus("ok");
    if (state.isCanned) {
      state.isCanned = false;
      $id("chat-log").innerHTML = "";
      state.knownIds = new Set();
      state.memCache = {};
      await Promise.all([loadMemories(), fetchUsage()]);
    }
    return true;
  } catch {
    setStatus("down");
    if (!state.isCanned) await enterCannedMode();
    return false;
  }
}

/* ── Canned mode ─────────────────────────────────────────────────── */
async function enterCannedMode() {
  state.isCanned = true;
  setStatus("down");
  try {
    const r    = await fetch("canned-trace.json");
    const data = await r.json();
    const pd   = data.personas?.[state.persona] || {};
    $id("chat-log").innerHTML = "";
    for (const m of pd.chat || []) {
      appendMsg(m.role, m.text, m.tool_calls || [],
                m.usage?.total_tokens || 0);
    }
    // Populate cache for proposal target lookups
    state.memCache = {};
    for (const r of pd.memories || []) state.memCache[r.id] = r;
    renderMemories(pd.memories || []);
    state._cannedProposals = pd.dream_proposals || [];
  } catch {
    renderMemories([]);
    state._cannedProposals = [];
  }
}

/* ── Chat ────────────────────────────────────────────────────────── */
function appendMsg(role, text, toolCalls = [], tokens = 0) {
  const log = $id("chat-log");
  const div = document.createElement("div");
  div.className = `msg msg-${role === "agent" ? "agent" : role === "user" ? "user" : "sys"}`;

  const body = document.createElement("div");
  body.textContent = text;
  div.appendChild(body);

  if (toolCalls.length || tokens) {
    const meta = document.createElement("div");
    meta.className = "msg-meta";
    if (toolCalls.length) {
      const c = document.createElement("span");
      c.className = "chip chip-tool";
      c.textContent = t("toolLabel") + " " + toolCalls.join(", ");
      meta.appendChild(c);
    }
    if (tokens) {
      const c = document.createElement("span");
      c.className = "chip chip-tok";
      c.textContent = `${tokens} ${t("tokLabel")}`;
      meta.appendChild(c);
    }
    div.appendChild(meta);
  }
  log.appendChild(div);
  log.scrollTop = log.scrollHeight;
}

function appendSys(text) {
  const log = $id("chat-log");
  const div = document.createElement("div");
  div.className = "msg msg-sys";
  div.textContent = text;
  log.appendChild(div);
  log.scrollTop = log.scrollHeight;
}

$id("chat-form").addEventListener("submit", async e => {
  e.preventDefault();
  const input   = $id("chat-input");
  const message = input.value.trim();
  if (!message) return;
  input.value = "";
  appendMsg("user", message);
  $id("send-btn").disabled = true;

  if (state.isCanned) {
    appendMsg("agent",
      "[Canned demo — backend offline. Start the backend to send real messages.]",
      [], 0);
    $id("send-btn").disabled = false;
    return;
  }

  try {
    const r = await apiPost("/chat", {
      message,
      session_id:   $id("session-id").value || "demo",
      token_budget: Number($id("token-budget").value) || 1024,
      persona:      state.persona,
    });
    appendMsg("agent",
      r.answer || "(no answer)",
      r.tool_calls_made || [],
      r.usage?.total_tokens || 0);
    await Promise.all([loadMemories(), fetchUsage()]);
  } catch (err) {
    appendSys(String(err));
    checkHealth();
  } finally {
    $id("send-btn").disabled = false;
  }
});

/* ── Usage ───────────────────────────────────────────────────────── */
function renderUsage(u) {
  const models = Object.keys(u.by_model || {}).join(" + ") || "—";
  $id("usage-text").textContent =
    `${u.total_calls ?? 0} ${t("usageLabel")} · ${u.total_tokens ?? 0} tok · ${models}`;
}

async function fetchUsage() {
  try {
    const u = await apiFetch("/usage");
    state.lastUsage = u;
    renderUsage(u);
  } catch { /* non-fatal */ }
}

/* ── Memory store ────────────────────────────────────────────────── */
async function loadMemories() {
  try {
    const exp     = await apiFetch(`/memory/export?persona=${encodeURIComponent(state.persona)}`);
    // Export shape: {"markdown": "...", "json": {"version": 1,
    //   "records": [{"record": MemoryRecord, "vector": [...]}]}}.
    // Accept that wrapped shape as well as a flat array of records.
    const raw     = exp.json;
    const entries = Array.isArray(raw)
      ? raw
      : (raw && Array.isArray(raw.records) ? raw.records : []);
    const records = entries.map(e => (e && e.record) || e).slice().sort((a, b) =>
      (a.superseded_by ? 1 : 0) - (b.superseded_by ? 1 : 0) ||
      (a.ts < b.ts ? 1 : -1)
    );
    state.memCache = {};
    for (const r of records) state.memCache[r.id] = r;
    renderMemories(records);
    setStatus("ok");
  } catch {
    setStatus("down");
    if (!state.isCanned) enterCannedMode();
  }
}

function heatScore(r) {
  const now       = Date.now();
  const lastMs    = r.last_accessed ? new Date(r.last_accessed).getTime() : 0;
  const daysSince = lastMs ? (now - lastMs) / 86400000 : 999;
  return (r.access_count || 0) / (1 + daysSince * 0.12);
}

function heatColor(score, maxScore) {
  if (maxScore <= 0) return "var(--heat-cold)";
  const k = Math.min(score / maxScore, 1);
  const r = Math.round(216 + (192 - 216) * k);
  const g = Math.round(206 + (112 - 206) * k);
  const b = Math.round(172 + ( 40 - 172) * k);
  return `rgb(${r},${g},${b})`;
}

function salBar(v) {
  const pct = Math.round(Math.max(0, Math.min(1, v ?? 0)) * 100);
  return `<span class="sal-wrap">` +
    `<span class="sal-bar"><span class="sal-fill" style="width:${pct}%"></span></span>` +
    `<span class="sal-val">${(v ?? 0).toFixed(2)}</span></span>`;
}

function updateMemCount() {
  const all = Object.values(state.memCache);
  const act = all.filter(r => !r.superseded_by).length;
  const sup = all.length - act;
  const el  = $id("mem-count");
  if (el) el.textContent = all.length ? t("memCount", act, sup) : "—";
}

function renderMemories(records) {
  const body = $id("mem-body");
  body.innerHTML = "";

  if (!records.length) {
    const tr = document.createElement("tr");
    tr.innerHTML = `<td colspan="6" class="empty-note">${esc(t("memEmpty"))}</td>`;
    body.appendChild(tr);
    $id("mem-count").textContent = "—";
    return;
  }

  const scores   = records.map(heatScore);
  const maxScore = Math.max(...scores, 0.001);
  const active   = records.filter(r => !r.superseded_by).length;
  const sup      = records.length - active;
  $id("mem-count").textContent = t("memCount", active, sup);

  for (let i = 0; i < records.length; i++) {
    const r     = records[i];
    const color = heatColor(scores[i], maxScore);
    const isNew = !state.knownIds.has(r.id) && state.knownIds.size > 0;

    const tr = document.createElement("tr");
    tr.dataset.memid = r.id;
    tr.className = [
      r.superseded_by ? "row-superseded" : "",
      isNew           ? "row-new"        : "",
    ].filter(Boolean).join(" ");

    const lastDate = r.last_accessed
      ? new Date(r.last_accessed).toLocaleDateString()
      : "—";

    tr.innerHTML =
      `<td class="cell-heat" style="background:${color}" ` +
        `title="heat ${scores[i].toFixed(2)}"></td>` +
      `<td><span class="${r.superseded_by ? "text-struck" : ""}">` +
        `${esc(r.text)}</span>` +
        `<div class="cell-sub">${esc(r.subject || "—")}</div></td>` +
      `<td class="cell-type">${esc(r.type || "—")}</td>` +
      `<td>${salBar(r.salience)}</td>` +
      `<td class="cell-acc">${r.access_count ?? 0}` +
        `<div class="cell-sub">${lastDate}</div></td>` +
      `<td><span class="badge badge-${r.superseded_by ? "superseded" : "active"}">` +
        `${r.superseded_by ? "superseded" : "active"}</span></td>`;

    body.appendChild(tr);
  }
  state.knownIds = new Set(records.map(r => r.id));
}

/* ── Dreaming ────────────────────────────────────────────────────── */
$id("dream-run").addEventListener("click", async () => {
  $id("dream-run").disabled = true;
  $id("proposals-box").innerHTML =
    `<p class="dream-loading">Running dream cycle…</p>`;
  try {
    if (state.isCanned) {
      state.proposals = state._cannedProposals || [];
    } else {
      const r = await apiPost("/dream", { persona: state.persona });
      state.proposals = r.proposals || [];
    }
    state.proposalStates = {};
    renderProposals();
    $id("dream-apply").disabled = !state.proposals.length;
  } catch (err) {
    $id("proposals-box").innerHTML =
      `<p class="dream-loading">${esc(String(err))}</p>`;
  } finally {
    $id("dream-run").disabled = false;
  }
});

function renderProposals() {
  const box = $id("proposals-box");
  box.innerHTML = "";

  if (!state.proposals.length) {
    box.innerHTML = `<p class="empty-note">${esc(t("noConsolidate"))}</p>`;
    return;
  }

  for (const p of state.proposals) {
    const pstate = state.proposalStates[p.id] || "pending";

    const targetTexts = (p.target_ids || []).map(id => {
      const r = state.memCache[id];
      return r ? r.text : id.slice(0, 12) + "…";
    });

    const kindCls = ["merge","forget","retire","resalience","decay"].includes(p.kind)
      ? `prop-kind-${esc(p.kind)}` : "prop-kind-other";

    let stateBadge = "";
    if (pstate === "approved")
      stateBadge = `<span class="badge badge-approved">${esc(t("approvedBadge"))}</span>`;
    else if (pstate === "rejected")
      stateBadge = `<span class="badge badge-rejected">${esc(t("rejectedBadge"))}</span>`;

    const actionsHtml = pstate === "pending"
      ? `<div class="prop-actions">
           <button class="btn-approve" data-id="${esc(p.id)}">${esc(t("approveBtn"))}</button>
           <button class="btn-reject"  data-id="${esc(p.id)}">${esc(t("rejectBtn"))}</button>
         </div>`
      : "";

    const div = document.createElement("div");
    div.className = `proposal prop-${pstate}`;
    div.innerHTML =
      `<div class="prop-head">
         <span class="prop-kind ${kindCls}">${esc(p.kind)}</span>
         <span class="prop-state-badge">${stateBadge}</span>
       </div>
       <div class="prop-rationale">${esc(p.rationale)}</div>
       <div class="prop-detail"><strong>Targets:</strong> ${esc(targetTexts.join(" · "))}</div>
       ${p.merged_text
         ? `<div class="prop-detail"><strong>Merged →</strong> ${esc(p.merged_text)}</div>`
         : ""}
       ${p.new_salience != null
         ? `<div class="prop-detail">New salience: ${p.new_salience}</div>`
         : ""}
       ${actionsHtml}`;

    box.appendChild(div);
  }

  box.querySelectorAll(".btn-approve").forEach(btn =>
    btn.addEventListener("click", () => {
      state.proposalStates[btn.dataset.id] = "approved";
      renderProposals();
    })
  );
  box.querySelectorAll(".btn-reject").forEach(btn =>
    btn.addEventListener("click", () => {
      state.proposalStates[btn.dataset.id] = "rejected";
      renderProposals();
    })
  );
}

$id("dream-apply").addEventListener("click", async () => {
  const approvedIds = state.proposals
    .filter(p => state.proposalStates[p.id] === "approved")
    .map(p => p.id);

  if (!approvedIds.length) {
    appendSys("Approve at least one proposal before applying.");
    return;
  }
  $id("dream-apply").disabled = true;
  try {
    if (state.isCanned) {
      // No backend: simulate the apply locally so the store visibly changes.
      for (const p of state.proposals) {
        if (state.proposalStates[p.id] !== "approved") continue;
        if (p.kind === "merge" && p.merged_text) {
          for (const id of p.target_ids || []) delete state.memCache[id];
          const merged = {
            id: `m-${p.id}`,
            text: p.merged_text,
            type: p.type || "fact",
            subject: p.subject || "user",
            salience: p.new_salience ?? 0.8,
            ts: new Date().toISOString(),
            last_accessed: new Date().toISOString(),
            access_count: 0,
            session_id: "demo",
            superseded_by: null,
            source_model: null,
            embed_model: null,
          };
          state.memCache[merged.id] = merged;
        } else if (["forget", "retire", "decay"].includes(p.kind)) {
          for (const id of p.target_ids || []) {
            if (state.memCache[id]) state.memCache[id].superseded_by = p.id;
          }
        } else if (p.kind === "resalience" && p.new_salience != null) {
          for (const id of p.target_ids || []) {
            if (state.memCache[id]) state.memCache[id].salience = p.new_salience;
          }
        }
      }
      renderMemories(Object.values(state.memCache));
    } else {
      await apiPost("/dream/apply", {
        proposals:    state.proposals,
        approved_ids: approvedIds,
        persona:      state.persona,
      });
    }
    const rejected = state.proposals.length - approvedIds.length;
    appendSys(`Dream applied — ${approvedIds.length} approved, ${rejected} rejected.`);
    $id("proposals-box").innerHTML =
      `<p class="empty-note">${esc(t("noProposals"))}</p>`;
    state.proposals      = [];
    state.proposalStates = {};
    if (!state.isCanned) await Promise.all([loadMemories(), fetchUsage()]);
  } catch (err) {
    appendSys(String(err));
  } finally {
    $id("dream-apply").disabled = true;
  }
});

/* ── Tabs ────────────────────────────────────────────────────────── */
function switchTab(tab) {
  const isStore = tab === "store";
  $id("tab-store").classList.toggle("tab-active",  isStore);
  $id("tab-dream").classList.toggle("tab-active", !isStore);
  $id("store-panel").hidden =  !isStore;
  $id("dream-panel").hidden =   isStore;
}

$id("tab-store").addEventListener("click", () => switchTab("store"));
$id("tab-dream").addEventListener("click", () => switchTab("dream"));

/* ── Persona ─────────────────────────────────────────────────────── */
$id("persona-select").addEventListener("change", async e => {
  state.persona        = e.target.value;
  state.knownIds       = new Set();
  state.memCache       = {};
  state.proposals      = [];
  state.proposalStates = {};
  $id("mem-body").innerHTML   = "";
  $id("chat-log").innerHTML   = "";
  $id("proposals-box").innerHTML =
    `<p class="empty-note">${esc(t("noProposals"))}</p>`;
  $id("dream-apply").disabled = true;
  if (state.isCanned) {
    await enterCannedMode();
  } else {
    await Promise.all([loadMemories(), fetchUsage()]);
  }
});

/* ── Language ────────────────────────────────────────────────────── */
$id("lang-btn").addEventListener("click", () => {
  state.lang = state.lang === "en" ? "zh" : "en";
  localStorage.setItem("ma_lang", state.lang);
  applyI18n();
});

/* ── Tour ────────────────────────────────────────────────────────── */
function renderTourStep() {
  const steps = t("tourSteps");
  const step  = steps[state.tourStep];
  $id("tour-step-label").textContent = t("tourStep", state.tourStep + 1, steps.length);
  $id("tour-title").textContent      = step.title;
  $id("tour-body").textContent       = step.body;
  $id("tour-prev").disabled          = state.tourStep === 0;
  $id("tour-next").textContent       = state.tourStep === steps.length - 1
    ? t("tourClose") : t("tourNext");
}

$id("tour-btn").addEventListener("click", () => {
  state.tourStep = 0;
  renderTourStep();
  $id("tour-overlay").hidden = false;
});

$id("tour-prev").addEventListener("click", () => {
  if (state.tourStep > 0) { state.tourStep--; renderTourStep(); }
});

$id("tour-next").addEventListener("click", () => {
  const steps = t("tourSteps");
  if (state.tourStep === steps.length - 1) {
    $id("tour-overlay").hidden = true;
  } else {
    state.tourStep++;
    renderTourStep();
  }
});

$id("tour-close").addEventListener("click", () => {
  $id("tour-overlay").hidden = true;
});

$id("tour-overlay").addEventListener("click", e => {
  if (e.target === $id("tour-overlay")) $id("tour-overlay").hidden = true;
});

/* ── Polling ─────────────────────────────────────────────────────── */
function startPolling() {
  setInterval(async () => {
    if (state.isCanned) {
      await checkHealth();
    } else {
      await Promise.all([loadMemories(), fetchUsage()]);
    }
  }, 3000);
}

/* ── INIT ──────────────────────────────────────────────────────────────────── */
async function init() {
  document.documentElement.dataset.lang = state.lang;
  $id("lang-btn").textContent = state.lang === "en" ? "中文" : "EN";
  applyI18n();
  $id("persona-select").value = state.persona;
  setStatus("connecting");

  const ok = await checkHealth(true);
  if (ok) {
    await Promise.all([loadMemories(), fetchUsage()]);
  }
  startPolling();
}

init();
