/**
 * reconciliation-import.js — BOE / IGST Matching Engine for Import of Goods
 *
 * Matches GSTR-2B IMPG/IMPGSEZ records against Import Purchase Register
 * strictly by sanitized Bill of Entry Number + IGST Amount (±₹1 tolerance).
 */

const ImportReconciliationEngine = (() => {
    const TOLERANCE = 1.0; // ₹1 rounding tolerance for IGST

    /**
     * Strips leading zeros and whitespace from a BOE number.
     * "0007895" → "7895",  " 007895 " → "7895"
     */
    function sanitizeBOE(boe) {
        const s = String(boe || '').trim();
        // Remove leading zeros but keep at least one digit
        const stripped = s.replace(/^0+/, '');
        return stripped || (s.length ? '0' : '');
    }

    /**
     * Main reconciliation entry point.
     * @param {Array} b2bImports  — IMPG + IMPGSEZ records from GSTR-2B
     * @param {Array} booksImports — Import Purchase Register records
     * @returns {{ summary, rows }}
     */
    function reconcile(b2bImports, booksImports) {
        const result   = [];
        const usedBooks = new Set();

        // Build Books lookup: sanitized BOE → [index, ...]
        const booksMap = new Map();
        for (var i = 0; i < booksImports.length; i++) {
            var key = sanitizeBOE(booksImports[i].boeNo);
            if (!booksMap.has(key)) booksMap.set(key, []);
            booksMap.get(key).push(i);
        }

        // Match each 2B import record
        for (var b of b2bImports) {
            var boeKey = sanitizeBOE(b.boeNo || b.invoiceNo);
            var candidates = booksMap.get(boeKey) || [];
            var matched = null;

            for (var idx of candidates) {
                if (usedBooks.has(idx)) continue;
                matched = idx;
                break;
            }

            if (matched !== null) {
                var bk = booksImports[matched];
                usedBooks.add(matched);
                var igstOk = Math.abs((b.igst || 0) - (bk.igst || 0)) <= TOLERANCE;
                result.push(buildRow(b, bk, igstOk ? 'matched' : 'mismatch'));
            } else {
                result.push(buildRow(b, null, 'not_in_books'));
            }
        }

        // Remaining Books records not matched to any 2B entry
        for (var j = 0; j < booksImports.length; j++) {
            if (usedBooks.has(j)) continue;
            result.push(buildRow(null, booksImports[j], 'not_in_2b'));
        }

        return { summary: buildSummary(result), rows: result };
    }

    function buildRow(b, bk, status) {
        var b2b_igst   = b  ? round2(b.igst  || 0) : null;
        var books_igst = bk ? round2(bk.igst || 0) : null;
        return {
            boeNo:        sanitizeBOE((b || bk).boeNo || (b || bk).invoiceNo || ''),
            boeNoRaw:     (b || bk).boeNo || (b || bk).invoiceNo || '',
            boeDate:      b  ? (b.boeDate  || b.invoiceDate  || '') : (bk ? (bk.boeDate || bk.invoiceDate || '') : ''),
            portCode:     b  ? (b.portCode || '') : (bk ? (bk.portCode || '') : ''),
            sourceSheet:  b  ? (b.sourceSheet || b.invoiceType || 'IMPG') : '',
            b2b_taxable:  b  ? round2(b.taxableValue  || 0) : null,
            b2b_igst,
            b2b_cess:     b  ? round2(b.cess  || 0) : null,
            books_taxable: bk ? round2(bk.taxableValue || 0) : null,
            books_igst,
            books_cess:    bk ? round2(bk.cess || 0) : null,
            diff_igst:    (b2b_igst !== null && books_igst !== null) ? round2(b2b_igst - books_igst) : null,
            status,
        };
    }

    function buildSummary(rows) {
        var matched = 0, mismatches = 0, notInBooks = 0, notIn2B = 0;
        var b2b_igst = 0, books_igst = 0;
        for (var r of rows) {
            if      (r.status === 'matched')      matched++;
            else if (r.status === 'mismatch')     mismatches++;
            else if (r.status === 'not_in_books') notInBooks++;
            else if (r.status === 'not_in_2b')    notIn2B++;
            if (r.b2b_igst   !== null) b2b_igst   += r.b2b_igst;
            if (r.books_igst !== null) books_igst += r.books_igst;
        }
        return {
            total: rows.length, matched, mismatches, notInBooks, notIn2B,
            b2b_igst:   round2(b2b_igst),
            books_igst: round2(books_igst),
            diff_igst:  round2(b2b_igst - books_igst),
            matchPct:   rows.length > 0 ? round2(matched / rows.length * 100) : 0,
        };
    }

    function round2(n) { return Math.round(n * 100) / 100; }

    return { reconcile, sanitizeBOE };
})();
