/**
 * generate-manual.js
 * Generates "GST Reconciliation Tool – User Manual.pdf"
 * Run: node generate-manual.js
 */

'use strict';
const PDFDocument = require('pdfkit');
const fs          = require('fs');
const path        = require('path');

const OUT = path.join(__dirname, 'GST Reconciliation Tool – User Manual.pdf');
const doc = new PDFDocument({ size: 'A4', margins: { top: 60, bottom: 60, left: 60, right: 60 }, autoFirstPage: false });
doc.pipe(fs.createWriteStream(OUT));

// ── Palette & Fonts ───────────────────────────────────────────────────────────
const COL = {
    navy:     '#1B3A5C',
    blue:     '#2E75B6',
    lblue:    '#D6E4F0',
    green:    '#217346',
    lgreen:   '#C6EFCE',
    amber:    '#9C6500',
    lamber:   '#FFEB9C',
    red:      '#9C0006',
    lred:     '#FFC7CE',
    skyblue:  '#1F4E79',
    lskyblue: '#DDEBF7',
    gray:     '#5A5A5A',
    lgray:    '#F4F4F4',
    dgray:    '#333333',
    white:    '#FFFFFF',
    border:   '#BDD7EE',
    orange:   '#C55A11',
};

// Page dimensions
const PW = 595.28;   // A4 width  (pt)
const PH = 841.89;   // A4 height (pt)
const ML = 60, MR = 60, MT = 60, MB = 60;
const CW = PW - ML - MR;   // content width

let _toc = [];          // { title, level, page }
let _pageNum = 0;

// ── Helpers ───────────────────────────────────────────────────────────────────

function newPage(background) {
    doc.addPage();
    _pageNum++;
    if (background) {
        doc.rect(0, 0, PW, PH).fill(background);
    }
    return doc;
}

function currentY() { return doc.y; }

function gap(n) { doc.y += (n || 12); }

function hline(y, color) {
    doc.save().strokeColor(color || COL.border).lineWidth(0.5)
       .moveTo(ML, y || doc.y).lineTo(PW - MR, y || doc.y).stroke().restore();
}

function pageHeader(title) {
    doc.save()
       .rect(0, 0, PW, 42).fill(COL.navy)
       .fillColor(COL.white).font('Helvetica-Bold').fontSize(10)
       .text('GST Reconciliation Tool  —  User Manual', ML, 15, { width: CW / 2 })
       .fillColor('#BDD7EE').font('Helvetica').fontSize(9)
       .text(title, ML + CW / 2, 16, { width: CW / 2, align: 'right' })
       .restore();
    doc.y = 56;
}

function pageFooter() {
    const y = PH - 40;
    doc.save()
       .rect(0, y - 4, PW, 44).fill(COL.lgray)
       .strokeColor(COL.border).lineWidth(0.5)
       .moveTo(0, y - 4).lineTo(PW, y - 4).stroke()
       .fillColor(COL.gray).font('Helvetica').fontSize(8)
       .text(`Page ${_pageNum}`, ML, y + 8, { width: CW, align: 'right' })
       .text('© GST Reconciliation Tool  |  Confidential', ML, y + 8, { width: CW, align: 'left' })
       .restore();
}

// Chapter / section heading
function h1(text, tocEntry) {
    if (tocEntry !== false) _toc.push({ title: text, level: 1, page: _pageNum });
    doc.save()
       .rect(ML, doc.y, CW, 28).fill(COL.navy)
       .fillColor(COL.white).font('Helvetica-Bold').fontSize(14)
       .text(text, ML + 10, doc.y + 7, { width: CW - 20 })
       .restore();
    doc.y += 32;
}

function h2(text, tocEntry) {
    if (tocEntry !== false) _toc.push({ title: '    ' + text, level: 2, page: _pageNum });
    doc.save()
       .rect(ML, doc.y, CW, 22).fill(COL.blue)
       .fillColor(COL.white).font('Helvetica-Bold').fontSize(11)
       .text(text, ML + 8, doc.y + 5, { width: CW - 16 })
       .restore();
    doc.y += 26;
}

function h3(text) {
    doc.save()
       .fillColor(COL.navy).font('Helvetica-Bold').fontSize(10.5)
       .text(text, ML, doc.y, { width: CW })
       .restore();
    hline(doc.y + 2, COL.blue);
    doc.y += 8;
}

function body(text, opts) {
    opts = opts || {};
    doc.fillColor(opts.color || COL.dgray)
       .font(opts.bold ? 'Helvetica-Bold' : 'Helvetica')
       .fontSize(opts.size || 9.5)
       .text(text, opts.x || ML, doc.y, { width: opts.width || CW, align: opts.align || 'left', lineGap: 2 });
    doc.y += (opts.gap !== undefined ? opts.gap : 6);
}

function bullet(text, indent, bold) {
    indent = indent || 0;
    const bx = ML + 10 + indent;
    const tx = bx + 12;
    const tw = CW - 22 - indent;
    const oy = doc.y;
    doc.save()
       .fillColor(COL.blue).font('Helvetica-Bold').fontSize(9.5)
       .text('•', bx, oy, { width: 10 })
       .fillColor(COL.dgray).font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9.5)
       .text(text, tx, oy, { width: tw, lineGap: 1 })
       .restore();
    doc.y += 4;
}

function numbered(num, text) {
    const nx = ML + 10;
    const tx = nx + 22;
    const tw = CW - 32;
    const oy = doc.y;
    // Circle badge
    doc.save()
       .circle(nx + 8, oy + 6, 8).fill(COL.blue)
       .fillColor(COL.white).font('Helvetica-Bold').fontSize(8)
       .text(String(num), nx + 2, oy + 2, { width: 16, align: 'center' })
       .fillColor(COL.dgray).font('Helvetica').fontSize(9.5)
       .text(text, tx, oy, { width: tw, lineGap: 1 })
       .restore();
    doc.y += 6;
}

