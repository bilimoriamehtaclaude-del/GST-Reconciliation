/**
 * server.js — GST Reconciliation v3 Backend
 * NeDB (pure-JS embedded datastore), per-month data files, live-edit API
 *
 * Compatible with Node 6+
 */

var express    = require('express');
var formidable = require('formidable');
var path       = require('path');
var fs         = require('fs');
var Datastore  = require('nedb');

var PORT     = 8091;
var ROOT     = __dirname;
var CFG_FILE = path.join(ROOT, 'config.json');

var app = express();
app.use(express.json({ limit: '200mb' }));
app.use(express.urlencoded({ extended: true, limit: '200mb' }));

// ─── Config ───────────────────────────────────────────────────────────────────

function readConfig() {
    try { return JSON.parse(fs.readFileSync(CFG_FILE, 'utf8')); }
    catch (_) { return {}; }
}

function writeConfig(data) {
    fs.writeFileSync(CFG_FILE, JSON.stringify(data, null, 2), 'utf8');
}

function isConfigured() {
    var cfg = readConfig();
    if (!cfg.base_storage_path) return false;
    try {
        fs.accessSync(cfg.base_storage_path, fs.constants.R_OK | fs.constants.W_OK);
        return true;
    } catch (_) { return false; }
}

function getBasePath() { return readConfig().base_storage_path || ''; }

// ─── Period → Folder helpers ──────────────────────────────────────────────────

var MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

function pad2(n) { return n < 10 ? '0' + n : String(n); }

// Recursive mkdir for Node 6 (fs.mkdirSync recursive option requires Node 10+)
function mkdirpSync(dirPath) {
    var parts = path.resolve(dirPath).split(path.sep);
    for (var i = 1; i <= parts.length; i++) {
        var segment = parts.slice(0, i).join(path.sep);
        if (!segment) continue;
        if (!fs.existsSync(segment)) {
            try { fs.mkdirSync(segment); } catch (e) {
                if (e.code !== 'EEXIST') throw e;
            }
        }
    }
}

function periodToFolderParts(period) {
    var mm   = parseInt(period.slice(0, 2), 10);
    var yyyy = parseInt(period.slice(2), 10);
    var fyStart = (mm >= 4) ? yyyy : yyyy - 1;
    return {
        fyLabel:    'FY_' + fyStart + '-' + String(fyStart + 1).slice(-2),
        monthLabel: pad2(mm) + '_' + MONTHS[mm - 1] + '_' + yyyy,
    };
}

function ensureMonthWorkspace(basePath, entityName, period) {
    var safeName   = entityName.replace(/[^a-zA-Z0-9_ \-]/g, '_');
    var parts      = periodToFolderParts(period);
    var monthPath  = path.join(basePath, safeName, parts.fyLabel, parts.monthLabel);
    var backupPath = path.join(monthPath, 'Backups');
    var filesPath  = path.join(monthPath, 'files');

    [monthPath, backupPath, filesPath].forEach(function(p) {
        if (!fs.existsSync(p)) mkdirpSync(p);
    });

    return {
        monthPath:  monthPath,
        backupPath: backupPath,
        filesPath:  filesPath,
        dataDir:    monthPath,   // NeDB files live here
    };
}

// ─── NeDB pool ────────────────────────────────────────────────────────────────

var dbCache = {};  // key: "dirPath/tableName" → Datastore

var VALID_TABLES = ['gstr2b', 'purchase_register', 'gstr3b', 'tags', 'column_mappings', 'import_pr'];

function getStore(dataDir, table) {
    var key = dataDir + '/' + table;
    if (!dbCache[key]) {
        dbCache[key] = new Datastore({
            filename:  path.join(dataDir, table + '.db'),
            autoload:  true,
        });
    }
    return dbCache[key];
}

// Promisified NeDB helpers
function neFind(store, query) {
    return new Promise(function(resolve, reject) {
        store.find(query || {}, function(err, docs) {
            if (err) reject(err); else resolve(docs);
        });
    });
}

