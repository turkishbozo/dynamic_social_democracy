// Connects the Weimar seat system (weimar_seats.js + weimar_seats_data.js) to the game's Reichstag election.
// Sets Q[party + '_r'] (seat %) for every party in Q.parties and the small-party/BVP breakdown.
// Returns false (and changes nothing) if the seat system isn't available, so the old calculation runs instead.
var WEIMAR_OTHER_LISTS = ['agr_cnblp', 'agr_dbp', 'agr_rlb', 'agr_slv', 'wp', 'vrp', 'dhp', 'csvd', 'aspd'];
// Turnout model for the Reichstag: valid votes = electorate x valid-vote rate.
//  - Electorate follows the date through the real figures (1928, 1930, July and November 1932, March 1933),
//    growing by about 0.75 million a year outside them.
//  - The valid-vote rate rises with unemployment, quickly at first and then levelling off: 74.6% at 1928's 8.6,
//    about 81.4% at the game's usual September 1930 level (about 19.5; real 81.3%), about 83.5% at the game's
//    1932 crisis level (about 34; real 83.4%), never above 83.9%. Below 8.6 it stays at 74.6%.
//  - Election fatigue: 4 points off within 3 months of the previous Reichstag election, fading to nothing at 9 months
//    (November 1932 was 3.5 points below July).
function weimarTurnout(Q) {
    var t = (Q.year || 1928) + ((Q.month || 1) - 1) / 12;
    var E = [[1928 + 4 / 12, 41.224], [1930 + 8 / 12, 42.982], [1932.5, 44.211], [1932 + 10 / 12, 44.374], [1933 + 2 / 12, 44.665]];
    var electorate;
    if (t <= E[0][0]) electorate = E[0][1] - 0.75 * (E[0][0] - t);
    else if (t >= E[E.length - 1][0]) electorate = E[E.length - 1][1] + 0.75 * (t - E[E.length - 1][0]);
    else for (var i = 1; i < E.length; i++) if (t <= E[i][0]) { electorate = E[i - 1][1] + (E[i][1] - E[i - 1][1]) * (t - E[i - 1][0]) / (E[i][0] - E[i - 1][0]); break; }
    var u = Math.max(0, (Q.unemployed || 8.6) - 8.6);
    var rate = 74.6 + 9.3 * (1 - Math.exp(-u / 8.2));
    var since = Q.last_election_time > 0 ? (Q.time || 0) - Q.last_election_time : 99;   // months since the last Reichstag election
    var fatigue = 4 * Math.min(1, Math.max(0, (9 - since) / 6));
    rate -= fatigue;
    return { electorate: electorate * 1e6, rate: rate, fatigue: fatigue, votes: Math.round(electorate * 1e6 * rate / 100) };
}
function weimarValidVotes(Q) { return weimarTurnout(Q).votes; }
// Nazi split: each faction runs as its own list on the NSDAP's map. Within the Nazi vote of each district, a faction's part
// follows the voter groups the game gives it (the same rules as the monthly calculation in election_algorithm), and on the
// deportation paths a regional tilt for local networks:
//  - NSVP (Frick, Hitler in Austria; the Southern and Bavarian wings): Bavaria with the Palatinate, Wurttemberg, Baden,
//    and Thuringia (Frick's government record);
//  - DAP (Strasser): the north-west working group's Gaue and Berlin - Berlin and Brandenburg, Schleswig-Holstein, Hamburg,
//    Weser-Ems, both Hanovers, both Westphalias, Dusseldorf East and West;
//  - DNRK (Rohm: the SA and the Northern Gauleiters): Berlin and Brandenburg, Frankfurt/Oder, Hamburg, Schleswig-Holstein,
//    Mecklenburg, Pomerania, Breslau and Liegnitz (the SA's eastern revolt of 1930-31).
var WEIMAR_NAZI_TILT = 3;
var WEIMAR_NAZI_REGIONS = {
    nsvp: [24, 25, 26, 27, 31, 32, 12],
    dap: [2, 3, 4, 13, 34, 14, 15, 16, 17, 18, 22, 23],
    dnrk: [2, 3, 4, 5, 34, 13, 35, 6, 7, 8]
};
function weimarNsdapSplit(Q, national, ineligible, conn) {
    if (!Q.nsdap_split || !(Q.dsu_exist || Q.nvf_exist) || !(national.nsdap > 0)) return null;
    var C = WeimarSeats.CLASSES;
    var norm = function (c) { return Math.max(0, Q[c + '_nsdap_normalized'] || 0); };
    var raw = function (c) { return Math.max(0, Q[c + '_nsdap'] || 0); };
    var region = function (key) { var o = {}; WEIMAR_NAZI_REGIONS[key].forEach(function (c) { o[c] = WEIMAR_NAZI_TILT; }); return o; };
    var fac = [];
    if (Q.nazi_dep_split) {
        // Deportation: the DAP or DNRK takes these shares of each group's Nazi voters, the NSVP the rest.
        var sh = Q.nvf_exist ? { workers: 1, unemployed: 1, old_middle: 0, new_middle: 0.45, rural: 0.45, catholics: 0.45 }
            : { workers: 0.95, unemployed: 0.85, old_middle: 0, new_middle: 0.55, rural: 0.5, catholics: 0.4 };
        fac.push({ id: 'nsdap_hitler', support: C.map(function (c) { return (1 - (sh[c] || 0)) * norm(c); }), region: region('nsvp') });
        fac.push({ id: Q.nvf_exist ? 'nvf' : 'dsu', support: C.map(function (c) { return (sh[c] || 0) * norm(c); }), region: region(Q.nvf_exist ? 'dnrk' : 'dap') });
    } else {
        // Hitler dead / triumvirate: the NSDAP keeps the rural, old middle class and Catholic Nazis; the DSU and NVF
        // split the workers, unemployed and new middle class by the SA's strength.
        var sa = Q.sa_force || 0, eff = Q.unemployed > 0 ? Math.max(0, Q.effective_unemployed || 0) / Q.unemployed : 1;
        fac.push({ id: 'nsdap_hitler', support: C.map(function (c) { return (c === 'rural' || c === 'old_middle' || c === 'catholics') ? norm(c) : 0; }) });
        if (Q.dsu_exist) fac.push({ id: 'dsu', support: C.map(function (c) {
            if (c === 'workers') return Math.max(0, raw(c) * (120 - sa) / 100);
            if (c === 'unemployed') return Math.max(0, raw(c) * eff * (80 - sa) / 100);
            return c === 'new_middle' ? raw(c) : 0;
        }) });
        if (Q.nvf_exist) fac.push({ id: 'nvf', support: C.map(function (c) {
            if (c === 'unemployed') return Math.max(0, raw(c) * eff * (120 - sa) / 100);
            if (c === 'workers') return Math.max(0, raw(c) * (sa - 80) / 100);
            return (c === 'new_middle' && !Q.dsu_exist) ? raw(c) : 0;
        }) });
    }
    // National shares: the game's own faction votes (an NVF boycott means no NVF list); from the voter groups if not yet set.
    var votes = { nsdap_hitler: Q.nsdap_hitler_votes, dsu: Q.dsu_exist ? Q.dsu_votes : 0, nvf: Q.nvf_exist ? Q.nvf_votes : 0 };
    if (Q.nvf_exist && Q.election_boycott && !Q.nvf_dnef) votes.nvf = 0;
    var have = fac.reduce(function (s, f) { return s + Math.max(0, +votes[f.id] || 0); }, 0);
    fac.forEach(function (f) {
        f.share = have > 0 ? Math.max(0, +votes[f.id] || 0)
            : C.reduce(function (s, c, ci) { return s + (c === 'unemployed' ? (Q.unemployed || 0) : (Q[c] || 0)) * f.support[ci]; }, 0);
    });
    var tot = fac.reduce(function (s, f) { return s + f.share; }, 0);
    if (!(tot > 0)) return null;
    fac.forEach(function (f) {
        f.share = national.nsdap * f.share / tot;
        // banned or below the threshold: no seats (the NSDAP's rules apply to all its factions, plus each faction's own share)
        if (ineligible.nsdap || (Q.constitutional_reform > 0 && f.share < Q.electoral_threshold)) ineligible[f.id] = 1;
    });
    if (Q.nvf_exist && Q.nvf_dnef && Q.dnef_formed) conn.nvf = 'dnef';
    return { factions: fac };
}
// The seat system's inputs from the game state (national votes, support by voter group, joint lists, map switches).
function weimarSeatInputs(Q) {
        var OTHER_LISTS = WEIMAR_OTHER_LISTS;
        var national = {}, support = {}, ineligible = {}, conn = {};
        Q.parties.forEach(function (party) {
            national[party] = Math.max(0, Q[party + '_votes'] || 0);
            support[party] = WeimarSeats.CLASSES.map(function (c) { return Math.max(0, Q[c + '_' + party + '_normalized'] || 0); });
            // Constitutional reform threshold and banned parties: no seats (same rules as before)
            var below = Q.constitutional_reform > 0 && (Q[party + '_votes'] < Q.electoral_threshold || (Q.electoral_threshold > 1 && party === 'other'));
            if (below || Q[party + '_banned']) {
                if (party === 'other') OTHER_LISTS.forEach(function (l) { ineligible[l] = 1; });
                else ineligible[party] = 1;
                if (party === 'z') ineligible.bvp = 1;
            }
        });
        // Joint lists: connected lists pool their leftover votes.
        var join = function (lists, group) { lists.forEach(function (l) { conn[l] = group; }); };
        if (Q.year <= 1929) join(['agr_cnblp', 'dhp'], 'landvolk');                 // CNBLP and Guelphs (1928 joint list)
        var merge = typeof OtherLists !== 'undefined' ? OtherLists.merges(Q) : null;
        if (Q.kvp_cnblp_sister) join(['kvp', (merge && merge.agr_cnblp) || 'agr_cnblp'], 'kvp_landvolk');
        if (Q.bourgeois_list) join(['dvp'].concat(Q.bourgeois_list_kvp ? ['kvp'] : []).concat(Q.bourgeois_list_ddp ? ['ddp'] : []), 'bourgeois');
        if (Q.hugenberg_dvp) join(['dvp', 'dnvp'], 'dnvp_dvp');
        if (Q.ddp_alliance || Q.ddp_alliance_glaze) join(['ddp', 'spd'], 'spd_ddp');
        if (Q.dnef_formed) {
            var dnef = ['dnef'];
            if (Q.other_dnef) dnef = dnef.concat(OTHER_LISTS);
            if (Q.dstp_dnef) dnef.push('ddp');
            if (Q.lvp_dnef) dnef.push('lvp');
            if (Q.kvp_dnef) dnef.push('kvp');
            if (Q.dvp_dnef) dnef.push('dvp');
            if (Q.z_dnef) dnef.push('z', 'bvp');
            if (Q.dnvp_dnef) dnef.push('dnvp');
            join(dnef, 'dnef');
        }
        // Valid votes cast = electorate x turnout (sets how far 60,000 votes go, so the size of the Reichstag)
        var totalVotes = weimarValidVotes(Q);
        var cw = {}; WeimarSeats.CLASSES.forEach(function (c) { cw[c] = Q[c] || 0; });
        // the NSDAP's regional switch follows its highest share so far (monthly polls and elections), so it never moves back
        Q.nsdap_map_peak = Math.max(Q.nsdap_map_peak || 0, national.nsdap || 0);
        // CVP: once the Centre has gone through Stegerwald's reform, been renamed CVP, or merged with other parties, its support
        // above the Centre's 1928 level is mapped like where it came from (DNVP/KVP or DVP; otherwise the voter mix only).
        var zSplit = null;
        if (Q.z_interconfessional || Q.z_party_name === 'CVP' || Q.cvp_formed || Q.cvp_dvp_formed || Q.cvp_kvp_formed) {
            var zKeys = [];
            if (Q.cvp_formed || Q.cvp_kvp_formed) zKeys.push('dnvp');
            if (Q.cvp_dvp_formed || (Q.cvp_formed && Q.dnvp_dvp_formed)) zKeys.push('dvp');
            zSplit = { start: [5, 10, 6, 5, 1, 49], keys: zKeys };   // workers, new middle, old middle, rural, unemployed, Catholics
        }
        // KVP: what it took from the DNVP when it formed keeps the DNVP's map, the rest takes the DVP's map (not once merged
        // with the DVP into the FKP, which keeps the DVP-DNVP map). Saves from before this was recorded use the main event's numbers.
        var kvpSplit = (Q.kvp_formed && !Q.dnvp_dvp_formed) ? { start: Q.kvp_from_dnvp || [3, 4, 4, 5, 0, 2] } : null;
        var nsdapSplit = weimarNsdapSplit(Q, national, ineligible, conn);
        var inputs = {
            nsdapSplit: nsdapSplit,
            nsdapPeak: Q.nsdap_map_peak,
            date: (Q.year || 1928) + ((Q.month || 1) - 1) / 12,   // the NSDAP map's time driver
            zSplit: zSplit, kvpSplit: kvpSplit,
            national: national, support: support, classWeights: cw, unemployment: Q.unemployed || 0, totalVotes: totalVotes,
            flags: { year: Q.year, cvp_formed: Q.cvp_formed, dnvp_dvp_formed: Q.dnvp_dvp_formed, csvd_formed: Q.csvd_formed, aspd_other: Q.aspd_other, dbp_north_gone: Q.dbp_north_gone },
            ineligible: ineligible, connections: conn,
            otherMix: typeof OtherLists !== 'undefined' ? OtherLists.mix(Q) : undefined, merge: merge
        };
        return { inputs: inputs, ineligible: ineligible };
}
function weimarGameSeats(Q) {
    Q.weimar_seats_used = 0;
    if (typeof WeimarSeats === 'undefined' || typeof WEIMAR_SEATS_DATA === 'undefined') return false;
    try {
        var OTHER_LISTS = WEIMAR_OTHER_LISTS;
        var inputs = weimarSeatInputs(Q).inputs;
        var r = WeimarSeats.allocate(WEIMAR_SEATS_DATA, JSON.parse(JSON.stringify(inputs)));
        if (!r.total) return false;
        // Seat shares, rounded to one decimal. Not forced to add up to exactly 100: each share then gives back the party's
        // exact number of seats (share x total / 100, rounded), which the results table and the parliament chart show.
        Q.parties.forEach(function (party) {
            Q['old_' + party + '_r'] = Q[party + '_r'];
            Q['original_' + party + '_r'] = Math.round((Q[party + '_votes'] || 0) * 10) / 10;
            Q[party + '_r'] = Math.round((r.pct[party] || 0) * 10) / 10;
        });
        var pct = function (lists) { return Math.round(lists.reduce(function (s, l) { return s + (r.lists[l] || 0); }, 0) / r.total * 1000) / 10; };
        Q.ws_cnblp_r = pct(['agr_cnblp', 'agr_dbp', 'agr_rlb', 'agr_slv']);
        Q.ws_wp_r = pct(['wp']);
        Q.ws_csvd_r = pct(['csvd']);
        Q.ws_aspd_r = pct(['aspd']);
        Q.ws_bvp_r = pct(['bvp']);
        Q.ws_total_seats = r.total;
        // Nazi split: each faction's seat % (the election scene uses these instead of its vote split). Like the parties', each
        // share gives back the faction's exact number of seats, so together they make up the NSDAP's seats.
        Q.ws_nazi_r = null;
        if (inputs.nsdapSplit) {
            Q.ws_nazi_r = {};
            ['nsdap_hitler', 'dsu', 'nvf'].forEach(function (l) { Q.ws_nazi_r[l] = pct([l]); });
        }
        // Minor parties inside Others: national vote % and seat %, kept with the previous election's for the % change
        var minorVotes = {}, allVotes = 0;
        Object.keys(r.cons).forEach(function (c) {
            Object.keys(r.cons[c]).forEach(function (l) {
                allVotes += r.cons[c][l];
                if (OTHER_LISTS.indexOf(l) >= 0 || l === 'tiny') minorVotes[l] = (minorVotes[l] || 0) + r.cons[c][l];
            });
        });
        Q.ws_minor_prev = Q.ws_minor || null;
        Q.ws_minor = {};
        Object.keys(minorVotes).forEach(function (l) {
            Q.ws_minor[l] = [Math.round(minorVotes[l] / allVotes * 1000) / 10, Math.round((r.lists[l] || 0) / r.total * 1000) / 10];
        });
        // Rounding: make the lines add up to the Others row (the difference goes to the largest line)
        [[0, Q.other_votes], [1, Q.other_r]].forEach(function (t) {
            var keys = Object.keys(Q.ws_minor); if (!keys.length || !(t[1] >= 0)) return;
            var sum = keys.reduce(function (s, l) { return s + Q.ws_minor[l][t[0]]; }, 0), d = Math.round((t[1] - sum) * 10) / 10;
            if (!d || Math.abs(d) > 0.5) return;
            var big = keys.sort(function (a, b) { return Q.ws_minor[b][t[0]] - Q.ws_minor[a][t[0]]; })[0];
            Q.ws_minor[big][t[0]] = Math.max(0, Math.round((Q.ws_minor[big][t[0]] + d) * 10) / 10);
        });
        Q.ws_last_inputs = inputs;   // kept so the results map can be redrawn (also after loading a save)
        Q.weimar_seats_used = 1;
        return true;
    } catch (e) {
        if (typeof console !== 'undefined') console.log('Weimar seat system failed, using the old calculation:', e);
        Q.weimar_seats_used = 0;
        return false;
    }
}