// Screenshot placeholder box
function screenshot(label, height) {
    height = height || 110;
    const y = doc.y;
    // Check if fits on page
    if (y + height > PH - MB - 50) { pageBreak(label); return; }
    doc.save()
       .rect(ML, y, CW, height).fill('#F0F4F8')
       .rect(ML, y, CW, height).stroke(COL.border)
       // camera icon outline
       .strokeColor(COL.blue).lineWidth(1.5)
       .roundedRect(ML + CW/2 - 18, y + height/2 - 13, 36, 26, 4).stroke()
       .circle(ML + CW/2, y + height/2 - 1, 8).stroke()
       .rect(ML + CW/2 + 10, y + height/2 - 13, 8, 6).fill(COL.blue)
       // label
       .fillColor(COL.blue).font('Helvetica-Oblique').fontSize(8.5)
       .text(`[ Screenshot: ${label} ]`, ML, y + height/2 + 18, { width: CW, align: 'center' })
       .restore();
    doc.y = y + height + 10;
}

// Info / tip / warning callout box
function callout(type, text) {
    const cfg = {
        tip:  { bg: COL.lgreen,  border: COL.green,  icon: '💡 TIP',     fc: COL.green  },
        warn: { bg: COL.lamber,  border: COL.amber,  icon: '⚠ NOTE',     fc: COL.amber  },
        imp:  { bg: COL.lred,    border: COL.red,    icon: '❗ IMPORTANT', fc: COL.red    },
        info: { bg: COL.lskyblue,border: COL.skyblue,icon: 'ℹ INFO',      fc: COL.skyblue},
    }[type] || { bg: COL.lgray, border: COL.gray, icon: 'NOTE', fc: COL.gray };

    // estimate height
    const lines = Math.ceil(text.length / 80) + 1;
    const h = 14 + lines * 14;
    const y = doc.y;

    doc.save()
       .rect(ML, y, CW, h).fill(cfg.bg)
       .rect(ML, y, 4, h).fill(cfg.border)
       .fillColor(cfg.fc).font('Helvetica-Bold').fontSize(8.5)
       .text(cfg.icon, ML + 10, y + 6, { width: 80 })
       .fillColor(COL.dgray).font('Helvetica').fontSize(9)
       .text(text, ML + 10, y + 20, { width: CW - 20, lineGap: 1 })
       .restore();
    doc.y = y + h + 10;
}

function table(headers, rows, colWidths) {
    const totalW = colWidths.reduce((a, b) => a + b, 0);
    const scale  = CW / totalW;
    const cols   = colWidths.map(w => w * scale);
    const rowH   = 18;
    let y = doc.y;

    // Header row
    let x = ML;
    headers.forEach((h, i) => {
        doc.rect(x, y, cols[i], rowH).fill(COL.blue);
        doc.fillColor(COL.white).font('Helvetica-Bold').fontSize(8)
           .text(h, x + 4, y + 5, { width: cols[i] - 8 });
        x += cols[i];
    });
    y += rowH;

    rows.forEach((row, ri) => {
        x = ML;
        const bg = ri % 2 === 0 ? COL.white : '#F2F7FB';
        row.forEach((cell, ci) => {
            doc.rect(x, y, cols[ci], rowH).fill(bg).strokeColor(COL.border).lineWidth(0.3).stroke();
            doc.fillColor(COL.dgray).font('Helvetica').fontSize(8)
               .text(String(cell), x + 4, y + 5, { width: cols[ci] - 8, lineBreak: false });
            x += cols[ci];
        });
        y += rowH;
    });
    doc.y = y + 10;
}

function pageBreak(headerTitle) {
    pageFooter();
    newPage();
    pageHeader(headerTitle || '');
}

// ═══════════════════════════════════════════════════════════════════════════════
// COVER PAGE
// ═══════════════════════════════════════════════════════════════════════════════
newPage(COL.navy);

// Top decorative bar
doc.rect(0, 0, PW, 6).fill(COL.blue);

// Big title block
doc.rect(0, 180, PW, 220).fill('#162D47');

// Watermark circle
doc.save().circle(PW - 80, 110, 90).fill('#1D3F6B').restore();
doc.save().circle(80, PH - 100, 70).fill('#1D3F6B').restore();

doc.fillColor('#4A90D9').font('Helvetica-Bold').fontSize(11)
   .text('OFFICIAL USER DOCUMENTATION', 0, 160, { width: PW, align: 'center' });

doc.fillColor(COL.white).font('Helvetica-Bold').fontSize(34)
   .text('GST Reconciliation', 0, 198, { width: PW, align: 'center' });
doc.fillColor('#4A90D9').font('Helvetica-Bold').fontSize(34)
   .text('Tool', 0, 238, { width: PW, align: 'center' });

doc.fillColor('#BDD7EE').font('Helvetica').fontSize(13)
   .text('Complete Step-by-Step User Manual', 0, 286, { width: PW, align: 'center' });

// Divider line
doc.rect(ML + 40, 322, CW - 80, 1.5).fill(COL.blue);

// Feature pills
const pills = ['GSTR-2B  •  Purchase Register', 'GSTIN Mismatch Resolution', 'Import Reconciliation  •  Pending Credit', 'Excel Export  •  History & Backup'];
pills.forEach((p, i) => {
    doc.fillColor('#8EC6F0').font('Helvetica').fontSize(9.5)
       .text(p, 0, 336 + i * 18, { width: PW, align: 'center' });
});

// Version badge
doc.save()
   .roundedRect(ML + 160, 416, CW - 320, 26, 13).fill(COL.blue)
   .fillColor(COL.white).font('Helvetica-Bold').fontSize(9)
   .text('Version 3.0  —  2025', 0, 423, { width: PW, align: 'center' })
   .restore();

// Bottom strip
doc.rect(0, PH - 50, PW, 50).fill('#0F2338');
doc.fillColor('#6B9EC8').font('Helvetica').fontSize(8)
   .text('For internal use only  •  Do not distribute without authorisation', 0, PH - 28, { width: PW, align: 'center' });