function neFindOne(store, query) {
    return new Promise(function(resolve, reject) {
        store.findOne(query, function(err, doc) {
            if (err) reject(err); else resolve(doc);
        });
    });
}

function neInsert(store, doc) {
    return new Promise(function(resolve, reject) {
        store.insert(doc, function(err, newDoc) {
            if (err) reject(err); else resolve(newDoc);
        });
    });
}

function neUpdate(store, query, update, opts) {
    return new Promise(function(resolve, reject) {
        store.update(query, update, opts || {}, function(err, n) {
            if (err) reject(err); else resolve(n);
        });
    });
}

function neRemove(store, query, opts) {
    return new Promise(function(resolve, reject) {
        store.remove(query, opts || {}, function(err, n) {
            if (err) reject(err); else resolve(n);
        });
    });
}

// ─── Entity management ────────────────────────────────────────────────────────

function entitiesFile() {
    var base = getBasePath();
    return base ? path.join(base, 'entities.json') : null;
}

function readEntities() {
    var f = entitiesFile();
    if (!f) return [];
    try { return JSON.parse(fs.readFileSync(f, 'utf8')); }
    catch (_) { return []; }
}

function writeEntities(entities) {
    var f = entitiesFile();
    if (!f) throw new Error('Storage path not configured');
    fs.writeFileSync(f, JSON.stringify(entities, null, 2), 'utf8');
}

