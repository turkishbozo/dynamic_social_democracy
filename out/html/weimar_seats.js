// Weimar Reichstag seats from the game's voter groups.
// 1. Each party's national vote is spread over 1,062 districts by who lives there (1925 census, in the game's
//    voter groups) and the party's regional pull, fitted on the real county results (Falter & Hänisch, GESIS
//    ZA8013): a 1928 pull that fades into a post-1930 pull (1930/1932/1933) as the NSDAP grows from 3% to 25%.
//    National totals always equal the game's vote shares.
// 2. Others is the sum of the real small lists (Landvolk, Landbund, Saxon Landvolk, Farmers' Party, Guelphs, WP,
//    VRP, CSVD, ASPD, splinters). The game keeps each list's share of Others in every voter group (Q.other_mix);
//    each list is spread with its own map, fitted on the same county results (the ASPD borrows the SPD's).
// 3. Seats follow the Reichswahlgesetz: 60,000 votes per seat in each constituency, remainders pooled in
//    constituency associations, then the Reich list (capped at the party's regional seats).
//    Joint lists pool their remainders.
(function (root) {
    var CLASSES = ['workers', 'new_middle', 'old_middle', 'rural', 'unemployed', 'catholics'];
    var QUOTA = 60000;
    var BAV_CONS = { 24: 1, 25: 1, 26: 1 }, PFALZ = 27, PFALZ_BVP = 0.55, BAVARIA = { 24: 1, 25: 1, 26: 1, 27: 1 };
    var LIST_KEYS = { aspd: ['spd'] };   // lists with no map of their own borrow a main party's
    var NAZI_FACTIONS = { nsdap_hitler: 1, dsu: 1, nvf: 1 };   // the NSDAP's lists after a split (their seats add up to the game's NSDAP)
    var OTHER_PARTS = [
        { id: 'R', classes: ['rural'] },
        { id: 'M', classes: ['new_middle', 'old_middle'] },
        { id: 'W', classes: ['workers'] },
        { id: 'X', classes: ['unemployed', 'catholics'] }
    ];

    // Which historical parties a game party takes its regional pull from.
    function geoKeys(p, f) {
        switch (p) {
            case 'spd': return ['spd'];
            case 'kpd': return ['kpd'];
            case 'z': return ['z'];   // a CVP's gains beyond the old Centre are mapped separately (inp.zSplit)
            case 'ddp': return ['ddp'];
            case 'dvp': return ['dvp'];
            case 'dnvp': return ['dnvp'];
            case 'nsdap': return ['nsdap'];
            case 'lvp': return ['ddp', 'dvp'];
            case 'kvp': return f.dnvp_dvp_formed ? ['dvp', 'dnvp'] : ['dnvp'];   // before the FKP, split by origin (inp.kvpSplit)
            case 'dnf': return ['dnvp'];
            case 'sapd': return ['spd', 'kpd'];
            case 'srpd': return ['spd'];
            default: return [];   // DNEF and anything new: voter groups only
        }
    }
    function mean(keys, get) {
        var s = 0, n = 0;
        keys.forEach(function (k) { var v = get(k); if (v !== undefined) { s += v; n++; } });
        return n ? s / n : 1;
    }

    // How far the map has moved from the 1928 pattern to the post-1930 one, by the NSDAP's national share
    // (its highest so far, so the switch never moves back). Two speeds for the NSDAP's own map:
    //  - areas catching up (East Prussia, Pomerania, Silesia...): half done at 8%, 75% at 18%, complete at 22%;
    //    the other parties' maps follow this curve too;
    //  - the 1928 head start fading (Franconia, Palatinate, Chemnitz-Zwickau...): half done at 8%, complete at 18%.
    // Sources: Prussian provincial elections of Nov 1929 (about 60% switched at roughly 5-8% nationally),
    // the 1930 Reichstag election, and Franconia's head start being gone by 1930 in both its Catholic and Protestant parts.
    function piecewise(points, n) {
        if (n <= points[0][0]) return 0;
        for (var k = 1; k < points.length; k++) {
            if (n <= points[k][0]) { var a = points[k - 1], b = points[k]; return a[1] + (b[1] - a[1]) * (n - a[0]) / (b[0] - a[0]); }
        }
        return 1;
    }
    function eraWeight(nsdapShare) { return piecewise([[3, 0], [8, 0.5], [18, 0.75], [22, 1]], nsdapShare || 0); }
    function headStartWeight(nsdapShare) { return piecewise([[3, 0], [8, 0.5], [18, 1]], nsdapShare || 0); }
    // ...and, for the NSDAP's own map only, by the date: its organisation spread across the country in 1929-31 whatever its
    // vote, so by the end of 1931 its map is the mass-party one even if it stayed small. Never ahead of the size-based switch
    // at the real election dates (Sept 1930: 0.75 / 1; July 1932: 1 / 1), so the history check is unchanged. Catching up:
    // 60% by the Prussian local elections of November 1929; the head start fades more slowly (Saxony lagged).
    function eraTimeWeight(t) { return t ? piecewise([[1928.33, 0], [1929.83, 0.6], [1930.67, 0.75], [1931.92, 1]], t) : 0; }
    function headStartTimeWeight(t) { return t ? piecewise([[1928.33, 0], [1930.67, 0.5], [1931.92, 1]], t) : 0; }
    // Average NSDAP change between the two maps (vote-weighted), so "catching up" and "head start" are measured against the country
    var meanShiftCache = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
    function meanNsdapShift(data, ni) {
        if (meanShiftCache && meanShiftCache.has(data)) return meanShiftCache.get(data);
        var sw = 0, sd = 0;
        Object.keys(data.districts).forEach(function (id) {
            var d = data.districts[id];
            sw += d.v; sd += d.v * (Math.log(Math.max(d.pullPost[ni], 1e-9)) - Math.log(Math.max(d.pull28[ni], 1e-9)));
        });
        var m = sw ? sd / sw : 0;
        if (meanShiftCache) meanShiftCache.set(data, m);
        return m;
    }

    // Spread national shares over districts; returns votes per constituency per list.
    function project(data, inp) {
        var unemp = Math.max(0, Math.min(99, inp.unemployment || 0));
        var districts = data.districts, ids = Object.keys(districts), lists = [];
        var V = 0; ids.forEach(function (id) { V += districts[id].v; });
        Object.keys(inp.national).forEach(function (p) {
            var share = inp.national[p] || 0; if (share <= 0) return;
            var sup = inp.support[p] || CLASSES.map(function () { return 1; });
            if (p === 'other') {
                // Others is the sum of the minor lists: each list holds a share of Others in every voter group
                // (inp.otherMix, list -> 6 shares; the shares of all lists add up to 1 in each group).
                var mix = inp.otherMix || data.otherMix28 || {};
                var lids = Object.keys(mix), contrib = lids.map(function (l) {
                    return CLASSES.reduce(function (s, c, ci) { return s + (inp.classWeights[c] || 0) * (sup[ci] || 0) * (mix[l][ci] || 0); }, 0);
                });
                var tot = contrib.reduce(function (a, b) { return a + b; }, 0);
                if (tot <= 0) return;
                lids.forEach(function (l, k) {
                    if (contrib[k] <= 0) return;
                    lists.push({ id: l, share: share * contrib[k] / tot, own: (data.lists || []).indexOf(l), keys: LIST_KEYS[l] || [],
                        support: CLASSES.map(function (c, ci) { return (sup[ci] || 0) * (mix[l][ci] || 0); }) });
                });
            } else if (p === 'z' && inp.zSplit) {
                // CVP (Stegerwald's reform, the rename, or a merger). Bavaria keeps exactly the BVP vote a plain Centre would get
                // (no CVP in Bavaria). Elsewhere, support up to the Centre's 1928 level in each voter group keeps the Centre's map,
                // and support above it is mapped like the parties it came from (zSplit.keys; none: by the voter mix only).
                var plain = project(data, Object.assign({}, inp, { zSplit: null, wantDistricts: false }));
                var bav = 0, all = 0;
                Object.keys(plain).forEach(function (c) {
                    Object.keys(plain[c]).forEach(function (l) { all += plain[c][l]; if (l === 'z' && BAVARIA[c]) bav += plain[c][l]; });
                });
                var bavShare = all > 0 ? bav / all * 100 : 0, rest = Math.max(0, share - bavShare);
                var start = inp.zSplit.start;
                var core = sup.map(function (s, ci) { return Math.min(s, start[ci]); });
                var gain = sup.map(function (s, ci) { return Math.max(0, s - start[ci]); });
                var wc = 0, wg = 0;   // the two parts' weight outside Bavaria
                ids.forEach(function (id) {
                    var d = districts[id]; if (BAVARIA[d.p[0][0]]) return;
                    CLASSES.forEach(function (c, ci) { var x = d.v * (c === 'unemployed' ? unemp : (d.w[c] || 0)); wc += x * core[ci]; wg += x * gain[ci]; });
                });
                if (bavShare > 0) lists.push({ id: 'z_bav', share: bavShare, keys: ['z'], support: sup, region: 'bavaria' });
                if (rest > 0 && wc + wg > 0) {
                    if (wc > 0) lists.push({ id: 'z', share: rest * wc / (wc + wg), keys: ['z'], support: core, region: 'not_bavaria' });
                    if (wg > 0) lists.push({ id: 'z_ext', share: rest * wg / (wc + wg), keys: inp.zSplit.keys || [], support: gain, region: 'not_bavaria' });
                }
            } else if (p === 'kvp' && inp.kvpSplit) {
                // KVP (before any merger with the DVP): support up to what it took from the DNVP when it formed keeps the DNVP's
                // map; support beyond that (moderate Protestant voters from the Landvolk, the WP and elsewhere) takes the DVP's map.
                // Checked on the real 1930 KVP: about as strong across Protestant Germany, weak in Catholic areas.
                var from = inp.kvpSplit.start;
                var kCore = sup.map(function (s, ci) { return Math.min(s, from[ci] || 0); });
                var kGain = sup.map(function (s, ci) { return Math.max(0, s - (from[ci] || 0)); });
                var kc = 0, kg = 0;
                ids.forEach(function (id) {
                    var d = districts[id];
                    CLASSES.forEach(function (c, ci) { var x = d.v * (c === 'unemployed' ? unemp : (d.w[c] || 0)); kc += x * kCore[ci]; kg += x * kGain[ci]; });
                });
                if (kc + kg > 0) {
                    if (kc > 0) lists.push({ id: 'kvp', share: share * kc / (kc + kg), keys: ['dnvp'], support: kCore });
                    if (kg > 0) lists.push({ id: 'kvp_ext', share: share * kg / (kc + kg), keys: ['dvp'], support: kGain });
                }
            } else {
                var keys = geoKeys(p, inp.flags || {});
                lists.push({ id: p, share: share, keys: keys, support: sup });
            }
        });
        var ts = lists.reduce(function (s, l) { return s + l.share; }, 0);
        lists.forEach(function (l) { l.share = l.share / ts * 100; });
        var nsdapLevel = Math.max(inp.national.nsdap || 0, inp.nsdapPeak || 0);
        var w = eraWeight(nsdapLevel), wHead = headStartWeight(nsdapLevel), slot = {};
        var wN = Math.max(w, eraTimeWeight(inp.date)), wHeadN = Math.max(wHead, headStartTimeWeight(inp.date));   // NSDAP's own map
        (data.parties || []).forEach(function (p, i) { slot[p] = i; });
        var ni = slot.nsdap, meanShift = ni === undefined ? 0 : meanNsdapShift(data, ni);
        var base = ids.map(function (id) {
            var d = districts[id];
            // the game's own weighting: four occupation groups (adding up to 100), plus the unemployed and the Catholics on top
            var cw = CLASSES.map(function (c) { return c === 'unemployed' ? unemp : (d.w[c] || 0); });
            var pull = d.pull28.map(function (x, i) {
                var a = Math.log(Math.max(x, 1e-9)), b = Math.log(Math.max(d.pullPost[i], 1e-9));
                if (i !== ni) return Math.exp((1 - w) * a + w * b);
                var shift = b - a - meanShift;   // > 0: catching up; < 0: losing its 1928 head start
                return Math.exp(a + wN * meanShift + (shift > 0 ? wN : wHeadN) * shift);
            });
            return lists.map(function (l) {
                var pts = 0; for (var c = 0; c < 6; c++) pts += cw[c] * l.support[c] / 100;
                if (l.own !== undefined && l.own >= 0) {
                    if (l.id === 'agr_dbp' && (inp.flags || {}).dbp_north_gone && !BAVARIA[d.p[0][0]]) return 0;   // only the Bavarian League is left
                    return pts * (d.lp[l.own] || 0);
                }
                if (l.region && (l.region === 'bavaria') !== !!BAVARIA[d.p[0][0]]) return 0;   // CVP split: Bavaria / the rest
                return pts * mean(l.keys, function (key) { return slot[key] === undefined ? undefined : pull[slot[key]]; });
            });
        });
        // Fit so the national totals come out exactly as the game's vote shares.
        var F = lists.map(function () { return 1; }), shares = [];
        for (var it = 0; it < 400; it++) {
            var totv = lists.map(function () { return 0; });
            shares = base.map(function (row, di) {
                var s = 0, k; for (k = 0; k < row.length; k++) s += row[k] * F[k];
                var out = new Array(row.length);
                for (k = 0; k < row.length; k++) { out[k] = s > 0 ? row[k] * F[k] / s : 0; totv[k] += out[k] * districts[ids[di]].v / V * 100; }
                return out;
            });
            var err = 0;
            for (var k = 0; k < lists.length; k++) { err = Math.max(err, Math.abs(totv[k] - lists[k].share)); if (totv[k] > 0) F[k] *= lists[k].share / totv[k]; }
            if (err < 1e-6) break;
        }
        // Nazi split (inp.nsdapSplit): the NSDAP's district votes, exactly as above, are divided among its factions by each
        // faction's voter groups, times a regional tilt (deportation paths), fitted so each faction's national share comes out
        // as the game's. The total Nazi vote in every district stays the same; each faction then runs as its own list.
        var kN = -1; lists.forEach(function (l, k) { if (l.id === 'nsdap') kN = k; });
        var fac = inp.nsdapSplit && kN >= 0 ? inp.nsdapSplit.factions.filter(function (f) { return f.share > 0; }) : [];
        if (fac.length) {
            var fTot = fac.reduce(function (s, f) { return s + f.share; }, 0), nShare = lists[kN].share;
            var target = fac.map(function (f) { return nShare * f.share / fTot; });
            var Wf = ids.map(function (id) {
                var d = districts[id], c = d.p[0][0];
                var cw = CLASSES.map(function (cl) { return cl === 'unemployed' ? unemp : (d.w[cl] || 0); });
                return fac.map(function (f) {
                    var pts = 0; for (var ci = 0; ci < 6; ci++) pts += cw[ci] * (f.support[ci] || 0) / 100;
                    return pts * ((f.region || {})[c] || 1);
                });
            });
            var G = fac.map(function () { return 1; }), X = [];
            for (var it2 = 0; it2 < 400; it2++) {
                var ft = fac.map(function () { return 0; });
                X = ids.map(function (id, di) {
                    var nd = shares[di][kN], s = 0, j;
                    for (j = 0; j < fac.length; j++) s += Wf[di][j] * G[j];
                    var row = fac.map(function (f, j2) { return s > 0 ? nd * Wf[di][j2] * G[j2] / s : 0; });
                    for (j = 0; j < fac.length; j++) ft[j] += row[j] * districts[id].v / V * 100;
                    return row;
                });
                var err2 = 0;
                for (var j3 = 0; j3 < fac.length; j3++) { err2 = Math.max(err2, Math.abs(ft[j3] - target[j3])); if (ft[j3] > 0) G[j3] *= target[j3] / ft[j3]; }
                if (err2 < 1e-6) break;
            }
            shares = shares.map(function (row, di) { var r = row.slice(); r.splice(kN, 1); return r.concat(X[di]); });
            lists.splice(kN, 1);
            fac.forEach(function (f, j) { lists.push({ id: f.id, share: target[j], keys: ['nsdap'], support: f.support }); });
        }
        if (inp.wantDistricts) {   // district vote shares (%) for the results map
            inp.districtShares = {};
            ids.forEach(function (id, di) {
                var o = {}; lists.forEach(function (l, k) { if (shares[di][k] > 0) { var own = l.id === 'kvp_ext' ? 'kvp' : l.id, to = (l.id === 'z_ext' || l.id === 'z_bav') ? 'z' : ((inp.merge || {})[own] || own); o[to] = (o[to] || 0) + shares[di][k] * 100; } });
                inp.districtShares[id] = o;
            });
        }
        var scale = inp.totalVotes / V, cons = {};
        ids.forEach(function (id, di) {
            districts[id].p.forEach(function (part) {
                var c = part[0]; cons[c] = cons[c] || {};
                lists.forEach(function (l, k) { cons[c][l.id] = (cons[c][l.id] || 0) + shares[di][k] * part[1] * scale; });
            });
        });
        return cons;
    }

    // Others -> the real small parties. parts: votes of the Others parts R/M/W/X in constituency c.
    function splitParts(data, c, parts, f) {
        var out = {};
        var add = function (list, v) { if (v > 0) out[list] = (out[list] || 0) + v; };
        var spread = function (v, fr) { if (!fr) { add('tiny', v); return; } Object.keys(fr).forEach(function (l) { add(l, v * fr[l]); }); };
        var f28 = data.frac28[c] || {};
        if (f.year <= 1929) {                       // up to 1929: the real 1928 make-up of each constituency's Others
            ['R', 'M', 'W', 'X'].forEach(function (g) { spread(parts[g] || 0, f28[g]); });
        } else {                                     // later: the game's own Landvolk / Economic Party / CSVD
            spread(parts.R || 0, data.agrComp[c] || { agr_cnblp: 1 });
            add('wp', parts.M || 0);
            if (f.aspd_other) add('aspd', parts.W || 0);
            else if (f.csvd_formed) add('csvd', parts.W || 0);
            else spread(parts.W || 0, f28.X);
            spread(parts.X || 0, f28.X);
        }
        return out;
    }
    function splitOthers(data, cons, f) {
        Object.keys(cons).forEach(function (c) {
            var row = cons[c], parts = {};
            OTHER_PARTS.forEach(function (p) { parts[p.id] = row['other_' + p.id] || 0; delete row['other_' + p.id]; });
            var lists = splitParts(data, c, parts, f);
            Object.keys(lists).forEach(function (l) { row[l] = (row[l] || 0) + lists[l]; });
        });
    }

    // Lists that merged run as one list (inp.merge: list -> list it joined).
    function mergeLists(cons, merge) {
        if (!merge) return;
        Object.keys(cons).forEach(function (c) {
            Object.keys(merge).forEach(function (from) {
                var to = merge[from]; if (!to || to === from || cons[c][from] === undefined) return;
                cons[c][to] = (cons[c][to] || 0) + cons[c][from]; delete cons[c][from];
            });
        });
    }

    function splitCatholic(cons) {
        Object.keys(cons).forEach(function (c) {
            var row = cons[c], z = row.z || 0;
            if (BAV_CONS[c]) { row.bvp = z; row.z = 0; }
            else if (+c === PFALZ) { row.bvp = z * PFALZ_BVP; row.z = z * (1 - PFALZ_BVP); }
        });
    }

    // Reichswahlgesetz 1924. connections: list -> group (joint lists pool their remainders).
    function weimar(cons, assoc, ineligible, connections) {
        connections = connections || {};
        var ids = {}; Object.keys(cons).forEach(function (c) { Object.keys(cons[c]).forEach(function (l) { ids[l] = 1; }); });
        var listIds = Object.keys(ids).filter(function (l) { return !ineligible[l]; });
        var res = {}; listIds.forEach(function (l) { res[l] = { direct: 0, assoc: 0, reich: 0, rem: 0 }; });
        var rows = [], byCons = {};
        Object.keys(cons).forEach(function (c) {
            listIds.forEach(function (l) {
                var v = Math.round(cons[c][l] || 0), d = Math.floor(v / QUOTA);
                res[l].direct += d;
                if (d) { byCons[c] = byCons[c] || {}; byCons[c][l] = d; }
                rows.push({ l: l, a: assoc[c], votes: v, rem: v - d * QUOTA });
            });
        });
        var groups = {};
        rows.forEach(function (r) { var key = r.a + '|' + (connections[r.l] || r.l); (groups[key] = groups[key] || []).push(r); });
        Object.keys(groups).forEach(function (key) {
            var g = groups[key], pool = g.reduce(function (s, r) { return s + r.rem; }, 0);
            var seats = g.some(function (r) { return r.votes >= QUOTA / 2; }) ? Math.floor(pool / QUOTA) : 0;
            // Seats and the carried-over remainder are shared among the (joint) lists in proportion to their remainders.
            var byList = {}; g.forEach(function (r) { byList[r.l] = (byList[r.l] || 0) + r.rem; });
            var q = Object.keys(byList).map(function (l) { return { l: l, x: pool > 0 ? seats * byList[l] / pool : 0 }; });
            var given = 0; q.forEach(function (o) { var n = Math.floor(o.x); res[o.l].assoc += n; given += n; });
            q.sort(function (a, b) { return (b.x - Math.floor(b.x)) - (a.x - Math.floor(a.x)); });
            for (var i = 0; given < seats && i < q.length; i++, given++) res[q[i].l].assoc++;
            var carried = pool - seats * QUOTA;
            Object.keys(byList).forEach(function (l) { res[l].rem += pool > 0 ? carried * byList[l] / pool : 0; });
        });
        var rg = {}; listIds.forEach(function (l) { var g = connections[l] || l; (rg[g] = rg[g] || []).push(l); });
        Object.keys(rg).forEach(function (g) {
            var ls = rg[g], votes = ls.reduce(function (s, l) { return s + res[l].rem; }, 0);
            var regional = ls.reduce(function (s, l) { return s + res[l].direct + res[l].assoc; }, 0);
            var seats = Math.min(Math.floor(votes / QUOTA) + ((votes % QUOTA) > QUOTA / 2 ? 1 : 0), regional);
            var q = ls.map(function (l) { return { l: l, x: votes > 0 ? seats * res[l].rem / votes : 0 }; });
            var given = 0; q.forEach(function (o) { var n = Math.floor(o.x); res[o.l].reich += n; given += n; });
            q.sort(function (a, b) { return (b.x - Math.floor(b.x)) - (a.x - Math.floor(a.x)); });
            for (var i = 0; given < seats && i < q.length; i++, given++) res[q[i].l].reich++;
        });
        var seats = {}, total = 0, pooled = {};
        listIds.forEach(function (l) { var s = res[l].direct + res[l].assoc + res[l].reich; seats[l] = s; total += s; if (res[l].assoc + res[l].reich) pooled[l] = res[l].assoc + res[l].reich; });
        return { seats: seats, total: total, byCons: byCons, pooled: pooled };
    }

    // inp: { national:{party:%}, support:{party:[6 class shares]}, classWeights:{class:size}, unemployment,
    //        totalVotes, flags:{year, cvp_formed, dnvp_dvp_formed, csvd_formed, aspd_other}, ineligible:{list:1},
    //        connections:{list:group} }
    function allocate(data, inp) {
        var cons = project(data, inp);
        if (!data.lists) splitOthers(data, cons, inp.flags || {});
        mergeLists(cons, { kvp_ext: 'kvp' });   // the KVP's parts are one list (before any joint-list merge of the KVP)
        mergeLists(cons, inp.merge);
        mergeLists(cons, { z_ext: 'z', z_bav: 'z' });   // the CVP's parts are one list
        splitCatholic(cons);
        var inel = { tiny: 1 }; Object.keys(inp.ineligible || {}).forEach(function (l) { inel[l] = 1; });
        var r = weimar(cons, data.assoc, inel, inp.connections);
        var party = {}, OTHERS = ['wp', 'vrp', 'dhp', 'csvd', 'aspd'];
        Object.keys(r.seats).forEach(function (l) {
            var p = l === 'bvp' ? 'z' : (l.indexOf('agr_') === 0 || OTHERS.indexOf(l) >= 0 ? 'other' : (NAZI_FACTIONS[l] ? 'nsdap' : l));
            party[p] = (party[p] || 0) + r.seats[l];
        });
        var pct = {}; Object.keys(party).forEach(function (p) { pct[p] = r.total ? party[p] / r.total * 100 : 0; });
        return { pct: pct, seats: party, lists: r.seats, total: r.total, cons: cons, byCons: r.byCons, pooled: r.pooled, districts: inp.districtShares };
    }

    root.WeimarSeats = { allocate: allocate, project: project, weimar: weimar, splitParts: splitParts, mergeLists: mergeLists, CLASSES: CLASSES };
})(typeof window !== 'undefined' ? window : globalThis);