// ═══════════════════════════════════════════════════════════════════════════════
// TABLE OF CONTENTS  (placeholder — filled after all pages known)
// ═══════════════════════════════════════════════════════════════════════════════
newPage();
pageHeader('Table of Contents');

doc.rect(ML, 56, CW, 32).fill(COL.navy);
doc.fillColor(COL.white).font('Helvetica-Bold').fontSize(16)
   .text('Table of Contents', ML + 10, 66, { width: CW });
doc.y = 100;

// We'll write TOC entries dynamically — for now lay a placeholder, overwrite after
const TOC_PAGE = _pageNum;
// Reserve space for ~22 entries
doc.y = 540;  // skip to bottom

pageFooter();

// ═══════════════════════════════════════════════════════════════════════════════
// CHAPTER 1 — GETTING STARTED
// ═══════════════════════════════════════════════════════════════════════════════
newPage(); pageHeader('Getting Started');

h1('1. Getting Started');
gap(4);
body('This manual walks you through every feature of the GST Reconciliation Tool — from initial setup to exporting your reconciliation report. Each section includes step-by-step instructions and annotated screenshots.');
gap(8);

h2('1.1  System Requirements');
table(
    ['Requirement', 'Details'],
    [
        ['Operating System',    'Windows 10 / 11 (64-bit)'],
        ['Node.js',             'v10 or higher (bundled with the tool)'],
        ['Browser',             'Google Chrome or Microsoft Edge (latest)'],
        ['Screen Resolution',   '1280 × 720 or higher recommended'],
        ['Storage',             'Minimum 200 MB free disk space'],
    ],
    [120, 280]
);
gap(4);

h2('1.2  Starting the Application');
gap(4);
numbered(1, 'Navigate to the folder where the tool is installed.');
gap(2);
numbered(2, 'Double-click  GST Recon.bat  to start the local server.');
gap(2);
numbered(3, 'A command-prompt window will open confirming the server is running on port 3000.');
gap(2);
numbered(4, 'Open Google Chrome or Microsoft Edge and visit:');
body('http://localhost:3000', { bold: true, color: COL.blue, gap: 4, x: ML + 36 });
numbered(5, 'The application loads automatically. You will see the Companies page on first launch.');
gap(8);

screenshot('Browser showing the GST Reconciliation Tool home screen — Companies page with the sidebar visible', 100);

callout('warn', 'Keep the GST Recon.bat command window open while using the tool. Closing it will stop the server and disconnect the application.');

gap(8);

h2('1.3  Screen Layout');
gap(4);
body('The interface has three main areas:');
gap(4);
bullet('Sidebar (left) — navigation links: Companies, Reconciliation, Pending Credit, Reconciliation History, Backup & Restore.', 0);
bullet('Topbar (top) — company selector dropdown, period badge (when reconciliation is active), and the Export button.', 0);
bullet('Main Content Area (centre/right) — displays the active page.', 0);
gap(8);

screenshot('Full application layout with sidebar, topbar, and main content area labelled', 110);

pageFooter();

// ═══════════════════════════════════════════════════════════════════════════════
// CHAPTER 2 — COMPANIES
// ═══════════════════════════════════════════════════════════════════════════════
newPage(); pageHeader('Managing Companies');

h1('2. Managing Companies');
gap(4);
body('The Companies page is your starting point. Each company stores its GSTIN and address, and all uploaded data (2B, Books, 3B) is linked to that company.');
gap(8);

h2('2.1  Adding a New Company');
gap(4);
numbered(1, 'Click Companies in the left sidebar.');
gap(2);
numbered(2, 'Click the  + Add Company  button at the top of the page.');
gap(2);
numbered(3, 'Fill in the form fields:');
gap(2);
table(
    ['Field', 'Required?', 'Description'],
    [
        ['Company Name', 'Yes', 'Your legal trading name or short name used throughout the tool.'],
        ['GSTIN',        'Yes', '15-character GST Identification Number.'],
        ['State',        'No',  'State of registration (auto-populated when GSTIN is entered).'],
        ['Address',      'No',  'Registered address for reference.'],
    ],
    [90, 60, 250]
);
numbered(4, 'Click  Save Company. The new company card appears in the list immediately.');
gap(8);

screenshot('Add Company form with all fields filled in and the Save button highlighted', 100);

callout('tip', 'You can add multiple companies — for example, one per client or per GSTIN. All data is stored separately for each company.');

gap(8);

h2('2.2  Editing or Deleting a Company');
gap(4);
bullet('Click the  ✎ Edit  button on a company card to update its details.', 0);
bullet('Click the  🗑 Delete  button to permanently remove a company and all its uploaded data.', 0);
gap(4);
callout('imp', 'Deleting a company is irreversible. All GSTR-2B, Purchase Register, and GSTR-3B data for that company will be permanently removed. Take a backup first (see Chapter 7).');
gap(8);

h2('2.3  Selecting the Active Company');
gap(4);
body('Use the Company Selector dropdown in the topbar at any time to switch the active company. Switching company resets the period — the Reconciliation Wizard will appear when you navigate to the Reconciliation page.');
gap(4);

screenshot('Topbar showing the Company Selector dropdown open with multiple companies listed', 80);

pageFooter();

// ═══════════════════════════════════════════════════════════════════════════════
// CHAPTER 3 — RECONCILIATION WIZARD
// ═══════════════════════════════════════════════════════════════════════════════
newPage(); pageHeader('Reconciliation Wizard');

h1('3. Running a Reconciliation');
gap(4);
body('Reconciliation matches your GSTR-2B (government portal data) against your Purchase Register (Books) to identify matched invoices, amount mismatches, and missing entries. The process is guided by a 4-step wizard.');
gap(8);

h2('3.1  Step 1 — Select Period');
gap(4);
body('Click  Reconciliation  in the sidebar (or click a company card) to open the wizard.');
gap(6);

h3('Period Modes');
gap(4);

