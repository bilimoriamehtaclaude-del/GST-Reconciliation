/**
 * help.js — Step-wise User Instructions
 */
const HelpPage = (() => {

    const STEPS = [
        {
            phase: 'SETUP',
            color: '#3b82f6',
            icon: `<svg width="22" height="22" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="2" y="4" width="16" height="13" rx="2"/><path d="M7 4V3a3 3 0 016 0v1"/></svg>`,
            steps: [
                {
                    n: 1,
                    title: 'Add Your Company',
                    desc: 'Go to <strong>Companies</strong> in the sidebar. Click <strong>Add Company</strong>. Enter the company name and GSTIN, then save. You can add multiple companies — the active company is selected from the dropdown at the top of the sidebar.',
                    tip: 'You must add at least one company before uploading any data.',
                },
            ],
        },
        {
            phase: 'UPLOAD DATA',
            color: '#8b5cf6',
            icon: `<svg width="22" height="22" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M10 3v11M6 7l4-4 4 4"/><path d="M3 15v1a1 1 0 001 1h12a1 1 0 001-1v-1"/></svg>`,
            steps: [
                {
                    n: 2,
                    title: 'Upload GSTR-2B (GST Portal Data)',
                    desc: `Download your <strong>GSTR-2B JSON</strong> from the GST portal (Return Dashboard → GSTR-2B → Download JSON). You can also upload an <strong>Excel</strong> file exported from the portal or Tally.<br><br>
                    Go to <strong>Reconciliation</strong> → Start New Reconciliation → Select Period → <strong>Upload GSTR-2B</strong>.<br><br>
                    For JSON: simply drop the file. For Excel: drop the file, select which sheets to include (B2B, CDNR, etc.), map the columns, and confirm.`,
                    tip: 'You can upload multiple months at once by uploading files one-by-one. Each upload adds to the existing data for the company.',
                },
                {
                    n: 3,
                    title: 'Upload Purchase Register (Books)',
                    desc: `Prepare your Purchase Register from Tally, SAP, or any accounting software as an <strong>Excel or CSV</strong> file. It must have columns for: Supplier GSTIN, Invoice Number, Invoice Date, Taxable Value, CGST, SGST, IGST.<br><br>
                    In the Reconciliation wizard, click <strong>Upload Purchase Register</strong>. Drop the file, then map each column to the correct field. Click <strong>Apply Mapping</strong>.`,
                    tip: 'Column names don\'t need to match exactly — the tool auto-suggests mappings based on column names.',
                },
                {
                    n: 4,
                    title: 'Upload GSTR-3B (Optional — for 3B Comparison)',
                    desc: `If you want a GSTR-3B vs 2B vs Books comparison table in the export, download the <strong>GSTR-3B JSON</strong> from the portal and upload it in the wizard step for GSTR-3B.<br><br>
                    This step is optional. You can skip it and still run the full reconciliation.`,
                    tip: 'The 3B comparison is shown in a separate sheet in the Excel export.',
                },
                {
                    n: 5,
                    title: 'Upload Import Data (IMPG / IMPGSEZ) — Optional',
                    desc: `If your company has import transactions (Bill of Entry based), the 2B file will contain <strong>IMPG / IMPGSEZ</strong> records. The tool automatically separates these.<br><br>
                    To reconcile imports, also upload your <strong>Import Purchase Register</strong> (BOE Number, BOE Date, Port Code, IGST). Map the columns when prompted.`,
                    tip: 'Import reconciliation results appear in a separate "Import" tab within the reconciliation results.',
                },
            ],
        },
        {
            phase: 'RUN RECONCILIATION',
            color: '#10b981',
            icon: `<svg width="22" height="22" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="10" cy="10" r="8"/><path d="M6.5 10l2.5 2.5 4-4.5"/></svg>`,
            steps: [
                {
                    n: 6,
                    title: 'Select Period and Run',
                    desc: `In the Reconciliation wizard, select the <strong>period</strong>:<br>
                    <ul style="margin:6px 0 0 16px">
                        <li><strong>Single Month</strong> — e.g., April 2025</li>
                        <li><strong>Date Range</strong> — e.g., April 2025 to March 2026 (FY range)</li>
                        <li><strong>Full Financial Year</strong> — selects all uploaded data for the FY</li>
                    </ul><br>
                    Click <strong>Run Reconciliation</strong>. Results appear immediately.`,
                    tip: 'For annual ITC review, use "Full Financial Year" mode — it summarises data across all months.',
                },
                {
                    n: 7,
                    title: 'Understand the Results',
                    desc: `Results are shown in a <strong>GSTIN-level summary table</strong>. Click any GSTIN row to expand and see invoice-level detail.<br><br>
                    <strong>Status colours:</strong><br>
                    <div style="display:flex;flex-direction:column;gap:4px;margin-top:6px">
                        <div><span style="display:inline-block;width:12px;height:12px;background:#C6EFCE;border-radius:2px;margin-right:6px;vertical-align:middle"></span><strong>Green — Matched</strong>: Invoice found in both 2B and Books with matching amounts.</div>
                        <div><span style="display:inline-block;width:12px;height:12px;background:#FFEB9C;border-radius:2px;margin-right:6px;vertical-align:middle"></span><strong>Amber — Mismatch in Amounts</strong>: Invoice found in both but tax amounts differ.</div>
                        <div><span style="display:inline-block;width:12px;height:12px;background:#FFC7CE;border-radius:2px;margin-right:6px;vertical-align:middle"></span><strong>Red — Not in Books</strong>: Invoice present in 2B but not in your Purchase Register.</div>
                        <div><span style="display:inline-block;width:12px;height:12px;background:#DDEBF7;border-radius:2px;margin-right:6px;vertical-align:middle"></span><strong>Blue — Not in 2B</strong>: Invoice booked but not appearing in supplier's 2B.</div>
                        <div><span style="display:inline-block;width:12px;height:12px;background:#FFD966;border-radius:2px;margin-right:6px;vertical-align:middle"></span><strong>Gold — GSTIN Mismatch</strong>: Invoice matched by number + amount but GSTIN differs (possible typing error).</div>
                    </div>`,
                    tip: 'Use the Search and Filter controls above the table to narrow down to a specific GSTIN or status.',
                },
            ],
        },
        {
            phase: 'REVIEW & CORRECT',
            color: '#f59e0b',
            icon: `<svg width="22" height="22" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M11 4H4a1 1 0 00-1 1v11a1 1 0 001 1h11a1 1 0 001-1v-7"/><path d="M14.5 2.5a2 2 0 013 3L10 13l-4 1 1-4 7.5-7.5z"/></svg>`,
            steps: [
                {
                    n: 8,
                    title: 'Fix GSTIN Mismatches',
                    desc: `Scroll down to the <strong>GSTIN Mismatch Resolution</strong> panel. This shows pairs of GSTINs that appear to belong to the same supplier but have a discrepancy in the last 3 characters (entity number, check digit).<br><br>
                    For each pair, enter the <strong>correct GSTIN</strong> in the input box, then click <strong>Apply Corrections &amp; Re-Reconcile</strong>. The reconciliation re-runs with the corrected GSTINs.`,
                    tip: 'Common cause: supplier entered wrong check digit in their GSTR-1, or Books have a typing error.',
                },
                {
                    n: 9,
                    title: 'Check Previous Year 2B',
                    desc: `For invoices marked <strong>Not in 2B</strong>, it\'s possible the supplier filed them in a previous year\'s GSTR-2B. Scroll to the <strong>Previous Year 2B Check</strong> panel at the bottom of the results.<br><br>
                    <ol style="margin:6px 0 0 16px">
                        <li>Drop the <strong>previous year\'s GSTR-2B file</strong> (JSON or Excel) into the panel.</li>
                        <li>For Excel: map the columns and click <strong>Apply Mapping &amp; Run Check</strong>.</li>
                        <li>For JSON: the check runs automatically after upload.</li>
                        <li>Review matched invoices — CGST/SGST/IGST from both years and the difference are shown.</li>
                        <li>Click <strong>Apply to Reconciliation &amp; Export</strong> to mark matched invoices as <em>Matched in Last Year 2B</em> throughout the results and Excel export.</li>
                    </ol>`,
                    tip: 'This state is saved automatically — if you reload the page and re-open the same reconciliation, the Previous Year 2B match is restored.',
                },
                {
                    n: 10,
                    title: 'Review Pending Credit (ITC Carry-Forward)',
                    desc: `Go to <strong>Pending Credit</strong> in the sidebar. This page shows all <em>Not in 2B</em> invoices with their ITC claim status:<br><br>
                    <ul style="margin:6px 0 0 16px">
                        <li><strong>Eligible to Claim</strong> — within the time limit</li>
                        <li><strong>Claim in Further Months</strong> — supplier may file later</li>
                        <li><strong>Restricted</strong> — ITC not claimable</li>
                        <li><strong>Not to be Taken</strong> — business decision to skip</li>
                    </ul><br>
                    Click any invoice row to tag it with a status. The tags are saved.`,
                    tip: 'Use the Export button on the Pending Credit page to get a filtered Excel report of all pending ITC.',
                },
            ],
        },
        {
            phase: 'EXPORT',
            color: '#06b6d4',
            icon: `<svg width="22" height="22" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M3 13v2a1 1 0 001 1h12a1 1 0 001-1v-2M10 3v10M7 10l3 3 3-3"/></svg>`,
            steps: [
                {
                    n: 11,
                    title: 'Export to Excel',
                    desc: `Click the <strong>Export Excel</strong> button in the top-right corner. Select a period range (or leave blank for all periods) and click <strong>Download Excel</strong>.<br><br>
                    The workbook contains colour-coded sheets:<br>
                    <ul style="margin:6px 0 0 16px">
                        <li><strong>Summary</strong> — overall CGST/SGST/IGST totals</li>
                        <li><strong>GSTIN Summary</strong> — one row per supplier with status</li>
                        <li><strong>Invoice Detail</strong> — every invoice with 2B vs Books vs Diff</li>
                        <li><strong>Not in Books</strong> — invoices in 2B not found in Books</li>
                        <li><strong>Not in 2B</strong> — invoices booked but not in 2B (with status)</li>
                        <li><strong>Matched in Last Year 2B</strong> — appears if Previous Year 2B was applied; shows Books amounts, Prev Year amounts, and difference</li>
                        <li><strong>3B Comparison</strong> — 3B vs 2B vs Books (if 3B uploaded)</li>
                        <li><strong>Import</strong> sheets — for IMPG/IMPGSEZ if applicable</li>
                    </ul>`,
                    tip: 'All cells are colour-coded matching the on-screen status colours. Freeze panes are set so headers stay visible while scrolling.',
                },
            ],
        },
        {
            phase: 'HISTORY & BACKUP',
            color: '#64748b',
            icon: `<svg width="22" height="22" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="10" cy="10" r="8"/><path d="M10 6v4l3 3"/></svg>`,
            steps: [
                {
                    n: 12,
                    title: 'View Reconciliation History',
                    desc: `Go to <strong>History</strong> in the sidebar. Every time you run a reconciliation, a snapshot is saved automatically. You can:<br><br>
                    <ul style="margin:6px 0 0 16px">
                        <li>Browse past reconciliations by date and period</li>
                        <li>Open any past snapshot to review the summary</li>
                        <li>Re-open a previous reconciliation in full</li>
                    </ul>`,
                    tip: 'Snapshots are saved per-company. Switching companies in the selector shows that company\'s history.',
                },
                {
                    n: 13,
                    title: 'Backup & Restore Data',
                    desc: `Go to <strong>Backup &amp; Restore</strong> in the sidebar. All data is stored in your browser\'s IndexedDB — it does not sync to any server.<br><br>
                    <ul style="margin:6px 0 0 16px">
                        <li><strong>Export Backup</strong>: downloads a JSON file containing all companies, uploaded data, and history.</li>
                        <li><strong>Import Backup</strong>: restore from a previously exported backup file.</li>
                    </ul>
                    Take a backup before clearing browser data or switching devices.`,
                    tip: 'Store your backup file in a safe location. Clearing browser storage without a backup will permanently delete all data.',
                },
            ],
        },
    ];

    function render(container) {
        container.innerHTML = `
        <div style="max-width:860px;margin:0 auto;padding:24px 16px 48px">

            <!-- Header -->
            <div style="margin-bottom:32px">
                <h2 style="font-size:1.5rem;font-weight:700;color:var(--text-primary);margin:0 0 6px">How to Use GST ITC Reconciliation</h2>
                <p style="color:var(--text-muted);font-size:0.9rem;margin:0">
                    Follow these steps in order for a complete reconciliation. Each section builds on the previous one.
                </p>
            </div>

            <!-- Quick Nav -->
            <div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:32px">
                ${STEPS.map(ph => `
                    <a href="#help-phase-${ph.phase.replace(/\s+/g,'-')}"
                       style="display:inline-flex;align-items:center;gap:6px;padding:5px 12px;border-radius:20px;font-size:0.78rem;font-weight:600;text-decoration:none;background:${ph.color}18;color:${ph.color};border:1px solid ${ph.color}30">
                        ${ph.icon.replace('width="22" height="22"','width="13" height="13"')}
                        ${ph.phase}
                    </a>`).join('')}
            </div>

            <!-- Steps -->
            ${STEPS.map(ph => `
            <div id="help-phase-${ph.phase.replace(/\s+/g,'-')}" style="margin-bottom:40px">

                <!-- Phase header -->
                <div style="display:flex;align-items:center;gap:10px;margin-bottom:18px;padding-bottom:10px;border-bottom:2px solid ${ph.color}30">
                    <div style="width:36px;height:36px;border-radius:10px;background:${ph.color}18;display:flex;align-items:center;justify-content:center;color:${ph.color};flex-shrink:0">
                        ${ph.icon}
                    </div>
                    <div style="font-size:0.7rem;font-weight:700;letter-spacing:0.1em;color:${ph.color};text-transform:uppercase">${ph.phase}</div>
                </div>

                <!-- Step cards -->
                <div style="display:flex;flex-direction:column;gap:16px">
                    ${ph.steps.map(s => `
                    <div style="display:flex;gap:16px;align-items:flex-start">

                        <!-- Step number bubble -->
                        <div style="width:34px;height:34px;border-radius:50%;background:${ph.color};color:#fff;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:0.88rem;flex-shrink:0;margin-top:2px">${s.n}</div>

                        <!-- Card -->
                        <div style="flex:1;background:var(--bg-card);border:1px solid var(--border);border-radius:10px;padding:16px 18px">
                            <div style="font-size:1rem;font-weight:600;color:var(--text-primary);margin-bottom:8px">${s.title}</div>
                            <div style="font-size:0.875rem;color:var(--text-secondary);line-height:1.65">${s.desc}</div>
                            ${s.tip ? `
                            <div style="margin-top:12px;padding:8px 12px;background:${ph.color}0d;border-left:3px solid ${ph.color};border-radius:0 6px 6px 0;font-size:0.8rem;color:var(--text-muted)">
                                <strong style="color:${ph.color}">Tip:</strong> ${s.tip}
                            </div>` : ''}
                        </div>
                    </div>`).join('')}
                </div>
            </div>`).join('')}

            <!-- FAQ -->
            <div style="margin-top:8px">
                <div style="font-size:0.7rem;font-weight:700;letter-spacing:0.1em;color:var(--text-muted);text-transform:uppercase;margin-bottom:16px">Frequently Asked Questions</div>
                ${[
                    ['Why does my data disappear after clearing browser history?',
                     'All data is stored in your browser\'s IndexedDB (local storage). Clearing site data removes it. Always export a backup from <strong>Backup &amp; Restore</strong> before clearing browser data.'],
                    ['Can I upload multiple periods at once?',
                     'Yes — you can upload files for different months one by one. Each upload is stored against the company. When you run reconciliation, select a date range to cover all the months you want.'],
                    ['What if the GSTIN in Books differs from 2B?',
                     'The tool detects this in two ways: (1) Pass 3a finds invoices where the number and amount match but the GSTIN differs. (2) Pass 3b finds GSTINs where the first 12 characters (state + PAN) match but the last 3 (entity/check) differ — these are flagged as GSTIN Mismatch in gold. Use the Mismatch Resolution panel to enter the correct GSTIN and re-reconcile.'],
                    ['What is "Not in 2B" vs "Not in Books"?',
                     '<strong>Not in 2B</strong>: you have the purchase in your books but the supplier did not report it in GSTR-1/2B — ITC may be at risk. <strong>Not in Books</strong>: the supplier reported the invoice in 2B but you have not recorded it in your purchase register — check if it is a genuine purchase you missed booking.'],
                    ['How does Previous Year 2B work?',
                     'Suppliers sometimes file invoices from a previous year late. The Previous Year 2B feature lets you upload last year\'s GSTR-2B and automatically checks whether any "Not in 2B" invoices from the current period were actually reported in the previous year. Matched invoices are tagged green and exported separately with amounts and differences.'],
                    ['Is my data sent to any server?',
                     'No. All data — companies, uploaded invoices, reconciliation results — lives entirely in your browser. Nothing is transmitted to any external server.'],
                ].map(([q, a]) => `
                <div style="margin-bottom:14px;border:1px solid var(--border);border-radius:10px;overflow:hidden">
                    <div style="padding:12px 16px;font-size:0.875rem;font-weight:600;color:var(--text-primary);background:var(--bg-alt)">${q}</div>
                    <div style="padding:12px 16px;font-size:0.85rem;color:var(--text-secondary);line-height:1.6">${a}</div>
                </div>`).join('')}
            </div>

        </div>`;
    }

    return { render };
})();
