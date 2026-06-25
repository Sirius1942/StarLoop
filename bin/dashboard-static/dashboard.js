/**
 * dashboard.js — StarLoop real-time dashboard frontend
 *
 * Connects to /events (SSE), receives snapshot updates, and renders:
 *   - Queue counts (open / blocked / done)
 *   - Current / next ticket highlight bar
 *   - Ticket dependency DAG via SVG layered layout
 *   - Audit log table
 */

/* ── SSE connection with reconnect ─────────────────────────────────────────── */

const RECONNECT_DELAY_MS = 3000;
let evtSource = null;

const connStatus = document.getElementById('conn-status');

function setConnStatus(state) {
  connStatus.className = 'status-dot ' + state;
  if (state === 'connected')    connStatus.textContent = '● 已连接';
  if (state === 'disconnected') connStatus.textContent = '● 已断开';
  if (state === 'reconnecting') connStatus.textContent = '● 重连中…';
}

function connect() {
  if (evtSource) {
    evtSource.close();
  }
  evtSource = new EventSource('/events');

  evtSource.onopen = () => setConnStatus('connected');

  evtSource.onmessage = (e) => {
    let data;
    try {
      data = JSON.parse(e.data);
    } catch {
      return;
    }
    updateAll(data);
  };

  evtSource.onerror = () => {
    setConnStatus('reconnecting');
    evtSource.close();
    setTimeout(connect, RECONNECT_DELAY_MS);
  };
}

connect();

/* ── DAG collapse toggle ────────────────────────────────────────────────────── */

const dagContainer = document.getElementById('dag-container');
const dagToggle    = document.getElementById('dag-toggle');
let dagCollapsed = false;

dagToggle.addEventListener('click', () => {
  dagCollapsed = !dagCollapsed;
  dagContainer.classList.toggle('collapsed', dagCollapsed);
  dagToggle.textContent = dagCollapsed ? '展开' : '折叠';
});

/* ── Tooltip element ─────────────────────────────────────────────────────────  */

const tooltip = document.createElement('div');
tooltip.className = 'dag-tooltip';
document.body.appendChild(tooltip);

function showTooltip(text, x, y) {
  tooltip.textContent = text;
  tooltip.style.display = 'block';
  tooltip.style.left = (x + 12) + 'px';
  tooltip.style.top  = (y + 12) + 'px';
}

function hideTooltip() {
  tooltip.style.display = 'none';
}

/* ── Main update entry point ────────────────────────────────────────────────── */

function updateAll(data) {
  if (data.status) updateCounts(data.status);
  if (data.status) updateHighlight(data.status);
  if (data.graph)  renderDAG(data.graph, document.getElementById('dag-svg'));
  if (data.audit)  updateAuditTable(data.audit);
}

/* ── Counts ──────────────────────────────────────────────────────────────────  */

function updateCounts(status) {
  setText('c-open',    status.openCount    ?? '—');
  setText('c-blocked', status.blockedCount ?? '—');
  setText('c-done',    status.doneCount    ?? '—');
}

/* ── Highlight: current / next ticket ───────────────────────────────────────── */

function updateHighlight(status) {
  // Detect in-progress ticket: last audit entry is claude-start without a
  // paired claude-finish at the same position.
  let currentId = '—';
  const last = status.lastAuditEntry;
  if (last && last.event === 'claude-start' && last.ticketId) {
    currentId = last.ticketId;
  }

  // Next ticket path → extract just the ticket ID portion for display.
  let nextId = '—';
  if (status.nextTicket) {
    const parts = status.nextTicket.split('/');
    const fileName = parts[parts.length - 1].replace(/\.md$/, '');
    nextId = fileName;
  }

  setText('cur-id', currentId);
  setText('nxt-id', nextId);
}

/* ── DAG rendering ───────────────────────────────────────────────────────────  */

const NODE_W = 200;
const NODE_H = 40;
const LAYER_H = 90;
const H_GAP   = 30;  // horizontal gap between nodes in same layer
const PADDING  = 20;

/**
 * Render the dependency DAG into the given SVG element.
 *
 * @param {{ nodes: Array, edges: Array }} graph
 * @param {SVGSVGElement} svgEl
 */