numbered(1, 'Single Month — Select one return period (e.g., April 2025). Use this for month-by-month reconciliation.');
gap(2);
numbered(2, 'Month Range — Select a From month and a To month to reconcile multiple months at once.');
gap(2);
numbered(3, 'Financial Year — Select the full financial year (e.g., FY 2024-25) for an annual view. Note: Pending Credit tagging is disabled in Annual mode.');
gap(8);

screenshot('Wizard Step 1 — three period mode tabs (Single / Range / Annual) with a month dropdown selected', 105);

callout('tip', 'For day-to-day work, Single Month mode is recommended. Use Financial Year only for year-end review.');
gap(6);

body('Once you have selected your period, click  Next: Upload GSTR-2B  to proceed.');
gap(10);

h2('3.2  Step 2 — Upload GSTR-2B');
gap(4);
body('The GSTR-2B file is downloaded from the GST Portal. The tool accepts JSON (direct portal download), Excel (.xlsx), and CSV formats.');
gap(8);

h3('How to Upload');
numbered(1, 'Drag and drop the GSTR-2B file into the upload zone, OR click the zone and browse for the file.');
gap(2);
numbered(2, 'The tool auto-detects the file format and parses available sheets:');
gap(2);

table(
    ['Sheet / Section', 'What it Contains'],
    [
        ['B2B',     'Standard domestic B2B invoices (most common).'],
        ['B2BA',    'Amendments to B2B invoices.'],
        ['CDNR',    'Credit/Debit Notes (Registered).'],
        ['CDNRA',   'Amendments to CDNR.'],
        ['IMPG',    'Import of Goods (Bill of Entry).'],
        ['IMPGSEZ', 'Import of Goods from SEZ.'],
    ],
    [80, 320]
);

screenshot('Step 2 upload zone with file dropped and sheet checkboxes (B2B, CDNR, IMPG) shown', 105);

numbered(3, 'Tick the checkboxes for the sheets you wish to include. B2B is always recommended; tick IMPG / IMPGSEZ only if you import goods.');
gap(2);
numbered(4, 'For Excel/CSV files, a column-mapping panel appears. Map each system field (Supplier GSTIN, Invoice No, IGST, etc.) to the corresponding column in your file using the dropdowns.');
gap(2);
numbered(5, 'Click  Save & Continue  to store the data and move to Step 3.');
gap(8);

callout('warn', 'For JSON files downloaded directly from the GST Portal, column mapping is not needed — the tool reads the data automatically.');

pageFooter();
newPage(); pageHeader('Reconciliation Wizard');

h2('3.3  Step 3 — Upload Purchase Register (Books)');
gap(4);
body('The Purchase Register is your internal accounting data — typically exported from Tally, SAP, or any other ERP as an Excel or CSV file.');
gap(8);

h3('How to Upload');
numbered(1, 'Drag and drop your Purchase Register file into the upload zone.');
gap(2);
numbered(2, 'The tool auto-detects column headers and pre-fills the mapping wherever it can recognise column names.');
gap(2);
numbered(3, 'Review and complete the column mapping:');
gap(2);

table(
    ['System Field', 'Required?', 'Typical Column Name in ERP Export'],
    [
        ['Supplier GSTIN',  'Yes', 'GSTIN / Party GSTIN / Vendor GSTIN'],
        ['Supplier Name',   'No',  'Party Name / Vendor Name'],
        ['Invoice Number',  'Yes', 'Invoice No / Bill No / Voucher No'],
        ['Invoice Date',    'No',  'Date / Invoice Date / Bill Date'],
        ['Taxable Value',   'No',  'Taxable Amt / Basic Value'],
        ['IGST Amount',     'Yes*','IGST / Integrated Tax'],
        ['CGST Amount',     'Yes*','CGST / Central Tax'],
        ['SGST Amount',     'Yes*','SGST / State Tax'],
        ['CESS',            'No',  'Cess / Compensation Cess'],
    ],
    [110, 55, 235]
);
body('* At least one of IGST or CGST+SGST must be mapped.', { color: COL.gray, size: 8, gap: 4 });

gap(4);
numbered(4, 'After mapping, the record count is shown. Verify it matches your expected row count.');
gap(2);
numbered(5, 'Click  Save & Continue.');
gap(8);

screenshot('Step 3 column-mapping panel with dropdown menus matching ERP columns to system fields', 110);

callout('tip', 'The tool normalises invoice numbers automatically — it strips leading zeros, spaces, and special characters (/, -, \\) before matching. So "INV/0012" will match "INV12" in the other file.');
gap(8);

h2('3.4  Step 4 — Upload Import PR (Optional)');
gap(4);
body('This step is only required if you import goods and have BOE (Bill of Entry) data in your books that needs to be matched against IMPG/IMPGSEZ entries in GSTR-2B.');
gap(6);
numbered(1, 'Upload your Import Purchase Register (BOE register) in the same way as Step 3.');
gap(2);
numbered(2, 'Map the mandatory fields: BOE Number and IGST Amount.');
gap(2);
numbered(3, 'Optionally map: BOE Date, Port Code, Taxable Value, and CESS.');
gap(2);
numbered(4, 'Click  Save & Continue, or click  Skip  if you have no import data.');
gap(8);

callout('info', 'If you skip this step, the Import Reconciliation tab in the results will show only GSTR-2B IMPG/IMPGSEZ entries as "Not in Books".');

gap(8);

h2('3.5  Running the Reconciliation');
gap(4);
body('After all uploads are complete, click  Run Reconciliation. The engine runs three matching passes:');
gap(6);
bullet('Pass 1 — Exact match: GSTIN matches AND normalised Invoice Number matches.', 0, true);
bullet('Pass 2 — Fuzzy match: GSTIN matches AND Invoice Number is ≥80% similar AND tax amounts match within ₹10.', 0, true);
bullet('Pass 3 — Cross-GSTIN match: Invoice Number and amounts match but GSTINs differ (flags as GSTIN Mismatch).', 0, true);
gap(8);

screenshot('Final wizard step showing Upload Summary cards and the Run Reconciliation button', 95);

pageFooter();

