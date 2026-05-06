/**
 * gst-parser.js — Parser for GSTR 2B data
 * Supports:
 *   1. Government portal JSON format
 *   2. Excel / CSV format (ClearTax, Tally, manual exports)
 */

const GSTParser = (() => {

    async function parse2B(file) {
        const ext = file.name.split('.').pop().toLowerCase();
        if (ext === 'json') return parseJSON(file);
        if (['xlsx', 'xls', 'csv'].includes(ext)) return parseExcel(file);
        throw new Error(`Unsupported format: .${ext}. Use .json, .xlsx, .xls, or .csv`);
    }

    async function parseJSON(file) {
        const text = await file.text();
        let data;
        try { data = JSON.parse(text); } catch { throw new Error('Invalid JSON file'); }

        const records = [];
        let period = '';

        const docData = data?.data?.docdata || data?.docdata || data;
        period = data?.data?.rtnprd || data?.rtnprd || '';

        // B2B invoices
        const b2b = docData?.b2b || data?.b2b || [];
        for (const supplier of b2b) {
            const sGstin = supplier.ctin || supplier.gstin || '';
            const sName = supplier.trdnm || supplier.supplierName || '';
            for (const inv of (supplier.inv || supplier.invoices || [])) {
                const items = inv.items || inv.itms || [];
                let txval = 0, igst = 0, cgst = 0, sgst = 0, cess = 0;
                for (const item of items) {
                    const det = item.itm_det || item;
                    txval += parseFloat(det.txval || det.taxableValue || 0);
                    igst  += parseFloat(det.iamt || det.igst || 0);
                    cgst  += parseFloat(det.camt || det.cgst || 0);
                    sgst  += parseFloat(det.samt || det.sgst || 0);
                    cess  += parseFloat(det.csamt || det.cess || 0);
                }
                records.push({
                    supplierGstin: sGstin,
                    supplierName: sName,
                    invoiceNo: inv.inum || inv.invoiceNo || '',
                    invoiceDate: inv.dt || inv.invoiceDate || '',
                    invoiceType: 'B2B',
                    taxableValue: txval || parseFloat(inv.txval || 0),
                    igst:  igst  || parseFloat(inv.iamt || 0),
                    cgst:  cgst  || parseFloat(inv.camt || 0),
                    sgst:  sgst  || parseFloat(inv.samt || 0),
                    cess:  cess  || parseFloat(inv.csamt || 0),
                    invoiceValue: parseFloat(inv.val || inv.invoiceValue || 0),
                    itcAvailable: inv.itc_avl || inv.itcAvailable || 'Yes',
                    sourceFile: file.name,
                });
            }
        }

        // Credit/Debit notes (CDNR)
        // Credit notes reduce ITC → amounts are negated. Debit notes increase ITC → positive.
        const cdnr = docData?.cdnr || data?.cdnr || [];
        for (const supplier of cdnr) {
            const sGstin = supplier.ctin || supplier.gstin || '';
            const sName = supplier.trdnm || supplier.supplierName || '';
            for (const nt of (supplier.nt || supplier.notes || [])) {
                const ntType = (nt.ntty || nt.noteType || 'C').toString().toUpperCase();
                const isCredit = ntType.charAt(0) !== 'D'; // C or empty → credit note
                const sign = isCredit ? -1 : 1;
                const items = nt.items || nt.itms || [];
                let txval = 0, igst = 0, cgst = 0, sgst = 0, cess = 0;
                for (const item of items) {
                    const det = item.itm_det || item;
                    txval += parseFloat(det.txval || det.taxableValue || 0);
                    igst  += parseFloat(det.iamt || det.igst || 0);
                    cgst  += parseFloat(det.camt || det.cgst || 0);
                    sgst  += parseFloat(det.samt || det.sgst || 0);
                    cess  += parseFloat(det.csamt || det.cess || 0);
                }
                records.push({
                    supplierGstin: sGstin,
                    supplierName: sName,
                    invoiceNo: nt.nt_num || nt.noteNo || '',
                    invoiceDate: nt.nt_dt || nt.noteDate || '',
                    invoiceType: isCredit ? 'Credit Note' : 'Debit Note',
                    taxableValue: sign * (txval || parseFloat(nt.txval || 0)),
                    igst:  sign * (igst  || parseFloat(nt.iamt || 0)),
                    cgst:  sign * (cgst  || parseFloat(nt.camt || 0)),
                    sgst:  sign * (sgst  || parseFloat(nt.samt || 0)),
                    cess:  sign * (cess  || parseFloat(nt.csamt || 0)),
                    invoiceValue: parseFloat(nt.val || nt.noteValue || 0),
                    itcAvailable: nt.itc_avl || nt.itcAvailable || 'Yes',
                    sourceFile: file.name,
                });
            }
        }

        return { records, format: 'json', period };
    }

    async function parseExcel(file) {
        const data = await file.arrayBuffer();
        const wb = XLSX.read(data, { type: 'array', cellDates: true });

        // Prefer sheet named 'b2b' (government portal); fall back to first sheet
        const sheetName = wb.SheetNames.find(n => /^b2b$/i.test(n.trim())) ||
                          wb.SheetNames.find(n => ['b2b','gstr2b','sheet1','data'].some(bn => n.toLowerCase().includes(bn))) ||
                          wb.SheetNames[0];

        const ws = wb.Sheets[sheetName];

        // Read as raw 2D array so we can detect the real header row
        // (Portal exports have title rows before the actual column names)
        const rawRows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
        if (rawRows.length === 0) throw new Error('No data rows found in file');

        // Find the first row (within the top 15) that looks like column headers
        let headerRowIdx = 0;
        for (let i = 0; i < Math.min(rawRows.length, 15); i++) {
            const rowStr = rawRows[i].join('|').toLowerCase();
            if (rowStr.includes('gstin') || (rowStr.includes('invoice') && rowStr.includes('no'))) {
                headerRowIdx = i;
                break;
            }
        }

        const headers = rawRows[headerRowIdx].map(function(h) {
            const s = String(h || '').trim();
            // Normalize: remove units like "(₹)", "(%)" from header names
            return s.replace(/\s*\(.*?\)/g, '').trim();
        });

        // Convert remaining rows to objects
        const objRows = rawRows.slice(headerRowIdx + 1).map(function(row) {
            const obj = {};
            headers.forEach(function(h, i) {
                if (!h) return;
                var val = row[i];
                if (val instanceof Date) val = val.toISOString().split('T')[0];
                obj[h] = (val !== undefined && val !== null) ? val : '';
            });
            return obj;
        }).filter(function(r) {
            // Skip blank rows
            return Object.values(r).some(function(v) { return String(v).trim(); });
        });

        if (objRows.length === 0) throw new Error('No data rows found in file');

        const headerMap = detectColumns(objRows[0]);
        const records = [];

        for (const row of objRows) {
            const gstin = getVal(row, headerMap.supplierGstin);
            if (!gstin || String(gstin).length < 10) continue;
            records.push({
                supplierGstin: String(gstin).toUpperCase().trim(),
                supplierName: getVal(row, headerMap.supplierName),
                invoiceNo: getVal(row, headerMap.invoiceNo),
                invoiceDate: getVal(row, headerMap.invoiceDate),
                invoiceType: getVal(row, headerMap.invoiceType) || 'B2B',
                taxableValue: parseNum(getVal(row, headerMap.taxableValue)),
                igst:  parseNum(getVal(row, headerMap.igst)),
                cgst:  parseNum(getVal(row, headerMap.cgst)),
                sgst:  parseNum(getVal(row, headerMap.sgst)),
                cess:  parseNum(getVal(row, headerMap.cess)),
                invoiceValue: parseNum(getVal(row, headerMap.invoiceValue)),
                itcAvailable: getVal(row, headerMap.itcAvailable) || 'Yes',
                sourceFile: file.name,
            });
        }

        return { records, format: 'excel', period: '' };
    }

    function detectColumns(sampleRow) {
        const keys = Object.keys(sampleRow);
        const map = {};
        const patterns = {
            // Portal column: "GSTIN of supplier" — /gstin/i matches this
            supplierGstin:  [/gstin/i, /gst\s*no/i, /ctin/i, /supplier.*gstin/i, /vendor.*gstin/i, /party.*gstin/i],
            // Portal column: "Trade/Legal name" or "Trade/Legal name of the Supplier"
            supplierName:   [/trade.*legal/i, /legal.*name/i, /supplier.*name/i, /trade.*name/i, /vendor.*name/i, /party.*name/i, /trdnm/i],
            // Portal column: "Invoice number"
            invoiceNo:      [/invoice.*num/i, /invoice.*no/i, /inv.*no/i, /bill.*no/i, /inum/i, /document.*no/i, /doc.*no/i],
            // Portal column: "Invoice date"
            invoiceDate:    [/invoice.*date/i, /inv.*date/i, /bill.*date/i, /^date$/i, /dt$/i],
            // Portal column: "Invoice Type" or "Supply Type"
            invoiceType:    [/invoice.*type/i, /supply.*type/i, /^type$/i, /doc.*type/i],
            // Portal column: "Taxable Value" (units like ₹ stripped above)
            taxableValue:   [/taxable.*val/i, /taxable.*amt/i, /txval/i, /^taxable$/i, /assessable/i],
            // Portal column: "Integrated Tax"
            igst:           [/^igst$/i, /integrated.*tax/i, /integrated.*gst/i, /iamt/i],
            // Portal column: "Central Tax"
            cgst:           [/^cgst$/i, /central.*tax/i, /central.*gst/i, /camt/i],
            // Portal column: "State/UT Tax"
            sgst:           [/^sgst$/i, /state.*tax/i, /state.*gst/i, /ut.*tax/i, /samt/i, /utgst/i],
            // Portal column: "Cess" or "CESS"
            cess:           [/^cess$/i, /csamt/i],
            invoiceValue:   [/invoice.*val/i, /inv.*val/i, /total.*val/i, /^amount$/i, /val$/i],
            itcAvailable:   [/itc.*avail/i, /^itc$/i, /eligible/i],

        };
        for (const [field, regexList] of Object.entries(patterns)) {
            for (const re of regexList) {
                const found = keys.find(k => re.test(k));
                if (found) { map[field] = found; break; }
            }
        }
        return map;
    }

    function getVal(row, key) {
        if (!key) return '';
        const val = row[key];
        if (val instanceof Date) return val.toISOString().split('T')[0];
        return val !== undefined && val !== null ? String(val).trim() : '';
    }

    function parseNum(val) {
        if (!val && val !== 0) return 0;
        return parseFloat(String(val).replace(/,/g, '').replace(/[₹\s]/g, '')) || 0;
    }

    /**
     * Parse IMPG and IMPGSEZ sheets from a GSTR-2B Excel file.
     * Returns { impg: [...], impgsez: [...] }
     */
    async function parse2BImports(file) {
        const ext = file.name.split('.').pop().toLowerCase();
        if (!['xlsx', 'xls'].includes(ext)) return { impg: [], impgsez: [] };

        const data = await file.arrayBuffer();
        const wb = XLSX.read(data, { type: 'array', cellDates: true });

        const impg    = extractImportSheet(wb, 'IMPG',    'IMPG',    file.name);
        const impgsez = extractImportSheet(wb, 'IMPGSEZ', 'IMPGSEZ', file.name);

        return { impg, impgsez };
    }

    function extractImportSheet(wb, sheetPattern, invoiceType, fileName) {
        const sheetName = wb.SheetNames.find(n => n.trim().toUpperCase() === sheetPattern);
        if (!sheetName) return [];

        const rows = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { defval: '' });
        if (rows.length === 0) return [];

        const keys = Object.keys(rows[0]);

        // Auto-detect columns by pattern
        const col = (patterns) => keys.find(k => patterns.some(p => p.test(k))) || null;
        const boeNoCol     = col([/bill.*entry.*no/i, /boe.*no/i, /b\/e.*no/i, /be.*number/i, /entry.*no/i]);
        const boeDateCol   = col([/bill.*entry.*date/i, /boe.*date/i, /b\/e.*date/i, /be.*date/i, /entry.*date/i]);
        const portCodeCol  = col([/port.*code/i, /port/i]);
        const taxableCol   = col([/taxable/i, /gross.*val/i, /assessable/i]);
        const igstCol      = col([/^igst$/i, /integrated.*gst/i, /iamt/i, /igst.*amount/i]);
        const cessCol      = col([/^cess$/i, /csamt/i, /cess.*amount/i]);
        const sezGstinCol  = invoiceType === 'IMPGSEZ' ? col([/gstin/i, /sez.*gstin/i]) : null;

        const records = [];
        for (const row of rows) {
            const boeNo = boeNoCol ? String(row[boeNoCol] || '').trim() : '';
            if (!boeNo || boeNo === '0') continue;
            records.push({
                boeNo,
                boeDate:     boeDateCol  ? getVal(row, boeDateCol)  : '',
                portCode:    portCodeCol ? String(row[portCodeCol] || '').trim() : '',
                taxableValue: taxableCol ? parseNum(row[taxableCol]) : 0,
                igst:         igstCol    ? parseNum(row[igstCol])    : 0,
                cess:         cessCol    ? parseNum(row[cessCol])    : 0,
                supplierGstin: sezGstinCol ? String(row[sezGstinCol] || '').toUpperCase().trim() : '',
                invoiceNo:   boeNo,   // use boeNo as invoiceNo for storage compatibility
                invoiceType: invoiceType,
                sourceSheet: invoiceType,
                sourceFile:  fileName,
            });
        }
        return records;
    }

    return { parse2B, parse2BImports, detectColumns, getVal, parseNum };
})();
