// Tabs on the Reichstag election results screen: Results / Map / Constituencies.
// The map and constituency figures are recomputed from the inputs the seat system stored (Q.ws_last_inputs),
// so they also work after loading a save. The map file (weimar_map.js, ~1.3 MB) loads only when a tab needs it.
(function (root) {
    // Map colours follow the game's; the BVP is a shade darker than its table colour so it stays visible when shaded.
    var COLORS = { spd: '#E3000F', kpd: '#700000', ddp: '#D3C24D', z: '#000000', bvp: '#4AA8CC', dvp: '#D5AC27', dnvp: '#3E88B3', nsdap: '#7A3C00',
        other: '#a0a0a0', sapd: '#9B2233', srpd: '#F4A460', dnf: '#003755', kvp: '#0087DC', lvp: '#FFCC00', dnef: '#BFC8CC' };
    var NAZI_COLORS = { nsdap_hitler: '#7A3C00', dsu: '#6A1E1E', nvf: '#142e20' };   // after a split: NSDAP/NSVP, DSU/DAP, NVF/DNRK
    // Minor parties inside Others (list id, label, map colour). Landvolk, WP and ASPD follow the game's colours
    // (a shade deeper for the map); the CSVD uses the game's Christian-Social purple so it isn't confused with the BVP.
    var MINOR = [['agr_cnblp', 'CNBLP', '#3FAE85'], ['wp', 'WP', '#9C7B4C'], ['csvd', 'CSVD', '#6D5298'],
        ['agr_dbp', 'DBP', '#7A8B2A'], ['agr_rlb', 'WBWB', '#8DBB45'], ['agr_slv', 'SLV', '#5FA37E'],
        ['dhp', 'DHP', '#1F6B45'], ['vrp', 'VRP', '#C2185B'], ['aspd', 'ASPD', '#fe9e00'], ['tiny', 'Splinter lists', '#a0a0a0']];
    var MINOR_IDS = MINOR.map(function (m) { return m[0]; });
    var BAV = { 24: 1, 25: 1, 26: 1 }, PFALZ = 27, PFALZ_BVP = 0.55;
    var SVG_NS = 'http://www.w3.org/2000/svg';
    var mapLoading = null;

    function partyList(Q) {
        var names = { spd: 'SPD', kpd: 'KPD', ddp: Q.ddp_name || 'DDP', z: Q.z_party_name || 'Z', bvp: 'BVP', dvp: 'DVP', dnvp: 'DNVP', nsdap: 'NSDAP',
            other: 'Others', sapd: Q.sapd_name || 'SAPD', srpd: 'SRPD', dnf: 'DNF', kvp: Q.dnvp_dvp_formed ? 'FKP' : 'KVP', lvp: 'LVP', dnef: 'DNEF' };
        var out = [];
        Q.parties.forEach(function (p) {
            if (p === 'other') return;
            var split = p === 'nsdap' && Q.ws_last_inputs && Q.ws_last_inputs.nsdapSplit;
            if (split) {   // the Nazi factions ran as their own lists
                var fnames = { nsdap_hitler: Q.nsdap_name || 'NSDAP', dsu: Q.dsu_name || 'DSU', nvf: Q.nvf_name || 'NVF' };
                split.factions.forEach(function (f) { if (f.share > 0) out.push({ id: f.id, label: fnames[f.id], color: NAZI_COLORS[f.id] }); });
                return;
            }
            out.push({ id: p, label: names[p] || p.toUpperCase(), color: p === 'sapd' ? (Q.sapd_color || COLORS.sapd) : (COLORS[p] || '#777777') });
            if (p === 'z') out.push({ id: 'bvp', label: 'BVP', color: COLORS.bvp });
        });
        return out;
    }
    // List ids from the seat system -> the parties shown on screen
    function toParty(list) { return list; }   // minor parties keep their own list ids
    function compute(Q) {
        var inp = JSON.parse(JSON.stringify(Q.ws_last_inputs)); inp.wantDistricts = true;
        var r = WeimarSeats.allocate(WEIMAR_SEATS_DATA, inp), dist = {};
        Object.keys(r.districts).forEach(function (id) {
            var c = WEIMAR_SEATS_DATA.districts[id].p[0][0], sh = {};
            Object.keys(r.districts[id]).forEach(function (l) {
                var v = r.districts[id][l], p = l;
                if (MINOR_IDS.indexOf(l) >= 0) { sh[l] = (sh[l] || 0) + v; sh.other = (sh.other || 0) + v; return; }   // a small list inside Others
                if (p === 'z' && BAV[c]) p = 'bvp';
                if (p === 'z' && +c === PFALZ) { sh.bvp = (sh.bvp || 0) + v * PFALZ_BVP; v *= 1 - PFALZ_BVP; }
                sh[p] = (sh[p] || 0) + v;
            });
            dist[id] = { shares: sh, c: c };
        });
        Object.keys(dist).forEach(function (id) {
            var sh = dist[id].shares;
            var order = Object.keys(sh).filter(function (k) { return k !== 'other'; }).sort(function (a, b) { return sh[b] - sh[a]; });
            dist[id].winner = order[0]; dist[id].margin = sh[order[0]] - (sh[order[1]] || 0);
        });
        var cons = {};
        Object.keys(r.cons).forEach(function (c) {
            var row = r.cons[c], tot = 0, sh = {}, seats = {};
            Object.keys(row).forEach(function (l) { tot += row[l]; });
            Object.keys(row).forEach(function (l) { var v = row[l] / tot * 100; sh[l] = (sh[l] || 0) + v; if (MINOR_IDS.indexOf(l) >= 0) sh.other = (sh.other || 0) + v; });
            Object.keys((r.byCons || {})[c] || {}).forEach(function (l) { var p = toParty(l); seats[p] = (seats[p] || 0) + r.byCons[c][l]; });
            cons[c] = { shares: sh, seats: seats };
        });
        var pooled = {}; Object.keys(r.pooled || {}).forEach(function (l) { var p = toParty(l); pooled[p] = (pooled[p] || 0) + r.pooled[l]; });
        var natMinor = {}; Object.keys(r.cons).forEach(function (c) { MINOR_IDS.forEach(function (l) { if (r.cons[c][l] > 0) natMinor[l] = (natMinor[l] || 0) + r.cons[c][l]; }); });
        var natVotes = {}, natTot = 0, national = {};   // national vote shares, for the big ring of the vote-share view
        Object.keys(r.cons).forEach(function (c) { Object.keys(r.cons[c]).forEach(function (l) { natVotes[l] = (natVotes[l] || 0) + r.cons[c][l]; natTot += r.cons[c][l]; }); });
        Object.keys(natVotes).forEach(function (l) { national[l] = natVotes[l] / natTot * 100; if (MINOR_IDS.indexOf(l) >= 0) national.other = (national.other || 0) + national[l]; });
        return { districts: dist, cons: cons, pooled: pooled, total: r.total, minors: natMinor, national: national };
    }
    function consWinner(cc) {
        return Object.keys(cc.shares).filter(function (k) { return k !== 'other'; }).sort(function (a, b) { return cc.shares[b] - cc.shares[a]; })[0];
    }
    function shade(color, value) {
        var strength = 0.38 + 0.62 * Math.min(Math.max(value, 0) / 40, 1);
        return '#' + [1, 3, 5].map(function (i) { return Math.round(255 + (parseInt(color.slice(i, i + 2), 16) - 255) * strength).toString(16).padStart(2, '0'); }).join('');
    }
    function el(tag, css, text) { var n = document.createElement(tag); if (css) n.style.cssText = css; if (text !== undefined) n.textContent = text; return n; }
    function svgEl(tag, attrs, parent, text) {
        var n = document.createElementNS(SVG_NS, tag);
        Object.keys(attrs).forEach(function (k) { n.setAttribute(k, attrs[k]); });
        if (text !== undefined) n.textContent = text; parent.appendChild(n); return n;
    }
    function loadMap(cb) {
        if (typeof WEIMAR_MAP !== 'undefined') { cb(); return; }
        if (!mapLoading) {
            mapLoading = [];
            var s = document.createElement('script'); s.src = 'weimar_map.js';
            s.onload = function () { var l = mapLoading; mapLoading = null; l.forEach(function (f) { f(); }); };
            s.onerror = function () { var l = mapLoading; mapLoading = null; l.forEach(function (f) { f(new Error('map')); }); };
            document.head.appendChild(s);
        }
        mapLoading.push(cb);
    }

    function buildMap(panel, Q, R, parties) {
        var byId = {}; parties.forEach(function (p) { byId[p.id] = p; });
        var controls = el('div', 'display:flex;flex-wrap:wrap;gap:0.4em;align-items:center;margin:0.5em 0;');
        var select = el('select', 'font-size:0.9em;max-width:100%;');
        var addOpt = function (parent, v, t) { var opt = el('option', '', t); opt.value = v; parent.appendChild(opt); };
        addOpt(select, 'seats', 'Seats won in each constituency'); addOpt(select, 'votes', 'Vote share in each constituency');
        addOpt(select, 'winner', 'Leading party');
        var gMain = document.createElement('optgroup'); gMain.label = 'Party vote share'; select.appendChild(gMain);
        parties.filter(function (p) { return !p.minor; }).forEach(function (p) { addOpt(gMain, p.id, p.label); });
        var gMinor = document.createElement('optgroup'); gMinor.label = 'Minor parties'; select.appendChild(gMinor);
        addOpt(gMinor, 'other', 'Others combined');
        parties.filter(function (p) { return p.minor; }).forEach(function (p) { addOpt(gMinor, p.id, p.label); });
        select.value = 'winner';
        var btn = function (t, title) { var b = el('button', 'min-width:2em;', t); b.type = 'button'; b.title = title; return b; };
        var zin = btn('+', 'Zoom in'), zout = btn('−', 'Zoom out'), zreset = btn('Reset', 'Show all of Germany');
        controls.appendChild(select); controls.appendChild(zin); controls.appendChild(zout); controls.appendChild(zreset);
        var viewport = el('div', 'position:relative;width:100%;aspect-ratio:18815/14797;overflow:hidden;border:1px solid #bbb;background:#f4f6f7;touch-action:none;cursor:grab;');
        viewport.innerHTML = WEIMAR_MAP.svg;
        var svg = viewport.querySelector('svg'); svg.setAttribute('width', '100%'); svg.setAttribute('height', '100%'); svg.style.display = 'block';
        var ORIG = [0, 0, 18815.812, 14796.842], view = ORIG.slice();
        var overlay = svgEl('g', { id: 'ws_seat_overlay' }, svg);
        var caption = el('div', 'font-size:0.8em;opacity:0.8;margin:0.3em 0;');
        var detail = el('div', 'margin:0.5em 0;min-height:3em;');
        panel.appendChild(controls); panel.appendChild(viewport); panel.appendChild(caption); panel.appendChild(detail);
        panel.appendChild(el('div', 'font-size:0.75em;opacity:0.7;margin-top:0.5em;', 'District figures are the seat system\'s estimate of where the votes went; seats depend only on each constituency\'s total. Map: Erinthecute, "1928 German federal election by District", Wikimedia Commons, CC BY-SA 4.0 (adapted).'));

        function apply() { svg.setAttribute('viewBox', view.join(' ')); }
        function zoom(f, cx, cy) {
            cx = cx === undefined ? view[0] + view[2] / 2 : cx; cy = cy === undefined ? view[1] + view[3] / 2 : cy;
            var w = Math.min(ORIG[2], Math.max(ORIG[2] / 12, view[2] * f)), h = w * ORIG[3] / ORIG[2];
            view = [cx - (cx - view[0]) * w / view[2], cy - (cy - view[1]) * h / view[3], w, h]; clamp(); apply();
        }
        function clamp() { view[0] = Math.min(Math.max(view[0], ORIG[0] - view[2] * 0.25), ORIG[2] - view[2] * 0.75); view[1] = Math.min(Math.max(view[1], ORIG[1] - view[3] * 0.25), ORIG[3] - view[3] * 0.75); }
        zin.onclick = function () { zoom(0.7); }; zout.onclick = function () { zoom(1 / 0.7); }; zreset.onclick = function () { view = ORIG.slice(); apply(); };
        viewport.addEventListener('wheel', function (e) { e.preventDefault(); var b = viewport.getBoundingClientRect(); zoom(e.deltaY < 0 ? 0.8 : 1.25, view[0] + (e.clientX - b.left) / b.width * view[2], view[1] + (e.clientY - b.top) / b.height * view[3]); }, { passive: false });
        var drag = null, moved = false;
        viewport.addEventListener('pointerdown', function (e) { drag = { x: e.clientX, y: e.clientY, v: view.slice() }; moved = false; });
        viewport.addEventListener('pointermove', function (e) {
            if (!drag) return; var dx = e.clientX - drag.x, dy = e.clientY - drag.y; moved = moved || Math.abs(dx) + Math.abs(dy) > 5;
            if (!moved) return;
            view[0] = drag.v[0] - dx / viewport.clientWidth * view[2]; view[1] = drag.v[1] - dy / viewport.clientHeight * view[3]; clamp(); apply();
        });
        viewport.addEventListener('pointerup', function (e) { if (!moved) showDetail(document.elementFromPoint(e.clientX, e.clientY)); drag = null; });
        viewport.addEventListener('pointerleave', function () { drag = null; });

        function bars(values, total, isSeats) {
            var box = el('div');
            parties.slice().sort(function (a, b) { return (values[b.id] || 0) - (values[a.id] || 0); }).forEach(function (p) {
                var v = values[p.id] || 0; if (!v || (!isSeats && v < 0.05)) return;
                var row = el('div', 'display:flex;align-items:center;gap:0.4em;font-size:0.85em;margin:0.1em 0;');
                var name = el('span', 'width:8.5em;'), sw = el('span', 'display:inline-block;width:0.8em;height:0.8em;margin-right:0.3em;background:' + p.color + ';');
                name.appendChild(sw); name.appendChild(document.createTextNode(p.label));
                var track = el('span', 'flex:1;height:0.6em;background:#e3e6e8;position:relative;'), fill = el('span', 'position:absolute;left:0;top:0;bottom:0;background:' + p.color + ';width:' + Math.min(100, isSeats ? v / (total || 1) * 100 : v) + '%;');
                track.appendChild(fill);
                row.appendChild(name); row.appendChild(track); row.appendChild(el('span', 'width:3.5em;text-align:right;', isSeats ? String(v) : v.toFixed(1) + '%'));
                box.appendChild(row);
            });
            return box;
        }
        function showDetail(target) {
            if (!target || !target.closest) return;
            detail.innerHTML = '';
            var ring = target.closest('[data-ws-cons]');
            if (ring && select.value === 'votes') {   // vote-share ring: that constituency's (or the country's) votes, then its seats
                var vid = ring.getAttribute('data-ws-cons'), vm = WEIMAR_MAP.markers.filter(function (x) { return x.id === vid; })[0];
                var vsh = vid === 'national' ? R.national : (R.cons[vid] || {}).shares || {}, vseats = markerSeats(vid);
                var vn = Object.keys(vseats).reduce(function (s, k) { return s + vseats[k]; }, 0);
                detail.appendChild(el('div', 'font-weight:bold;', vid === 'national' ? 'Germany' : vm.labels[0].text));
                detail.appendChild(el('div', 'font-size:0.8em;opacity:0.8;', 'Vote share' + (vid === 'national' ? ' nationally' : ' in this constituency')));
                detail.appendChild(bars(vsh, 100, false));
                detail.appendChild(el('div', 'font-size:0.8em;opacity:0.8;margin-top:0.5em;', vn + (vid === 'national' ? ' seats in the Reichstag' : ' seats won directly in this constituency (60,000 votes each)')));
                detail.appendChild(bars(vseats, vn, true)); return;
            }
            if (ring) {
                var id = ring.getAttribute('data-ws-cons'), seats = id === 'national' ? R.pooled : (R.cons[id] || {}).seats || {};
                var n = Object.keys(seats).reduce(function (s, k) { return s + seats[k]; }, 0);
                var m = WEIMAR_MAP.markers.filter(function (x) { return x.id === id; })[0];
                detail.appendChild(el('div', 'font-weight:bold;', id === 'national' ? 'Pooled seats' : m.labels[0].text));
                detail.appendChild(el('div', 'font-size:0.8em;opacity:0.8;', n + ' seats · ' + (id === 'national' ? 'won from leftover votes in the regional associations and on the Reich list' : 'won directly in this constituency (60,000 votes each)')));
                detail.appendChild(bars(seats, n, true)); return;
            }
            var path = target.closest('[data-district]');
            if (path && (select.value === 'seats' || select.value === 'votes')) {   // constituency area: its vote shares
                var cid = WEIMAR_SEATS_DATA.districts[path.getAttribute('data-district')].p[0][0], cc = R.cons[cid];
                var mk = WEIMAR_MAP.markers.filter(function (x) { return x.id === String(cid); })[0];
                if (!cc || !mk) return;
                var w = consWinner(cc);
                detail.appendChild(el('div', 'font-weight:bold;', mk.labels[0].text));
                detail.appendChild(el('div', 'font-size:0.8em;opacity:0.8;', (byId[w] || { label: w }).label + ' leads with ' + (cc.shares[w] || 0).toFixed(1) + '% · tap its ring for ' + (select.value === 'votes' ? 'its seats' : 'the seats')));
                detail.appendChild(bars(cc.shares, 100, false));
                return;
            }
            if (path && select.value !== 'seats' && select.value !== 'votes') {
                var d = R.districts[path.getAttribute('data-district')], nm = WEIMAR_MAP.names[path.getAttribute('data-district')] || ['', ''];
                if (!d) return;
                detail.appendChild(el('div', 'font-weight:bold;', nm[0]));
                detail.appendChild(el('div', 'font-size:0.8em;opacity:0.8;', nm[1] + ' · ' + (byId[d.winner] || { label: d.winner }).label + ' leads by ' + d.margin.toFixed(1) + ' points'));
                detail.appendChild(bars(d.shares, 100, false));
            }
        }
        // Seats shown in the middle of a ring: the constituency's directly won seats; for the big ring, the pooled seats
        // (seat view) or the whole Reichstag (vote-share view).
        function markerSeats(id) {
            if (id !== 'national') return (R.cons[id] || {}).seats || {};
            if (select.value !== 'votes') return R.pooled;
            var all = {};
            [R.pooled].concat(Object.keys(R.cons).map(function (c) { return R.cons[c].seats || {}; })).forEach(function (s) {
                Object.keys(s).forEach(function (k) { all[k] = (all[k] || 0) + s[k]; });
            });
            return all;
        }
        // One ring per constituency. Seat view: a pie of the seats won. Vote-share view: a ring of each party's vote share.
        function drawMarkers(votes) {
            while (overlay.firstChild) overlay.removeChild(overlay.firstChild);
            WEIMAR_MAP.markers.forEach(function (mk) {
                var seats = markerSeats(mk.id);
                var n = Object.keys(seats).reduce(function (s, k) { return s + seats[k]; }, 0), x = mk.x, y = mk.y, r = mk.radius;
                var g = svgEl('g', { 'data-ws-cons': mk.id, style: 'cursor:pointer' }, overlay);
                svgEl('circle', { cx: x, cy: y, r: r + 28, fill: '#e0e5e9', stroke: '#66727c', 'stroke-width': 13 }, g);
                var vals = seats, total = n;
                if (votes) {
                    vals = {}; total = 0;
                    var sh = mk.id === 'national' ? R.national : (R.cons[mk.id] || {}).shares || {};
                    parties.forEach(function (p) { if (sh[p.id] > 0) { vals[p.id] = sh[p.id]; total += sh[p.id]; } });
                }
                var a = -Math.PI / 2, ri = r * 0.6, pt = function (rad, ang) { return (x + rad * Math.cos(ang)) + ',' + (y + rad * Math.sin(ang)); };
                parties.forEach(function (p) {
                    var v = vals[p.id]; if (!v || !total) return;
                    var e = a + 2 * Math.PI * v / total, big = e - a > Math.PI ? 1 : 0;
                    if (v >= total - 1e-9) svgEl('circle', { cx: x, cy: y, r: r, fill: p.color }, g);
                    else if (votes) svgEl('path', { d: 'M' + pt(r, a) + ' A' + r + ',' + r + ' 0 ' + big + ',1 ' + pt(r, e) + ' L' + pt(ri, e) + ' A' + ri + ',' + ri + ' 0 ' + big + ',0 ' + pt(ri, a) + ' Z', fill: p.color }, g);
                    else svgEl('path', { d: 'M' + x + ',' + y + ' L' + pt(r, a) + ' A' + r + ',' + r + ' 0 ' + big + ',1 ' + pt(r, e) + ' Z', fill: p.color }, g);
                    a = e;
                });
                svgEl('circle', { cx: x, cy: y, r: ri, fill: 'white' }, g);
                svgEl('text', { x: x, y: y + r * 0.15, 'text-anchor': 'middle', 'font-family': 'Arial,sans-serif', 'font-size': r * 0.48, 'font-weight': 650, fill: '#25313a', 'pointer-events': 'none' }, g, String(n));
                mk.labels.forEach(function (lb) {
                    svgEl('text', { x: lb.x, y: lb.y, 'text-anchor': lb.anchor, 'font-family': 'Arial,sans-serif', 'font-size': mk.id === 'national' ? 205 : 145, 'font-weight': 600, fill: '#28363f', stroke: '#fff', 'stroke-width': 37, 'paint-order': 'stroke', 'stroke-linejoin': 'round', 'pointer-events': 'none' }, g, mk.id === 'national' ? (votes ? 'Germany' : 'Pooled seats') : lb.text);
                });
            });
        }
        function paint() {
            var mode = select.value, seats = mode === 'seats' || mode === 'votes';
            overlay.style.display = seats ? 'inline' : 'none';
            if (seats && overlay.getAttribute('data-mode') !== mode) { drawMarkers(mode === 'votes'); overlay.setAttribute('data-mode', mode); }
            svg.querySelectorAll('[data-district]').forEach(function (p) {
                p.style.pointerEvents = 'auto';
                var id = p.getAttribute('data-district'), d = R.districts[id];
                if (p.getAttribute('data-ws-stroke') === null) p.setAttribute('data-ws-stroke', p.style.stroke || '');
                p.style.stroke = p.getAttribute('data-ws-stroke');
                if (seats) {   // constituency colour: leading party, darker for a higher vote share
                    var cc = R.cons[(WEIMAR_SEATS_DATA.districts[id] || { p: [[0]] }).p[0][0]];
                    if (!cc) { p.style.fill = '#d1d6d9'; return; }
                    var w = consWinner(cc);
                    p.style.fill = shade((byId[w] || { color: '#777777' }).color, ((cc.shares[w] || 0) - 15) * 40 / 45);
                    p.style.stroke = p.style.fill;   // hide the district lines inside the constituency
                    return;
                }
                if (!d) { p.style.fill = '#d1d6d9'; return; }
                if (mode === 'winner') p.style.fill = shade((byId[d.winner] || { color: '#777777' }).color, d.margin * 1.5);
                else if (mode === 'other') p.style.fill = shade('#808080', (d.shares.other || 0) * 2);
                else p.style.fill = shade(byId[mode].color, (d.shares[mode] || 0) * (byId[mode].minor ? 4 : 1));
            });
            caption.textContent = mode === 'votes' ? 'Constituencies are coloured by their leading party, darker for a higher vote share. Each ring shows the parties\' vote shares in that constituency, with the seats won there in the middle; the large ring shows the national vote and all Reichstag seats. Tap an area or a ring for the figures.'
                : seats ? 'Constituencies are coloured by their leading party, darker for a higher vote share. Each ring shows the seats won directly in that constituency; the large ring shows seats won from pooled leftover votes. Tap an area for its votes or a ring for its seats.'
                : mode === 'winner' ? 'Darker shades mean a bigger lead. Tap a district for every party\'s share.'
                : mode === 'other' ? 'Darker shades mean higher support for all minor parties together (full colour at 20%). Tap a district for details.'
                : (byId[mode] && byId[mode].minor) ? 'Darker shades mean higher support (full colour at 10%). Tap a district for details.'
                : 'Darker shades mean higher support (full colour at 40%). Tap a district for details.';
            detail.innerHTML = '';
        }
        select.onchange = paint;
        apply(); paint();
    }

    function buildConstituencies(panel, Q, R, parties) {
        var wrap = el('div', 'overflow-x:auto;max-width:100%;');
        var t = el('table', 'border-collapse:collapse;font-size:0.8em;white-space:nowrap;');
        var head = el('tr'); head.appendChild(el('th', 'text-align:left;padding:0.2em 0.4em;', 'Constituency'));
        var cols = parties.filter(function (p) { return !p.minor; }).concat([{ id: 'other', label: 'Others', color: '#808080' }]);
        cols.forEach(function (p) { var th = el('th', 'padding:0.2em 0.4em;color:' + (p.id === 'z' ? 'inherit' : p.color) + ';', p.label); head.appendChild(th); });
        head.appendChild(el('th', 'padding:0.2em 0.4em;', 'Seats won here'));
        t.appendChild(head);
        WEIMAR_MAP.markers.filter(function (m) { return m.id !== 'national'; }).forEach(function (m) {
            var c = R.cons[m.id]; if (!c) return;
            var tr = el('tr', 'border-top:1px solid #ccc;'); tr.appendChild(el('td', 'padding:0.2em 0.4em;', m.labels[0].text));
            var top = cols.slice().sort(function (a, b) { return (c.shares[b.id] || 0) - (c.shares[a.id] || 0); })[0];
            cols.forEach(function (p) { var v = c.shares[p.id] || 0; tr.appendChild(el('td', 'text-align:right;padding:0.2em 0.4em;' + (p === top ? 'font-weight:bold;' : ''), v >= 0.05 ? v.toFixed(1) : '–')); });
            var s = parties.filter(function (p) { return c.seats[p.id]; }).map(function (p) { return p.label + ' ' + c.seats[p.id]; }).join(', ');
            tr.appendChild(el('td', 'padding:0.2em 0.4em;', s || '–'));
            t.appendChild(tr);
        });
        var tr = el('tr', 'border-top:2px solid #999;'); tr.appendChild(el('td', 'padding:0.2em 0.4em;', 'Pooled seats (associations + Reich list)'));
        cols.forEach(function () { tr.appendChild(el('td')); });
        tr.appendChild(el('td', 'padding:0.2em 0.4em;', parties.filter(function (p) { return R.pooled[p.id]; }).map(function (p) { return p.label + ' ' + R.pooled[p.id]; }).join(', ') || '–'));
        t.appendChild(tr);
        wrap.appendChild(t); panel.appendChild(wrap);
        panel.appendChild(el('div', 'font-size:0.75em;opacity:0.7;margin-top:0.5em;', 'Vote shares in %. Each constituency elects one deputy per 60,000 votes; the leftover votes are pooled in regional associations and then on the Reich list (total ' + R.total + ' seats).'));
    }

    // Results table: the Others row opens to show each minor party's votes and seats.
    function addOthersBreakdown(panel, Q) {
        if (!Q.ws_minor) return;
        var row = null;
        Array.prototype.forEach.call(panel.querySelectorAll('tr'), function (tr) { var td = tr.querySelector('td'); if (!row && td && /Others:/.test(td.textContent)) row = tr; });
        if (!row) return;
        var prev = Q.ws_minor_prev, rows = [];
        var change = function (now, before) {
            if (!prev) return '';
            var d = Math.round((now - (before || 0)) * 10) / 10;
            return '<img src="img/' + (d > 0 ? 'arrowup' : d < 0 ? 'arrowdown' : 'steady') + '.png"> ' + Math.abs(d).toFixed(1);
        };
        MINOR.filter(function (m) { return Q.ws_minor[m[0]] && Q.ws_minor[m[0]][0] >= 0.05; })
            .sort(function (a, b) { return Q.ws_minor[b[0]][0] - Q.ws_minor[a[0]][0]; })
            .forEach(function (m) {
                var v = Q.ws_minor[m[0]], pv = prev && prev[m[0]] ? prev[m[0]] : [0, 0];
                var tr = document.createElement('tr'); tr.style.display = 'none'; tr.style.fontSize = '0.85em';
                tr.innerHTML = '<td style="padding-left:1.4em;"><div class="box" style="background-color:' + m[2] + '"> </div> ' + m[1] + '</td>' +
                    '<td>' + v[0] + '%</td><td>' + change(v[0], pv[0]) + '</td><td>' + v[1] + '%</td><td>' + change(v[1], pv[1]) + '</td>';
                rows.push(tr);
            });
        if (!rows.length) return;
        var after = row; rows.forEach(function (tr) { after.parentNode.insertBefore(tr, after.nextSibling); after = tr; });
        var cell = row.querySelector('td'), arrow = document.createElement('span');
        arrow.textContent = '▸ '; arrow.style.cssText = 'font-size:0.8em;';
        var walker = cell.lastChild; cell.insertBefore(arrow, walker && walker.nodeType === 3 ? walker : null);
        row.style.cursor = 'pointer'; row.title = 'Show the minor parties';
        var open = false;
        row.addEventListener('click', function () {
            open = !open; arrow.textContent = open ? '▾ ' : '▸ ';
            rows.forEach(function (tr) { tr.style.display = open ? '' : 'none'; });
        });
    }

    // Results table: a Seats column (number of seats) after the seat share, and the total with the majority under the table.
    function addSeatCounts(panel, Q) {
        var n = Q.ws_total_seats;
        if (!(n > 0)) return;
        var table = null;
        Array.prototype.forEach.call(panel.querySelectorAll('table'), function (t) { if (!table && /Reichstag Seats/.test(t.textContent)) table = t; });
        if (!table) return;
        Array.prototype.forEach.call(table.querySelectorAll('tr'), function (tr) {
            var tds = tr.querySelectorAll('td');
            if (tds.length === 1 && tds[0].colSpan > 1) { tds[0].colSpan = tds[0].colSpan + 1; return; }   // separator rows
            if (tds.length < 4) return;
            var cell = document.createElement('td'), txt = tds[3].textContent;
            if (/Reichstag Seats/.test(txt)) cell.textContent = 'Seats';
            else { var pct = parseFloat(txt.replace(/[^0-9.\-]/g, '')); if (!isNaN(pct)) cell.textContent = Math.round(pct * n / 100); }
            if (tds[3].querySelector('b, strong')) cell.style.fontWeight = 'bold';
            tr.insertBefore(cell, tds[3].nextSibling);
        });
        var line = el('div', 'margin:0.5em 0;', 'Total: ' + n + ' seats · ' + (Math.floor(n / 2) + 1) + ' needed for a majority');
        table.parentNode.insertBefore(line, table.nextSibling);
    }

    function weimarResultsTabs(Q) {
        if (!Q || !Q.weimar_seats_used || !Q.ws_last_inputs || typeof WeimarSeats === 'undefined') return;
        var content = document.getElementById('content'), chart = document.getElementById('reichstag');
        if (!content || !chart || content.querySelector('.ws-tabs')) return;
        // The results block: from the "Election results" heading (or the chart) to the end of the page content
        var start = chart; while (start.parentNode && start.parentNode !== content) start = start.parentNode;
        var prev = start.previousElementSibling;
        if (prev && /^H\d$/.test(prev.tagName)) start = prev;
        var bar = el('div', 'display:flex;gap:0.3em;margin:0.5em 0;flex-wrap:wrap;'); bar.className = 'ws-tabs';
        var results = el('div'), mapPanel = el('div', 'display:none;'), consPanel = el('div', 'display:none;');
        content.insertBefore(bar, start);
        var node = start;
        while (node) { var next = node.nextSibling; if (node.classList && node.classList.contains('choices')) break; results.appendChild(node); node = next; }
        bar.parentNode.insertBefore(consPanel, bar.nextSibling);
        bar.parentNode.insertBefore(mapPanel, bar.nextSibling);
        bar.parentNode.insertBefore(results, bar.nextSibling);
        try { addOthersBreakdown(results, Q); } catch (e) { if (root.console) console.log(e); }
        try { addSeatCounts(results, Q); } catch (e) { if (root.console) console.log(e); }
        var parties = partyList(Q), R = null, built = {};
        var panels = { results: results, map: mapPanel, cons: consPanel }, buttons = {};
        function show(which) {
            Object.keys(panels).forEach(function (k) { panels[k].style.display = k === which ? '' : 'none'; buttons[k].style.fontWeight = k === which ? 'bold' : 'normal'; buttons[k].style.borderBottom = k === which ? '2px solid currentColor' : '2px solid transparent'; });
            if (which === 'results' || built[which]) return;
            panels[which].textContent = 'Loading…';
            loadMap(function (err) {
                panels[which].textContent = '';
                if (err) { panels[which].textContent = 'The map could not be loaded.'; return; }
                try {
                    if (!R) {
                        R = compute(Q);
                        MINOR.forEach(function (m) { if (R.minors[m[0]] > 0) parties.push({ id: m[0], label: m[1], color: m[2], minor: true }); });
                    }
                    if (which === 'map') buildMap(mapPanel, Q, R, parties); else buildConstituencies(consPanel, Q, R, parties);
                    built[which] = true;
                } catch (e) { panels[which].textContent = 'The map could not be drawn.'; if (root.console) console.log(e); }
            });
        }
        [['results', 'Results'], ['map', 'Map'], ['cons', 'Constituencies']].forEach(function (t) {
            var b = el('button', 'background:none;border:none;padding:0.3em 0.8em;cursor:pointer;font:inherit;color:inherit;', t[1]); b.type = 'button';
            b.onclick = function () { show(t[0]); }; buttons[t[0]] = b; bar.appendChild(b);
        });
        show('results');
    }
    root.weimarResultsTabs = weimarResultsTabs;
    root.weimarResultsCompute = compute;   // for testing
})(typeof window !== 'undefined' ? window : globalThis);
