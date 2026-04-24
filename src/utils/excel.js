/**
 * excel.js — Excel export utilities using SheetJS
 */

const ExcelUtil = (() => {

    // ── Palette ───────────────────────────────────────────────────────────────
    const C = {
        hdrBg:    '1B3A5C',  // dark navy  — main header rows
        hdrFg:    'FFFFFF',
        secBg:    'D6E4F0',  // light blue — section sub-headers
        secFg:    '1B3A5C',
        colHdrBg: '2E75B6',  // medium blue — column header row
        colHdrFg: 'FFFFFF',
        altRow:   'F2F7FB',  // very light blue — alternating data rows
        matched:  'C6EFCE',  matchedFg:  '276221',
        mismatch: 'FFEB9C',  mismatchFg: '9C6500',
        nib:      'FFC7CE',  nibFg:      '9C0006',  // not in books
        ni2b:     'DDEBF7',  ni2bFg:     '1F4E79',  // not in 2B
        gmm:      'FFD966',  gmmFg:      '7F6000',  // gstin mismatch
        py2b:     'C6EFCE',  py2bFg:     '276221',  // matched in prev year 2B (same green as matched)
        white:    'FFFFFF',
        border:   'BDD7EE',
    };

    // ── Style helpers ─────────────────────────────────────────────────────────

    function cellStyle(fill, fontColor, opts) {
        opts = opts || {};
        const s = {};
        if (fill) s.fill = { fgColor: { rgb: fill }, patternType: 'solid' };
        s.font = { color: { rgb: fontColor || '000000' }, bold: !!opts.bold, sz: opts.sz || 10, name: 'Calibri' };
        s.alignment = { horizontal: opts.h || 'left', vertical: 'center', wrapText: !!opts.wrap };
        if (opts.border !== false) {
            const b = { style: 'thin', color: { rgb: C.border } };
            s.border = { top: b, bottom: b, left: b, right: b };
        }
        if (opts.numFmt) s.numFmt = opts.numFmt;
        return s;
    }

    const STYLES = {
        title:   cellStyle(C.hdrBg,    C.hdrFg,   { bold: true, sz: 13, h: 'center', border: false }),
        meta:    cellStyle(C.secBg,    C.secFg,   { sz: 10, border: false }),
        secHdr:  cellStyle(C.secBg,    C.secFg,   { bold: true, h: 'center' }),
        colHdr:  cellStyle(C.colHdrBg, C.colHdrFg,{ bold: true, h: 'center' }),
        label:   cellStyle(null,       '000000',  { bold: true }),
        num:     cellStyle(null,       '000000',  { h: 'right', numFmt: '#,##0.00' }),
        numAlt:  cellStyle(C.altRow,   '000000',  { h: 'right', numFmt: '#,##0.00' }),
        text:    cellStyle(null,       '000000',  {}),
        textAlt: cellStyle(C.altRow,   '000000',  {}),
        // status row variants
        matched: cellStyle(C.matched,  C.matchedFg, { numFmt: '#,##0.00' }),
        matchedT:cellStyle(C.matched,  C.matchedFg, {}),
        mismatch:cellStyle(C.mismatch, C.mismatchFg,{ numFmt: '#,##0.00' }),
        mismatchT:cellStyle(C.mismatch,C.mismatchFg,{}),
        nib:     cellStyle(C.nib,      C.nibFg,   { numFmt: '#,##0.00' }),
        nibT:    cellStyle(C.nib,      C.nibFg,   {}),
        ni2b:    cellStyle(C.ni2b,     C.ni2bFg,  { numFmt: '#,##0.00' }),
        ni2bT:   cellStyle(C.ni2b,     C.ni2bFg,  {}),
        gmm:     cellStyle(C.gmm,      C.gmmFg,   { numFmt: '#,##0.00' }),
        gmmT:    cellStyle(C.gmm,      C.gmmFg,   {}),
        py2b:    cellStyle(C.py2b,     C.py2bFg,  { numFmt: '#,##0.00' }),
        py2bT:   cellStyle(C.py2b,     C.py2bFg,  {}),
    };

    // Write a single styled cell into a worksheet
    function wc(ws, r, c, v, style) {
        const addr = XLSX.utils.encode_cell({ r, c });
        const t = typeof v === 'number' ? 'n' : (v instanceof Date ? 'd' : 's');
        const cell = { v: v == null ? '' : v, t };
        if (style) cell.s = style;
        if (style && style.numFmt) cell.z = style.numFmt;
        ws[addr] = cell;
    }

    // Add a merge span
    function merge(ws, r1, c1, r2, c2) {
        if (!ws['!merges']) ws['!merges'] = [];
        ws['!merges'].push({ s: { r: r1, c: c1 }, e: { r: r2, c: c2 } });
    }

    // Freeze the first `rows` rows
    function freeze(ws, rows) {
        ws['!views'] = [{ state: 'frozen', xSplit: 0, ySplit: rows, topLeftCell: XLSX.utils.encode_cell({ r: rows, c: 0 }) }];
    }

    // Update sheet !ref to cover all written cells
    function updateRef(ws, totalRows, totalCols) {
        ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: totalRows - 1, c: totalCols - 1 } });
    }

    // Pick row text/num style pair by status (pass prevYear2BMatch=true for override)
    function rowStyles(status, alt, prevYear2BMatch) {
        if (prevYear2BMatch) return { t: STYLES.py2bT, n: STYLES.py2b };
        switch (status) {
            case 'matched':      return { t: STYLES.matchedT,  n: STYLES.matched  };
            case 'mismatch':     return { t: STYLES.mismatchT, n: STYLES.mismatch };
            case 'not_in_books': return { t: STYLES.nibT,      n: STYLES.nib      };
            case 'not_in_2b':    return { t: STYLES.ni2bT,     n: STYLES.ni2b     };
            case 'gstin_mismatch': return { t: STYLES.gmmT,   n: STYLES.gmm      };
            case 'prev_year_2b': return { t: STYLES.py2bT,    n: STYLES.py2b     };
            default: return alt
                ? { t: STYLES.textAlt, n: STYLES.numAlt }
                : { t: STYLES.text,    n: STYLES.num    };
        }
    }

    // ── Sheet builders ────────────────────────────────────────────────────────

    function buildSummarySheet(results, company, periodLabel) {
        const ws = {};
        const s = results.summary;
        const companyName = company ? company.name : 'Company';
        const gstin = company && company.gstin ? `  |  GSTIN: ${company.gstin}` : '';
        const NUM_COLS = 6;

        let r = 0;

        // Title
        wc(ws, r, 0, 'GST Reconciliation Report', STYLES.title);
        merge(ws, r, 0, r, NUM_COLS - 1); r++;

        wc(ws, r, 0, `Company: ${companyName}${gstin}`, STYLES.meta);
        merge(ws, r, 0, r, NUM_COLS - 1); r++;

        wc(ws, r, 0, `Period: ${periodLabel}`, STYLES.meta);
        merge(ws, r, 0, r, NUM_COLS - 1); r++;

        wc(ws, r, 0, `Generated: ${new Date().toLocaleString('en-IN')}`, STYLES.meta);
        merge(ws, r, 0, r, NUM_COLS - 1); r++;
        r++; // spacer

        // Section: Invoice Statistics
        wc(ws, r, 0, 'INVOICE STATISTICS', STYLES.secHdr);
        merge(ws, r, 0, r, NUM_COLS - 1); r++;

        const stats = [
            ['Total 2B Invoices',    s.totalInvoices2B],
            ['Total Books Invoices', s.totalInvoicesPR],
            ['Matched',              s.matched],
            ['Mismatch in Amounts',  s.mismatches],
            ['Not in Books (2B only)', s.notInBooks],
            ['Not in 2B (Books only)', s.notIn2B],
        ];
        if (s.gstinMismatch) stats.push(['GSTIN Mismatch (Cross-Party)', s.gstinMismatch]);

        for (const [label, val] of stats) {
            wc(ws, r, 0, label, STYLES.label);
            merge(ws, r, 0, r, 3);
            wc(ws, r, 4, val, { ...STYLES.num, font: { ...STYLES.num.font, bold: true }, numFmt: '0' });
            merge(ws, r, 4, r, NUM_COLS - 1);
            r++;
        }
        r++; // spacer

        // Section: ITC Comparison
        wc(ws, r, 0, 'ITC COMPARISON', STYLES.secHdr);
        merge(ws, r, 0, r, NUM_COLS - 1); r++;

        const itcHdrs = ['', 'CGST (₹)', 'SGST (₹)', 'IGST (₹)', 'Total (₹)', ''];
        itcHdrs.forEach((h, c) => wc(ws, r, c, h, STYLES.colHdr)); r++;

        const itcRows = [
            ['2B ITC',    s.b2b_cgst,  s.b2b_sgst,  s.b2b_igst,  s.b2b_total],
            ['Books ITC', s.pr_cgst,   s.pr_sgst,   s.pr_igst,   s.pr_total],
            ['Difference',s.diff_cgst, s.diff_sgst, s.diff_igst, s.diff_total],
        ];
        for (let i = 0; i < itcRows.length; i++) {
            const [lbl, ...nums] = itcRows[i];
            const bg = i === 2 ? C.secBg : (i % 2 === 1 ? C.altRow : null);
            const fgFont = { ...STYLES.label.font };
            wc(ws, r, 0, lbl, cellStyle(bg, C.hdrBg, { bold: true }));
            nums.forEach((n, ci) => wc(ws, r, ci + 1, n ?? 0, cellStyle(bg, i === 2 ? C.hdrBg : '000000', { h: 'right', numFmt: '#,##0.00' })));
            wc(ws, r, 5, '', cellStyle(bg, '000000', {}));
            r++;
        }

        ws['!cols'] = [{ wch: 28 }, { wch: 16 }, { wch: 16 }, { wch: 16 }, { wch: 16 }, { wch: 6 }];
        ws['!rows'] = [{ hpt: 30 }]; // taller title row
        updateRef(ws, r, NUM_COLS);
        return ws;
    }

    function buildGstinSheet(results) {
        const ws = {};
        const headers = [
            'GSTIN', 'Supplier Name',
            '# Inv (2B)', '# Inv (Books)',
            '2B CGST', '2B SGST', '2B IGST', '2B Total',
            'Books CGST', 'Books SGST', 'Books IGST', 'Books Total',
            'Diff CGST', 'Diff SGST', 'Diff IGST', 'Diff Total',
            'Status',
        ];
        const NC = headers.length;
        let r = 0;

        headers.forEach((h, c) => wc(ws, r, c, h, STYLES.colHdr)); r++;

        for (let ri = 0; ri < results.gstinSummary.length; ri++) {
            const g = results.gstinSummary[ri];
            const alt = ri % 2 === 1;
            // Determine dominant status for row color
            const dominantStatus = g.statusList.includes('not_in_books') ? 'not_in_books'
                : g.statusList.includes('not_in_2b') ? 'not_in_2b'
                : g.statusList.includes('mismatch') ? 'mismatch'
                : g.statusList.includes('gstin_mismatch') ? 'gstin_mismatch'
                : g.statusList.includes('prev_year_2b') ? 'prev_year_2b'
                : g.statusList.includes('matched') ? 'matched'
                : null;
            const { t: ts, n: ns } = rowStyles(dominantStatus, alt);

            const row = [
                g.gstin, g.name,
                g.invoiceCount2B, g.invoiceCountBooks,
                g.b2b_cgst, g.b2b_sgst, g.b2b_igst, g.b2b_total,
                g.books_cgst, g.books_sgst, g.books_igst, g.books_total,
                g.diff_cgst, g.diff_sgst, g.diff_igst, g.diff_total,
                g.statusList.map(statusLabel).join(', '),
            ];
            row.forEach((v, c) => {
                const isNum = c >= 2 && c <= 15;
                wc(ws, r, c, v ?? 0, isNum ? ns : ts);
            });
            r++;
        }

        ws['!cols'] = [
            { wch: 20 }, { wch: 28 },
            { wch: 10 }, { wch: 12 },
            { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 13 },
            { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 13 },
            { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 13 },
            { wch: 26 },
        ];
        freeze(ws, 1);
        updateRef(ws, r, NC);
        return ws;
    }

    function buildInvoiceDetailSheet(results) {
        const ws = {};
        const headers = [
            'GSTIN', 'Supplier Name',
            '2B Invoice No', 'Books Invoice No',
            'Invoice Date', 'Type',
            '2B CGST', '2B SGST', '2B IGST',
            'Books CGST', 'Books SGST', 'Books IGST',
            'Diff CGST', 'Diff SGST', 'Diff IGST',
            'Status', 'Match Type',
        ];
        const NC = headers.length;
        let r = 0;

        headers.forEach((h, c) => wc(ws, r, c, h, STYLES.colHdr)); r++;

        let ri = 0;
        for (const g of results.gstinSummary) {
            for (const inv of g.invoices) {
                const alt = ri % 2 === 1;
                const { t: ts, n: ns } = rowStyles(inv.status, alt, inv.prevYear2BMatch);
                const row = [
                    g.gstin, g.name,
                    inv.invoiceNo2B || inv.invoiceNo || '',
                    inv.invoiceNoPR || inv.invoiceNo || '',
                    inv.invoiceDate || '', inv.invoiceType || '',
                    inv.b2b_cgst ?? '', inv.b2b_sgst ?? '', inv.b2b_igst ?? '',
                    inv.books_cgst ?? '', inv.books_sgst ?? '', inv.books_igst ?? '',
                    inv.diff_cgst ?? '', inv.diff_sgst ?? '', inv.diff_igst ?? '',
                    statusLabel(inv.status, inv),
                    inv.fuzzyMatch ? 'Fuzzy Match' : 'Exact',
                ];
                row.forEach((v, c) => {
                    const isNum = c >= 6 && c <= 14;
                    wc(ws, r, c, v, isNum ? ns : ts);
                });
                r++; ri++;
            }
        }

        ws['!cols'] = [
            { wch: 20 }, { wch: 26 },
            { wch: 20 }, { wch: 20 },
            { wch: 14 }, { wch: 8 },
            { wch: 12 }, { wch: 12 }, { wch: 12 },
            { wch: 12 }, { wch: 12 }, { wch: 12 },
            { wch: 12 }, { wch: 12 }, { wch: 12 },
            { wch: 28 }, { wch: 12 },
        ];
        freeze(ws, 1);
        updateRef(ws, r, NC);
        return ws;
    }

    function buildNibSheet(results) {
        const ws = {};
        const headers = ['GSTIN', 'Supplier Name', 'Invoice No', 'Invoice Date', 'Type', 'CGST', 'SGST', 'IGST', 'Taxable Value'];
        const NC = headers.length;
        let r = 0;
        headers.forEach((h, c) => wc(ws, r, c, h, STYLES.colHdr)); r++;

        let ri = 0;
        for (const g of results.gstinSummary) {
            for (const inv of g.invoices) {
                if (inv.status !== 'not_in_books') continue;
                const alt = ri % 2 === 1;
                const ts = alt ? STYLES.textAlt : STYLES.text;
                const ns = alt ? STYLES.numAlt  : STYLES.num;
                const row = [g.gstin, g.name, inv.invoiceNo || '', inv.invoiceDate || '', inv.invoiceType || '',
                    inv.b2b_cgst ?? 0, inv.b2b_sgst ?? 0, inv.b2b_igst ?? 0, inv.b2b_taxable ?? 0];
                row.forEach((v, c) => wc(ws, r, c, v, c >= 5 ? ns : ts));
                r++; ri++;
            }
        }

        ws['!cols'] = [{ wch: 20 }, { wch: 26 }, { wch: 20 }, { wch: 14 }, { wch: 8 }, { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 14 }];
        freeze(ws, 1);
        updateRef(ws, Math.max(r, 2), NC);
        return ws;
    }

    function buildNi2bSheet(results) {
        const ws = {};
        const headers = ['GSTIN', 'Supplier Name', 'Invoice No', 'Invoice Date', 'CGST', 'SGST', 'IGST', 'Taxable Value', 'Status'];
        const NC = headers.length;
        let r = 0;
        headers.forEach((h, c) => wc(ws, r, c, h, STYLES.colHdr)); r++;

        // Two passes: prev-year-matched first (green), then still-not-found (blue)
        let ri = 0;
        for (const pass of [true, false]) {
            for (const g of results.gstinSummary) {
                for (const inv of g.invoices) {
                    if (inv.status !== 'not_in_2b') continue;
                    if (!!inv.prevYear2BMatch !== pass) continue;
                    const { t: ts, n: ns } = rowStyles(inv.status, ri % 2 === 1, inv.prevYear2BMatch);
                    const row = [
                        g.gstin, g.name, inv.invoiceNo || '', inv.invoiceDate || '',
                        inv.books_cgst ?? 0, inv.books_sgst ?? 0, inv.books_igst ?? 0, inv.books_taxable ?? 0,
                        statusLabel(inv.status, inv),
                    ];
                    row.forEach((v, c) => wc(ws, r, c, v, c >= 4 && c <= 7 ? ns : ts));
                    r++; ri++;
                }
            }
        }

        ws['!cols'] = [{ wch: 20 }, { wch: 26 }, { wch: 20 }, { wch: 14 }, { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 14 }, { wch: 30 }];
        freeze(ws, 1);
        updateRef(ws, Math.max(r, 2), NC);
        return ws;
    }

    function buildPrevYear2BSheet(results) {
        const ws = {};
        // Section headers to group the columns visually
        const secHeaders = [
            '', '', '', '',                          // GSTIN, Name, Inv No, Date
            'Books (Current Year)', '', '',          // Books CGST/SGST/IGST
            'Previous Year 2B', '', '',              // PY CGST/SGST/IGST
            'Difference (Books − Prev Year)', '', '', // Diff
            '',                                      // Found in Period
        ];
        const headers = [
            'GSTIN', 'Supplier Name', 'Invoice No (Books)', 'Invoice Date',
            'Books CGST', 'Books SGST', 'Books IGST',
            'Prev Year CGST', 'Prev Year SGST', 'Prev Year IGST',
            'Diff CGST', 'Diff SGST', 'Diff IGST',
            'Found in Period',
        ];
        const NC = headers.length;
        let r = 0;

        // Row 0: section group headers (merged spans)
        secHeaders.forEach((h, c) => wc(ws, r, c, h, h ? STYLES.secHdr : STYLES.colHdr));
        merge(ws, r, 4, r, 6);   // Books group
        merge(ws, r, 7, r, 9);   // Prev Year group
        merge(ws, r, 10, r, 12); // Diff group
        r++;

        // Row 1: column headers
        headers.forEach((h, c) => wc(ws, r, c, h, STYLES.colHdr)); r++;
        freeze(ws, 2);

        // Style helpers for diff cells
        const diffStylePos  = cellStyle('FFC7CE', '9C0006', { numFmt: '#,##0.00' }); // red — books > prev (overclaimed)
        const diffStyleNeg  = cellStyle('C6EFCE', '276221', { numFmt: '#,##0.00' }); // green — books < prev
        const diffStyleZero = cellStyle(C.py2b,   C.py2bFg,{ numFmt: '#,##0.00' }); // same green as row

        let ri = 0;
        for (const g of results.gstinSummary) {
            for (const inv of g.invoices) {
                if (!inv.prevYear2BMatch) continue;
                const { t: ts, n: ns } = rowStyles(inv.status, ri % 2 === 1, true);
                const bCgst = inv.books_cgst ?? 0;
                const bSgst = inv.books_sgst ?? 0;
                const bIgst = inv.books_igst ?? 0;
                const pCgst = inv.py2b_cgst  ?? 0;
                const pSgst = inv.py2b_sgst  ?? 0;
                const pIgst = inv.py2b_igst  ?? 0;
                const dCgst = Math.round((bCgst - pCgst) * 100) / 100;
                const dSgst = Math.round((bSgst - pSgst) * 100) / 100;
                const dIgst = Math.round((bIgst - pIgst) * 100) / 100;

                const vals = [
                    g.gstin, g.name,
                    inv.invoiceNoPR || inv.invoiceNo || '',
                    inv.invoiceDate || '',
                    bCgst, bSgst, bIgst,
                    pCgst, pSgst, pIgst,
                    dCgst, dSgst, dIgst,
                    inv.prevYear2BPeriod ? Fmt.displayPeriod(inv.prevYear2BPeriod) : '',
                ];
                vals.forEach((v, c) => {
                    let style = ts;
                    if (c >= 4 && c <= 9) style = ns;
                    if (c >= 10 && c <= 12) {
                        style = v > 0 ? diffStylePos : v < 0 ? diffStyleNeg : diffStyleZero;
                    }
                    wc(ws, r, c, v, style);
                });
                r++; ri++;
            }
        }

        ws['!cols'] = [
            { wch: 20 }, { wch: 26 }, { wch: 22 }, { wch: 13 },
            { wch: 13 }, { wch: 13 }, { wch: 13 },
            { wch: 13 }, { wch: 13 }, { wch: 13 },
            { wch: 13 }, { wch: 13 }, { wch: 13 },
            { wch: 16 },
        ];
        updateRef(ws, Math.max(r, 3), NC);
        return ws;
    }

    function build3BSheet(results) {
        const ws = {};
        const headers = [
            'Period',
            '3B CGST', '3B SGST', '3B IGST',
            '2B CGST', '2B SGST', '2B IGST',
            'Books CGST', 'Books SGST', 'Books IGST',
            '3B vs 2B CGST', '3B vs 2B SGST', '3B vs 2B IGST',
            '3B vs Books CGST', '3B vs Books SGST', '3B vs Books IGST',
        ];
        const NC = headers.length;
        let r = 0;
        headers.forEach((h, c) => wc(ws, r, c, h, STYLES.colHdr)); r++;

        let ri = 0;
        for (const row of results.gstr3bComparison) {
            const alt = ri % 2 === 1;
            const ts = alt ? STYLES.textAlt : STYLES.text;
            const ns = alt ? STYLES.numAlt  : STYLES.num;
            const vals = [
                Fmt.displayPeriod(row.period),
                row.g3b.cgst, row.g3b.sgst, row.g3b.igst,
                row.b2b.cgst, row.b2b.sgst, row.b2b.igst,
                row.books.cgst, row.books.sgst, row.books.igst,
                row.diff_3b_vs_2b.cgst, row.diff_3b_vs_2b.sgst, row.diff_3b_vs_2b.igst,
                row.diff_3b_vs_books.cgst, row.diff_3b_vs_books.sgst, row.diff_3b_vs_books.igst,
            ];
            vals.forEach((v, c) => wc(ws, r, c, v ?? 0, c === 0 ? ts : ns));
            r++; ri++;
        }

        ws['!cols'] = [{ wch: 14 }, ...Array(15).fill({ wch: 14 })];
        freeze(ws, 1);
        updateRef(ws, Math.max(r, 2), NC);
        return ws;
    }

    // ── Import sheet builders ─────────────────────────────────────────────────

    function buildImportSummarySheet(importResults, company, periodLabel) {
        const ws = {};
        const is = importResults.summary || {};
        const companyName = company ? company.name : 'Company';
        const gstin = company && company.gstin ? `  |  GSTIN: ${company.gstin}` : '';
        const NC = 5;
        let r = 0;

        wc(ws, r, 0, 'Import Reconciliation Report (IMPG / IMPGSEZ)', STYLES.title);
        merge(ws, r, 0, r, NC - 1); r++;

        wc(ws, r, 0, `Company: ${companyName}${gstin}`, STYLES.meta);
        merge(ws, r, 0, r, NC - 1); r++;

        wc(ws, r, 0, `Period: ${periodLabel}`, STYLES.meta);
        merge(ws, r, 0, r, NC - 1); r++;

        wc(ws, r, 0, `Generated: ${new Date().toLocaleString('en-IN')}`, STYLES.meta);
        merge(ws, r, 0, r, NC - 1); r++;
        r++;

        wc(ws, r, 0, 'BOE STATISTICS', STYLES.secHdr);
        merge(ws, r, 0, r, NC - 1); r++;

        const stats = [
            ['Total BOEs (2B)', is.total || 0],
            ['Matched',         is.matched || 0],
            ['Mismatch in IGST',is.mismatches || 0],
            ['Not in Books',    is.notInBooks || 0],
            ['Not in 2B',       is.notIn2B || 0],
        ];
        for (const [label, val] of stats) {
            wc(ws, r, 0, label, STYLES.label); merge(ws, r, 0, r, 2);
            wc(ws, r, 3, val, { ...STYLES.num, numFmt: '0' }); merge(ws, r, 3, r, NC - 1);
            r++;
        }
        r++;

        wc(ws, r, 0, 'ITC COMPARISON', STYLES.secHdr);
        merge(ws, r, 0, r, NC - 1); r++;

        ['', '2B IGST', 'Books IGST', 'Difference', ''].forEach((h, c) => wc(ws, r, c, h, STYLES.colHdr)); r++;
        ['Import ITC', is.b2b_igst || 0, is.books_igst || 0, is.diff_igst || 0, ''].forEach((v, c) => {
            wc(ws, r, c, v, c === 0 ? STYLES.label : (c === 4 ? STYLES.text : STYLES.num));
        }); r++;

        ws['!cols'] = [{ wch: 24 }, { wch: 16 }, { wch: 16 }, { wch: 16 }, { wch: 6 }];
        ws['!rows'] = [{ hpt: 30 }];
        updateRef(ws, r, NC);
        return ws;
    }

    function buildImportDetailSheet(importResults) {
        const ws = {};
        const headers = ['BOE Number', 'BOE Date', 'Port Code', 'Source',
            '2B IGST', '2B Taxable', '2B CESS',
            'Books IGST', 'Books Taxable', 'Books CESS',
            'Diff IGST', 'Status'];
        const NC = headers.length;
        let r = 0;
        headers.forEach((h, c) => wc(ws, r, c, h, STYLES.colHdr)); r++;

        for (let ri = 0; ri < importResults.rows.length; ri++) {
            const row = importResults.rows[ri];
            const alt = ri % 2 === 1;
            const { t: ts, n: ns } = rowStyles(row.status, alt);
            const vals = [
                row.boeNo, row.boeDate || '', row.portCode || '', row.sourceSheet || 'IMPG',
                row.b2b_igst ?? '', row.b2b_taxable ?? '', row.b2b_cess ?? '',
                row.books_igst ?? '', row.books_taxable ?? '', row.books_cess ?? '',
                row.diff_igst ?? '', statusLabel(row.status),
            ];
            vals.forEach((v, c) => wc(ws, r, c, v, c >= 4 && c <= 10 ? ns : ts));
            r++;
        }

        ws['!cols'] = [{ wch: 18 }, { wch: 14 }, { wch: 12 }, { wch: 10 },
            { wch: 13 }, { wch: 14 }, { wch: 12 },
            { wch: 13 }, { wch: 14 }, { wch: 12 },
            { wch: 13 }, { wch: 20 }];
        freeze(ws, 1);
        updateRef(ws, Math.max(r, 2), NC);
        return ws;
    }

    function buildImportSimpleSheet(rows, headers, colWidths) {
        const ws = {};
        const NC = headers.length;
        let r = 0;
        headers.forEach((h, c) => wc(ws, r, c, h, STYLES.colHdr)); r++;

        for (let ri = 0; ri < rows.length; ri++) {
            const alt = ri % 2 === 1;
            const ts = alt ? STYLES.textAlt : STYLES.text;
            const ns = alt ? STYLES.numAlt  : STYLES.num;
            rows[ri].forEach((v, c) => {
                const isNum = typeof v === 'number';
                wc(ws, r, c, v, isNum ? ns : ts);
            });
            r++;
        }

        ws['!cols'] = colWidths.map(w => ({ wch: w }));
        freeze(ws, 1);
        updateRef(ws, Math.max(r, 2), NC);
        return ws;
    }

    // ── Public API ────────────────────────────────────────────────────────────

    async function saveFile(wb, fileName) {
        XLSX.writeFile(wb, fileName);
        return fileName;
    }

    async function readFile(file) {
        const data = await file.arrayBuffer();
        const wb = XLSX.read(data, { type: 'array', cellDates: true });
        const sheetName = wb.SheetNames[0];
        const ws = wb.Sheets[sheetName];
        const rows = XLSX.utils.sheet_to_json(ws, { defval: '' });
        const headers = rows.length > 0 ? Object.keys(rows[0]) : [];
        return { headers, rows, sheetNames: wb.SheetNames };
    }

    async function readSheet(file, sheetName) {
        const data = await file.arrayBuffer();
        const wb = XLSX.read(data, { type: 'array', cellDates: true });
        const ws = wb.Sheets[sheetName];
        if (!ws) throw new Error(`Sheet "${sheetName}" not found`);
        const rows = XLSX.utils.sheet_to_json(ws, { defval: '' });
        const headers = rows.length > 0 ? Object.keys(rows[0]) : [];
        return { headers, rows };
    }

    async function readAllSheets(file) {
        const data = await file.arrayBuffer();
        const wb = XLSX.read(data, { type: 'array', cellDates: true });
        return wb.SheetNames.map(function(name) {
            const ws = wb.Sheets[name];
            const rows = XLSX.utils.sheet_to_json(ws, { defval: '' });
            rows.forEach(function(row) {
                Object.keys(row).forEach(function(k) {
                    if (row[k] instanceof Date) row[k] = row[k].toISOString().split('T')[0];
                });
            });
            const headers = rows.length > 0 ? Object.keys(rows[0]) : [];
            return { sheetName: name, headers: headers, rows: rows };
        });
    }

    function applyMapping(rows, mapping) {
        return rows.map(row => {
            const mapped = {};
            for (const [sysField, userCol] of Object.entries(mapping)) {
                if (userCol && row[userCol] !== undefined) {
                    let val = row[userCol];
                    if (val instanceof Date) val = val.toISOString().split('T')[0];
                    mapped[sysField] = val;
                } else {
                    mapped[sysField] = '';
                }
            }
            return mapped;
        }).filter(r =>
            (r.supplierGstin && String(r.supplierGstin).length >= 10) ||
            (r.invoiceNo && String(r.invoiceNo).trim())
        );
    }

    async function exportReconciliation(results, company, period, importResults) {
        const wb = XLSX.utils.book_new();
        const periodLabel = period ? Fmt.displayPeriod(period) : 'All Periods';

        XLSX.utils.book_append_sheet(wb, buildSummarySheet(results, company, periodLabel), 'Summary');
        XLSX.utils.book_append_sheet(wb, buildGstinSheet(results), 'GSTIN Summary');
        XLSX.utils.book_append_sheet(wb, buildInvoiceDetailSheet(results), 'Invoice Detail');
        XLSX.utils.book_append_sheet(wb, buildNibSheet(results), 'Not in Books');
        XLSX.utils.book_append_sheet(wb, buildNi2bSheet(results), 'Not in 2B');

        // If any invoices are tagged as matched in previous year 2B, add a dedicated sheet
        const hasPrevYear = results.gstinSummary.some(g => g.invoices.some(inv => inv.prevYear2BMatch));
        if (hasPrevYear) {
            XLSX.utils.book_append_sheet(wb, buildPrevYear2BSheet(results), 'Matched in Last Year 2B');
        }

        if (results.gstr3bComparison && results.gstr3bComparison.length > 0) {
            XLSX.utils.book_append_sheet(wb, build3BSheet(results), '3B Comparison');
        }

        if (importResults && importResults.rows && importResults.rows.length > 0) {
            const is = importResults.summary || {};

            XLSX.utils.book_append_sheet(wb, buildImportSummarySheet(importResults, company, periodLabel), 'Import Summary');
            XLSX.utils.book_append_sheet(wb, buildImportDetailSheet(importResults), 'Import Detail');

            const nibData = importResults.rows
                .filter(r => r.status === 'not_in_books')
                .map(r => [r.boeNo, r.boeDate || '', r.portCode || '', r.sourceSheet || 'IMPG', r.b2b_igst ?? 0, r.b2b_taxable ?? 0, r.b2b_cess ?? 0]);
            XLSX.utils.book_append_sheet(wb,
                buildImportSimpleSheet(nibData,
                    ['BOE Number', 'BOE Date', 'Port Code', 'Source', '2B IGST', '2B Taxable', '2B CESS'],
                    [18, 14, 12, 10, 13, 14, 12]),
                'Import Not in Books');

            const ni2bData = importResults.rows
                .filter(r => r.status === 'not_in_2b')
                .map(r => [r.boeNo, r.boeDate || '', r.portCode || '', r.books_igst ?? 0, r.books_taxable ?? 0, r.books_cess ?? 0]);
            XLSX.utils.book_append_sheet(wb,
                buildImportSimpleSheet(ni2bData,
                    ['BOE Number', 'BOE Date', 'Port Code', 'Books IGST', 'Books Taxable', 'Books CESS'],
                    [18, 14, 12, 13, 14, 12]),
                'Import Not in 2B');

            const misData = importResults.rows
                .filter(r => r.status === 'mismatch')
                .map(r => [r.boeNo, r.boeDate || '', r.portCode || '', r.sourceSheet || 'IMPG', r.b2b_igst ?? 0, r.books_igst ?? 0, r.diff_igst ?? 0]);
            if (misData.length > 0) {
                XLSX.utils.book_append_sheet(wb,
                    buildImportSimpleSheet(misData,
                        ['BOE Number', 'BOE Date', 'Port Code', 'Source', '2B IGST', 'Books IGST', 'Diff IGST'],
                        [18, 14, 12, 10, 13, 13, 13]),
                    'Import Mismatch');
            }
        }

        const companyName = company ? company.name : 'Company';
        const fileName = `GST_Recon_${companyName.replace(/\s+/g, '_')}_${period || 'All'}_${yyyymmdd()}.xlsx`;
        return await saveFile(wb, fileName);
    }

    async function exportPendingCredit(pendingInvoices, company, period) {
        const wb = XLSX.utils.book_new();
        const periodLabel = period ? Fmt.displayPeriod(period) : 'All Periods';
        const companyName = company ? company.name : 'Company';
        const gstin = company && company.gstin ? `  |  GSTIN: ${company.gstin}` : '';
        const NC = 11;
        const ws = {};
        let r = 0;

        wc(ws, r, 0, 'Pending Credit Report', STYLES.title);
        merge(ws, r, 0, r, NC - 1); r++;

        wc(ws, r, 0, `Company: ${companyName}${gstin}`, STYLES.meta);
        merge(ws, r, 0, r, NC - 1); r++;

        wc(ws, r, 0, `Period: ${periodLabel}`, STYLES.meta);
        merge(ws, r, 0, r, NC - 1); r++;

        wc(ws, r, 0, `Generated: ${new Date().toLocaleString('en-IN')}`, STYLES.meta);
        merge(ws, r, 0, r, NC - 1); r++;
        r++;

        const hdrs = ['GSTIN', 'Supplier Name', 'Invoice No', 'Invoice Date', 'Type',
            'CGST', 'SGST', 'IGST', 'Taxable Value', 'Tag', 'Notes'];
        hdrs.forEach((h, c) => wc(ws, r, c, h, STYLES.colHdr)); r++;

        for (let ri = 0; ri < pendingInvoices.length; ri++) {
            const inv = pendingInvoices[ri];
            const alt = ri % 2 === 1;
            const ts = alt ? STYLES.textAlt : STYLES.text;
            const ns = alt ? STYLES.numAlt  : STYLES.num;
            const row = [
                inv.supplierGstin || '', inv.supplierName || '',
                inv.invoiceNo || '', inv.invoiceDate || '', inv.invoiceType || 'B2B',
                inv.cgst ?? 0, inv.sgst ?? 0, inv.igst ?? 0, inv.taxableValue ?? 0,
                inv.tag ? tagLabel(inv.tag) : 'Untagged',
                inv.tagNotes || '',
            ];
            row.forEach((v, c) => wc(ws, r, c, v, (c >= 5 && c <= 8) ? ns : ts));
            r++;
        }

        ws['!cols'] = [
            { wch: 20 }, { wch: 26 }, { wch: 20 }, { wch: 14 }, { wch: 8 },
            { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 14 },
            { wch: 20 }, { wch: 24 },
        ];
        ws['!rows'] = [{ hpt: 28 }];
        freeze(ws, 5); // freeze after the header block
        updateRef(ws, r, NC);

        XLSX.utils.book_append_sheet(wb, ws, 'Pending Credit');
        const fileName = `Pending_Credit_${companyName.replace(/\s+/g, '_')}_${period || 'All'}_${yyyymmdd()}.xlsx`;
        return await saveFile(wb, fileName);
    }

    function statusLabel(s, inv) {
        if (inv && inv.prevYear2BMatch) {
            return 'Matched in Last Year 2B' + (inv.prevYear2BPeriod ? ' (' + inv.prevYear2BPeriod + ')' : '');
        }
        return {
            matched: 'Matched',
            mismatch: 'Mismatch in Amounts',
            not_in_books: 'Not in Books',
            not_in_2b: 'Not in 2B',
            gstin_mismatch: 'GSTIN Mismatch',
            prev_year_2b: 'Matched in Last Year 2B',
        }[s] || (s || '');
    }

    function tagLabel(t) {
        return {
            ineligible: 'Ineligible',
            restricted: 'Restricted',
            not_to_be_taken: 'Not to be Taken',
            further_months: 'To be Taken in Further Months',
        }[t] || t;
    }

    function yyyymmdd() {
        return new Date().toISOString().slice(0, 10).replace(/-/g, '');
    }

    return { readFile, readSheet, readAllSheets, applyMapping, exportReconciliation, exportPendingCredit, saveFile };
})();