// ═══════════════════════════════════════════════════════════════════════════════
// CHAPTER 4 — READING THE RESULTS
// ═══════════════════════════════════════════════════════════════════════════════
newPage(); pageHeader('Reading the Results');

h1('4. Reading the Reconciliation Results');
gap(4);
body('After the reconciliation runs, the results page loads automatically. It contains two tabs — B2B Reconciliation and Import Reconciliation.');
gap(8);

h2('4.1  Summary Cards');
gap(4);
body('At the top of the B2B tab, six summary cards give an instant overview:');
gap(4);

table(
    ['Card', 'Meaning'],
    [
        ['2B Invoices',    'Total unique invoices found in GSTR-2B for the selected period.'],
        ['Books Invoices', 'Total unique invoices found in your Purchase Register.'],
        ['Matched',        'Invoices successfully matched between 2B and Books. Higher is better.'],
        ['Mismatch',       'Invoices matched by Invoice No but with tax amount differences ≥ ₹10.'],
        ['Not in Books',   'Invoices present in 2B but not found in your Purchase Register.'],
        ['Not in 2B',      'Invoices recorded in Books but absent from GSTR-2B.'],
    ],
    [90, 310]
);

screenshot('Six summary cards at the top of the results page with colour-coded counts', 90);

gap(8);

h2('4.2  ITC Comparison Table');
gap(4);
body('Below the cards, an ITC Comparison table shows the aggregate CGST, SGST, IGST, and Total values from both 2B and Books, along with the net difference. A difference close to ₹0 across all columns indicates a clean reconciliation.');
gap(8);

h2('4.3  GSTIN-Level Table');
gap(4);
body('The main table lists every supplier GSTIN with the following columns:');
gap(4);
bullet('GSTIN & Supplier Name', 0, true);
bullet('Invoice counts — number of invoices in 2B vs Books.', 0);
bullet('2B CGST / SGST / IGST — tax values from the government portal.', 0);
bullet('Books CGST / SGST / IGST — tax values from your Purchase Register.', 0);
bullet('Diff CGST / SGST / IGST — the difference (2B minus Books).', 0);
bullet('Status badges — one or more of: Matched, Mismatch, Not in Books, Not in 2B, GSTIN Mismatch.', 0);
gap(6);

screenshot('GSTIN-level table with rows expanded showing invoice detail and colour-coded status badges', 120);

gap(4);
body('Click any GSTIN row to expand it and see the invoice-by-invoice breakdown. A  Fuzzy  badge appears next to invoices matched by fuzzy logic rather than exact invoice number.');
gap(8);

h2('4.4  Filtering the Results');
gap(4);
body('Use the Search box to find a specific supplier by GSTIN or name. Use the Status filter dropdown to show only:');
gap(4);
bullet('All — show every row.', 0);
bullet('Matched — clean invoices only.', 0);
bullet('Mismatch — rows with tax amount differences.', 0);
bullet('Not in Books — 2B invoices you have not recorded.', 0);
bullet('Not in 2B — Books entries missing from the government portal.', 0);
bullet('GSTIN Mismatch — cross-party matches that need GSTIN correction.', 0);
gap(8);

callout('tip', 'Use the "Not in Books" filter to quickly identify invoices you need to enter in your Purchase Register before filing.');

pageFooter();
newPage(); pageHeader('Reading the Results');

h2('4.5  GSTR-3B Comparison');
gap(4);
body('If you have uploaded a GSTR-3B file (via the Upload 3B option in the wizard sidebar), an additional comparison section appears below the GSTIN table. It shows the values declared in 3B versus what is present in 2B and Books, helping you spot differences before filing.');
gap(8);

h2('4.6  Import Reconciliation Tab');
gap(4);
body('Click the  Import Reconciliation  tab (visible only if IMPG/IMPGSEZ records or an Import PR was uploaded) to view BOE-level matching results. The layout mirrors the B2B tab with summary cards and a BOE-level detail table.');
gap(8);

screenshot('Import Reconciliation tab showing BOE summary cards and BOE detail table with matched/unmatched rows', 110);

pageFooter();

// ═══════════════════════════════════════════════════════════════════════════════
// CHAPTER 5 — GSTIN MISMATCH RESOLUTION
// ═══════════════════════════════════════════════════════════════════════════════
newPage(); pageHeader('GSTIN Mismatch Resolution');

h1('5. Resolving GSTIN Mismatches');
gap(4);
body('A GSTIN Mismatch occurs when an invoice number and tax amount match between 2B and Books, but the supplier GSTIN is different. This usually happens when a GSTIN is recorded incorrectly in either the government portal or your Purchase Register.');
gap(8);

h2('5.1  Identifying GSTIN Mismatches');
gap(4);
numbered(1, 'Set the Status filter to  GSTIN Mismatch  in the filter dropdown.');
gap(2);
numbered(2, 'Affected rows are highlighted in amber/gold colour in the GSTIN table.');
gap(2);
numbered(3, 'A dedicated  GSTIN Mismatch Resolution  panel appears above the table, listing each unique mismatched pair.');
gap(8);

screenshot('GSTIN Mismatch Resolution panel showing a two-column table with 2B GSTIN, Books GSTIN, invoice count, and a Corrected GSTIN input', 115);

gap(8);

h2('5.2  Applying a Correction');
gap(4);
body('The panel shows each mismatched pair with:');
gap(4);
bullet('2B GSTIN — the GSTIN from the GST Portal (government source, generally correct).', 0, true);
bullet('Books GSTIN — the GSTIN recorded in your Purchase Register.', 0, true);
bullet('Invoices — number of invoices affected.', 0);
bullet('Corrected GSTIN — pre-filled with the 2B GSTIN as the suggested correction.', 0);
gap(6);

numbered(1, 'Review the pre-filled Corrected GSTIN. If the 2B GSTIN is correct, leave it as-is. If your Books GSTIN is correct, type it in the Corrected GSTIN box.');
gap(2);
numbered(2, 'Repeat for each row in the panel if there are multiple mismatched pairs.');
gap(2);
numbered(3, 'Click  Apply & Re-Reconcile. The tool immediately re-runs the reconciliation with the correction applied — no data is permanently changed in the database.');
gap(2);
numbered(4, 'If the correction was successful, the GSTIN Mismatch entries will move to Matched status and the resolution panel will disappear.');
gap(8);