// State (Landtag) elections: the seat system's projection for the districts of a state, with the same national numbers
// and regional patterns as the Reichstag map, times a small Landtag factor per party (how that state's Landtag votes differed
// from its Reichstag votes historically). Event tweaks in the scenes still apply on top, relative to the scene's own factors.
var WeimarStates = (function () {
    // Prussia's districts (seat-map ids without the 'path' prefix): its constituencies plus its parts of the mixed ones
    // (Erfurt, Hohenzollern, Waldeck...), without Anhalt, Oldenburg, Bremen, Brunswick, Lippe, Schaumburg-Lippe and Lübeck.
    var PRUSSIA = '1845,2045,2067,1849,2061,149,2046,1848,2057,1837,2069,1838,2068,1839,1840,2041,2042,1834,1841,1847,12396-7-4,12177-4-9,2115,2098,1833,1835,1846,2062,1832,2064,1836,2138,2101,2054,2058,2059,2055,308-9,320-0,306-8,321-0,305-1,555-9-9,545-9-1,544-4-8,242-5,251-3,261-8,543-8-0,237-0,200,540-4-8,282-4,551-7-1,541-7-1,283-8,270,339,8893,8836,8838,210,9088,217,690,222,228,697,8831,244,258,79,1477,52,153,8833,1464,9177,1476,2202,9049,307,1856,1857,338,46,8864,1468,1475,2200,142,1466,1467,1509,1812,1831,1521,1814,12367-4-9,1853,1535,9707,1444,9283,1445,1473,1483,1478,1870,1485,1480,1482,1484,9712,2118,1486,1488,1490,1481,1449,1450,12195-6-3,12374-2-3,1491,1487,1489,1446,1447,1492,9522,9711,9708,726,9516,731,2,43,1875,1876,1502,1504,1533,1518,1505,1524,1501,1506,1530,1503,1531,1534,1499,1529,1883,1884,1520,1500,1528,1532,1498,12423-4-0,1523,1527,1512,1515,1879,1880,1517,10240,1514,12425-4-6,1496,12422-6-1,9029,1526,1497,1494,1881,1882,1495,1516,161,1511,1525,1513,11903-2-9,11899-5-0,11897-8-6,11891-4-7,11900-8-9,11895-5-0,11894-9-5,11901-7-5,11864-1-0,11893-8-1,11890-2-1,12161-5-4,11892-4-1,12216-5-0,12217-7-4,11902-7-4,12162-6-7,11865-8-4,11898-8-2,166,10432,179,1260,48,9111,87,89,797,155,785,58,119,10419,787,789,10418,106,327,10386,10486,221,241,8899,10514,231,10371,268,319,297,285,636,350,8901,10385,10484,169,162,10478,302,622,10639,2980,587,10697,584,10713,10642,10768,10645,11038,1143,349,346,278,12950,12949,276,17,19,21,416,449,347,585,275,973,13005,279,20,12999,1940,1957,1941,2079,1948,2091,1949,1902,168,2078,1910,128,1900,14,1911,2044,32,27,1682,1251,1188,1557,1656,1796,1148,100,121,1151,1651,1615,101,1795,97,1610,1888,158,1581,41,1578,92,76,72,1725,1738,90,104,73,1737,167,165,123,122,124,138,1404,1352,1365,1362,146,1243,1240,172,1147,1241,198,1418,1348,1426,53,1248,194,156,188,1239,1197,2321,2383,12419-5,2208,191,2324,181,2352,2338,236,2320,160,67,2357-0,2359,2362,2385,235,2396,2458,2397,2410,234,118,2446,113,226,2419,232,1361,257,2480,2466,195,2482,2349,215,2468,254,2469,2474,205,2467,250,2495,2525,2499,29,2481,2507,321,2515,1-4,2526,196,183,2479,2514,2966,2948,495,2849,2626,2844,147,322,2865,2885,537,2842,2884,2840,2954,475,2864,535,548,532,2887,516,2739,2759,2780,145,2758,2550,3064,2698,3768,3770,508,3581,509,3970,299,2717,2247,2219,25,2244,2220,305,130,13,24,2284,2279,306,33,50,2201,57,2223,2227,2234,2987,2983,3057,3391,303,9,11,3036,3221,3,3407,3238,3390,3340,4213,4448,8789,4214,4571,3294,3312,211,4105,85,102,103,329,185,354,2471,77,2160,80,2153,2163,94,96,2165,318,140,95,152,2156,154,91,108,2189,131,2159,2164,137,159,5914,28,2065,2066,2056,2139,2060,534-9-6,538-9-3,219-0,61,8834,12397-5-4,1872,2203,11896-4-7,15,10518,10417,1298,549,141,455,877,1950,1585,1363,1382,1479,1195,243,528,313,2920,2944,517,2278,2224,2157';
    // Wurttemberg = Reichstag constituency 31 minus Prussian Hohenzollern (Hechingen, Sigmaringen).
    var WURTTEMBERG = '5661,406,6287,5460,372,6309,5338,436,5349,5597,380,5613,344,337,5492,5409,5592,394,5401,417,5643,5531,5352,5870,5374,240,6310,440,6389,328,5450,434,5633,1,5850,5528,5642,5747,5373,5903,423,6461,457,6267,363,6062,6369,446,6115,324,326,342,6417,5381,6102,377,5382,430,340,389,6442,5422';
    // Thuringia = Reichstag constituency 12 minus Prussian Erfurt and Schmalkalden.
    var THURINGIA = '177,11258,659,554,105,10832,282,237,648,134,626,242,246,10831,10641,8167,597,601,11055,143,10937,583,10643,558,10482,260';
    var STATES = {
        // Prussia: the Landtag voted like the Reichstag. On 20 May 1928 (same day) every party's Landtag share was within 1-3%
        // of its Reichstag share in these districts, so no Landtag factors.
        prussia: { ids: PRUSSIA, landtag: {} },
        // Saxony = Reichstag constituencies 28-30 exactly. Landtag factors: 1929 Landtag vs 1928 Reichstag and 1930 Landtag vs
        // 1930 Reichstag, within Saxony (NSDAP left at 1: it grew between the dates; DDP from 1929 only: 1930 is muddled by the VNR;
        // KPD at 1 because the scenes take the KPO out of it afterwards; splinter lists hardly ran in Landtag elections; WP 1.37
        // historically, set to 1.25 because the game's monthly splinter drain already hands it some of their voters).
        saxony: {
            cons: [28, 29, 30],
            landtag: { spd: 1.0, sapd: 1.0, srpd: 1.0, kpd: 1.0, ddp: 0.8, tiny: 0.15, lvp: 1.0, z: 1.0, dvp: 1.26, dnvp: 0.88, kvp: 0.88, dnf: 0.88,
                nsdap: 1.0, dnef: 1.0, wp: 1.25, agr_cnblp: 1.06, agr_slv: 1.06, agr_rlb: 1.06, agr_dbp: 1.06, vrp: 0.81, csvd: 0.87 }
        },
        // Bavaria = Reichstag constituencies 24-27 (with the Palatinate and Coburg). The Landtag voted like the Reichstag: on
        // 20 May 1928 (same day) every party was within a few percent, and in April 1932 the BVP and NSDAP matched July's
        // Reichstag vote to 0.1 points. So no factors, except the splinter lists (1928: 1.0% against 1.7%) and the ASPD (never ran).
        bavaria: { cons: [24, 25, 26, 27], landtag: { tiny: 0.6, aspd: 0 } },
        // Wurttemberg: Landtag factors from 20 May 1928 (same day as the Reichstag) and 24 April 1932 (against July's Reichstag,
        // allowing for the national drift between the two), in these districts. The Landtag ran ahead for the DDP (its old
        // stronghold), the Peasants' and Winegrowers' League and the CSVD, and behind for the NSDAP, SPD and KPD.
        wurttemberg: {
            ids: WURTTEMBERG,
            landtag: { spd: 0.95, srpd: 0.95, sapd: 0.95, kpd: 0.95, ddp: 1.15, lvp: 1.1, z: 1.0, dvp: 1.0, dnvp: 1.0, kvp: 1.0, dnf: 1.0, nsdap: 0.9,
                agr_cnblp: 1.15, agr_slv: 1.15, agr_rlb: 1.15, agr_dbp: 1.15, csvd: 1.15, vrp: 0.9, wp: 0.85, tiny: 0.3, aspd: 0 }
        },
        // Thuringia: Landtag factors from 8 Dec 1929 against the Reichstag vote in these districts between May 1928 and Sept 1930
        // (the game's only Thuringian election; 31 July 1932, same day as the Reichstag, as a check). KPD 0.9: KPD+KPO together
        // ran behind the Reichstag KPD, and the scene still takes the KPO out afterwards. Landbund and WP ran well ahead of their
        // Reichstag vote; the Centre ran on its own only in 1929. The ASPD never ran in Thuringia.
        thuringia: {
            ids: THURINGIA,
            landtag: { spd: 1.0, sapd: 1.0, srpd: 1.0, kpd: 0.9, ddp: 0.85, tiny: 0.15, dhp: 0.15, lvp: 1.0, z: 1.0, dvp: 1.05, dnvp: 0.9, kvp: 0.9, dnf: 0.9,
                nsdap: 1.0, dnef: 1.0, wp: 1.4, agr_cnblp: 1.25, agr_slv: 1.25, agr_rlb: 1.25, agr_dbp: 1.25, vrp: 0.8, csvd: 1.0, aspd: 0 }
        }
    };
    var OTHER_GROUPS = { farm: ['agr_cnblp', 'agr_slv', 'agr_rlb', 'agr_dbp'], wp: ['wp'], vrp: ['vrp'], csvd: ['csvd'], rest: ['vrp', 'csvd', 'dhp', 'tiny'], nonfarm: ['wp', 'vrp', 'csvd', 'dhp', 'tiny'] };
    var cache = {};
    function project(Q, state) {
        var out = null, key = null;
        try {
            if (typeof WeimarSeats !== 'undefined' && typeof WEIMAR_SEATS_DATA !== 'undefined' && STATES[state]) {
                // cached by the actual inputs, so a reloaded save of the same month never gets another game's result
                var json = JSON.stringify(weimarSeatInputs(Q).inputs);
                key = state + ':' + json;
                if (cache.key === key) return cache.value;
                var inputs = JSON.parse(json); inputs.wantDistricts = true;
                var r = WeimarSeats.allocate(WEIMAR_SEATS_DATA, inputs), inState = {}, v = {}, tot = 0;
                var byId = {};
                if (STATES[state].ids) STATES[state].ids.split(',').forEach(function (x) { byId['path' + x] = 1; });
                else STATES[state].cons.forEach(function (c) { inState[c] = 1; });
                Object.keys(r.districts || {}).forEach(function (id) {
                    var d = WEIMAR_SEATS_DATA.districts[id]; if (!d || !(STATES[state].ids ? byId[id] : inState[d.p[0][0]])) return;
                    Object.keys(r.districts[id]).forEach(function (l) { var x = r.districts[id][l] * d.v; v[l] = (v[l] || 0) + x; tot += x; });
                });
                if (tot > 0) {
                    out = {}; Object.keys(v).forEach(function (l) { out[l] = v[l] / tot * 100; });
                    // Nazi split: the factions add up to the NSDAP column; naziFrac keeps each one's share of it in this state
                    var fids = ['nsdap_hitler', 'dsu', 'nvf'].filter(function (l) { return out[l] > 0; });
                    if (fids.length) {
                        var nz = fids.reduce(function (s, l) { return s + out[l]; }, 0);
                        out.naziFrac = {}; fids.forEach(function (l) { out.naziFrac[l] = out[l] / nz; delete out[l]; });
                        out.nsdap = nz;
                    }
                }
            }
        } catch (e) { if (typeof console !== 'undefined') console.log('State projection failed, using the old calculation:', e); out = null; }
        if (key) cache = { key: key, value: out };
        return out;
    }
    function lt(state, l) { var f = STATES[state].landtag[l]; return f === undefined ? 1 : f; }
    function otherLists(p) { return Object.keys(p).filter(function (l) { return WEIMAR_OTHER_LISTS.indexOf(l) >= 0 || l === 'tiny'; }); }
    return {
        has: function (Q, state) { return !!project(Q, state); },
        // A party's vote in the state, before the scene rescales everything to 100%. factor: the scene's factor after its event
        // tweaks; base: the same factor before them (so a tweak keeps its relative size). A party the scene doesn't run (base 0) gets 0.
        vote: function (Q, state, party, factor, base) {
            var p = project(Q, state);
            if (!p) return (Q[party + '_votes'] || 0) * factor;
            if (!base) return factor ? (Q[party + '_votes'] || 0) * factor : 0;
            var rel = factor / base;
            if (party === 'z') rel = 1;   // the projection decides the Centre/CVP (the scene's Stegerwald tweaks were stand-ins for its spread)
            if (party === 'other') return otherLists(p).reduce(function (s, l) { return s + p[l] * lt(state, l); }, 0) * rel;
            var l = lt(state, party);
            if (party === 'kvp' && Q.dnvp_dvp_formed) {   // FKP: its map already blends DVP and its conservative partner
                var dvpShare = Q.fkp_dvp_share != undefined ? Q.fkp_dvp_share : 0.4;
                l = dvpShare * lt(state, 'dvp') + (1 - dvpShare) * lt(state, Q.fkp_from_kvp ? 'kvp' : 'dnvp'); rel = 1;
            }
            return (p[party] || 0) * l * rel;
        },
        // Nazi split: a faction's share of the Nazi vote in the state (the same split and regional tilt as the Reichstag map);
        // the national share if the projection isn't available.
        naziShare: function (Q, state, faction) {
            var p = project(Q, state);
            if (p && p.naziFrac) return p.naziFrac[faction] || 0;
            if (faction === 'nsdap_hitler') return 1 - (Q.nazi_main_frac || 0);
            return Q.nazi_dep_split && (faction === (Q.nvf_exist ? 'nvf' : 'dsu')) ? (Q.nazi_main_frac || 0) : 0;
        },
        // Deportation paths: the NSVP and the DAP or DNRK run as separate lists, so each must clear the state's threshold on its
        // own. vote: the state's Nazi vote (%). Returns the Nazi vote that wins seats and the DAP/DNRK's part of those seats.
        naziLists: function (Q, state, vote, threshold) {
            var f = WeimarStates.naziShare(Q, state, Q.nvf_exist ? 'nvf' : 'dsu');
            var vm = Math.round((vote || 0) * f * 10) / 10, vn = Math.round(((vote || 0) - vm) * 10) / 10;   // as shown on screen
            var sm = vm >= threshold ? vm : 0, sn = vn >= threshold ? vn : 0;
            return { seats: sm + sn, mainSeatShare: sm + sn > 0 ? sm / (sm + sn) : 0 };
        },
        // How the state's Others split between the groups the scene shows (farmers, WP, VRP, CSVD), from the projection.
        // National: the part of Others (0-1) that a group of lists ('farm', 'wp', ...) holds, weighting each voter group by size.
        nationalOtherShare: function (Q, group) {
            if (typeof OtherLists === 'undefined') return 0;
            var a = OtherLists.amounts(Q), lists = OTHER_GROUPS[group] || [], part = 0, all = 0;
            OtherLists.GROUPS.forEach(function (g, i) {
                var w = g === 'unemployed' ? (Q.unemployed || 0) : (Q[g] || 0);
                Object.keys(a).forEach(function (l) { var x = w * (a[l][i] || 0); all += x; if (lists.indexOf(l) >= 0) part += x; });
            });
            return all > 0 ? part / all : 0;
        },
        otherShare: function (Q, state, group, groups, fallback) {
            var p = project(Q, state); if (!p) return fallback;
            var amt = function (g) { return (OTHER_GROUPS[g] || []).reduce(function (s, l) { return s + (p[l] || 0) * lt(state, l); }, 0); };
            var tot = groups.reduce(function (s, g) { return s + amt(g); }, 0);
            return tot > 0 ? amt(group) / tot : fallback;
        }
    };
})();