function renderDAG(graph, svgEl) {
  // Clear existing content.
  while (svgEl.firstChild) svgEl.removeChild(svgEl.firstChild);

  const { nodes, edges } = graph;
  if (!nodes || nodes.length === 0) {
    svgEl.setAttribute('height', '40');
    const msg = makeSvgEl('text');
    setAttrs(msg, { x: PADDING, y: 24, fill: '#606080', 'font-size': '12' });
    msg.textContent = '暂无票据';
    svgEl.appendChild(msg);
    return;
  }

  // Build adjacency: incoming edge count per node.
  const inDegree = new Map(nodes.map((n) => [n.id, 0]));
  for (const e of edges) {
    if (inDegree.has(e.to)) inDegree.set(e.to, inDegree.get(e.to) + 1);
  }

  // BFS from zero-in-degree nodes to assign layers.
  const layer = new Map();
  const queue = [];
  for (const [id, deg] of inDegree) {
    if (deg === 0) {
      layer.set(id, 0);
      queue.push(id);
    }
  }

  // Adjacency list: id → list of ids it points to (edges go from dep → dependent).
  const adj = new Map(nodes.map((n) => [n.id, []]));
  for (const e of edges) {
    if (adj.has(e.from)) adj.get(e.from).push(e.to);
  }

  // BFS
  let qi = 0;
  while (qi < queue.length) {
    const cur = queue[qi++];
    const curLayer = layer.get(cur) ?? 0;
    for (const next of (adj.get(cur) ?? [])) {
      const existing = layer.get(next) ?? 0;
      const newLayer = curLayer + 1;
      layer.set(next, Math.max(existing, newLayer));
      if (!queue.includes(next)) queue.push(next);
    }
  }

  // Nodes not reached by BFS (cycles) get their own layer at the end.
  const maxLayer = layer.size > 0 ? Math.max(...layer.values()) : 0;
  let cycleLayer = maxLayer + 1;
  for (const n of nodes) {
    if (!layer.has(n.id)) {
      layer.set(n.id, cycleLayer++);
    }
  }

  // Group nodes by layer, sort within each layer by priority desc then id.
  const layerGroups = new Map();
  for (const n of nodes) {
    const l = layer.get(n.id) ?? 0;
    if (!layerGroups.has(l)) layerGroups.set(l, []);
    layerGroups.get(l).push(n);
  }
  for (const arr of layerGroups.values()) {
    arr.sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0) || a.id.localeCompare(b.id));
  }

  // Assign x/y positions.
  const pos = new Map();
  const totalLayers = Math.max(...layer.values()) + 1;
  const svgHeight = totalLayers * LAYER_H + PADDING * 2;

  for (const [l, arr] of layerGroups) {
    const rowWidth = arr.length * NODE_W + (arr.length - 1) * H_GAP;
    let x = PADDING;
    const y = l * LAYER_H + PADDING;
    for (const n of arr) {
      pos.set(n.id, { x, y });
      x += NODE_W + H_GAP;
    }
    // Calculate max width for svg viewBox.
    const _ = rowWidth; // used below for total width
  }

  // Calculate total SVG width.
  let maxX = PADDING;
  for (const { x } of pos.values()) {
    maxX = Math.max(maxX, x + NODE_W + PADDING);
  }

  setAttrs(svgEl, {
    width:   maxX,
    height:  svgHeight,
    viewBox: `0 0 ${maxX} ${svgHeight}`,
  });

  // ── SVG defs: arrowhead marker ────────────────────────────────────────────
  const defs = makeSvgEl('defs');
  const marker = makeSvgEl('marker');
  setAttrs(marker, {
    id: 'arrowhead',
    markerWidth: '8',
    markerHeight: '6',
    refX: '7',
    refY: '3',
    orient: 'auto',
  });
  const arrow = makeSvgEl('polygon');
  setAttrs(arrow, { points: '0 0, 8 3, 0 6', fill: '#606080' });
  marker.appendChild(arrow);
  defs.appendChild(marker);
  svgEl.appendChild(defs);

  // ── Draw edges ────────────────────────────────────────────────────────────
  for (const e of edges) {
    const from = pos.get(e.from);
    const to   = pos.get(e.to);
    if (!from || !to) continue;

    // Start at bottom-center of from node, end at top-center of to node.
    const x1 = from.x + NODE_W / 2;
    const y1 = from.y + NODE_H;
    const x2 = to.x + NODE_W / 2;
    const y2 = to.y;
    const cy = (y1 + y2) / 2;

    const path = makeSvgEl('path');
    path.setAttribute('class', 'dag-edge');
    path.setAttribute('d', `M${x1},${y1} C${x1},${cy} ${x2},${cy} ${x2},${y2}`);
    svgEl.appendChild(path);
  }

  // ── Draw nodes ────────────────────────────────────────────────────────────
  const nodeById = new Map(nodes.map((n) => [n.id, n]));

  for (const n of nodes) {
    const p = pos.get(n.id);
    if (!p) continue;

    const g = makeSvgEl('g');
    g.setAttribute('class', nodeClass(n));
    g.setAttribute('transform', `translate(${p.x},${p.y})`);
    g.style.cursor = 'default';

    const rect = makeSvgEl('rect');
    setAttrs(rect, { x: 0, y: 0, width: NODE_W, height: NODE_H, rx: 4 });

    // ID label (top line)
    const idText = makeSvgEl('text');
    idText.setAttribute('class', 'node-id');
    setAttrs(idText, { x: 8, y: 14, 'font-size': '10' });
    idText.textContent = n.id;

    // Title label (bottom line, truncated)
    const titleText = makeSvgEl('text');
    setAttrs(titleText, { x: 8, y: 30, 'font-size': '11' });
    titleText.textContent = truncate(n.title ?? n.id, 28);

    g.appendChild(rect);
    g.appendChild(idText);
    g.appendChild(titleText);

    // Hover tooltip showing full title + status.
    g.addEventListener('mouseenter', (e) => {
      const lines = [n.id];
      if (n.title) lines.push(n.title);
      lines.push(`状态: ${n.status}${n.blocked ? ' (阻塞)' : ''}${n.cycle ? ' (循环依赖)' : ''}`);
      showTooltip(lines.join('\n'), e.clientX, e.clientY);
    });
    g.addEventListener('mousemove', (e) => {
      tooltip.style.left = (e.clientX + 12) + 'px';
      tooltip.style.top  = (e.clientY + 12) + 'px';
    });
    g.addEventListener('mouseleave', hideTooltip);

    svgEl.appendChild(g);
  }
}