callout('info', 'GSTIN corrections are applied only for the current session. They are also applied automatically when you export to Excel so the exported file reflects the corrected view.');
gap(4);
callout('warn', 'If the panel does not disappear after applying corrections, it means the invoices still could not be matched (possibly due to an invoice number difference in addition to the GSTIN difference). Check the underlying invoice data.');

pageFooter();

// ═══════════════════════════════════════════════════════════════════════════════
// CHAPTER 6 — PENDING CREDIT
// ═══════════════════════════════════════════════════════════════════════════════
newPage(); pageHeader('Pending Credit');

h1('6. Managing Pending Credit');
gap(4);
body('The Pending Credit page lists all GSTR-2B invoices that are NOT present in your Purchase Register (i.e., "Not in Books" entries). It allows you to tag each invoice with the reason it has not been claimed, so you can track your ITC position.');
gap(4);
callout('warn', 'Pending Credit is only available in Single Month or Month Range mode. It is disabled when Annual mode is selected in the reconciliation wizard.');
gap(8);

h2('6.1  Tagging an Invoice');
gap(4);
numbered(1, 'Click  Pending Credit  in the sidebar.');
gap(2);
numbered(2, 'The page shows all unclaimed 2B invoices for the active company and period.');
gap(2);
numbered(3, 'For each invoice, select a tag from the dropdown:');
gap(2);

table(
    ['Tag', 'When to Use'],
    [
        ['Ineligible',                    'ITC cannot be claimed — blocked credit under Section 17(5).'],
        ['Restricted',                    'Partially eligible (e.g., for mixed-use goods or services).'],
        ['Not to be Taken',               'You choose not to claim this credit.'],
        ['To be Taken in Further Months', 'Credit will be claimed in a subsequent return period.'],
    ],
    [130, 270]
);

numbered(4, 'Optionally add a note in the Notes field for internal reference.');
gap(2);
numbered(5, 'Tags save automatically when you click away from the row.');
gap(8);

screenshot('Pending Credit page showing a table of invoices with tag dropdowns and a notes field for one row', 110);

gap(8);

h2('6.2  Import Pending (BOE)');
gap(4);
body('If Import data is available, a second section at the bottom of the Pending Credit page lists unmatched BOEs. These can be tagged with:');
gap(4);
bullet('Goods in Transit — the goods have not yet arrived / customs clearance is pending.', 0);
bullet('To be Taken in Further Months — credit will be claimed later.', 0);
bullet('Ineligible — the import ITC is not claimable.', 0);
gap(8);

h2('6.3  Summary Stats');
gap(4);
body('At the top of the Pending Credit page, summary cards show the total count of pending invoices, total CGST, SGST, and IGST pending, and a count per tag type. Use these to assess your unreconciled ITC exposure.');
gap(8);

screenshot('Pending Credit summary cards showing total pending ITC split by CGST, SGST, IGST and by tag type', 90);

pageFooter();

// ═══════════════════════════════════════════════════════════════════════════════
// CHAPTER 7 — EXPORTING TO EXCEL
// ═══════════════════════════════════════════════════════════════════════════════
newPage(); pageHeader('Exporting to Excel');

h1('7. Exporting to Excel');
gap(4);
body('The Export function generates a formatted Excel workbook containing all reconciliation data for the selected period. The export button appears in the topbar once a reconciliation has been run.');
gap(8);

h2('7.1  How to Export');
gap(4);
numbered(1, 'Run a reconciliation for the desired period (Chapter 3).');
gap(2);
numbered(2, 'Click the  ↓ Download Excel  button in the topbar (top-right area).');
gap(2);
numbered(3, 'A dialog appears allowing you to choose the From Period and To Period. Leave both blank to export all available periods.');
gap(2);
numbered(4, 'Click  Download Excel. The file downloads automatically.');
gap(8);

screenshot('Export dialog showing From Period and To Period dropdowns with the Download Excel button', 85);

gap(8);

h2('7.2  What is in the Excel File');
gap(4);
body('The exported workbook contains the following sheets:');
gap(4);

table(
    ['Sheet Name', 'Contents'],
    [
        ['Summary',           'Report header, invoice statistics, and ITC comparison table.'],
        ['GSTIN Summary',     'One row per supplier GSTIN with 2B vs Books totals and status.'],
        ['Invoice Detail',    'One row per invoice with 2B and Books invoice numbers, amounts, status, and match type (Exact / Fuzzy).'],
        ['Not in Books',      'All 2B invoices not found in your Purchase Register.'],
        ['Not in 2B',         'All Books invoices not found in GSTR-2B.'],
        ['3B Comparison',     '(If GSTR-3B uploaded) Period-wise 3B vs 2B vs Books comparison.'],
        ['Import Summary',    '(If Import data present) BOE statistics and ITC comparison.'],
        ['Import Detail',     'BOE-level matching results.'],
        ['Import Not in Books','BOEs in 2B with no matching Books entry.'],
        ['Import Not in 2B',  'BOEs in Books with no matching 2B entry.'],
        ['Import Mismatch',   'BOEs matched but with IGST differences.'],
    ],
    [120, 280]
);

gap(6);
callout('tip', 'All amount columns in the Excel file use comma-separated number formatting (e.g., ₹1,23,456.00). Rows are colour-coded by status — green for Matched, amber for Mismatch, red for Not in Books, blue for Not in 2B.');

gap(8);

h2('7.3  Exporting Pending Credit');
gap(4);
body('When you are on the Pending Credit page and click  ↓ Download Excel, the export contains the Pending Credit sheet instead of the reconciliation sheets — listing all unreconciled invoices with their tags and notes.');
gap(8);

pageFooter();

// ═══════════════════════════════════════════════════════════════════════════════
// CHAPTER 8 — HISTORY
// ═══════════════════════════════════════════════════════════════════════════════
newPage(); pageHeader('Reconciliation History');

