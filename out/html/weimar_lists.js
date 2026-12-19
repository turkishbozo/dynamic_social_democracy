// The small parties inside Others.
// The game keeps one Others row per voter group (Q.workers_other, Q.rural_other, ...). This file keeps, next to it,
// each small list's share of that row (Q.other_mix: list -> 6 shares, in the order of OtherLists.GROUPS).
// Any ordinary change to an Others row therefore moves every list in proportion within that voter group.
// Events that concern one list call the functions below instead, so only that list gains or loses.
var OtherLists = (function () {
    var GROUPS = ['workers', 'new_middle', 'old_middle', 'rural', 'unemployed', 'catholics'];
    var LISTS = ['agr_cnblp', 'agr_rlb', 'agr_slv', 'agr_dbp', 'dhp', 'wp', 'vrp', 'csvd', 'aspd', 'tiny'];
    var DBP_OUTSIDE_BAVARIA = 0.21;   // share of the Farmers' Party's 1928 vote cast outside Bavaria (incl. the Pfalz)
    // Staying power: when Others' share of a voter group changes by a factor f through ordinary drift (not events aimed at
    // named lists), a list's slice changes by f^K, then the slices are scaled back to Others' total, which stays as the game
    // sets it. Only the Wurttemberg Peasants' and Winegrowers' League (the Landbund list) has one: from 1928 to July 1932 it
    // kept about 45% of its vote while Others as a whole kept 22% (K = ln 0.45 / ln 0.22), and no event scripts its decline.
    // Every other list moves with Others (K = 1). If an event is ever added that scripts the League's decline, set it to 1.
    var STAYING = { agr_rlb: 0.53 };

    function list(x) { return typeof x === 'string' ? [x] : x; }
    // Others' share of a voter group's support (the game's own measure of how big Others are there).
    function othersShare(Q, i) {
        var g = GROUPS[i], tot = 0;
        (Q.parties || []).forEach(function (p) { tot += Math.max(0, Q[g + '_' + p] || 0); });
        return tot > 0 ? Math.max(0, Q[g + '_other'] || 0) / tot : 0;
    }
    // Changes made by events (to named lists) are not drift: the reference the monthly staying-power step compares against
    // moves with them, so they are not counted twice.
    var depth = 0;
    function event(Q, fn) {
        var before = depth === 0 ? GROUPS.map(function (g, i) { return othersShare(Q, i); }) : null;
        depth++;
        try { fn(); } finally { depth--; }
        if (before && Q.other_seen) GROUPS.forEach(function (g, i) {
            var after = othersShare(Q, i);
            if (before[i] > 0 && Q.other_seen[i] > 0) Q.other_seen[i] *= after / before[i];
            else if (after > 0 && !(Q.other_seen[i] > 0)) Q.other_seen[i] = after;
        });
    }
    // Ordinary growth of Others (not events) is new voters drifting from the big parties all over the country. A regional list
    // gets the part that falls in its state: the state's share of the voter group times the list's 1928 share of that group's
    // Others there (from the map data). Order: workers, new middle class, old middle class, rural, unemployed, Catholics.
    var REGIONAL_GROWTH = {
        agr_dbp: [0.007, 0.001, 0.008, 0.106, 0.004, 0.122],   // Bavaria
        agr_rlb: [0.006, 0.002, 0.008, 0.048, 0.004, 0.008],   // Wurttemberg
        agr_slv: [0.007, 0.001, 0.004, 0.021, 0.005, 0.001],   // Saxony
        dhp: [0.023, 0.019, 0.021, 0.042, 0.014, 0.003]        // Hanover
    };
    // The rest goes to the national lists, in proportion to what each holds in that group (so a list that collapsed stays
    // small). The VRP and the splinter lists get none: their decline is scripted.
    var NATIONAL_GROWTH = ['agr_cnblp', 'wp', 'csvd'];
    // Monthly: reshape each voter group's mix for the change in Others' share since last month. Growth is shared as above;
    // losses fall on every list in proportion, by staying power.
    function staying(Q) {
        var m = mix(Q);
        if (!Q.other_seen) { Q.other_seen = GROUPS.map(function (g, i) { return othersShare(Q, i); }); return; }
        GROUPS.forEach(function (g, i) {
            var now = othersShare(Q, i), was = Q.other_seen[i];
            if (now > was && was > 0 && now / was - 1 > 1e-9) {
                var grow = now - was, rest = grow, add = {};
                Object.keys(REGIONAL_GROWTH).forEach(function (l) {
                    if (exists(Q, l)) { add[l] = grow * REGIONAL_GROWTH[l][i]; rest -= add[l]; }
                });
                var nat = NATIONAL_GROWTH.filter(function (l) { return exists(Q, l); }), ns = 0;
                nat.forEach(function (l) { ns += m[l][i] || 0; });
                if (ns > 0) nat.forEach(function (l) { add[l] = (add[l] || 0) + rest * (m[l][i] || 0) / ns; });
                else LISTS.forEach(function (l) { add[l] = (add[l] || 0) + rest * (m[l][i] || 0); });   // none of them here: as before
                var tot = 0;
                LISTS.forEach(function (l) { m[l][i] = (m[l][i] || 0) * was + (add[l] || 0); tot += m[l][i]; });
                if (tot > 0) LISTS.forEach(function (l) { m[l][i] /= tot; });
            } else if (now > 0 && was > 0 && Math.abs(now / was - 1) > 1e-9) {
                var f = now / was, tot = 0;
                LISTS.forEach(function (l) { var k = STAYING[l] === undefined ? 1 : STAYING[l]; m[l][i] = (m[l][i] || 0) * Math.pow(f, k); tot += m[l][i]; });
                if (tot > 0) LISTS.forEach(function (l) { m[l][i] /= tot; });
            }
            Q.other_seen[i] = now;
        });
    }
    // Whether a list is running at the moment (the CSVD and ASPD have to be founded; the Landvolk can merge away).
    function exists(Q, l) {
        if (l === 'csvd') return !!Q.csvd_formed && !Q.stegerwald_path;
        if (l === 'aspd') return !!Q.aspd_other;
        if (l === 'agr_cnblp') return !Q.landvolk_gone;
        if (l === 'agr_slv') return !Q.slv_folded && !Q.landvolk_gone;   // ran on the Landvolk list from 1930
        return true;
    }

    // The mix, created from the real 1928 make-up the first time it is needed.
    function mix(Q) {
        if (!Q.other_mix) {
            var start = (typeof WEIMAR_SEATS_DATA !== 'undefined' && WEIMAR_SEATS_DATA.otherMix28) || {};
            Q.other_mix = {};
            LISTS.forEach(function (l) { Q.other_mix[l] = (start[l] || [0, 0, 0, 0, 0, 0]).slice(); });
            GROUPS.forEach(function (g, i) {   // the stored shares are rounded: make each group add up to exactly 1
                var s = 0; LISTS.forEach(function (l) { s += Q.other_mix[l][i]; });
                if (s > 0) LISTS.forEach(function (l) { Q.other_mix[l][i] /= s; });
            });
        }
        return Q.other_mix;
    }
    // Support points each list holds in each voter group right now.
    function amounts(Q) {
        var m = mix(Q), a = {};
        LISTS.forEach(function (l) { a[l] = GROUPS.map(function (g, i) { return Math.max(0, Q[g + '_other'] || 0) * (m[l][i] || 0); }); });
        return a;
    }
    // Write amounts back: the Others rows become the sums, the mix the shares.
    function store(Q, a, groupsTouched) {
        var m = mix(Q);
        GROUPS.forEach(function (g, i) {
            if (groupsTouched && groupsTouched.indexOf(g) < 0) return;
            var tot = 0; LISTS.forEach(function (l) { tot += a[l][i]; });
            if (tot > 0) LISTS.forEach(function (l) { m[l][i] = a[l][i] / tot; });
            if ((Q[g + '_other'] || 0) >= 0) Q[g + '_other'] = tot;
        });
    }

    // Add (or remove) support points in some voter groups, all of it going to the named list(s).
    // Several lists share a change in proportion to what each holds in that group. A list cannot lose more than it has;
    // any loss beyond what the named lists hold comes from the rest of Others in proportion.
    // If none of the named lists is running, the change is spread over all of Others as before.
    function add(Q, lists, deltas) {
        return event(Q, function () { return add_(Q, lists, deltas); });
    }
    function add_(Q, lists, deltas) {
        lists = list(lists).filter(function (l) { return exists(Q, l); });
        if (!lists.length) lists = LISTS;
        var a = amounts(Q), touched = [];
        Object.keys(deltas).forEach(function (g) {
            var i = GROUPS.indexOf(g), d = deltas[g]; if (i < 0 || !d) return; touched.push(g);
            var held = lists.reduce(function (s, l) { return s + a[l][i]; }, 0);
            if (d > 0) {
                lists.forEach(function (l) { a[l][i] += held > 0 ? d * a[l][i] / held : d / lists.length; });
            } else {
                var take = Math.min(-d, held);
                lists.forEach(function (l) { if (held > 0) a[l][i] -= take * a[l][i] / held; });
                // What the named lists cannot cover comes from the rest of Others in proportion, so Others lose exactly
                // what the game takes from them (the voters leave Others as a whole, not only those lists).
                var rest = -d - take;
                if (rest > 1e-9) {
                    var others = LISTS.filter(function (l) { return lists.indexOf(l) < 0 && a[l][i] > 0; });
                    var oh = others.reduce(function (s, l) { return s + a[l][i]; }, 0), t2 = Math.min(rest, oh);
                    others.forEach(function (l) { a[l][i] -= t2 * a[l][i] / oh; });
                }
            }
        });
        store(Q, a, touched);
    }
    // The same size of change as multiplying the whole Others row by f, taken from the named list(s) only.
    function cut(Q, lists, factors) {
        var d = {};
        Object.keys(factors).forEach(function (g) { d[g] = -(1 - factors[g]) * Math.max(0, Q[g + '_other'] || 0); });
        add(Q, lists, d);
    }
    // Multiply a list's own support by f in the given groups (all groups if none given).
    function scale(Q, l, f, groups) {
        return event(Q, function () { return scale_(Q, l, f, groups); });
    }
    function scale_(Q, l, f, groups) {
        var a = amounts(Q), touched = groups || GROUPS;
        touched.forEach(function (g) { a[l][GROUPS.indexOf(g)] *= f; });
        store(Q, a, touched);
    }
    // A list (or part of it) joins a main party: its voters move over.
    function moveTo(Q, l, party, frac, groups) {
        return event(Q, function () { return moveTo_(Q, l, party, frac, groups); });
    }
    function moveTo_(Q, l, party, frac, groups) {
        if (frac === undefined) frac = 1;
        var a = amounts(Q), touched = groups || GROUPS;
        touched.forEach(function (g) { var i = GROUPS.indexOf(g), x = a[l][i] * frac; Q[g + '_' + party] = (Q[g + '_' + party] || 0) + x; a[l][i] -= x; });
        store(Q, a, touched);
    }
    // The Farmers' Party's northern wing defects to the DDP; only the Bavarian Peasants' League is left, and it loses 10%.
    function dbpCollapse(Q) {
        if (Q.dbp_north_gone) return;
        moveTo(Q, 'agr_dbp', Q.lvp_formed ? 'lvp' : 'ddp', DBP_OUTSIDE_BAVARIA);
        scale(Q, 'agr_dbp', 0.9);
        Q.dbp_north_gone = 1;
    }
    // Multiply a list's slice of Others by f in every voter group. The difference goes to (or comes from) the other running
    // lists in that group, in proportion to what each holds, so the Others rows and the main parties do not change.
    function reshare(Q, l, f) {
        return event(Q, function () { return reshare_(Q, l, f); });
    }
    function reshare_(Q, l, f) {
        var a = amounts(Q);
        GROUPS.forEach(function (g, i) {
            var rest = LISTS.filter(function (k) { return k !== l && exists(Q, k) && a[k][i] > 0; });
            var held = rest.reduce(function (s, k) { return s + a[k][i]; }, 0);
            if (held <= 0) return;
            var d = Math.min(a[l][i] * (f - 1), held);
            a[l][i] += d;
            rest.forEach(function (k) { a[k][i] -= d * a[k][i] / held; });
        });
        store(Q, a);
    }
    // Shrink a list by f in every voter group; the voters it loses leave Others for the main parties in that group, in
    // proportion to each party's support there (so the Others rows go down by the same amount).
    function drainOut(Q, l, f) {
        return event(Q, function () { return drainOut_(Q, l, f); });
    }
    function drainOut_(Q, l, f) {
        var a = amounts(Q), lost = GROUPS.map(function (g, i) { return a[l][i] * (1 - f); });
        GROUPS.forEach(function (g, i) { a[l][i] -= lost[i]; });
        store(Q, a);
        var parties = (Q.parties || []).filter(function (p) { return p !== 'other'; });
        GROUPS.forEach(function (g, i) {
            if (!(lost[i] > 0)) return;
            var tot = parties.reduce(function (s, p) { return s + Math.max(0, Q[g + '_' + p] || 0); }, 0);
            if (tot <= 0) return;
            parties.forEach(function (p) { var x = Math.max(0, Q[g + '_' + p] || 0); if (x > 0) Q[g + '_' + p] = x + lost[i] * x / tot; });
        });
    }
    var START_INFLATION = 2.9;      // the game's inflation in May 1928
    var VRP_LOSS_PER_POINT = 0.15;  // VRP voters lost for each point inflation falls to a new low
    var TINY_FLOOR = 0.15;          // splinter lists settle at 15% of their 1928 strength...
    var TINY_DRAIN = 0.045;         // ...losing 4.5% a month of what they have above that
    // Run once a month. The voters these two lose leave Others for the main parties (historically the splinters' voters went
    // to the NSDAP, DNVP, KPD and SPD, not to the other small lists).
    // VRP (savers ruined by the 1923 inflation): loses voters each time inflation falls to a new low; never wins them back.
    // Splinter lists: drain slowly towards a floor, whatever happens.
    function monthly(Q) {
        mix(Q);
        staying(Q);
        // From 1930 the Saxon Landvolk runs on the Landvolk (CNBLP) list: its voters join it for good.
        if ((Q.year || 0) >= 1930 && !Q.slv_folded) {
            var f = amounts(Q);
            if (!Q.landvolk_gone) GROUPS.forEach(function (g, i) { f.agr_cnblp[i] += f.agr_slv[i]; f.agr_slv[i] = 0; });
            store(Q, f);
            Q.slv_folded = 1;
        }
        var low = Q.vrp_inflation_low === undefined ? START_INFLATION : Q.vrp_inflation_low;
        var infl = Q.inflation || 0;
        if (infl < low) {
            drainOut(Q, 'vrp', Math.pow(1 - VRP_LOSS_PER_POINT, low - infl));
            Q.vrp_inflation_low = infl;
        }
        var left = Q.tiny_left === undefined ? 1 : Q.tiny_left;
        if (left > TINY_FLOOR) {
            var next = TINY_FLOOR + (left - TINY_FLOOR) * (1 - TINY_DRAIN);
            drainOut(Q, 'tiny', next / left);
            Q.tiny_left = next;
        }
    }
    // Lists that run as one list: list -> the list it joined.
    function merges(Q) {
        if (Q.landvolk_gone) return null;
        if (Q.agr_merge === 'landbund') return { agr_cnblp: 'agr_rlb', agr_slv: 'agr_rlb' };
        if (Q.agr_merge === 'shared') {
            var m = { agr_rlb: 'agr_cnblp', agr_slv: 'agr_cnblp' };
            if (Q.cnblp_dbp) m.agr_dbp = 'agr_cnblp';
            return m;
        }
        return null;
    }
    return { GROUPS: GROUPS, LISTS: LISTS, exists: exists, mix: mix, amounts: amounts, add: add, cut: cut, scale: scale, moveTo: moveTo, dbpCollapse: dbpCollapse, merges: merges, reshare: reshare, drainOut: drainOut, monthly: monthly, staying: staying, STAYING: STAYING };
})();
