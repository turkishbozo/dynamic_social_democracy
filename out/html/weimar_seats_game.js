// Connects the Weimar seat system (weimar_seats.js + weimar_seats_data.js) to the game's Reichstag election.
// Sets Q[party + '_r'] (seat %) for every party in Q.parties and the small-party/BVP breakdown.
// Returns false (and changes nothing) if the seat system isn't available, so the old calculation runs instead.
function weimarGameSeats(Q) {
    Q.weimar_seats_used = 0;
    if (typeof WeimarSeats === 'undefined' || typeof WEIMAR_SEATS_DATA === 'undefined') return false;
    try {
        var OTHER_LISTS = ['agr_cnblp', 'agr_dbp', 'agr_rlb', 'agr_slv', 'wp', 'vrp', 'dhp', 'csvd', 'aspd'];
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
        // Valid votes cast, by year (sets how far 60,000 votes go)
        var VOTES = { 1928: 30753247, 1929: 32800000, 1930: 34956471, 1931: 36000000, 1932: 36882964 };
        var totalVotes = VOTES[Q.year] || (Q.year < 1928 ? VOTES[1928] : 39343331);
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
        var inputs = {
            nsdapPeak: Q.nsdap_map_peak,
            zSplit: zSplit,
            national: national, support: support, classWeights: cw, unemployment: Q.unemployed || 0, totalVotes: totalVotes,
            flags: { year: Q.year, cvp_formed: Q.cvp_formed, dnvp_dvp_formed: Q.dnvp_dvp_formed, csvd_formed: Q.csvd_formed, aspd_other: Q.aspd_other, dbp_north_gone: Q.dbp_north_gone },
            ineligible: ineligible, connections: conn,
            otherMix: typeof OtherLists !== 'undefined' ? OtherLists.mix(Q) : undefined, merge: merge
        };
        var r = WeimarSeats.allocate(WEIMAR_SEATS_DATA, JSON.parse(JSON.stringify(inputs)));
        if (!r.total) return false;
        // Seat shares, rounded to one decimal and summing to 100
        var best = null;
        Q.parties.forEach(function (party) {
            Q['old_' + party + '_r'] = Q[party + '_r'];
            Q['original_' + party + '_r'] = Math.round((Q[party + '_votes'] || 0) * 10) / 10;
            Q[party + '_r'] = Math.round((r.pct[party] || 0) * 10) / 10;
            if (best === null || Q[party + '_r'] > Q[best + '_r']) best = party;
        });
        var sum = Q.parties.reduce(function (s, party) { return s + Q[party + '_r']; }, 0);
        if (best && sum > 0) Q[best + '_r'] = Math.round((Q[best + '_r'] + 100 - sum) * 10) / 10;
        var pct = function (lists) { return Math.round(lists.reduce(function (s, l) { return s + (r.lists[l] || 0); }, 0) / r.total * 1000) / 10; };
        Q.ws_cnblp_r = pct(['agr_cnblp', 'agr_dbp', 'agr_rlb', 'agr_slv']);
        Q.ws_wp_r = pct(['wp']);
        Q.ws_csvd_r = pct(['csvd']);
        Q.ws_aspd_r = pct(['aspd']);
        Q.ws_bvp_r = pct(['bvp']);
        Q.ws_total_seats = r.total;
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