function nodeClass(n) {
  const classes = ['dag-node'];
  if (n.cycle) {
    classes.push('cycle');
  } else if (n.blocked) {
    classes.push('status-blocked');
  } else {
    classes.push('status-' + (n.status ?? 'unknown'));
  }
  return classes.join(' ');
}

/* ── Audit table ─────────────────────────────────────────────────────────────  */

function updateAuditTable(entries) {
  const tbody = document.getElementById('audit-body');
  tbody.innerHTML = '';
  // Show newest first.
  const rows = [...entries].reverse();
  for (const entry of rows) {
    const tr = document.createElement('tr');

    const tdTime = document.createElement('td');
    tdTime.className = 'col-time';
    tdTime.textContent = formatTime(entry.at);

    const tdEvent = document.createElement('td');
    tdEvent.className = 'col-event';
    tdEvent.textContent = entry.event ?? '—';

    const tdTicket = document.createElement('td');
    tdTicket.className = 'col-ticket';
    tdTicket.textContent = entry.ticketId ?? entry.selectedTicket ?? '—';
    tdTicket.title = entry.selectedTicket ?? '';

    const tdDuration = document.createElement('td');
    tdDuration.className = 'col-duration';
    tdDuration.textContent = formatDuration(entry.durationMs);

    const tdExit = document.createElement('td');
    if (entry.exitCode == null) {
      tdExit.className = 'col-exit exit-na';
      tdExit.textContent = '—';
    } else if (entry.exitCode === 0) {
      tdExit.className = 'col-exit exit-ok';
      tdExit.textContent = '0';
    } else {
      tdExit.className = 'col-exit exit-err';
      tdExit.textContent = String(entry.exitCode);
    }

    tr.append(tdTime, tdEvent, tdTicket, tdDuration, tdExit);
    tbody.appendChild(tr);
  }
}

/* ── Utility helpers ─────────────────────────────────────────────────────────  */

function setText(id, value) {
  const el = document.getElementById(id);
  if (el) el.textContent = value;
}

function makeSvgEl(tag) {
  return document.createElementNS('http://www.w3.org/2000/svg', tag);
}

function setAttrs(el, attrs) {
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, v);
  }
}

function truncate(str, maxLen) {
  if (!str) return '';
  return str.length > maxLen ? str.slice(0, maxLen - 1) + '…' : str;
}

function formatTime(iso) {
  if (!iso) return '—';
  try {
    const d = new Date(iso);
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    const ss = String(d.getSeconds()).padStart(2, '0');
    return `${hh}:${mm}:${ss}`;
  } catch {
    return iso;
  }
}

function formatDuration(ms) {
  if (ms == null) return '—';
  if (ms < 1000) return ms + 'ms';
  return (ms / 1000).toFixed(1) + 's';
}
