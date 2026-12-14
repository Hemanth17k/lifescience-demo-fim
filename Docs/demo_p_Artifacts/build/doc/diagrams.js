/* Field Inventory PDF: hand-placed diagrams.
   Nodes are HTML divs (text wraps and centres by CSS); edges, arrowheads and label chips are SVG.
   Every edge has explicit orthogonal waypoints: nothing is auto-routed.
   Node and edge text comes from 04_Document_Outline.md. window.__qa() lists layout problems. */
(function () {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';
  const COL = { line: '#2B3A47', tm: '#1F8078', fr: '#0B8FCB', bo: '#0A1F32' };
  const TIP = 4;                 // the arrow tip sits this far past the end of the stroke
  const CHIP_FONT = '10.5px Arial';
  const ctx = document.createElement('canvas').getContext('2d');
  const textW = (s, font) => { ctx.font = font || CHIP_FONT; return ctx.measureText(s).width; };
  function el(tag, attrs, parent) {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }

  const ALL = [];

  class Diagram {
    constructor(id, w, h, opt = {}) {
      this.id = id;
      this.host = document.getElementById(id);
      this.host.classList.add('dg');
      this.host.style.width = w + 'px';
      this.host.style.height = h + 'px';
      this.w = w; this.h = h;
      this.nodes = {}; this.edges = []; this.chips = [];
      this.allowedCrossings = opt.allowedCrossings || 0;
      this.svgE = el('svg', { width: w, height: h, class: 'layer-edges' }, this.host);
      this.svgC = el('svg', { width: w, height: h, class: 'layer-chips' }, this.host);
      this.defs = el('defs', {}, this.svgE);
      this.markers = {};
      ALL.push(this);
    }
    div(cls, x, y, w, h, html) {
      const d = document.createElement('div');
      d.className = cls;
      Object.assign(d.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' });
      if (html) d.innerHTML = html;
      this.host.appendChild(d);
      return d;
    }
    lane(x, y, w, h, color, title, sub) {
      this.div('lane', x, y, w, h,
        `<div class="lab" style="border-left-color:${color}"><div class="lt">${title}</div><div class="ls">${sub}</div></div>`);
    }
    group(cls, x, y, w, h, title) { this.div('group ' + cls, x, y, w, h, `<div class="gt">${title}</div>`); }
    panel(cls, x, y, w, h, title) { this.div('panel ' + cls, x, y, w, h, `<div class="pt">${title}</div>`); }
    band(x, y, w, h) { this.div('band', x, y, w, h); }

    /* x, y = centre */
    node(id, x, y, w, h, title, detail, cls = '') {
      const shape = /\bdiamond\b/.test(cls) ? 'diamond' : 'box';
      const n = { id, x, y, w, h, shape, l: x - w / 2, r: x + w / 2, t: y - h / 2, b: y + h / 2 };
      let html = `<div class="nt">${title}</div>` + (detail ? `<div class="nd">${detail}</div>` : '');
      if (shape === 'diamond') {
        html = `<svg width="${w}" height="${h}"><polygon points="${w / 2},1 ${w - 1},${h / 2} ${w / 2},${h - 1} 1,${h / 2}" ` +
          `fill="#fff" stroke="#34495C" stroke-width="1.3"/></svg>` + html;
      }
      n.el = this.div('node ' + cls, n.l, n.t, w, h, html);
      n.el.dataset.id = id;
      this.nodes[id] = n;
      return n;
    }
    T(id, dx = 0) { const n = this.nodes[id]; return [n.x + dx, n.t]; }
    B(id, dx = 0) { const n = this.nodes[id]; return [n.x + dx, n.b]; }
    L(id, dy = 0) { const n = this.nodes[id]; return [n.l, n.y + dy]; }
    R(id, dy = 0) { const n = this.nodes[id]; return [n.r, n.y + dy]; }

    marker(color) {
      if (this.markers[color]) return this.markers[color];
      const mid = `m-${this.id}-${Object.keys(this.markers).length}`;
      const m = el('marker', { id: mid, markerUnits: 'userSpaceOnUse', markerWidth: 10, markerHeight: 10,
        refX: 9 - TIP, refY: 4.5, orient: 'auto' }, this.defs);
      el('path', { d: 'M0,0 L9,4.5 L0,9 Z', fill: color }, m);
      this.markers[color] = mid;
      return mid;
    }
    /* opt: color, dash, label, at:[x,y], hops:[[x,y]], bus (edges with the same bus may share trunk segments) */
    edge(from, to, pts, opt = {}) {
      const e = { from, to, pts, color: opt.color || COL.line, dash: opt.dash, hops: opt.hops || [],
        bus: opt.bus || from, idx: this.edges.length };
      this.edges.push(e);
      if (opt.label) this.chip(opt.label, opt.at[0], opt.at[1], e.idx);
      return e;
    }
    chip(text, x, y, owner = -1) {
      const lines = text.split('\n');
      const w = Math.ceil(Math.max(...lines.map(s => textW(s)))) + 12;
      const h = 5 + 13 * lines.length;
      const g = el('g', {}, this.svgC);
      el('rect', { x: x - w / 2, y: y - h / 2, width: w, height: h, rx: 3, fill: '#E2E8ED', stroke: '#C9D3DC', 'stroke-width': 0.8 }, g);
      lines.forEach((s, i) => {
        const t = el('text', { x, y: y - h / 2 + 3 + 13 * i + 6.5, 'text-anchor': 'middle', 'dominant-baseline': 'central',
          'font-family': 'Arial, Helvetica, sans-serif', 'font-size': 10.5, fill: '#1C2B39' }, g);
        t.textContent = s;
      });
      this.chips.push({ x: x - w / 2, y: y - h / 2, w, h, owner, text });
    }

    pathD(pts, hops) {
      const P = pts.map(p => [p[0], p[1]]);
      // pull the end back so the stroke stops inside the arrowhead
      const a = P[P.length - 2], b = P[P.length - 1];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      b[0] -= (b[0] - a[0]) / len * TIP; b[1] -= (b[1] - a[1]) / len * TIP;
      const R = 6, HR = 5;
      let d = `M${P[0][0]},${P[0][1]}`;
      const run = (from, to) => {           // straight run with hop arcs on horizontal runs
        if (from[1] === to[1]) {
          const dir = Math.sign(to[0] - from[0]);
          hops.filter(h => h[1] === from[1] && (h[0] - from[0]) * dir > HR && (to[0] - h[0]) * dir > HR)
            .sort((p, q) => (p[0] - q[0]) * dir)
            .forEach(h => { d += ` L${h[0] - HR * dir},${h[1]} A${HR},${HR} 0 0 ${dir > 0 ? 1 : 0} ${h[0] + HR * dir},${h[1]}`; });
        }
        d += ` L${to[0]},${to[1]}`;
      };
      let cur = P[0];
      for (let i = 1; i < P.length - 1; i++) {
        const p = P[i], q = P[i - 1], n = P[i + 1];
        const li = Math.hypot(p[0] - q[0], p[1] - q[1]), lo = Math.hypot(n[0] - p[0], n[1] - p[1]);
        const r = Math.min(R, li / 2, lo / 2);
        const s = [p[0] - (p[0] - q[0]) / li * r, p[1] - (p[1] - q[1]) / li * r];
        const e = [p[0] + (n[0] - p[0]) / lo * r, p[1] + (n[1] - p[1]) / lo * r];
        run(cur, s);
        d += ` Q${p[0]},${p[1]} ${e[0]},${e[1]}`;
        cur = e;
      }
      run(cur, P[P.length - 1]);
      return d;
    }
    render() {
      for (const e of this.edges) {
        el('path', { d: this.pathD(e.pts, e.hops), fill: 'none', stroke: e.color, 'stroke-width': 1.4,
          'stroke-dasharray': e.dash ? '5 4' : 'none', 'marker-end': `url(#${this.marker(e.color)})`,
          'stroke-linejoin': 'round' }, this.svgE);
      }
    }

    /* ---------- layout checks ---------- */
    qa() {
      const out = [];
      const nodes = Object.values(this.nodes);
      const inter = (a, b, m = 0) => a.x < b.x + b.w - m && b.x < a.x + a.w - m && a.y < b.y + b.h - m && b.y < a.y + a.h - m;
      const R = n => ({ x: n.l, y: n.t, w: n.w, h: n.h });
      // text fits its node
      for (const n of nodes) {
        const e = n.el;
        if (n.shape === 'diamond') {
          const host = e.getBoundingClientRect(), t = e.querySelector('.nt').getBoundingClientRect();
          const cx = host.left + host.width / 2, cy = host.top + host.height / 2;
          const corners = [[t.left, t.top], [t.right, t.top], [t.left, t.bottom], [t.right, t.bottom]];
          if (corners.some(([x, y]) => Math.abs(x - cx) / (host.width / 2) + Math.abs(y - cy) / (host.height / 2) > 1.02))
            out.push(`${this.id}:${n.id} text leaves the diamond`);
          continue;
        }
        const cs = getComputedStyle(e);
        const avail = e.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
        let used = 0;
        for (const c of e.children) { const s = getComputedStyle(c); used += c.offsetHeight + parseFloat(s.marginTop) + parseFloat(s.marginBottom); }
        if (used > avail + 0.5) out.push(`${this.id}:${n.id} text overflow ${used.toFixed(1)} > ${avail.toFixed(1)}`);
        if (e.scrollWidth > e.clientWidth + 1) out.push(`${this.id}:${n.id} text too wide`);
      }
      // nodes apart from each other
      for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++)
        if (inter(R(nodes[i]), R(nodes[j]), -6)) out.push(`${this.id}: nodes ${nodes[i].id} and ${nodes[j].id} closer than 6px`);
      // chips clear of nodes and of each other, and inside the diagram
      for (const c of this.chips) {
        for (const n of nodes) if (inter(c, R(n), -2)) out.push(`${this.id}: chip "${c.text}" touches node ${n.id}`);
        if (c.x < 0 || c.y < 0 || c.x + c.w > this.w || c.y + c.h > this.h) out.push(`${this.id}: chip "${c.text}" outside the diagram`);
      }
      for (let i = 0; i < this.chips.length; i++) for (let j = i + 1; j < this.chips.length; j++)
        if (inter(this.chips[i], this.chips[j], -3)) out.push(`${this.id}: chips "${this.chips[i].text}" and "${this.chips[j].text}" touch`);
      // segments
      const segs = e => e.pts.slice(1).map((p, i) => [e.pts[i], p]);
      const segHitsRect = ([a, b], r, m) => {
        const x1 = Math.min(a[0], b[0]), x2 = Math.max(a[0], b[0]), y1 = Math.min(a[1], b[1]), y2 = Math.max(a[1], b[1]);
        return x1 < r.x + r.w - m && x2 > r.x + m && y1 < r.y + r.h - m && y2 > r.y + m;
      };
      for (const e of this.edges) {
        for (const s of segs(e)) {
          if (s[0][0] !== s[1][0] && s[0][1] !== s[1][1]) out.push(`${this.id}: edge ${e.from}->${e.to} has a diagonal segment`);
          for (const n of nodes) if (n.id !== e.from && n.id !== e.to && segHitsRect(s, R(n), 1)) out.push(`${this.id}: edge ${e.from}->${e.to} runs through ${n.id}`);
          for (const c of this.chips) if (c.owner !== e.idx && segHitsRect(s, c, 1)) out.push(`${this.id}: edge ${e.from}->${e.to} runs under chip "${c.text}"`);
        }
      }
      // crossings and overlaps between edges from different sources
      const crossPts = new Set();
      for (let i = 0; i < this.edges.length; i++) for (let j = i + 1; j < this.edges.length; j++) {
        const A = this.edges[i], Bq = this.edges[j];
        if (A.bus === Bq.bus) continue;
        for (const [a1, a2] of segs(A)) for (const [b1, b2] of segs(Bq)) {
          const aH = a1[1] === a2[1], bH = b1[1] === b2[1];
          if (aH !== bH) {
            const [h1, h2, v1, v2] = aH ? [a1, a2, b1, b2] : [b1, b2, a1, a2];
            const x = v1[0], y = h1[1];
            const inH = x > Math.min(h1[0], h2[0]) + 0.5 && x < Math.max(h1[0], h2[0]) - 0.5;
            const inV = y > Math.min(v1[1], v2[1]) + 0.5 && y < Math.max(v1[1], v2[1]) - 0.5;
            if (inH && inV) { crossPts.add(x + ',' + y); out.push(`${this.id}: crossing ${A.from}->${A.to} x ${Bq.from}->${Bq.to} at ${x},${y}`); }
          } else {
            const k = aH ? 1 : 0, o = aH ? 0 : 1;
            if (Math.abs(a1[k] - b1[k]) < 3) {
              const lo = Math.max(Math.min(a1[o], a2[o]), Math.min(b1[o], b2[o])), hi = Math.min(Math.max(a1[o], a2[o]), Math.max(b1[o], b2[o]));
              if (hi - lo > 0.5) out.push(`${this.id}: edges ${A.from}->${A.to} and ${Bq.from}->${Bq.to} overlap`);
            }
          }
        }
      }
      // declared crossings (drawn with hops) are expected; drop them from the issue list
      if (crossPts.size === this.allowedCrossings) return out.filter(s => !/: crossing /.test(s));
      return out;
    }
  }

  /* ============ shared grid for the swimlane pages ============ */
  const W = 968;
  const C = i => 158 + 123 * i;     // column centres; the lane label takes 0..88
  const BW = 104;                   // box width

  /* ============ Page 2: ESS and replenishment ============ */
  (function page1() {
    const d = new Diagram('dg1', W, 540);
    const rep = { y: 0, h: 104 }, sys = { y: 148, h: 244 }, bo = { y: 436, h: 104 };
    d.lane(0, rep.y, W, rep.h, '#1F8078', 'Rep', 'phone');
    d.lane(0, sys.y, W, sys.h, '#0A1F32', 'System', 'Salesforce');
    d.lane(0, bo.y, W, bo.h, '#5B45B5', 'Back Office', 'desktop');

    const ry = rep.y + rep.h / 2, sy1 = sys.y + 68, sy2 = sys.y + 184, by = bo.y + bo.h / 2;
    d.node('R1', C(0), ry, BW, 70, 'My Inventory', 'check the trunk');
    d.node('R2', C(1), ry, BW, 70, 'New ESS', 'hospital, date, <span class="nw">co-owners</span>');
    d.node('R3', C(2), ry, BW, 70, 'Add each unit used', 'type or scan the lot or serial');
    d.node('R4', C(3), ry, BW, 70, 'Reason for charge', 'per line');
    d.node('R5', C(4), ry, BW, 70, 'Replenishment', '− / + per product');
    d.node('R6', C(5), ry, BW, 70, 'Customer signs', 'Submit ESS');
    d.node('R7', C(6), ry, BW, 70, 'My Delivery', 'Requested → Shipped → Delivered', 'stadium tall');

    const sx4 = C(3) + 14;           // nudged right so the "yes" chip has room
    d.node('S1', C(0), sy1, BW, 82, 'Check each line', 'From trunk or Not in TS Inventory<br>no stock is taken');
    d.node('S2', C(1), sy1, BW, 82, 'Price each line', 'by reason for charge');
    d.node('S3', C(2), sy1, 100, 76, 'Replenish on?', '', 'diamond');
    d.node('S4', sx4, sy1, BW, 82, 'Replenishment request', 'to the unit’s trunk');
    d.node('S8', C(0), sy2, BW, 62, 'Bell to <span class="nw">Back Office</span>', 'ESS submitted');
    d.node('S7', C(1), sy2, BW, 62, 'Sent to SAP log', '(simulated)', 'sim');
    d.node('S6', C(2), sy2, BW, 62, 'ESS PDF saved in Files', 'emailed to rep and <span class="nw">co-owners</span>');
    d.node('S5', sx4, sy2, BW, 40, 'No replacement', '', 'stadium');

    d.node('B1', C(0), by, BW, 62, 'Mark PO Pending', '');
    d.node('B2', C(1), by, BW, 62, 'Mark PO Processed', '');
    d.node('B5', C(2), by, BW, 40, 'Close ESS', '', 'stadium');
    d.node('B3', C(5), by, BW, 62, 'Ship', 'with tracking number');
    d.node('B4', C(6), by, BW, 62, 'Receive', 'new stock row per unit');

    // rep chain
    ['R1', 'R2', 'R3', 'R4', 'R5', 'R6'].forEach((id, i, a) => { if (i) d.edge(a[i - 1], id, [d.R(a[i - 1]), d.L(id)]); });
    // submit drops into the System lane, back at its first column
    const g1 = rep.y + rep.h + 28, g2 = rep.y + rep.h + 14;
    d.edge('R6', 'S1', [d.B('R6', -18), [C(5) - 18, g1], [C(0), g1], d.T('S1')],
      { label: 'submit, or sync when back online', at: [(C(0) + C(5)) / 2 - 10, g1] });
    d.edge('S1', 'S2', [d.R('S1'), d.L('S2')]);
    d.edge('S2', 'S3', [d.R('S2'), d.L('S3')]);
    d.edge('S3', 'S4', [d.R('S3'), d.L('S4')]);
    d.chip('yes', (d.nodes.S3.r + d.nodes.S4.l) / 2, sy1 - 14);
    const noY = d.nodes.S3.b + 16;
    d.edge('S3', 'S5', [d.B('S3'), [C(2), noY], [sx4, noY], d.T('S5')], { label: 'no', at: [(C(2) + sx4) / 2 + 6, noY] });
    // S2 fans out to the three side effects (one bus)
    const fanY = noY + 7;
    d.edge('S2', 'S8', [d.B('S2'), [C(1), fanY], [C(0), fanY], d.T('S8')], { bus: 'S2fan' });
    d.edge('S2', 'S7', [d.B('S2'), d.T('S7')], { bus: 'S2fan' });
    d.edge('S2', 'S6', [d.B('S2'), [C(1), fanY], [C(2) - 30, fanY], d.T('S6', -30)], { bus: 'S2fan' });
    // back office
    d.edge('S8', 'B1', [d.B('S8'), d.T('B1')]);
    d.edge('B1', 'B2', [d.R('B1'), d.L('B2')]);
    d.edge('B2', 'B5', [d.R('B2'), d.L('B5')]);
    d.edge('S4', 'B3', [d.R('S4'), [C(4), sy1], [C(4), by], d.L('B3')]);
    d.edge('B3', 'B4', [d.R('B3'), d.L('B4')]);
    // shipping and delivery back up to the phone, through the empty right end of the System lane
    d.edge('B3', 'R7', [d.T('B3', 34), [C(5) + 34, g2], [C(6) - 30, g2], d.B('R7', -30)],
      { label: 'Shipped, Track link', at: [C(5) + 34, sys.y + 172] });
    d.edge('B4', 'R7', [d.T('B4', 30), d.B('R7', 30)], { label: 'Delivered\nbell to rep', at: [C(6) + 30, sys.y + 120] });
    d.render();
  })();

  /* ============ Page 3: audit flow ============ */
  (function page2() {
    const d = new Diagram('dg2', W, 476);
    const rep = { y: 0, h: 72 }, sys = { y: 106, h: 236 }, bo = { y: 376, h: 100 };
    d.lane(0, rep.y, W, rep.h, '#1F8078', 'Rep', 'phone');
    d.lane(0, sys.y, W, sys.h, '#0A1F32', 'System', 'Salesforce');
    d.lane(0, bo.y, W, bo.h, '#5B45B5', 'Back Office', 'desktop');
    const ry = rep.y + rep.h / 2, sy1 = sys.y + 66, sy2 = sys.y + 168, by = bo.y + bo.h / 2;

    d.node('R1', C(1), ry, BW, 54, 'Bell: Audit assigned', 'Open Audit');
    d.node('R2', C(2), ry, BW, 54, 'Scan tab', 'type or scan, quantity per lot');
    d.node('R3', C(3), ry, BW, 54, 'Discrepancy tab', 'missing and extra, preview');
    d.node('R4', C(4), ry, BW, 54, 'Expiry tab', 'expired, expiring within 90 days');
    d.node('R5', C(5), ry, BW, 54, 'Submit', 'no counts after this');

    const sx1 = C(2) - 10, sx3 = C(4) + 16;   // nudged to give the diamond's arrows room
    d.node('S1', sx1, sy1, BW, 50, 'Snapshot the expected stock', 'build the tally');
    d.node('S2', C(3), sy1, 120, 64, 'Every Diff<br>= 0?', '', 'diamond');
    d.node('S3', sx3, sy1, 88, 34, 'Completed', '', 'stadium');
    d.node('S5', sx1, sy2, BW, 64, 'Audit Report PDF in Files', 'email to rep and creator');
    d.node('S4', C(3), sy2, BW, 36, 'Discrepancy', '', 'stadium');
    d.node('S7', C(4), sy2, BW, 46, 'Bell to rep', 'Audit result');
    d.node('S6', C(5), sy2, BW, 50, 'New PDF version', 'with Recon column');

    d.node('B1', C(0), by, BW, 66, 'Locations → FIM Locations', 'a trunk or a consignment');
    d.node('B2', C(1) + 12, by, 128, 66, 'Create Audit', 'assign to the owner, due in 7 days');
    d.node('B3', C(3) - 12, by, 128, 66, 'Tally', 'Scanned, Expected, Accounted, Recon, Diff');
    d.node('B4', C(4), by, BW, 66, 'Recon', 'explain each difference');
    d.node('B5', C(5), by, BW, 66, 'Save Recon &amp; Run', '');

    d.edge('B1', 'B2', [d.R('B1'), d.L('B2')]);
    d.edge('B2', 'R1', [d.T('B2', -12), d.B('R1')]);
    ['R1', 'R2', 'R3', 'R4', 'R5'].forEach((id, i, a) => { if (i) d.edge(a[i - 1], id, [d.R(a[i - 1]), d.L(id)]); });
    const g1 = rep.y + rep.h + 17;
    d.edge('R5', 'S1', [d.B('R5', -18), [C(5) - 18, g1], [sx1, g1], d.T('S1')],
      { label: 'submit, or sync when back online', at: [(sx1 + C(5)) / 2 + 4, g1] });
    d.edge('S1', 'S2', [d.R('S1'), d.L('S2')]);
    d.edge('S1', 'S5', [d.B('S1'), d.T('S5')]);
    d.edge('S2', 'S3', [d.R('S2'), d.L('S3')]);
    d.chip('yes', (d.nodes.S2.r + d.nodes.S3.l) / 2, sy1 - 13);
    d.edge('S2', 'S4', [d.B('S2'), d.T('S4')]);
    d.chip('no', C(3) + 17, (d.nodes.S2.b + d.nodes.S4.t) / 2);
    d.edge('S3', 'S7', [d.B('S3', C(4) - sx3), d.T('S7')]);
    d.edge('S4', 'S7', [d.R('S4'), d.L('S7')]);
    d.edge('S4', 'B3', [d.B('S4'), d.T('B3', 12)]);
    d.edge('B3', 'B4', [d.R('B3'), d.L('B4')]);
    d.edge('B4', 'B5', [d.R('B4'), d.L('B5')]);
    d.edge('B5', 'S6', [d.T('B5'), d.B('S6')], { bus: 'B5' });
    const top = sys.y + 10;
    d.edge('B5', 'S2', [d.R('B5'), [C(6), by], [C(6), top], [C(3), top], d.T('S2')],
      { bus: 'B5', label: 'recalculate', at: [C(6), sys.y + 150] });
    d.render();
  })();

  /* ============ Page 1: offline band ============ */
  (function offline() {
    const d = new Diagram('dgOff', W, 128);
    d.band(0, 0, W, 128);
    const py = 10, ph = 108;
    // works offline (2 across)
    const ox = 10, obw = 112, ow = 10 + obw * 2 + 8 + 10;
    d.panel('off', ox, py, ow, ph, 'Works offline · open it online first');
    const oy = py + 22 + 36;
    [['O2', 'An open ESS', 'lines, reasons, replenishment, sign, submit'],
     ['O3', 'An open Audit', 'count, quantities, submit']].forEach(([id, t, s], i) =>
      d.node(id, ox + 10 + obw / 2 + i * (obw + 8), oy, obw, 62, t, s, 'small'));
    // when the phone reconnects (stacked)
    const sx = ox + ow + 104, sw = 184;
    d.panel('sync', sx, py, sw, ph, 'When the phone reconnects');
    d.node('Y1', sx + sw / 2, py + 22 + 13, sw - 20, 26, 'Changes upload in order', '', 'small');
    d.node('Y2', sx + sw / 2, py + 22 + 26 + 6 + 25, sw - 20, 50, 'Same checks as online', 'Submitted Offline · Started Offline', 'small');
    // online only (3 x 2)
    const nx = sx + sw + 14, nw = W - 10 - nx, nbw = (nw - 36) / 3;
    d.panel('on', nx, py, nw, ph, 'Online only');
    const n1 = py + 22 + 19, n2 = py + 22 + 38 + 7 + 19;
    const col = (c) => nx + 10 + nbw / 2 + c * (nbw + 8);
    d.node('N1', col(0), n1, nbw, 38, 'New ESS', 'co-owners', 'small');
    d.node('N2', col(1), n1, nbw, 38, 'My Inventory', '', 'small');
    d.node('N5', col(2), n1, nbw, 38, 'Hospital Inventory', '', 'small');
    d.node('N6', col(0), n2, nbw, 38, 'My Delivery', '', 'small');
    d.node('N3', col(1), n2, nbw, 38, 'Back Office action', 'tally and Recon', 'small');
    d.node('N4', col(2), n2, nbw, 38, 'Create Audit', '', 'small');
    d.edge('OFF', 'SYNC', [[ox + ow, oy], [sx, oy]],
      { color: '#1F8078', label: 'drafts saved\non the phone', at: [ox + ow + 50, oy] });
    d.render();
  })();

  /* ============ Page 4: persona access map ============ */
  (function page3() {
    const d = new Diagram('dg3', W, 502, { allowedCrossings: 2 });
    const gx = 316, gw = 300, bx = gx + gw / 2, bw = 272;
    const rowY = i => 51 + 60 * (i - 1);
    d.group('data', gx, 0, gw, 446, 'Data');
    d.node('D1', bx, rowY(1), bw, 50, 'FIM hospitals', 'Northgate General, Lakeside Medical Center,<br>Maple Ridge Hospital', 'data');
    d.node('D2', bx, rowY(2), bw, 50, 'Shared accounts', 'Accusage, Allied Technologies, Plasmosis', 'data');
    d.node('D3', bx, rowY(3), bw, 50, 'Consignment stock', 'at those hospitals', 'data');
    d.node('D4', bx, rowY(4), bw, 50, 'Trunks', 'one per rep', 'data');
    d.node('D5', bx, rowY(5), bw, 50, 'ESSs', 'lines, PDF, Sent to SAP', 'data');
    d.node('D6', bx, rowY(6), bw, 50, 'Replenishment requests', 'My Delivery', 'data');
    d.node('D7', bx, rowY(7), bw, 50, 'Audits', 'counts, tally, report', 'data');
    const bl = bx - bw / 2, br = bx + bw / 2;

    // Territory Manager: left, one trunk at x=168
    d.node('TM', 75, rowY(4), 150, 56, 'Territory Manager', 'Tara Mendez', 'persona p-tm');
    const tmX = 168, tmL = ['owner', 'team, R', 'owner', 'own; teammates’, R', 'own, CE; co-owned, R', 'to own trunk, R', 'assigned, count'];
    tmL.forEach((lab, k) => {
      const i = k + 1, y = rowY(i);
      const pts = i === 4 ? [d.R('TM'), [bl, y]] : [d.R('TM'), [tmX, rowY(4)], [tmX, y], [bl, y]];
      d.edge('TM', 'D' + i, pts, { color: COL.tm, label: lab, at: [(tmX + gx) / 2, y] });
    });

    // Associate TM and Clinical Specialist: right, trunk at x=766, ports 11px above the row centre
    const frX = 766, frY = rowY(4) - 11;
    d.node('FR', 873, frY, 190, 62, 'Associate TM · Clinical Specialist', 'Alex Turner · Casey Shah', 'persona p-fr');
    const frL = ['own team’s hospital, R', 'team, R', 'team hospitals, R', 'own; TM’s, R', 'own, CE; co-owned, R', 'to own trunk, R', 'assigned, count'];
    frL.forEach((lab, k) => {
      const i = k + 1, y = rowY(i) - 11;
      const pts = i === 4 ? [d.L('FR'), [br, y]] : [d.L('FR'), [frX, frY], [frX, y], [br, y]];
      d.edge('FR', 'D' + i, pts, { color: COL.fr, label: lab, at: [(gx + gw + frX) / 2, y] });
    });

    // Back Office: bottom right, trunk at x=876, ports 11px below the row centre
    const boX = 876;
    d.node('BO', boX, 477, 150, 50, 'Back Office', 'Jordan Price', 'persona p-bo');
    [['D5', 'status, Discard'], ['D6', 'ship, receive'], ['D7', 'C, Recon']].forEach(([id, lab]) => {
      const y = d.nodes[id].y + 11;
      const hops = id === 'D7' ? [] : [[frX, y]];
      d.edge('BO', id, [d.T('BO'), [boX, y], [br, y]], { color: COL.bo, label: lab, at: [(frX + boX) / 2, y], hops, bus: 'BO' });
    });
    d.edge('BO', 'DATA', [d.L('BO'), [440, 477], [440, 446]], { color: COL.bo, dash: true, label: 'all, R', at: [640, 477], bus: 'BOd' });

    // Admin: shown, with no access arrows (sets things up, not part of the daily flow)
    d.node('AD', 115, 477, 230, 50, 'Admin (demo only)', 'Sets up users, teams and data; not part of the daily flow.', 'p-admin');
    d.render();
  })();

  window.__qa = () => ALL.flatMap(d => d.qa());
  window.__ready = true;
})();
