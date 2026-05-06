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
        // Column-group header colors
        b2bGrp:   '1F4E79',  b2bGrpFg:  'FFFFFF',  // 2B columns  — dark blue
        bksGrp:   '375623',  bksGrpFg:  'FFFFFF',  // Books columns — dark green
        diffGrp:  '843C0C',  diffGrpFg: 'FFFFFF',  // Diff columns  — dark orange
        // Individual column header tints (lighter, below the group row)
        b2bCol:   'BDD7EE',  b2bColFg:  '1F4E79',  // light blue
        bksCol:   'E2EFDA',  bksColFg:  '375623',  // light green
        diffCol:  'FCE4D6',  diffColFg: '843C0C',  // light orange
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
        // Column-group headers (merged row above column headers)
        grpB2B:  cellStyle(C.b2bGrp,  C.b2bGrpFg, { bold: true, h: 'center' }),
        grpBks:  cellStyle(C.bksGrp,  C.bksGrpFg, { bold: true, h: 'center' }),
        grpDiff: cellStyle(C.diffGrp, C.diffGrpFg,{ bold: true, h: 'center' }),
        grpNeu:  cellStyle(C.hdrBg,   C.hdrFg,    { bold: true, h: 'center' }),
        // Individual column headers tinted per group
        colB2B:  cellStyle(C.b2bCol,  C.b2bColFg, { bold: true, h: 'center' }),
        colBks:  cellStyle(C.bksCol,  C.bksColFg, { bold: true, h: 'center' }),
        colDiff: cellStyle(C.diffCol, C.diffColFg,{ bold: true, h: 'center' }),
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

    // Write a formula cell with a cached value (so Excel shows the number before recalc)
    function wf(ws, r, c, formula, cachedValue, style) {
        const addr = XLSX.utils.encode_cell({ r, c });
        const cell = { v: cachedValue ?? 0, f: formula, t: 'n' };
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

    // ── Raw data sheet builders ───────────────────────────────────────────────

    // Raw 2B or Books data — acts as the source table for SUMIF/SUMIFS formulas
    // Column layout (0-indexed): A=GSTIN B=Name C=InvNo D=Date E=Type F=Period
    //                            G=Taxable H=CGST I=SGST J=IGST K=CESS
    function buildRawDataSheet(records, sheetType) {
        const ws = {};
        const is2B = sheetType === '2b';
        const headers = [
            'GSTIN', 'Supplier Name', 'Invoice No', 'Invoice Date',
            'Invoice Type', is2B ? 'Return Period' : 'Period',
            'Taxable Value', 'CGST', 'SGST', 'IGST', 'CESS',
        ];
        const NC = headers.length;
        let r = 0;
        headers.forEach((h, c) => wc(ws, r, c, h, STYLES.colHdr)); r++;

        for (let ri = 0; ri < records.length; ri++) {
            const rec = records[ri];
            const alt = ri % 2 === 1;
            const ts = alt ? STYLES.textAlt : STYLES.text;
            const ns = alt ? STYLES.numAlt  : STYLES.num;
            const row = [
                rec.supplierGstin || '',
                rec.supplierName  || '',
                rec.invoiceNo     || '',
                rec.invoiceDate   || '',
                rec.invoiceType   || '',
                is2B ? (rec.returnPeriod || '') : (rec.period || ''),
                rec.taxableValue ?? 0,
                rec.cgst ?? 0,
                rec.sgst ?? 0,
                rec.igst ?? 0,
                rec.cess ?? 0,
            ];
            row.forEach((v, c) => wc(ws, r, c, v, c >= 6 ? ns : ts));
            r++;
        }

        ws['!cols'] = [
            { wch: 20 }, { wch: 26 }, { wch: 22 }, { wch: 13 },
            { wch: 12 }, { wch: 13 },
            { wch: 14 }, { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 12 },
        ];
        freeze(ws, 1);
        updateRef(ws, Math.max(r, 2), NC);
        return ws;
    }

    // Last Year 2B raw data — same layout as 2B Data for SUMIF references
    function buildRawPY2BSheet(records) {
        const ws = {};
        const headers = [
            'GSTIN', 'Supplier Name', 'Invoice No', 'Invoice Date',
            'Invoice Type', 'Return Period',
            'Taxable Value', 'CGST', 'SGST', 'IGST',
        ];
        const NC = headers.length;
        let r = 0;
        headers.forEach((h, c) => wc(ws, r, c, h, STYLES.colHdr)); r++;

        for (let ri = 0; ri < records.length; ri++) {
            const rec = records[ri];
            const alt = ri % 2 === 1;
            const ts = alt ? STYLES.textAlt : STYLES.text;
            const ns = alt ? STYLES.numAlt  : STYLES.num;
            const row = [
                rec.supplierGstin || '',
                rec.supplierName  || '',
                rec.invoiceNo     || '',
                rec.invoiceDate   || '',
                rec.invoiceType   || '',
                rec.returnPeriod  || '',
                rec.taxableValue ?? 0,
                rec.cgst ?? 0,
                rec.sgst ?? 0,
                rec.igst ?? 0,
            ];
            row.forEach((v, c) => wc(ws, r, c, v, c >= 6 ? ns : ts));
            r++;
        }

        ws['!cols'] = [
            { wch: 20 }, { wch: 26 }, { wch: 22 }, { wch: 13 },
            { wch: 12 }, { wch: 13 },
            { wch: 14 }, { wch: 12 }, { wch: 12 }, { wch: 12 },
        ];
        freeze(ws, 1);
        updateRef(ws, Math.max(r, 2), NC);
        return ws;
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

        // Row indices (0-based) for 2B and Books rows — needed for Difference formulas
        const b2bItcRow    = r;
        const b2bItcExcel  = r + 1; // Excel is 1-based
        const booksItcRow  = r + 1;
        const booksItcExcel = r + 2;
        const diffItcRow   = r + 2;

        // 2B ITC — SUM from raw 2B Data sheet
        const bgB2B = null;
        wc(ws, b2bItcRow, 0, '2B ITC', cellStyle(bgB2B, C.hdrBg, { bold: true }));
        wf(ws, b2bItcRow, 1, `SUM('2B Data'!$H:$H)`, s.b2b_cgst, cellStyle(bgB2B, '000000', { h: 'right', numFmt: '#,##0.00' }));
        wf(ws, b2bItcRow, 2, `SUM('2B Data'!$I:$I)`, s.b2b_sgst, cellStyle(bgB2B, '000000', { h: 'right', numFmt: '#,##0.00' }));
        wf(ws, b2bItcRow, 3, `SUM('2B Data'!$J:$J)`, s.b2b_igst, cellStyle(bgB2B, '000000', { h: 'right', numFmt: '#,##0.00' }));
        wf(ws, b2bItcRow, 4, `B${b2bItcExcel}+C${b2bItcExcel}+D${b2bItcExcel}`, s.b2b_total, cellStyle(bgB2B, '000000', { h: 'right', numFmt: '#,##0.00' }));
        wc(ws, b2bItcRow, 5, '', cellStyle(bgB2B, '000000', {}));
        r++;

        // Books ITC — SUM from raw Books Data sheet
        const bgBks = C.altRow;
        wc(ws, booksItcRow, 0, 'Books ITC', cellStyle(bgBks, C.hdrBg, { bold: true }));
        wf(ws, booksItcRow, 1, `SUM('Books Data'!$H:$H)`, s.pr_cgst, cellStyle(bgBks, '000000', { h: 'right', numFmt: '#,##0.00' }));
        wf(ws, booksItcRow, 2, `SUM('Books Data'!$I:$I)`, s.pr_sgst, cellStyle(bgBks, '000000', { h: 'right', numFmt: '#,##0.00' }));
        wf(ws, booksItcRow, 3, `SUM('Books Data'!$J:$J)`, s.pr_igst, cellStyle(bgBks, '000000', { h: 'right', numFmt: '#,##0.00' }));
        wf(ws, booksItcRow, 4, `B${booksItcExcel}+C${booksItcExcel}+D${booksItcExcel}`, s.pr_total, cellStyle(bgBks, '000000', { h: 'right', numFmt: '#,##0.00' }));
        wc(ws, booksItcRow, 5, '', cellStyle(bgBks, '000000', {}));
        r++;

        // Difference — formula between the two rows above
        const bgDiff = C.secBg;
        wc(ws, diffItcRow, 0, 'Difference', cellStyle(bgDiff, C.hdrBg, { bold: true }));
        wf(ws, diffItcRow, 1, `B${b2bItcExcel}-B${booksItcExcel}`, s.diff_cgst, cellStyle(bgDiff, C.hdrBg, { h: 'right', numFmt: '#,##0.00' }));
        wf(ws, diffItcRow, 2, `C${b2bItcExcel}-C${booksItcExcel}`, s.diff_sgst, cellStyle(bgDiff, C.hdrBg, { h: 'right', numFmt: '#,##0.00' }));
        wf(ws, diffItcRow, 3, `D${b2bItcExcel}-D${booksItcExcel}`, s.diff_igst, cellStyle(bgDiff, C.hdrBg, { h: 'right', numFmt: '#,##0.00' }));
        wf(ws, diffItcRow, 4, `E${b2bItcExcel}-E${booksItcExcel}`, s.diff_total, cellStyle(bgDiff, C.hdrBg, { h: 'right', numFmt: '#,##0.00' }));
        wc(ws, diffItcRow, 5, '', cellStyle(bgDiff, '000000', {}));
        r++;

        ws['!cols'] = [{ wch: 28 }, { wch: 16 }, { wch: 16 }, { wch: 16 }, { wch: 16 }, { wch: 6 }];
        ws['!rows'] = [{ hpt: 30 }]; // taller title row
        updateRef(ws, r, NUM_COLS);
        return ws;
    }

    function buildGstinSheet(results) {
        const ws = {};
        // Column layout (0-indexed):
        // A=GSTIN B=Name C=#Inv2B D=#InvBks
        // E=2B_CGST F=2B_SGST G=2B_IGST H=2B_Total
        // I=Bks_CGST J=Bks_SGST K=Bks_IGST L=Bks_Total
        // M=Diff_CGST N=Diff_SGST O=Diff_IGST P=Diff_Total Q=Status R=InvVariance
        const NC = 18;
        let r = 0;

        // Row 0 — group header row (merged spans, colored by group)
        wc(ws, r, 0,  'GSTIN / Supplier',  STYLES.grpNeu);  merge(ws, r, 0,  r, 1);
        wc(ws, r, 2,  '# Invoices',        STYLES.grpNeu);  merge(ws, r, 2,  r, 3);
        wc(ws, r, 4,  '2B Data',           STYLES.grpB2B);  merge(ws, r, 4,  r, 7);
        wc(ws, r, 8,  'Books Data',        STYLES.grpBks);  merge(ws, r, 8,  r, 11);
        wc(ws, r, 12, 'Difference (2B − Books)', STYLES.grpDiff); merge(ws, r, 12, r, 15);
        wc(ws, r, 16, 'Remarks',           STYLES.grpNeu);
        wc(ws, r, 17, 'Inv. Variance',     STYLES.grpNeu);
        r++;

        // Row 1 — individual column headers, tinted to match their group
        const colHdrs = [
            ['GSTIN',         STYLES.colHdr], ['Supplier Name',  STYLES.colHdr],
            ['# Inv (2B)',    STYLES.colHdr], ['# Inv (Books)',  STYLES.colHdr],
            ['CGST',  STYLES.colB2B], ['SGST',  STYLES.colB2B], ['IGST',  STYLES.colB2B], ['Total', STYLES.colB2B],
            ['CGST',  STYLES.colBks], ['SGST',  STYLES.colBks], ['IGST',  STYLES.colBks], ['Total', STYLES.colBks],
            ['CGST',  STYLES.colDiff],['SGST',  STYLES.colDiff],['IGST',  STYLES.colDiff],['Total', STYLES.colDiff],
            ['Remarks',       STYLES.colHdr],
            ['Inv. Variance', STYLES.colHdr],
        ];
        colHdrs.forEach(([h, s], c) => wc(ws, r, c, h, s)); r++;
        freeze(ws, 2);

        for (let ri = 0; ri < results.gstinSummary.length; ri++) {
            const g = results.gstinSummary[ri];
            const alt = ri % 2 === 1;
            const dominantStatus = g.statusList.includes('not_in_books') ? 'not_in_books'
                : g.statusList.includes('not_in_2b') ? 'not_in_2b'
                : g.statusList.includes('mismatch') ? 'mismatch'
                : g.statusList.includes('gstin_mismatch') ? 'gstin_mismatch'
                : g.statusList.includes('prev_year_2b') ? 'prev_year_2b'
                : g.statusList.includes('matched') ? 'matched'
                : null;
            const { t: ts, n: ns } = rowStyles(dominantStatus, alt);
            const er = r + 1; // Excel row (1-based)

            // Static text columns
            wc(ws, r, 0,  g.gstin,  ts);
            wc(ws, r, 1,  g.name,   ts);
            // Invoice counts via COUNTIF
            wf(ws, r, 2,  `COUNTIF('2B Data'!$A:$A,A${er})`,    g.invoiceCount2B,    ns);
            wf(ws, r, 3,  `COUNTIF('Books Data'!$A:$A,A${er})`, g.invoiceCountBooks, ns);
            // 2B totals via SUMIF on '2B Data' sheet (col H=CGST I=SGST J=IGST)
            wf(ws, r, 4,  `SUMIF('2B Data'!$A:$A,A${er},'2B Data'!$H:$H)`, g.b2b_cgst,  ns);
            wf(ws, r, 5,  `SUMIF('2B Data'!$A:$A,A${er},'2B Data'!$I:$I)`, g.b2b_sgst,  ns);
            wf(ws, r, 6,  `SUMIF('2B Data'!$A:$A,A${er},'2B Data'!$J:$J)`, g.b2b_igst,  ns);
            wf(ws, r, 7,  `E${er}+F${er}+G${er}`,                           g.b2b_total, ns);
            // Books totals via SUMIF on 'Books Data' sheet
            wf(ws, r, 8,  `SUMIF('Books Data'!$A:$A,A${er},'Books Data'!$H:$H)`, g.books_cgst,  ns);
            wf(ws, r, 9,  `SUMIF('Books Data'!$A:$A,A${er},'Books Data'!$I:$I)`, g.books_sgst,  ns);
            wf(ws, r, 10, `SUMIF('Books Data'!$A:$A,A${er},'Books Data'!$J:$J)`, g.books_igst,  ns);
            wf(ws, r, 11, `I${er}+J${er}+K${er}`,                                g.books_total, ns);
            // Differences
            wf(ws, r, 12, `E${er}-I${er}`, g.diff_cgst,  ns);
            wf(ws, r, 13, `F${er}-J${er}`, g.diff_sgst,  ns);
            wf(ws, r, 14, `G${er}-K${er}`, g.diff_igst,  ns);
            wf(ws, r, 15, `H${er}-L${er}`, g.diff_total, ns);
            wc(ws, r, 16, gstinRemark(g), ts);
            wc(ws, r, 17, g.invoiceLevelVariance ? 'Yes' : '', ts);
            r++;
        }

        ws['!cols'] = [
            { wch: 20 }, { wch: 28 },
            { wch: 10 }, { wch: 12 },
            { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 13 },
            { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 13 },
            { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 13 },
            { wch: 26 }, { wch: 14 },
        ];
        freeze(ws, 2);
        updateRef(ws, r, NC);
        return ws;
    }

    function buildInvoiceDetailSheet(results) {
        const ws = {};
        // Column layout (0-indexed):
        // A=GSTIN B=Name C=2B_InvNo D=Bks_InvNo E=Date F=Type
        // G=2B_CGST H=2B_SGST I=2B_IGST
        // J=Bks_CGST K=Bks_SGST L=Bks_IGST
        // M=Diff_CGST N=Diff_SGST O=Diff_IGST P=Status Q=MatchType
        const NC = 17;
        let r = 0;

        // Row 0 — group header row
        wc(ws, r, 0,  'GSTIN / Supplier',       STYLES.grpNeu);  merge(ws, r, 0,  r, 1);
        wc(ws, r, 2,  'Invoice Details',         STYLES.grpNeu);  merge(ws, r, 2,  r, 5);
        wc(ws, r, 6,  '2B Data',                 STYLES.grpB2B);  merge(ws, r, 6,  r, 8);
        wc(ws, r, 9,  'Books Data',              STYLES.grpBks);  merge(ws, r, 9,  r, 11);
        wc(ws, r, 12, 'Difference (2B − Books)', STYLES.grpDiff); merge(ws, r, 12, r, 14);
        wc(ws, r, 15, 'Status / Type',           STYLES.grpNeu);  merge(ws, r, 15, r, 16);
        r++;

        // Row 1 — individual column headers tinted per group
        const colHdrs = [
            ['GSTIN',           STYLES.colHdr], ['Supplier Name',  STYLES.colHdr],
            ['2B Invoice No',   STYLES.colHdr], ['Books Invoice No',STYLES.colHdr],
            ['Invoice Date',    STYLES.colHdr], ['Type',           STYLES.colHdr],
            ['CGST',  STYLES.colB2B], ['SGST',  STYLES.colB2B], ['IGST',  STYLES.colB2B],
            ['CGST',  STYLES.colBks], ['SGST',  STYLES.colBks], ['IGST',  STYLES.colBks],
            ['CGST',  STYLES.colDiff],['SGST',  STYLES.colDiff],['IGST',  STYLES.colDiff],
            ['Status',          STYLES.colHdr], ['Match Type',     STYLES.colHdr],
        ];
        colHdrs.forEach(([h, s], c) => wc(ws, r, c, h, s)); r++;
        freeze(ws, 2);

        let ri = 0;
        for (const g of results.gstinSummary) {
            for (const inv of g.invoices) {
                const alt = ri % 2 === 1;
                const { t: ts, n: ns } = rowStyles(inv.status, alt, inv.prevYear2BMatch);
                const er = r + 1; // Excel row (1-based)

                const inv2B  = inv.invoiceNo2B  || inv.invoiceNo || '';
                const invBks = inv.invoiceNoPR  || inv.invoiceNo || '';

                // Static columns
                wc(ws, r, 0, g.gstin,             ts);
                wc(ws, r, 1, g.name,              ts);
                wc(ws, r, 2, inv2B,               ts);
                wc(ws, r, 3, invBks,              ts);
                wc(ws, r, 4, inv.invoiceDate || '',ts);
                wc(ws, r, 5, inv.invoiceType || '',ts);

                // 2B amounts — SUMIFS on GSTIN + InvNo + InvType when invoice number is
                // present (prevents B2B+CDNR aggregation). Fall back to static reconciliation
                // values when invoice number is blank — SUMIFS cannot uniquely identify a
                // blank-invoice row and would return the same total for every such row.
                if (inv2B !== '') {
                    wf(ws, r, 6, `SUMIFS('2B Data'!$H:$H,'2B Data'!$A:$A,A${er},'2B Data'!$C:$C,C${er},'2B Data'!$E:$E,F${er})`, inv.b2b_cgst ?? 0, ns);
                    wf(ws, r, 7, `SUMIFS('2B Data'!$I:$I,'2B Data'!$A:$A,A${er},'2B Data'!$C:$C,C${er},'2B Data'!$E:$E,F${er})`, inv.b2b_sgst ?? 0, ns);
                    wf(ws, r, 8, `SUMIFS('2B Data'!$J:$J,'2B Data'!$A:$A,A${er},'2B Data'!$C:$C,C${er},'2B Data'!$E:$E,F${er})`, inv.b2b_igst ?? 0, ns);
                } else {
                    wc(ws, r, 6, inv.b2b_cgst ?? 0, ns);
                    wc(ws, r, 7, inv.b2b_sgst ?? 0, ns);
                    wc(ws, r, 8, inv.b2b_igst ?? 0, ns);
                }
                // Books amounts — SUMIFS when invoice number present, static otherwise.
                if (invBks !== '') {
                    wf(ws, r, 9,  `SUMIFS('Books Data'!$H:$H,'Books Data'!$A:$A,A${er},'Books Data'!$C:$C,D${er})`, inv.books_cgst ?? 0, ns);
                    wf(ws, r, 10, `SUMIFS('Books Data'!$I:$I,'Books Data'!$A:$A,A${er},'Books Data'!$C:$C,D${er})`, inv.books_sgst ?? 0, ns);
                    wf(ws, r, 11, `SUMIFS('Books Data'!$J:$J,'Books Data'!$A:$A,A${er},'Books Data'!$C:$C,D${er})`, inv.books_igst ?? 0, ns);
                } else {
                    wc(ws, r, 9,  inv.books_cgst ?? 0, ns);
                    wc(ws, r, 10, inv.books_sgst ?? 0, ns);
                    wc(ws, r, 11, inv.books_igst ?? 0, ns);
                }
                // Differences — formula when both sides have invoice numbers, static otherwise.
                if (inv2B !== '' && invBks !== '') {
                    wf(ws, r, 12, `G${er}-J${er}`, inv.diff_cgst ?? 0, ns);
                    wf(ws, r, 13, `H${er}-K${er}`, inv.diff_sgst ?? 0, ns);
                    wf(ws, r, 14, `I${er}-L${er}`, inv.diff_igst ?? 0, ns);
                } else {
                    wc(ws, r, 12, inv.diff_cgst ?? 0, ns);
                    wc(ws, r, 13, inv.diff_sgst ?? 0, ns);
                    wc(ws, r, 14, inv.diff_igst ?? 0, ns);
                }

                wc(ws, r, 15, statusLabel(inv.status, inv), ts);
                wc(ws, r, 16, inv.fuzzyMatch ? 'Fuzzy Match' : 'Exact', ts);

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
        const headers = [
            'GSTIN', 'Supplier Name', 'Invoice No', 'Invoice Date',
            'Books CGST', 'Books SGST', 'Books IGST', 'Books Taxable',
            'Diff CGST', 'Diff SGST', 'Diff IGST',
            'Status',
        ];
        const NC = headers.length;
        let r = 0;
        // Group header row
        wc(ws, r, 0, 'GSTIN / Supplier',  STYLES.grpNeu); merge(ws, r, 0, r, 1);
        wc(ws, r, 2, 'Invoice Details',   STYLES.grpNeu); merge(ws, r, 2, r, 3);
        wc(ws, r, 4, 'Books Data',        STYLES.grpBks); merge(ws, r, 4, r, 7);
        wc(ws, r, 8, 'Difference',        STYLES.grpDiff); merge(ws, r, 8, r, 10);
        wc(ws, r, 11, 'Status',           STYLES.grpNeu);
        r++;
        // Column header row
        const colHdrs = [
            ['GSTIN',         STYLES.colHdr], ['Supplier Name', STYLES.colHdr],
            ['Invoice No',    STYLES.colHdr], ['Invoice Date',  STYLES.colHdr],
            ['Books CGST',    STYLES.colBks], ['Books SGST',    STYLES.colBks],
            ['Books IGST',    STYLES.colBks], ['Books Taxable', STYLES.colBks],
            ['Diff CGST',     STYLES.colDiff],['Diff SGST',     STYLES.colDiff],
            ['Diff IGST',     STYLES.colDiff],
            ['Status',        STYLES.colHdr],
        ];
        colHdrs.forEach(([h, s], c) => wc(ws, r, c, h, s)); r++;
        freeze(ws, 2);

        // Two passes: prev-year-matched first (green), then still-not-found (blue)
        let ri = 0;
        for (const pass of [true, false]) {
            for (const g of results.gstinSummary) {
                for (const inv of g.invoices) {
                    if (inv.status !== 'not_in_2b') continue;
                    if (!!inv.prevYear2BMatch !== pass) continue;
                    const { t: ts, n: ns } = rowStyles(inv.status, ri % 2 === 1, inv.prevYear2BMatch);
                    wc(ws, r, 0,  g.gstin,                ts);
                    wc(ws, r, 1,  g.name,                 ts);
                    wc(ws, r, 2,  inv.invoiceNo || '',     ts);
                    wc(ws, r, 3,  inv.invoiceDate || '',   ts);
                    wc(ws, r, 4,  inv.books_cgst ?? 0,    ns);
                    wc(ws, r, 5,  inv.books_sgst ?? 0,    ns);
                    wc(ws, r, 6,  inv.books_igst ?? 0,    ns);
                    wc(ws, r, 7,  inv.books_taxable ?? 0, ns);
                    wc(ws, r, 8,  inv.diff_cgst ?? 0,     ns);
                    wc(ws, r, 9,  inv.diff_sgst ?? 0,     ns);
                    wc(ws, r, 10, inv.diff_igst ?? 0,     ns);
                    wc(ws, r, 11, statusLabel(inv.status, inv), ts);
                    r++; ri++;
                }
            }
        }

        ws['!cols'] = [
            { wch: 20 }, { wch: 26 }, { wch: 20 }, { wch: 14 },
            { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 14 },
            { wch: 12 }, { wch: 12 }, { wch: 12 },
            { wch: 30 },
        ];
        freeze(ws, 2);
        updateRef(ws, Math.max(r, 3), NC);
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

    // ── Overall Summary sheet ─────────────────────────────────────────────────

    function buildOverallSummarySheet(results, importResults, company, periodLabel) {
        const ws = {};
        const NC = 6; // label | CGST | SGST | IGST | Total | spacer
        let r = 0;
        const r2 = v => Math.round((v || 0) * 100) / 100;

        // Reusable styles
        const sB2BLbl  = cellStyle(C.b2bGrp,  C.b2bGrpFg,  { bold: true });
        const sB2BNum  = cellStyle(C.b2bGrp,  C.b2bGrpFg,  { bold: true, h: 'right', numFmt: '#,##0.00' });
        const sBksLbl  = cellStyle(C.bksGrp,  C.bksGrpFg,  { bold: true });
        const sBksNum  = cellStyle(C.bksGrp,  C.bksGrpFg,  { bold: true, h: 'right', numFmt: '#,##0.00' });
        const sDiffLbl = cellStyle(C.diffGrp, C.diffGrpFg, { bold: true });
        const sDiffNum = cellStyle(C.diffGrp, C.diffGrpFg, { bold: true, h: 'right', numFmt: '#,##0.00' });
        const sAddLbl  = cellStyle('C6EFCE',  '276221',    {});
        const sAddNum  = cellStyle('C6EFCE',  '276221',    { h: 'right', numFmt: '#,##0.00' });
        const sLessLbl = cellStyle('FCE4D6',  '843C0C',    {});
        const sLessNum = cellStyle('FCE4D6',  '843C0C',    { h: 'right', numFmt: '#,##0.00' });

        // ── Title block ───────────────────────────────────────────────────────
        const companyName = company ? company.name : 'Company';
        const gstinSuffix = company && company.gstin ? `  |  GSTIN: ${company.gstin}` : '';
        wc(ws, r, 0, 'Overall Reconciliation Summary', STYLES.title);
        merge(ws, r, 0, r, NC - 1); r++;
        wc(ws, r, 0, `Company: ${companyName}${gstinSuffix}`, STYLES.meta);
        merge(ws, r, 0, r, NC - 1); r++;
        wc(ws, r, 0, `Period: ${periodLabel}`, STYLES.meta);
        merge(ws, r, 0, r, NC - 1); r++;
        wc(ws, r, 0, `Generated: ${new Date().toLocaleString('en-IN')}`, STYLES.meta);
        merge(ws, r, 0, r, NC - 1); r++;
        r++;

        // ── A. REGULAR RECONCILIATION ─────────────────────────────────────────
        if (results && results.summary) {
            const s = results.summary;

            // Aggregate per-status amounts across all GSTIN invoices
            let nib_cgst = 0, nib_sgst = 0, nib_igst = 0;           // Not in Books (2B-side)
            let ni2b_cgst = 0, ni2b_sgst = 0, ni2b_igst = 0;        // Not in 2B (Books-side)
            let mmBgt_cgst = 0, mmBgt_sgst = 0, mmBgt_igst = 0;     // Mismatch: Books > 2B
            let mm2Bgt_cgst = 0, mm2Bgt_sgst = 0, mm2Bgt_igst = 0; // Mismatch: 2B > Books
            let gmm_cgst = 0, gmm_sgst = 0, gmm_igst = 0;           // GSTIN mismatch (net)

            for (const g of (results.gstinSummary || [])) {
                for (const inv of (g.invoices || [])) {
                    if (inv.status === 'not_in_books') {
                        nib_cgst += inv.b2b_cgst || 0;
                        nib_sgst += inv.b2b_sgst || 0;
                        nib_igst += inv.b2b_igst || 0;
                    } else if (inv.status === 'not_in_2b') {
                        ni2b_cgst += inv.books_cgst || 0;
                        ni2b_sgst += inv.books_sgst || 0;
                        ni2b_igst += inv.books_igst || 0;
                    } else if (inv.status === 'mismatch') {
                        const dc = (inv.books_cgst || 0) - (inv.b2b_cgst || 0);
                        const ds = (inv.books_sgst || 0) - (inv.b2b_sgst || 0);
                        const di = (inv.books_igst || 0) - (inv.b2b_igst || 0);
                        if (dc >= 0) mmBgt_cgst  += dc;  else mm2Bgt_cgst  -= dc;
                        if (ds >= 0) mmBgt_sgst  += ds;  else mm2Bgt_sgst  -= ds;
                        if (di >= 0) mmBgt_igst  += di;  else mm2Bgt_igst  -= di;
                    } else if (inv.status === 'gstin_mismatch') {
                        gmm_cgst += (inv.books_cgst || 0) - (inv.b2b_cgst || 0);
                        gmm_sgst += (inv.books_sgst || 0) - (inv.b2b_sgst || 0);
                        gmm_igst += (inv.books_igst || 0) - (inv.b2b_igst || 0);
                    }
                }
            }

            // Round all
            nib_cgst = r2(nib_cgst); nib_sgst = r2(nib_sgst); nib_igst = r2(nib_igst);
            ni2b_cgst = r2(ni2b_cgst); ni2b_sgst = r2(ni2b_sgst); ni2b_igst = r2(ni2b_igst);
            mmBgt_cgst = r2(mmBgt_cgst); mmBgt_sgst = r2(mmBgt_sgst); mmBgt_igst = r2(mmBgt_igst);
            mm2Bgt_cgst = r2(mm2Bgt_cgst); mm2Bgt_sgst = r2(mm2Bgt_sgst); mm2Bgt_igst = r2(mm2Bgt_igst);
            gmm_cgst = r2(gmm_cgst); gmm_sgst = r2(gmm_sgst); gmm_igst = r2(gmm_igst);

            // Section header + column headers
            wc(ws, r, 0, 'A.  REGULAR RECONCILIATION  (B2B / Credit & Debit Notes)', STYLES.secHdr);
            merge(ws, r, 0, r, NC - 1); r++;
            ['', 'CGST (₹)', 'SGST (₹)', 'IGST (₹)', 'Total (₹)', ''].forEach((h, c) => wc(ws, r, c, h, STYLES.colHdr)); r++;

            // 2B total
            wc(ws, r, 0, 'ITC as per GSTR-2B  (A)', sB2BLbl);
            [s.b2b_cgst, s.b2b_sgst, s.b2b_igst, s.b2b_total, ''].forEach((v, c) => wc(ws, r, c + 1, v, sB2BNum)); r++;

            // Adjustments sub-header
            wc(ws, r, 0, 'Adjustments to reconcile 2B with Books:', STYLES.label);
            merge(ws, r, 0, r, NC - 1); r++;

            // Add: Not in 2B
            const ni2b_t = r2(ni2b_cgst + ni2b_sgst + ni2b_igst);
            wc(ws, r, 0, '  Add:   In Books — Not in 2B  (Books has ITC not reflected in 2B)', sAddLbl);
            [ni2b_cgst, ni2b_sgst, ni2b_igst, ni2b_t, ''].forEach((v, c) => wc(ws, r, c + 1, v, sAddNum)); r++;

            // Less: Not in Books
            const nib_t = r2(nib_cgst + nib_sgst + nib_igst);
            wc(ws, r, 0, '  Less:  In 2B — Not in Books  (2B has ITC not booked in Purchase Register)', sLessLbl);
            [nib_cgst, nib_sgst, nib_igst, nib_t, ''].forEach((v, c) => wc(ws, r, c + 1, v, sLessNum)); r++;

            // Add: Amount mismatch where Books > 2B
            if (mmBgt_cgst || mmBgt_sgst || mmBgt_igst) {
                const t = r2(mmBgt_cgst + mmBgt_sgst + mmBgt_igst);
                wc(ws, r, 0, '  Add:   Amount Mismatch — Books amount higher than 2B', sAddLbl);
                [mmBgt_cgst, mmBgt_sgst, mmBgt_igst, t, ''].forEach((v, c) => wc(ws, r, c + 1, v, sAddNum)); r++;
            }

            // Less: Amount mismatch where 2B > Books
            if (mm2Bgt_cgst || mm2Bgt_sgst || mm2Bgt_igst) {
                const t = r2(mm2Bgt_cgst + mm2Bgt_sgst + mm2Bgt_igst);
                wc(ws, r, 0, '  Less:  Amount Mismatch — 2B amount higher than Books', sLessLbl);
                [mm2Bgt_cgst, mm2Bgt_sgst, mm2Bgt_igst, t, ''].forEach((v, c) => wc(ws, r, c + 1, v, sLessNum)); r++;
            }

            // GSTIN mismatch net (positive = Books > 2B = Add, negative = 2B > Books = Less)
            if (gmm_cgst || gmm_sgst || gmm_igst) {
                const t = r2(gmm_cgst + gmm_sgst + gmm_igst);
                const isAdd = t >= 0;
                wc(ws, r, 0, `  ${isAdd ? 'Add:  ' : 'Less: '} GSTIN Mismatch — same invoice, different GSTIN (net)`, isAdd ? sAddLbl : sLessLbl);
                [gmm_cgst, gmm_sgst, gmm_igst, t, ''].forEach((v, c) => wc(ws, r, c + 1, v, isAdd ? sAddNum : sLessNum)); r++;
            }

            // Separator
            for (let c = 0; c < NC; c++) wc(ws, r, c, '', STYLES.text); r++;

            // Books total
            wc(ws, r, 0, 'ITC as per Books / Purchase Register  (B)', sBksLbl);
            [s.pr_cgst, s.pr_sgst, s.pr_igst, s.pr_total, ''].forEach((v, c) => wc(ws, r, c + 1, v, sBksNum)); r++;

            // Net difference
            wc(ws, r, 0, 'Net Unreconciled Difference  (A − B)', sDiffLbl);
            [s.diff_cgst, s.diff_sgst, s.diff_igst, s.diff_total, ''].forEach((v, c) => wc(ws, r, c + 1, v, sDiffNum)); r++;

            r++; // spacer

            // Invoice count sub-block
            wc(ws, r, 0, 'Invoice Count Summary', cellStyle(C.secBg, C.secFg, { bold: true }));
            merge(ws, r, 0, r, NC - 1); r++;
            const invStats = [
                ['Total Invoices in 2B',            s.totalInvoices2B],
                ['Total Invoices in Books',          s.totalInvoicesPR],
                ['  Matched',                        s.matched],
                ['  Amount Mismatch',                s.mismatches],
                ['  In 2B — Not in Books',           s.notInBooks],
                ['  In Books — Not in 2B',           s.notIn2B],
            ];
            if (s.gstinMismatch) invStats.push(['  GSTIN Mismatch (Cross-Party)', s.gstinMismatch]);
            for (const [lbl, val] of invStats) {
                wc(ws, r, 0, lbl, STYLES.label);
                merge(ws, r, 0, r, 3);
                wc(ws, r, 4, val, { ...STYLES.num, numFmt: '0' });
                wc(ws, r, 5, '', STYLES.text);
                r++;
            }
            r++;
        }

        // ── B. IMPORT RECONCILIATION ──────────────────────────────────────────
        if (importResults && importResults.summary && Array.isArray(importResults.rows)) {
            const is = importResults.summary;

            let nib_igst = 0, nib_taxable = 0;
            let ni2b_igst = 0, ni2b_taxable = 0;
            let mmBgt_igst = 0, mm2Bgt_igst = 0; // mismatch split
            let b2b_taxable = 0, books_taxable = 0;

            for (const row of importResults.rows) {
                if (row.b2b_taxable   != null) b2b_taxable   += row.b2b_taxable;
                if (row.books_taxable != null) books_taxable += row.books_taxable;
                if (row.status === 'not_in_books') {
                    nib_igst    += row.b2b_igst    || 0;
                    nib_taxable += row.b2b_taxable || 0;
                } else if (row.status === 'not_in_2b') {
                    ni2b_igst    += row.books_igst   || 0;
                    ni2b_taxable += row.books_taxable || 0;
                } else if (row.status === 'mismatch') {
                    const di = (row.books_igst || 0) - (row.b2b_igst || 0);
                    if (di >= 0) mmBgt_igst += di; else mm2Bgt_igst -= di;
                }
            }
            b2b_taxable   = r2(b2b_taxable);   books_taxable  = r2(books_taxable);
            nib_igst      = r2(nib_igst);       nib_taxable    = r2(nib_taxable);
            ni2b_igst     = r2(ni2b_igst);      ni2b_taxable   = r2(ni2b_taxable);
            mmBgt_igst    = r2(mmBgt_igst);     mm2Bgt_igst    = r2(mm2Bgt_igst);
            const diff_taxable = r2(b2b_taxable - books_taxable);

            // Section header + column headers (IGST + Taxable only for imports)
            wc(ws, r, 0, 'B.  IMPORT RECONCILIATION  (IMPG / IMPGSEZ)', STYLES.secHdr);
            merge(ws, r, 0, r, NC - 1); r++;
            ['', 'IGST (₹)', 'Taxable Value (₹)', '', '', ''].forEach((h, c) => wc(ws, r, c, h, STYLES.colHdr)); r++;

            const writeImpRow = (label, igst, taxable, lblSt, numSt) => {
                wc(ws, r, 0, label, lblSt);
                wc(ws, r, 1, igst,    numSt);
                wc(ws, r, 2, taxable, numSt);
                [3, 4, 5].forEach(c => wc(ws, r, c, '', numSt));
                r++;
            };

            writeImpRow('ITC as per GSTR-2B (Import)  (C)', is.b2b_igst || 0, b2b_taxable,
                cellStyle(C.b2bGrp, C.b2bGrpFg, { bold: true }),
                cellStyle(C.b2bGrp, C.b2bGrpFg, { bold: true, h: 'right', numFmt: '#,##0.00' }));

            wc(ws, r, 0, 'Adjustments to reconcile 2B with Books:', STYLES.label);
            merge(ws, r, 0, r, NC - 1); r++;

            if (ni2b_igst || ni2b_taxable) {
                writeImpRow('  Add:   In Books — Not in 2B  (Books has BOEs not in 2B)', ni2b_igst, ni2b_taxable, sAddLbl, sAddNum);
            }
            if (nib_igst || nib_taxable) {
                writeImpRow('  Less:  In 2B — Not in Books  (2B has BOEs not booked)', nib_igst, nib_taxable, sLessLbl, sLessNum);
            }
            if (mmBgt_igst) {
                writeImpRow('  Add:   Amount Mismatch — Books IGST higher than 2B', mmBgt_igst, 0, sAddLbl, sAddNum);
            }
            if (mm2Bgt_igst) {
                writeImpRow('  Less:  Amount Mismatch — 2B IGST higher than Books', mm2Bgt_igst, 0, sLessLbl, sLessNum);
            }

            for (let c = 0; c < NC; c++) wc(ws, r, c, '', STYLES.text); r++;

            writeImpRow('ITC as per Books (Import)  (D)', is.books_igst || 0, books_taxable,
                cellStyle(C.bksGrp, C.bksGrpFg, { bold: true }),
                cellStyle(C.bksGrp, C.bksGrpFg, { bold: true, h: 'right', numFmt: '#,##0.00' }));

            writeImpRow('Net Unreconciled Difference  (C − D)', is.diff_igst || 0, diff_taxable,
                cellStyle(C.diffGrp, C.diffGrpFg, { bold: true }),
                cellStyle(C.diffGrp, C.diffGrpFg, { bold: true, h: 'right', numFmt: '#,##0.00' }));

            r++;

            // BOE count sub-block
            wc(ws, r, 0, 'BOE Count Summary', cellStyle(C.secBg, C.secFg, { bold: true }));
            merge(ws, r, 0, r, NC - 1); r++;
            const boeStats = [
                ['Total BOEs in 2B',          is.total      || 0],
                ['  Matched',                  is.matched    || 0],
                ['  Amount Mismatch (IGST)',   is.mismatches || 0],
                ['  In 2B — Not in Books',     is.notInBooks || 0],
                ['  In Books — Not in 2B',     is.notIn2B    || 0],
            ];
            for (const [lbl, val] of boeStats) {
                wc(ws, r, 0, lbl, STYLES.label);
                merge(ws, r, 0, r, 3);
                wc(ws, r, 4, val, { ...STYLES.num, numFmt: '0' });
                wc(ws, r, 5, '', STYLES.text);
                r++;
            }
            r++;
        }

        // ── GRAND TOTAL (Regular + Import) ────────────────────────────────────
        if (results && results.summary && importResults && importResults.summary) {
            const s  = results.summary;
            const is = importResults.summary;

            wc(ws, r, 0, 'GRAND TOTAL  (Regular + Import)', STYLES.secHdr);
            merge(ws, r, 0, r, NC - 1); r++;
            ['', 'CGST (₹)', 'SGST (₹)', 'IGST (₹)', 'Total (₹)', ''].forEach((h, c) => wc(ws, r, c, h, STYLES.colHdr)); r++;

            // Import contributes IGST only; CGST/SGST come from regular only
            const gt2b_cgst  = r2(s.b2b_cgst);
            const gt2b_sgst  = r2(s.b2b_sgst);
            const gt2b_igst  = r2(s.b2b_igst  + (is.b2b_igst   || 0));
            const gt2b_total = r2(s.b2b_total  + (is.b2b_igst   || 0));
            const gtBks_cgst = r2(s.pr_cgst);
            const gtBks_sgst = r2(s.pr_sgst);
            const gtBks_igst = r2(s.pr_igst   + (is.books_igst  || 0));
            const gtBks_total= r2(s.pr_total   + (is.books_igst  || 0));

            const sGTB2B  = cellStyle(C.b2bGrp,  C.b2bGrpFg,  { bold: true, h: 'right', numFmt: '#,##0.00' });
            const sGTBks  = cellStyle(C.bksGrp,  C.bksGrpFg,  { bold: true, h: 'right', numFmt: '#,##0.00' });
            const sGTDiff = cellStyle(C.diffGrp, C.diffGrpFg, { bold: true, h: 'right', numFmt: '#,##0.00' });

            wc(ws, r, 0, 'Total ITC in 2B  (A + C)', sB2BLbl);
            [gt2b_cgst, gt2b_sgst, gt2b_igst, gt2b_total, ''].forEach((v, c) => wc(ws, r, c + 1, v, sGTB2B)); r++;

            wc(ws, r, 0, 'Total ITC in Books  (B + D)', sBksLbl);
            [gtBks_cgst, gtBks_sgst, gtBks_igst, gtBks_total, ''].forEach((v, c) => wc(ws, r, c + 1, v, sGTBks)); r++;

            wc(ws, r, 0, 'Net Difference  (2B − Books)', sDiffLbl);
            [r2(gt2b_cgst - gtBks_cgst), r2(gt2b_sgst - gtBks_sgst),
             r2(gt2b_igst - gtBks_igst), r2(gt2b_total - gtBks_total), '']
                .forEach((v, c) => wc(ws, r, c + 1, v, sGTDiff)); r++;
        }

        ws['!cols'] = [{ wch: 56 }, { wch: 16 }, { wch: 16 }, { wch: 16 }, { wch: 16 }, { wch: 6 }];
        ws['!rows'] = [{ hpt: 30 }];
        updateRef(ws, r, NC);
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

    async function exportReconciliation(results, company, period, importResults, rawB2B, rawPR, py2bRecords) {
        const wb = XLSX.utils.book_new();
        const periodLabel = period ? Fmt.displayPeriod(period) : 'All Periods';

        // ── Overall Summary — first tab (consolidated view) ──────────────────
        XLSX.utils.book_append_sheet(wb, buildOverallSummarySheet(results, importResults, company, periodLabel), 'Overall Summary');

        // ── Source data sheets (base tables for SUMIF/SUMIFS formulas) ────────
        XLSX.utils.book_append_sheet(wb, buildRawDataSheet(rawB2B || [], '2b'),    '2B Data');
        XLSX.utils.book_append_sheet(wb, buildRawDataSheet(rawPR  || [], 'books'), 'Books Data');
        if (py2bRecords && py2bRecords.length > 0) {
            XLSX.utils.book_append_sheet(wb, buildRawPY2BSheet(py2bRecords), 'Last Yr 2B Data');
        }

        // ── Reconciliation sheets ─────────────────────────────────────────────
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

    // Remark for GSTIN Summary row — derived from net GSTIN-level difference, not invoice statuses.
    // Positive diff_total = 2B > Books = "Not in Books"; negative = Books > 2B = "Not in 2B".
    function gstinRemark(g) {
        const THRESH = 10;
        if (g.statusList && g.statusList.includes('gstin_mismatch')) return 'GSTIN Mismatch';
        const dt = g.diff_total || 0;
        if (Math.abs(dt) <= THRESH) return 'Matched';
        if (dt > 0) return 'Not in Books';
        return 'Not in 2B';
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

    return { readFile, readSheet, readAllSheets, applyMapping, exportReconciliation, exportPendingCredit, saveFile, buildOverallSummarySheet };
})();