function findEntity(id) {
    var list = readEntities();
    for (var i = 0; i < list.length; i++) {
        if (list[i].id === id) return list[i];
    }
    return null;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function uuid() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function nowIso() { return new Date().toISOString(); }

// ─── Column whitelist (prevent arbitrary field injection) ─────────────────────

var ALLOWED_COLUMNS = {
    gstr2b:            ['supplierGstin','supplierName','invoiceNo','invoiceDate','invoiceType','returnPeriod','period','taxableValue','cgst','sgst','igst','cess','sourceSheet','boeNo','boeDate','portCode','invoiceValue','itcAvailable'],
    purchase_register: ['supplierGstin','supplierName','invoiceNo','invoiceDate','invoiceType','period','taxableValue','cgst','sgst','igst','cess','sourceSheet'],
    gstr3b:            ['period','cgst','sgst','igst','cess'],
    tags:              ['period','supplierGstin','invoiceNo','tag','tagNotes','claimedPeriod'],
    column_mappings:   ['tableType','sheetName','mapping'],
    import_pr:         ['boeNo','boeDate','portCode','igst','taxableValue','cess','period','returnPeriod','sourceSheet'],
};

function sanitizeRow(table, data) {
    var allowed = ALLOWED_COLUMNS[table] || [];
    var out = {};
    for (var i = 0; i < allowed.length; i++) {
        var col = allowed[i];
        if (data[col] !== undefined) out[col] = data[col];
    }
    return out;
}

// ─── Middleware ───────────────────────────────────────────────────────────────

function requireConfig(req, res, next) {
    if (!isConfigured()) {
        return res.status(503).json({ error: 'Storage path not configured', needsSetup: true });
    }
    next();
}

function withWorkspace(req, res, next) {
    var entityId = req.params.entityId;
    var period   = req.params.period;
    var entity   = findEntity(entityId);
    if (!entity) return res.status(404).json({ error: 'Entity not found' });
    try {
        var ws = ensureMonthWorkspace(getBasePath(), entity.name, period);
        req.ws     = ws;
        req.entity = entity;
        next();
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
}

// ─── Data Router ─────────────────────────────────────────────────────────────

var DATA_ROUTER = express.Router({ mergeParams: true });

// GET /:table
DATA_ROUTER.get('/:table', function(req, res) {
    var table = req.params.table;
    if (VALID_TABLES.indexOf(table) === -1) return res.status(400).json({ error: 'Invalid table' });
    var store = getStore(req.ws.dataDir, table);
    neFind(store).then(function(docs) {
        res.json(docs);
    }).catch(function(err) { res.status(500).json({ error: err.message }); });
});

// POST /:table/bulk
DATA_ROUTER.post('/:table/bulk', function(req, res) {
    var table = req.params.table;
    if (VALID_TABLES.indexOf(table) === -1) return res.status(400).json({ error: 'Invalid table' });
    var rows = req.body;
    if (!Array.isArray(rows)) return res.status(400).json({ error: 'Body must be array' });
    var store = getStore(req.ws.dataDir, table);
    var t     = nowIso();
    var docs  = rows.map(function(row) {
        var clean = sanitizeRow(table, row);
        clean._id = row._id || row.id || uuid();
        clean.id  = clean._id;
        clean.createdAt = t;
        clean.updatedAt = t;
        return clean;
    });

    // Use upsert-style: remove existing _ids first, then insert
    var ids = docs.map(function(d) { return d._id; });
    neRemove(store, { _id: { $in: ids } }, { multi: true }).then(function() {
        return neInsert(store, docs);
    }).then(function(inserted) {
        res.json({ inserted: Array.isArray(inserted) ? inserted.length : 1 });
    }).catch(function(err) { res.status(500).json({ error: err.message }); });
});

// DELETE /:table
DATA_ROUTER.delete('/:table', function(req, res) {
    var table = req.params.table;
    if (VALID_TABLES.indexOf(table) === -1) return res.status(400).json({ error: 'Invalid table' });
    var store = getStore(req.ws.dataDir, table);
    neRemove(store, {}, { multi: true }).then(function() {
        res.json({ success: true });
    }).catch(function(err) { res.status(500).json({ error: err.message }); });
});

// PATCH /:table/:rowId
DATA_ROUTER.patch('/:table/:rowId', function(req, res) {
    var table = req.params.table;
    var rowId = req.params.rowId;
    if (VALID_TABLES.indexOf(table) === -1) return res.status(400).json({ error: 'Invalid table' });
    var clean = sanitizeRow(table, req.body);
    clean.updatedAt = nowIso();
    var store = getStore(req.ws.dataDir, table);
    neUpdate(store, { _id: rowId }, { $set: clean }, {}).then(function() {
        res.json({ success: true });
    }).catch(function(err) { res.status(500).json({ error: err.message }); });
});

// PUT /tags/:tagId — upsert a tag
DATA_ROUTER.put('/tags/:tagId', function(req, res) {
    var tagId = req.params.tagId;
    var clean = sanitizeRow('tags', req.body);
    clean._id  = tagId;
    clean.id   = tagId;
    var t = nowIso();
    var store = getStore(req.ws.dataDir, 'tags');
    neFindOne(store, { _id: tagId }).then(function(existing) {
        if (existing) {
            clean.updatedAt = t;
            return neUpdate(store, { _id: tagId }, { $set: clean }, {});
        } else {
            clean.createdAt = t;
            clean.updatedAt = t;
            return neInsert(store, clean);
        }
    }).then(function() {
        res.json({ success: true });
    }).catch(function(err) { res.status(500).json({ error: err.message }); });
});

// DELETE /tags/:tagId
DATA_ROUTER.delete('/tags/:tagId', function(req, res) {
    var store = getStore(req.ws.dataDir, 'tags');
    neRemove(store, { _id: req.params.tagId }, {}).then(function() {
        res.json({ success: true });
    }).catch(function(err) { res.status(500).json({ error: err.message }); });
});

// POST /column_mappings
DATA_ROUTER.post('/column_mappings', function(req, res) {
    var tableType = req.body.tableType;
    var sheetName = req.body.sheetName || '';
    var mapping   = req.body.mapping;
    var id = tableType + '|' + sheetName;
    var t  = nowIso();
    var store = getStore(req.ws.dataDir, 'column_mappings');
    neRemove(store, { _id: id }, {}).then(function() {
        return neInsert(store, { _id: id, id: id, tableType: tableType, sheetName: sheetName, mapping: mapping, createdAt: t, updatedAt: t });
    }).then(function() {
        res.json({ success: true, id: id });
    }).catch(function(err) { res.status(500).json({ error: err.message }); });
});

// ─── Aggregate: all periods (must be registered BEFORE the DATA_ROUTER mount) ─
// If registered after, app.use('/api/data/:entityId/:period') would intercept
// requests to /api/data/:entityId/all/:table treating "all" as a period.

app.get('/api/data/:entityId/all/:table', requireConfig, function(req, res) {
    var entityId = req.params.entityId;
    var table    = req.params.table;
    if (VALID_TABLES.indexOf(table) === -1) return res.status(400).json({ error: 'Invalid table' });
    var entity = findEntity(entityId);
    if (!entity) return res.status(404).json({ error: 'Entity not found' });

    var base      = getBasePath();
    var safeName  = entity.name.replace(/[^a-zA-Z0-9_ \-]/g, '_');
    var entityDir = path.join(base, safeName);

    if (!fs.existsSync(entityDir)) return res.json([]);

    var dbFiles = [];
    try {
        var fyDirs = fs.readdirSync(entityDir).filter(function(d) { return d.indexOf('FY_') === 0; });
        fyDirs.forEach(function(fyDir) {
            var fyPath    = path.join(entityDir, fyDir);
            var monthDirs = fs.readdirSync(fyPath).filter(function(d) { return /^\d{2}_/.test(d); });
            monthDirs.forEach(function(mDir) {
                var dbFile = path.join(fyPath, mDir, table + '.db');
                if (fs.existsSync(dbFile)) dbFiles.push(path.join(fyPath, mDir));
            });
        });
    } catch (err) {
        return res.status(500).json({ error: err.message });
    }

    var promises = dbFiles.map(function(dataDir) {
        return neFind(getStore(dataDir, table));
    });

    Promise.all(promises).then(function(results) {
        var all = [];
        results.forEach(function(rows) { all = all.concat(rows); });
        res.json(all);
    }).catch(function(err) { res.status(500).json({ error: err.message }); });
});

// ─── Per-period data router (mount after aggregate route) ────────────────────

app.use('/api/data/:entityId/:period', requireConfig, withWorkspace, DATA_ROUTER);

// ─── Config API ───────────────────────────────────────────────────────────────

app.get('/api/config', function(req, res) {
    var cfg = readConfig();
    res.json({ configured: isConfigured(), base_storage_path: cfg.base_storage_path || '' });
});

app.post('/api/config/setup', function(req, res) {
    var p = req.body.base_storage_path;
    if (!p) return res.status(400).json({ error: 'base_storage_path required' });
    try {
        if (!fs.existsSync(p)) mkdirpSync(p);
        fs.accessSync(p, fs.constants.R_OK | fs.constants.W_OK);
        writeConfig({ base_storage_path: p });
        res.json({ success: true });
    } catch (err) {
        res.status(400).json({ error: 'Cannot access path: ' + err.message });
    }
});

// ─── Entity API ───────────────────────────────────────────────────────────────

app.get('/api/entities', requireConfig, function(req, res) {
    res.json(readEntities());
});

app.post('/api/entities', requireConfig, function(req, res) {
    if (!req.body.name) return res.status(400).json({ error: 'name required' });
    var entities = readEntities();
    var entity   = { id: uuid(), name: req.body.name, gstin: req.body.gstin || '', createdAt: nowIso() };
    entities.push(entity);
    writeEntities(entities);
    res.json(entity);
});

app.put('/api/entities/:id', requireConfig, function(req, res) {
    var entities = readEntities();
    var idx = -1;
    for (var i = 0; i < entities.length; i++) { if (entities[i].id === req.params.id) { idx = i; break; } }
    if (idx === -1) return res.status(404).json({ error: 'Entity not found' });
    if (req.body.name)             entities[idx].name  = req.body.name;
    if (req.body.gstin !== undefined) entities[idx].gstin = req.body.gstin;
    entities[idx].updatedAt = nowIso();
    writeEntities(entities);
    res.json(entities[idx]);
});

app.delete('/api/entities/:id', requireConfig, function(req, res) {
    writeEntities(readEntities().filter(function(e) { return e.id !== req.params.id; }));
    res.json({ success: true });
});

// ─── Workspace API ────────────────────────────────────────────────────────────

app.post('/api/workspace/ensure', requireConfig, function(req, res) {
    var entity = findEntity(req.body.entityId);
    if (!entity) return res.status(404).json({ error: 'Entity not found' });
    try {
        var ws = ensureMonthWorkspace(getBasePath(), entity.name, req.body.period);
        res.json(Object.assign({}, ws, { entity: entity }));
    } catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/workspace/:entityId/periods', requireConfig, function(req, res) {
    var entity = findEntity(req.params.entityId);
    if (!entity) return res.status(404).json({ error: 'Entity not found' });

    var safeName  = entity.name.replace(/[^a-zA-Z0-9_ \-]/g, '_');
    var entityDir = path.join(getBasePath(), safeName);
    var periods   = [];

    try {
        if (!fs.existsSync(entityDir)) return res.json([]);
        var fyDirs = fs.readdirSync(entityDir).filter(function(d) { return d.indexOf('FY_') === 0; });
        fyDirs.forEach(function(fyDir) {
            var fyPath    = path.join(entityDir, fyDir);
            var monthDirs = fs.readdirSync(fyPath).filter(function(d) { return /^\d{2}_/.test(d); });
            monthDirs.forEach(function(mDir) {
                // Detect if any data file exists in this month
                var hasData = false;
                VALID_TABLES.forEach(function(t) {
                    if (fs.existsSync(path.join(fyPath, mDir, t + '.db'))) hasData = true;
                });
                if (hasData) {
                    var parts = mDir.split('_');
                    if (parts.length >= 3) periods.push(parts[0] + parts[2]);
                }
            });
        });
        res.json(periods.sort());
    } catch (err) { res.status(500).json({ error: err.message }); }
});

// ─── Upload API ───────────────────────────────────────────────────────────────

app.post('/api/upload', requireConfig, function(req, res) {
    var form = new formidable.IncomingForm();
    form.keepExtensions = true;
    form.maxFileSize    = 100 * 1024 * 1024;

    form.parse(req, function(err, fields, files) {
        if (err) return res.status(400).json({ error: err.message });
        var file = files.file;
        if (!file) return res.status(400).json({ error: 'No file received' });

        var ext = path.extname(file.name || '').toLowerCase();
        if (['.xlsx','.xls','.csv','.json'].indexOf(ext) === -1) {
            fs.unlink(file.path, function() {});
            return res.status(400).json({ error: 'File type not allowed: ' + ext });
        }

        var entity   = findEntity(String(fields.entityId || ''));
        var period   = String(fields.period   || '');
        var fileType = String(fields.fileType || 'file').replace(/[^a-zA-Z0-9]/g, '');

        var destDir;
        if (entity && period) {
            try { destDir = ensureMonthWorkspace(getBasePath(), entity.name, period).filesPath; }
            catch (_) {}
        }
        if (!destDir) {
            destDir = path.join(getBasePath(), '_uploads');
            if (!fs.existsSync(destDir)) mkdirpSync(destDir);
        }

        var safeName = (period || 'na') + '_' + fileType + '_' + Date.now() + ext;
        var destPath = path.join(destDir, safeName);

        fs.rename(file.path, destPath, function(renameErr) {
            if (renameErr) {
                var rd = fs.createReadStream(file.path);
                var wr = fs.createWriteStream(destPath);
                rd.pipe(wr);
                wr.on('finish', function() {
                    fs.unlink(file.path, function() {});
                    res.json({ success: true, serverFileName: safeName, originalName: file.name, size: file.size });
                });
                wr.on('error', function(e) { res.status(500).json({ error: e.message }); });
            } else {
                res.json({ success: true, serverFileName: safeName, originalName: file.name, size: file.size });
            }
        });
    });
});

// ─── Files API ────────────────────────────────────────────────────────────────

app.get('/api/files/:entityId/:period', requireConfig, function(req, res) {
    var entity = findEntity(req.params.entityId);
    if (!entity) return res.status(404).json({ error: 'Entity not found' });
    try {
        var ws    = ensureMonthWorkspace(getBasePath(), entity.name, req.params.period);
        var files = fs.readdirSync(ws.filesPath).map(function(f) {
            var stat = fs.statSync(path.join(ws.filesPath, f));
            return { name: f, size: stat.size, mtime: stat.mtime };
        });
        res.json(files);
    } catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/files/:entityId/:period/:fileName', requireConfig, function(req, res) {
    var fileName = path.basename(req.params.fileName);
    var entity   = findEntity(req.params.entityId);
    if (!entity) return res.status(404).json({ error: 'Entity not found' });
    try {
        var ws       = ensureMonthWorkspace(getBasePath(), entity.name, req.params.period);
        var filePath = path.join(ws.filesPath, fileName);
        if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'File not found' });
        res.setHeader('Content-Disposition', 'attachment; filename="' + fileName + '"');
        res.setHeader('Content-Type', 'application/octet-stream');
        fs.createReadStream(filePath).pipe(res);
    } catch (err) { res.status(500).json({ error: err.message }); }
});