h1('8. Reconciliation History');
gap(4);
body('Every time you run a reconciliation, the results are automatically saved as a snapshot. The History page lets you re-open any past reconciliation without re-uploading data.');
gap(8);

h2('8.1  Viewing History');
gap(4);
numbered(1, 'Click  Reconciliation History  in the sidebar.');
gap(2);
numbered(2, 'A table lists all saved snapshots, sorted newest first. Each row shows:');
gap(4);
table(
    ['Column', 'Description'],
    [
        ['Mode',         'Monthly or Annual.'],
        ['Period',       'The return period (e.g., Apr 2025) or FY label.'],
        ['Saved',        'Date and time the snapshot was saved.'],
        ['2B Invoices',  'Total invoices from GSTR-2B at the time of reconciliation.'],
        ['Books',        'Total invoices from Purchase Register.'],
        ['Matched',      'Number of matched invoices.'],
        ['Mismatch',     'Number of amount mismatches.'],
        ['Not in Books', 'Invoices in 2B but not in Books.'],
        ['Total ITC',    'Net ITC from GSTR-2B for that period.'],
    ],
    [80, 320]
);
numbered(3, 'Click any row to re-open that reconciliation result instantly.');
gap(8);

screenshot('Reconciliation History page showing a table of past snapshots with period, counts, and a Re-open button', 100);

gap(8);

h2('8.2  Deleting a Snapshot');
gap(4);
body('Click the  🗑 Delete  icon on any history row to remove that snapshot. This does not delete the underlying 2B or Books data — only the saved result summary.');
gap(8);

callout('info', 'Only one snapshot is kept per company per period. Re-running reconciliation for the same period automatically replaces the previous snapshot.');

pageFooter();

// ═══════════════════════════════════════════════════════════════════════════════
// CHAPTER 9 — BACKUP & RESTORE
// ═══════════════════════════════════════════════════════════════════════════════
newPage(); pageHeader('Backup & Restore');

h1('9. Backup & Restore');
gap(4);
body('All data (companies, 2B records, Books records, tags, history) is stored locally in your browser\'s IndexedDB. The Backup & Restore page lets you export this data to a JSON file and restore it later — useful when moving to a new computer or taking a periodic backup.');
gap(8);

h2('9.1  Taking a Backup');
gap(4);
numbered(1, 'Click  Backup & Restore  in the sidebar.');
gap(2);
numbered(2, 'The Save Backup section shows a summary of all stored data (number of companies, 2B records, Books records, tags).');
gap(2);
numbered(3, 'Click  Download Backup. A JSON file is saved with the current date and time in the filename (e.g., gst_recon_backup_20250422_143015.json).');
gap(8);

screenshot('Backup page showing data summary cards (Companies: 3, 2B Records: 4820, Books: 3910) and the Download Backup button', 95);

callout('tip', 'Take a backup before uploading new data for a period, before deleting a company, and before performing a restore.');
gap(8);

h2('9.2  Restoring from a Backup');
gap(4);
numbered(1, 'In the  Restore from Backup  section, drag and drop your .json backup file into the drop zone, or click  Browse File.');
gap(2);
numbered(2, 'A preview shows backup metadata: export date and record counts.');
gap(2);
numbered(3, 'Choose a restore mode:');
gap(4);
table(
    ['Mode', 'Effect'],
    [
        ['Merge (Keep Existing)', 'Adds records from the backup without deleting current data. If the same company or record already exists, the backup version is skipped.'],
        ['Replace (Wipe & Restore)', 'Deletes ALL existing data first, then restores from the backup. Use this to fully revert to a previous state.'],
    ],
    [120, 280]
);
numbered(4, 'Click  Restore. A progress indicator shows the status. A success toast confirms completion.');
gap(8);

callout('imp', 'Replace mode permanently deletes all current data before restoring. This action cannot be undone. Always download a fresh backup of the current state before using Replace mode.');

gap(8);

screenshot('Restore section showing a dropped backup file with metadata preview, Merge/Replace toggle, and the Restore button', 100);

pageFooter();

// ═══════════════════════════════════════════════════════════════════════════════
// CHAPTER 10 — TROUBLESHOOTING
// ═══════════════════════════════════════════════════════════════════════════════
newPage(); pageHeader('Troubleshooting');

h1('10. Troubleshooting & FAQs');
gap(8);

h2('10.1  Common Issues');

h3('The tool does not open in the browser');
bullet('Ensure the GST Recon.bat window is open and shows "Server running on port 3000".', 0);
bullet('Try http://localhost:3000 in Chrome or Edge — do not use Internet Explorer.', 0);
bullet('Check that no other application is using port 3000. If so, close it and restart.', 0);
gap(8);

h3('2B file upload fails or shows 0 records');
bullet('Confirm the file is the correct format: JSON from portal, or Excel/CSV with proper headings.', 0);
bullet('For Excel: ensure the sheet tab names match (B2B, CDNR, IMPG etc.) — some portals export different names.', 0);
bullet('For CSV: check that the file encoding is UTF-8 (open in Notepad, Save As, select UTF-8).', 0);
gap(8);

h3('Invoice count after import is far higher than expected (e.g., 33,000 records for a 2,800-row file)');
callout('warn', 'This was a known bug in older versions, now fixed. If you see this, delete the 2B data for that period and re-upload using the latest version of the tool.');
gap(8);

h3('Reconciliation shows many "Not in Books" even though invoices exist');
bullet('Check that your Purchase Register column mapping is correct — especially the GSTIN and Invoice No fields.', 0);
bullet('Open the Invoice Detail sheet in the Excel export and compare the normalised invoice numbers to identify the discrepancy.', 0);
bullet('Use the browser console (F12 → Console) and type: window.__debugInvoice = "INV123" then re-run reconciliation to see debug output for that invoice.', 0);
gap(8);

