/**
 * reconciliation.js — Core Reconciliation Engine v2
 *
 * Output per GSTIN:
 *   - 2B CGST / SGST / IGST totals
 *   - Books CGST / SGST / IGST totals
 *   - Diff CGST / SGST / IGST
 *   - Invoice-level detail with individual status
 *   - GSTIN-level status badges
 */

const ReconciliationEngine = (() => {
    const TOLERANCE = 10.0; // ₹10 rounding tolerance

    /**
     * Main entry point
     * @param {Array} b2bRecords   — GSTR 2B records
     * @param {Array} prRecords    — Purchase Register records
     * @param {Array} g3bRecords   — GSTR 3B summary records (optional)
     */
    function reconcile(b2bRecords, prRecords, g3bRecords = []) {

        // ── Debug: log exact GSTIN + normalized invoice no for any suspicious invoice
        const DEBUG_INV = window.__debugInvoice ? window.__debugInvoice.toUpperCase() : null;
        if (DEBUG_INV) {
            console.group('[Recon Debug] Invoice: ' + DEBUG_INV);
            const b2bHits = b2bRecords.filter(r => Fmt.normalizeInvoiceNo(r.invoiceNo).includes(DEBUG_INV) || r.invoiceNo.toUpperCase().includes(DEBUG_INV));
            const prHits  = prRecords.filter(r  => Fmt.normalizeInvoiceNo(r.invoiceNo).includes(DEBUG_INV) || r.invoiceNo.toUpperCase().includes(DEBUG_INV));
            console.log('2B matches:', b2bHits.map(r => ({ raw: r.invoiceNo, normalized: Fmt.normalizeInvoiceNo(r.invoiceNo), gstin: Fmt.normalizeGstin(r.supplierGstin), rawGstin: r.supplierGstin })));
            console.log('Books matches:', prHits.map(r => ({ raw: r.invoiceNo, normalized: Fmt.normalizeInvoiceNo(r.invoiceNo), gstin: Fmt.normalizeGstin(r.supplierGstin), rawGstin: r.supplierGstin })));
            console.groupEnd();
        }

        // Group by GSTIN
        const b2bByGstin = groupByGstin(b2bRecords, 'returnPeriod');
        const prByGstin  = groupByGstin(prRecords, 'period');

        // All unique GSTINs
        const allGstins = new Set([...b2bByGstin.keys(), ...prByGstin.keys()]);

        const gstinSummary = [];

        for (const gstin of allGstins) {
            const b2bInvs = b2bByGstin.get(gstin) || [];
            const prInvs  = prByGstin.get(gstin)  || [];
            const name    = (b2bInvs[0] || prInvs[0] || {}).supplierName || '';

            // Match invoices within this GSTIN
            const invoices = matchInvoices(b2bInvs, prInvs);

            // Aggregate 2B totals (from original b2b records)
            const b2b_cgst = round2(b2bInvs.reduce((s, r) => s + (r.cgst || 0), 0));
            const b2b_sgst = round2(b2bInvs.reduce((s, r) => s + (r.sgst || 0), 0));
            const b2b_igst = round2(b2bInvs.reduce((s, r) => s + (r.igst || 0), 0));

            // Aggregate Books totals
            const books_cgst = round2(prInvs.reduce((s, r) => s + (r.cgst || 0), 0));
            const books_sgst = round2(prInvs.reduce((s, r) => s + (r.sgst || 0), 0));
            const books_igst = round2(prInvs.reduce((s, r) => s + (r.igst || 0), 0));

            // Differences
            const diff_cgst = round2(b2b_cgst - books_cgst);
            const diff_sgst = round2(b2b_sgst - books_sgst);
            const diff_igst = round2(b2b_igst - books_igst);

            // GSTIN status flags
            const statusFlags = getStatusFlags(invoices);
            const statusList  = buildStatusList(statusFlags, diff_cgst, diff_sgst, diff_igst);

            // If GSTIN-level net diff is within tolerance, promote all per-invoice
            // 'mismatch' statuses to 'matched' so summary counts and exports are consistent.
            if (statusList.length === 1 && statusList[0] === 'matched') {
                for (const inv of invoices) {
                    if (inv.status === 'mismatch') inv.status = 'matched';
                }
            }

            gstinSummary.push({
                gstin,
                name,
                b2b_cgst, b2b_sgst, b2b_igst,
                b2b_total: round2(b2b_cgst + b2b_sgst + b2b_igst),
                books_cgst, books_sgst, books_igst,
                books_total: round2(books_cgst + books_sgst + books_igst),
                diff_cgst, diff_sgst, diff_igst,
                diff_total: round2(diff_cgst + diff_sgst + diff_igst),
                invoiceCount2B: b2bInvs.length,
                invoiceCountBooks: prInvs.length,
                statusFlags,
                statusList,   // e.g. ['mismatch', 'not_in_books']
                invoices,     // invoice-level detail
            });
        }

        // ── Pass 2: Cross-GSTIN fallback — match orphaned 2B (not_in_books) against
        // orphaned Books (not_in_2b) by normalized invoice no + tax amounts.
        // Flags as 'gstin_mismatch' so the user can see the GSTIN discrepancy.
        const orphan2B   = [];  // { inv, gstin }
        const orphanBooks = []; // { inv, gstin }
        for (const g of gstinSummary) {
            for (const inv of g.invoices) {
                if (inv.status === 'not_in_books') orphan2B.push({ inv, gstin: g.gstin });
                if (inv.status === 'not_in_2b')    orphanBooks.push({ inv, gstin: g.gstin });
            }
        }

        if (orphan2B.length > 0 && orphanBooks.length > 0) {
            // Pass 3a: exact normalised invoice number + amounts within tolerance
            const booksOrphanMap = new Map();
            for (const ob of orphanBooks) {
                const key = Fmt.normalizeInvoiceNo(ob.inv.invoiceNo);
                if (!booksOrphanMap.has(key)) booksOrphanMap.set(key, []);
                booksOrphanMap.get(key).push(ob);
            }
            const usedBooksOrphans = new Set();

            for (const o2 of orphan2B) {
                const key = Fmt.normalizeInvoiceNo(o2.inv.invoiceNo);
                const candidates = booksOrphanMap.get(key) || [];
                for (const ob of candidates) {
                    if (usedBooksOrphans.has(ob)) continue;
                    if (!isValueMatch(
                        { cgst: o2.inv.b2b_cgst || 0, sgst: o2.inv.b2b_sgst || 0, igst: o2.inv.b2b_igst || 0 },
                        { cgst: ob.inv.books_cgst || 0, sgst: ob.inv.books_sgst || 0, igst: ob.inv.books_igst || 0 }
                    )) continue;
                    o2.inv.status = 'gstin_mismatch';
                    ob.inv.status = 'gstin_mismatch';
                    o2.inv.matchedGstin = ob.gstin;
                    ob.inv.matchedGstin = o2.gstin;
                    usedBooksOrphans.add(ob);
                    break;
                }
            }

            // Pass 3b: GSTIN-similarity sweep — catches cases where invoice numbers or
            // amounts don't match cleanly but both GSTINs belong to the same legal entity.
            //
            // GSTIN anatomy (15 chars):
            //   [0-1]  State code   (2 digits) ← must match — different state = different registration
            //   [2-11] PAN          (10 chars) ← must match — same legal entity
            //   [12]   Entity number            ← error-prone (typo target)
            //   [13]   'Z'                      ← error-prone
            //   [14]   Check digit              ← error-prone
            //
            // Match key = first 12 chars (state + PAN).  If the last 3 chars differ,
            // it is a typo in entity/check digit for the same party in the same state.
            // Different state codes = genuinely different registrations — not flagged.
            function gstinPan(g) {
                return g.length >= 12 ? g.slice(0, 12) : g;
            }

            var orphan2BByGstin    = {};
            var orphanBooksByGstin = {};
            for (var oi = 0; oi < orphan2B.length; oi++) {
                var o2 = orphan2B[oi];
                if (o2.inv.status !== 'not_in_books') continue;
                if (!orphan2BByGstin[o2.gstin]) orphan2BByGstin[o2.gstin] = [];
                orphan2BByGstin[o2.gstin].push(o2);
            }
            for (var oi = 0; oi < orphanBooks.length; oi++) {
                var ob = orphanBooks[oi];
                if (ob.inv.status !== 'not_in_2b') continue;
                if (!orphanBooksByGstin[ob.gstin]) orphanBooksByGstin[ob.gstin] = [];
                orphanBooksByGstin[ob.gstin].push(ob);
            }

            // Build PAN → Books GSTINs lookup
            var booksPanMap = {};
            var booksGstins = Object.keys(orphanBooksByGstin);
            for (var bki = 0; bki < booksGstins.length; bki++) {
                var gb = booksGstins[bki];
                var pan = gstinPan(gb);
                if (!booksPanMap[pan]) booksPanMap[pan] = [];
                booksPanMap[pan].push(gb);
            }

            var b2bGstins = Object.keys(orphan2BByGstin);
            for (var bi = 0; bi < b2bGstins.length; bi++) {
                var g2  = b2bGstins[bi];
                var pan = gstinPan(g2);
                var matches = booksPanMap[pan] || [];
                for (var mi = 0; mi < matches.length; mi++) {
                    var gb = matches[mi];
                    if (gb === g2) continue;
                    if (!orphanBooksByGstin[gb]) continue; // already consumed
                    var items2B = orphan2BByGstin[g2];
                    var itemsB  = orphanBooksByGstin[gb];
                    for (var ii = 0; ii < items2B.length; ii++) {
                        items2B[ii].inv.status       = 'gstin_mismatch';
                        items2B[ii].inv.matchedGstin = gb;
                    }
                    for (var ii = 0; ii < itemsB.length; ii++) {
                        itemsB[ii].inv.status       = 'gstin_mismatch';
                        itemsB[ii].inv.matchedGstin = g2;
                    }
                    delete orphanBooksByGstin[gb];
                    break;
                }
            }
        }

        // Sort by absolute total difference descending
        gstinSummary.sort((a, b) => Math.abs(b.diff_total) - Math.abs(a.diff_total));

        // Overall summary
        const summary = buildSummary(b2bRecords, prRecords, gstinSummary);

        // 3B comparison
        const gstr3bComparison = build3BComparison(g3bRecords, b2bRecords, prRecords);

        return { summary, gstinSummary, gstr3bComparison };
    }

    /** Group records by GSTIN into a Map (normalizes GSTIN to remove hidden whitespace) */
    function groupByGstin(records) {
        const map = new Map();
        for (const r of records) {
            const g = Fmt.normalizeGstin(r.supplierGstin);
            if (!g) continue;
            if (!map.has(g)) map.set(g, []);
            map.get(g).push(r);
        }
        return map;
    }

    /**
     * Match invoices within a single GSTIN — two passes, both within same GSTIN:
     *
     * Pass 1 — exact normalized Invoice No match → check amounts → Matched / Mismatch
     * Pass 2 — fuzzy Invoice No match (for leftovers) → amounts MUST also match → Matched (fuzzyMatch=true)
     *          if fuzzy invoice found but amounts differ → leave as Not in Books / Not in 2B
     */
    function matchInvoices(b2bInvs, prInvs) {
        const result  = [];
        const usedPR  = new Set();
        const usedB2B = new Set();

        // ── Pass 1: exact normalized invoice number ────────────────────────────
        const prByNorm = new Map();
        for (let i = 0; i < prInvs.length; i++) {
            const key = Fmt.normalizeInvoiceNo(prInvs[i].invoiceNo);
            if (!prByNorm.has(key)) prByNorm.set(key, []);
            prByNorm.get(key).push(i);
        }

        for (let bi = 0; bi < b2bInvs.length; bi++) {
            const b = b2bInvs[bi];
            const key = Fmt.normalizeInvoiceNo(b.invoiceNo);
            const candidates = prByNorm.get(key) || [];
            let pairedIdx = null;
            for (const idx of candidates) {
                if (usedPR.has(idx)) continue;
                pairedIdx = idx;
                break;
            }
            if (pairedIdx !== null) {
                usedPR.add(pairedIdx);
                usedB2B.add(bi);
                const pr = prInvs[pairedIdx];
                result.push(buildInvoiceRow(b, pr, isValueMatch(b, pr) ? 'matched' : 'mismatch'));
            }
        }

        // ── Pass 2: fuzzy invoice number for leftovers, amounts must match ────
        for (let bi = 0; bi < b2bInvs.length; bi++) {
            if (usedB2B.has(bi)) continue;
            const b    = b2bInvs[bi];
            const bKey = Fmt.normalizeInvoiceNo(b.invoiceNo);

            let bestIdx = -1, bestSim = -1;
            for (let i = 0; i < prInvs.length; i++) {
                if (usedPR.has(i)) continue;
                const sim = invoiceSimilarity(bKey, Fmt.normalizeInvoiceNo(prInvs[i].invoiceNo));
                if (sim > bestSim) { bestSim = sim; bestIdx = i; }
            }

            // Require fuzzy similarity ≥ 0.80 AND amounts must match
            if (bestIdx !== -1 && bestSim >= 0.80 && isValueMatch(b, prInvs[bestIdx])) {
                usedPR.add(bestIdx);
                usedB2B.add(bi);
                const pr  = prInvs[bestIdx];
                const row = buildInvoiceRow(b, pr, 'matched');
                row.fuzzyMatch = true;
                result.push(row);
            } else {
                result.push(buildInvoiceRow(b, null, 'not_in_books'));
            }
        }

        // Remaining Books not paired in either pass → not in 2B
        for (let i = 0; i < prInvs.length; i++) {
            if (usedPR.has(i)) continue;
            result.push(buildInvoiceRow(null, prInvs[i], 'not_in_2b'));
        }

        return result;
    }

    /** LCS-based similarity ratio between two strings — returns 0 to 1 */
    function invoiceSimilarity(a, b) {
        if (!a && !b) return 1;
        if (!a || !b) return 0;
        if (a === b)  return 1;
        const m = a.length, n = b.length;
        const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
        for (let i = 1; i <= m; i++)
            for (let j = 1; j <= n; j++)
                dp[i][j] = a[i-1] === b[j-1] ? dp[i-1][j-1] + 1 : Math.max(dp[i-1][j], dp[i][j-1]);
        return dp[m][n] / Math.max(m, n);
    }

    function buildInvoiceRow(b, pr, status) {
        const b2b_cgst = b ? round2(b.cgst || 0) : null;
        const b2b_sgst = b ? round2(b.sgst || 0) : null;
        const b2b_igst = b ? round2(b.igst || 0) : null;
        const books_cgst = pr ? round2(pr.cgst || 0) : null;
        const books_sgst = pr ? round2(pr.sgst || 0) : null;
        const books_igst = pr ? round2(pr.igst || 0) : null;

        return {
            invoiceNo:      (b || pr).invoiceNo,
            invoiceNo2B:    b  ? b.invoiceNo  : null,
            invoiceNoPR:    pr ? pr.invoiceNo : null,
            invoiceDate: b ? b.invoiceDate : (pr ? pr.invoiceDate : ''),
            invoiceType: b ? (b.invoiceType || 'B2B') : '',
            // 2B values
            b2b_taxable: b ? round2(b.taxableValue || 0) : null,
            b2b_cgst, b2b_sgst, b2b_igst,
            b2b_cess:   b ? round2(b.cess || 0) : null,
            b2bId:      b ? b.id : null,
            // Books values
            books_taxable: pr ? round2(pr.taxableValue || 0) : null,
            books_cgst, books_sgst, books_igst,
            books_cess:    pr ? round2(pr.cess || 0) : null,
            prId:          pr ? pr.id : null,
            // Differences (null when one side missing)
            diff_cgst:  (b2b_cgst !== null && books_cgst !== null) ? round2(b2b_cgst - books_cgst) : null,
            diff_sgst:  (b2b_sgst !== null && books_sgst !== null) ? round2(b2b_sgst - books_sgst) : null,
            diff_igst:  (b2b_igst !== null && books_igst !== null) ? round2(b2b_igst - books_igst) : null,
            status,
        };
    }

    /**
     * Amount check — Step 3 of matching hierarchy.
     * Rule: if any 2 of the 3 tax amounts (CGST, SGST, IGST) match within
     * tolerance, the invoice pair is considered Matched.
     * This handles intrastate (CGST+SGST match, IGST=0) and interstate
     * (IGST matches, CGST+SGST=0) invoices correctly.
     */
    function isValueMatch(a, b) {
        const cgstOk = Math.abs((a.cgst || 0) - (b.cgst || 0)) <= TOLERANCE;
        const sgstOk = Math.abs((a.sgst || 0) - (b.sgst || 0)) <= TOLERANCE;
        const igstOk = Math.abs((a.igst || 0) - (b.igst || 0)) <= TOLERANCE;
        const matchCount = (cgstOk ? 1 : 0) + (sgstOk ? 1 : 0) + (igstOk ? 1 : 0);
        return matchCount >= 2;
    }

    function getStatusFlags(invoices) {
        return {
            hasMatched:       invoices.some(i => i.status === 'matched'),
            hasMismatch:      invoices.some(i => i.status === 'mismatch'),
            hasNotInBooks:    invoices.some(i => i.status === 'not_in_books'),
            hasNotIn2B:       invoices.some(i => i.status === 'not_in_2b'),
            hasGstinMismatch: invoices.some(i => i.status === 'gstin_mismatch'),
        };
    }

    function buildStatusList(flags, diff_cgst, diff_sgst, diff_igst) {
        const list = [];
        const gstinDiffWithinTolerance =
            Math.abs(diff_cgst) <= TOLERANCE &&
            Math.abs(diff_sgst) <= TOLERANCE &&
            Math.abs(diff_igst) <= TOLERANCE;

        if (flags.hasMismatch && !gstinDiffWithinTolerance) list.push('mismatch');
        if (flags.hasNotInBooks)    list.push('not_in_books');
        if (flags.hasNotIn2B)       list.push('not_in_2b');
        if (flags.hasGstinMismatch) list.push('gstin_mismatch');
        if (list.length === 0)      list.push('matched');
        return list;
    }

    function buildSummary(b2bRecords, prRecords, gstinSummary) {
        const totalInvoices2B = b2bRecords.length;
        const totalInvoicesPR = prRecords.length;

        let matched = 0, mismatches = 0, notInBooks = 0, notIn2B = 0, gstinMismatch = 0;
        for (const g of gstinSummary) {
            for (const inv of g.invoices) {
                if      (inv.status === 'matched')        matched++;
                else if (inv.status === 'mismatch')       mismatches++;
                else if (inv.status === 'not_in_books')   notInBooks++;
                else if (inv.status === 'not_in_2b')      notIn2B++;
                else if (inv.status === 'gstin_mismatch') gstinMismatch++;
            }
        }

        const b2b_cgst = round2(b2bRecords.reduce((s, r) => s + (r.cgst || 0), 0));
        const b2b_sgst = round2(b2bRecords.reduce((s, r) => s + (r.sgst || 0), 0));
        const b2b_igst = round2(b2bRecords.reduce((s, r) => s + (r.igst || 0), 0));
        const pr_cgst  = round2(prRecords.reduce((s, r)  => s + (r.cgst || 0), 0));
        const pr_sgst  = round2(prRecords.reduce((s, r)  => s + (r.sgst || 0), 0));
        const pr_igst  = round2(prRecords.reduce((s, r)  => s + (r.igst || 0), 0));

        return {
            totalInvoices2B, totalInvoicesPR,
            matched, mismatches, notInBooks, notIn2B,
            totalGstins: gstinSummary.length,
            gstinMismatch,
            b2b_cgst, b2b_sgst, b2b_igst,
            b2b_total: round2(b2b_cgst + b2b_sgst + b2b_igst),
            pr_cgst, pr_sgst, pr_igst,
            pr_total: round2(pr_cgst + pr_sgst + pr_igst),
            diff_cgst: round2(b2b_cgst - pr_cgst),
            diff_sgst: round2(b2b_sgst - pr_sgst),
            diff_igst: round2(b2b_igst - pr_igst),
            diff_total: round2((b2b_cgst + b2b_sgst + b2b_igst) - (pr_cgst + pr_sgst + pr_igst)),
            matchPercentage: totalInvoices2B > 0 ? round2((matched / totalInvoices2B) * 100) : 0,
        };
    }

    function build3BComparison(g3bRecords, b2bRecords, prRecords) {
        if (!g3bRecords || g3bRecords.length === 0) return [];

        const b2bByPeriod = {};
        for (const r of b2bRecords) {
            const p = r.returnPeriod;
            if (!b2bByPeriod[p]) b2bByPeriod[p] = { cgst: 0, sgst: 0, igst: 0 };
            b2bByPeriod[p].cgst += r.cgst || 0;
            b2bByPeriod[p].sgst += r.sgst || 0;
            b2bByPeriod[p].igst += r.igst || 0;
        }
        const prByPeriod = {};
        for (const r of prRecords) {
            const p = r.period;
            if (!prByPeriod[p]) prByPeriod[p] = { cgst: 0, sgst: 0, igst: 0 };
            prByPeriod[p].cgst += r.cgst || 0;
            prByPeriod[p].sgst += r.sgst || 0;
            prByPeriod[p].igst += r.igst || 0;
        }

        return g3bRecords.map(g => {
            const p = g.period;
            const b = b2bByPeriod[p] || { cgst: 0, sgst: 0, igst: 0 };
            const r = prByPeriod[p]  || { cgst: 0, sgst: 0, igst: 0 };
            return {
                period: p,
                g3b:   { cgst: round2(g.cgst), sgst: round2(g.sgst), igst: round2(g.igst) },
                b2b:   { cgst: round2(b.cgst), sgst: round2(b.sgst), igst: round2(b.igst) },
                books: { cgst: round2(r.cgst), sgst: round2(r.sgst), igst: round2(r.igst) },
                diff_3b_vs_2b:   { cgst: round2(g.cgst - b.cgst), sgst: round2(g.sgst - b.sgst), igst: round2(g.igst - b.igst) },
                diff_3b_vs_books: { cgst: round2(g.cgst - r.cgst), sgst: round2(g.sgst - r.sgst), igst: round2(g.igst - r.igst) },
            };
        }).sort((a, b) => b.period.localeCompare(a.period));
    }

    function round2(n) { return Math.round(n * 100) / 100; }

    return { reconcile };
})();