app.delete('/api/files/:entityId/:period/:fileName', requireConfig, function(req, res) {
    var fileName = path.basename(req.params.fileName);
    var entity   = findEntity(req.params.entityId);
    if (!entity) return res.status(404).json({ error: 'Entity not found' });
    try {
        var ws       = ensureMonthWorkspace(getBasePath(), entity.name, req.params.period);
        var filePath = path.join(ws.filesPath, fileName);
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
        res.json({ success: true });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

// ─── Backup API ───────────────────────────────────────────────────────────────

app.post('/api/backup/:entityId/:period', requireConfig, function(req, res) {
    var entity = findEntity(req.params.entityId);
    if (!entity) return res.status(404).json({ error: 'Entity not found' });
    try {
        var ws  = ensureMonthWorkspace(getBasePath(), entity.name, req.params.period);
        var ts  = new Date().toISOString().replace(/[:.]/g, '-');
        var bkDir = path.join(ws.backupPath, 'backup_' + ts);
        fs.mkdirSync(bkDir);
        // Copy all .db files from month data dir
        var files = fs.readdirSync(ws.dataDir).filter(function(f) { return f.slice(-3) === '.db'; });
        files.forEach(function(f) {
            fs.writeFileSync(path.join(bkDir, f), fs.readFileSync(path.join(ws.dataDir, f)));
        });
        res.json({ success: true, backupName: 'backup_' + ts, files: files });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/backup/:entityId/:period', requireConfig, function(req, res) {
    var entity = findEntity(req.params.entityId);
    if (!entity) return res.status(404).json({ error: 'Entity not found' });
    try {
        var ws      = ensureMonthWorkspace(getBasePath(), entity.name, req.params.period);
        var backups = fs.readdirSync(ws.backupPath)
            .filter(function(f) { return f.indexOf('backup_') === 0; })
            .map(function(f) {
                var stat = fs.statSync(path.join(ws.backupPath, f));
                return { name: f, mtime: stat.mtime };
            })
            .sort(function(a, b) { return new Date(b.mtime) - new Date(a.mtime); });
        res.json(backups);
    } catch (err) { res.status(500).json({ error: err.message }); }
});

// ─── Health check ─────────────────────────────────────────────────────────────

app.get('/api/health', function(req, res) {
    res.json({ status: 'ok', version: '3.0.0', configured: isConfigured() });
});

// ─── Static files & SPA fallback ─────────────────────────────────────────────

// Prevent caching of HTML and JS files so version bumps always take effect
app.use(function(req, res, next) {
    if (req.path === '/' || req.path.endsWith('.html') || req.path.endsWith('.js')) {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
    }
    next();
});

app.use(express.static(ROOT));

app.get('*', function(_req, res) {
    res.sendFile(path.join(ROOT, 'index.html'));
});

// ─── Start ────────────────────────────────────────────────────────────────────

app.listen(PORT, function() {
    console.log('\n  GST Reconciliation v3 running at:\n  http://localhost:' + PORT + '\n');
    if (isConfigured()) {
        console.log('  Storage path: ' + getBasePath() + '\n');
    } else {
        console.log('  Storage path not configured. Open the app to complete setup.\n');
    }
});