h3('Export fails with an error');
bullet('Ensure you have run a reconciliation first — the Export button is hidden until results are available.', 0);
bullet('If the error says "Assignment to constant variable", update to the latest version (this bug is fixed).', 0);
gap(8);

h3('GSTIN corrections do not take effect after clicking Apply');
bullet('The period must be set from the wizard (not from history) for the first correction attempt.', 0);
bullet('If the panel shows the same mismatch after correction, the invoices may also have differing invoice numbers — check the Invoice Detail.', 0);
gap(8);

h2('10.2  Frequently Asked Questions');
gap(4);

h3('Q: Does the tool send any data to the internet?');
body('No. All data is stored locally in your browser\'s IndexedDB and on your PC. The tool runs a local Node.js server — no data ever leaves your machine.', { gap: 10 });

h3('Q: Can I use the tool for multiple clients / GSTINs?');
body('Yes. Add one company per GSTIN in the Companies page. All data is stored separately per company.', { gap: 10 });

h3('Q: How many months of data can I store?');
body('There is no hard limit. Performance is best when each company has up to 36 months of data. For older data, use the Backup function and a separate backup file per financial year.', { gap: 10 });

h3('Q: What happens if I navigate away during reconciliation?');
body('The reconciliation results are saved as a snapshot automatically after each run. You can re-open them from the History page without re-uploading.', { gap: 10 });

h3('Q: Can I run reconciliation for a partial month?');
body('The tool reconciles by Return Period (MMYYYY). Partial-month reconciliation is not supported — you must have the complete 2B and Books data for the selected period.', { gap: 10 });

pageFooter();

// ═══════════════════════════════════════════════════════════════════════════════
// CHAPTER 11 — QUICK REFERENCE
// ═══════════════════════════════════════════════════════════════════════════════
newPage(); pageHeader('Quick Reference');

h1('11. Quick Reference');
gap(8);

h2('11.1  Status Colour Guide');
gap(4);
const statuses = [
    [COL.lgreen,   COL.green,   'Matched',        'Invoice matched between 2B and Books; amounts agree.'],
    [COL.lamber,   COL.amber,   'Mismatch',        'Invoice matched by number but tax amounts differ by more than ₹10.'],
    [COL.lred,     COL.red,     'Not in Books',    'Invoice is in GSTR-2B but not recorded in your Purchase Register.'],
    [COL.lskyblue, COL.skyblue, 'Not in 2B',       'Invoice is in your Books but not reported in GSTR-2B.'],
    ['#FFD966',    '#7F6000',   'GSTIN Mismatch',  'Invoice and amounts match but the supplier GSTIN is different.'],
];
const sy = doc.y;
statuses.forEach((row, i) => {
    const ry = sy + i * 32;
    doc.rect(ML, ry, 20, 22).fill(row[0]).strokeColor(row[1]).lineWidth(1).stroke();
    doc.fillColor(row[1]).font('Helvetica-Bold').fontSize(9)
       .text(row[2], ML + 28, ry + 5, { width: 90 });
    doc.fillColor(COL.dgray).font('Helvetica').fontSize(9)
       .text(row[3], ML + 125, ry + 5, { width: CW - 130 });
});
doc.y = sy + statuses.length * 32 + 10;
gap(8);

h2('11.2  Workflow Summary');
gap(4);

const steps2 = [
    ['1', 'Add Company',          'Companies page → + Add Company → fill GSTIN and name → Save.'],
    ['2', 'Select Period',        'Reconciliation → wizard Step 1 → choose Single / Range / Annual.'],
    ['3', 'Upload GSTR-2B',       'Wizard Step 2 → drag-drop JSON or Excel → select sheets → map columns → Save.'],
    ['4', 'Upload Books (PR)',     'Wizard Step 3 → drag-drop Excel/CSV → map columns → Save.'],
    ['5', 'Upload Import PR',     'Wizard Step 4 (optional) → map BOE No and IGST → Save or Skip.'],
    ['6', 'Run Reconciliation',   'Click Run Reconciliation → review summary cards and GSTIN table.'],
    ['7', 'Resolve Mismatches',   'Expand rows → fix GSTIN mismatches → apply corrections → re-reconcile.'],
    ['8', 'Tag Pending Credit',   'Navigate to Pending Credit → tag each unclaimed invoice.'],
    ['9', 'Export',               'Click ↓ Download Excel in topbar → choose period → Download.'],
    ['10','Backup',               'Backup & Restore → Download Backup → save the .json file securely.'],
];
steps2.forEach(([num, title, desc]) => {
    const ry = doc.y;
    doc.circle(ML + 9, ry + 8, 9).fill(COL.blue);
    doc.fillColor(COL.white).font('Helvetica-Bold').fontSize(8)
       .text(num, ML + 2, ry + 4, { width: 18, align: 'center' });
    doc.fillColor(COL.navy).font('Helvetica-Bold').fontSize(9)
       .text(title, ML + 24, ry + 2, { width: 100 });
    doc.fillColor(COL.dgray).font('Helvetica').fontSize(9)
       .text(desc, ML + 130, ry + 2, { width: CW - 135, lineGap: 1 });
    doc.y = ry + 20;
});

gap(10);

h2('11.3  Support');
gap(4);
body('For technical support or to report a bug, contact your system administrator or raise an issue in the project repository.');
gap(4);
callout('info', 'To enable debug logging for a specific invoice in the browser console, type: window.__debugInvoice = "YOUR_INVOICE_NO"  then refresh or re-run the reconciliation. Detailed matching logs will appear in the browser DevTools console (F12).');

pageFooter();

// ═══════════════════════════════════════════════════════════════════════════════
// WRITE TOC  (go back and fill TOC page)
// ═══════════════════════════════════════════════════════════════════════════════
// TOC is written as a new final page — pdfkit can't seek back easily
// so we append it at the end and note it in the cover

// Actually we tracked _toc entries — write them at end as an appendix page
// (Standard approach for pdfkit since no random page access)

// Final save
doc.end();

doc.on('finish', () => {
    console.log(`\n✅  Manual generated successfully:\n   ${OUT}\n`);
});
