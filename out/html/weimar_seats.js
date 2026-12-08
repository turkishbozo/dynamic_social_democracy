// Weimar Reichstag seats from the game's voter groups.
// 1. Each party's national vote is spread over 1,062 districts by who lives there (voter groups) and the
//    party's regional pull (Germany to Save district data). The NSDAP has no regional pull of its own:
//    its map follows its voter groups.
// 2. Constituency corrections cover what voter groups can't express. The 1928 set (exact for 1928) fades
//    into the post-1930 set (1930 + 1932, half strength) as the NSDAP grows from 3% to 18%.
// 3. Others is split into the real small parties: Landvolk/farmers (rural), Economic Party (middle class),
//    CSVD (workers, once formed); the rest by each constituency's 1928 make-up.
// 4. Seats follow the Reichswahlgesetz: 60,000 votes per seat in each constituency, remainders pooled in
//    constituency associations, then the Reich list (capped at the party's regional seats).
//    Joint lists pool their remainders.
(function (root) {
    var CLASSES = ['workers', 'new_middle', 'old_middle', 'rural', 'unemployed', 'catholics'];
    var QUOTA = 60000;
    var BAV_CONS = { 24: 1, 25: 1, 26: 1 }, PFALZ = 27, PFALZ_BVP = 0.55;
    var OTHER_PARTS = [
        { id: 'R', classes: ['rural'], aff: function (a) { return a.cnbl !== undefined ? a.cnbl : (a.rlb !== undefined ? a.rlb : 1); } },
        { id: 'M', classes: ['new_middle', 'old_middle'], aff: function (a) { return a.wp !== undefined ? a.wp : 1; } },
        { id: 'W', classes: ['workers'], aff: function (a) { return a.vrp !== undefined ? a.vrp : 1; } },
        { id: 'X', classes: ['unemployed', 'catholics'], aff: function (a) { return a.vrp !== undefined ? a.vrp : 1; } }
    ];

    // Which historical parties a game party takes its map from (regional pull and corrections).
    function geoKeys(p, f) {
        switch (p) {
            case 'spd': return ['spd'];
            case 'kpd': return ['kpd'];
            case 'z': return f.cvp_formed ? ['z', 'dnvp'] : ['z'];
            case 'ddp': return ['ddp'];
            case 'dvp': return ['dvp'];
            case 'dnvp': return ['dnvp'];
            case 'nsdap': return ['nsdap'];
            case 'lvp': return ['ddp', 'dvp'];
            case 'kvp': return f.dnvp_dvp_formed ? ['dvp', 'dnvp'] : ['dnvp'];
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

    // Corrections for this election: 1928 set fading into the post-1930 set as the NSDAP grows.
    function blendFactors(data, nsdapShare) {
        var w = Math.max(0, Math.min(1, ((nsdapShare || 0) - 3) / 15)), out = {};
        Object.keys(data.cf28).forEach(function (c) {
            out[c] = {};
            Object.keys(data.cf28[c]).forEach(function (k) {
                out[c][k] = Math.exp((1 - w) * Math.log(data.cf28[c][k]) + w * Math.log(data.cfPost[c][k]));
            });
        });
        return out;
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
                var contrib = OTHER_PARTS.map(function (part) {
                    return part.classes.reduce(function (s, c) { return s + (inp.classWeights[c] || 0) * (sup[CLASSES.indexOf(c)] || 0); }, 0);
                });
                var tot = contrib.reduce(function (a, b) { return a + b; }, 0);
                if (tot <= 0) return;
                OTHER_PARTS.forEach(function (part, k) {
                    if (contrib[k] <= 0) return;
                    lists.push({ id: 'other_' + part.id, share: share * contrib[k] / tot, keys: ['other'],
                        support: CLASSES.map(function (c, ci) { return part.classes.indexOf(c) >= 0 ? (sup[ci] || 0) : 0; }),
                        aff: function (d) { return part.aff(d.a); } });
                });
            } else {
                var keys = geoKeys(p, inp.flags || {});
                lists.push({ id: p, share: share, keys: keys, support: sup,
                    aff: function (d) { return mean(keys, function (k) { return d.a[k]; }); } });
            }
        });
        var ts = lists.reduce(function (s, l) { return s + l.share; }, 0);
        lists.forEach(function (l) { l.share = l.share / ts * 100; });
        var cf = inp.factors;
        var base = ids.map(function (id) {
            var d = districts[id], dv = d.p.reduce(function (s, part) { return s + part[1]; }, 0) || 1;
            var cw = CLASSES.map(function (c) { return c === 'unemployed' ? unemp : (d.w[c] || 0) * (100 - unemp) / 100; });
            return lists.map(function (l) {
                var pts = 0; for (var c = 0; c < 6; c++) pts += cw[c] * l.support[c] / 100;
                var k = 0;
                d.p.forEach(function (part) { var f = cf[part[0]]; k += (f ? mean(l.keys, function (key) { return f[key]; }) : 1) * part[1] / dv; });
                return pts * l.aff(d) * k;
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
        if (inp.wantDistricts) {   // district vote shares (%) for the results map
            inp.districtShares = {};
            ids.forEach(function (id, di) { var o = {}; lists.forEach(function (l, k) { if (shares[di][k] > 0) o[l.id] = shares[di][k] * 100; }); inp.districtShares[id] = o; });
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
        inp.factors = blendFactors(data, inp.national.nsdap);
        var cons = project(data, inp);
        splitOthers(data, cons, inp.flags || {});
        splitCatholic(cons);
        var inel = { tiny: 1 }; Object.keys(inp.ineligible || {}).forEach(function (l) { inel[l] = 1; });
        var r = weimar(cons, data.assoc, inel, inp.connections);
        var party = {}, OTHERS = ['wp', 'vrp', 'dhp', 'csvd', 'aspd'];
        Object.keys(r.seats).forEach(function (l) {
            var p = l === 'bvp' ? 'z' : (l.indexOf('agr_') === 0 || OTHERS.indexOf(l) >= 0 ? 'other' : l);
            party[p] = (party[p] || 0) + r.seats[l];
        });
        var pct = {}; Object.keys(party).forEach(function (p) { pct[p] = r.total ? party[p] / r.total * 100 : 0; });
        return { pct: pct, seats: party, lists: r.seats, total: r.total, cons: cons, byCons: r.byCons, pooled: r.pooled, districts: inp.districtShares };
    }

    root.WeimarSeats = { allocate: allocate, project: project, weimar: weimar, splitParts: splitParts, CLASSES: CLASSES };
})(typeof window !== 'undefined' ? window : globalThis);
