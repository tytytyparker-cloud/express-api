const express = require('express');
const multer = require('multer');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const sharp = require('sharp');

const app = express();
const port = process.env.PORT || 3000;
const BASE_URL = process.env.BASE_URL || `http://localhost:${port}`;
const UPLOADS_DIR = path.join(__dirname, 'uploads');
const THUMBS_DIR = path.join(__dirname, 'uploads', '.thumbs');
const API_KEY = process.env.API_KEY || crypto.randomBytes(24).toString('hex');

// Ensure directories exist
for (const dir of [UPLOADS_DIR, THUMBS_DIR]) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

// ── Multer config ──
const storage = multer.diskStorage({
  destination: UPLOADS_DIR,
  filename: (_req, file, cb) => {
    const id = crypto.randomBytes(5).toString('base32').toLowerCase().slice(0, 8);
    const ext = path.extname(file.originalname).toLowerCase() || '.png';
    cb(null, `${id}${ext}`);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 100 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const blocked = /\.(exe|bat|cmd|sh|ps1|msi|dll|sys)$/i;
    cb(null, !blocked.test(path.extname(file.originalname)));
  }
});

app.use(express.json({ limit: '100mb' }));
app.use(express.static(path.join(__dirname, 'public')));
app.use('/uploads', express.static(UPLOADS_DIR, { maxAge: '7d' }));

// ── Auth ──
function requireAuth(req, res, next) {
  const key = req.headers['x-api-key'] || req.query.key;
  if (key !== API_KEY) {
    return res.status(401).json({ success: false, error: 'Invalid API key' });
  }
  next();
}

// ── Generate thumbnail ──
async function generateThumb(filename) {
  const ext = path.extname(filename).toLowerCase();
  if (!['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.tiff'].includes(ext)) return;

  const src = path.join(UPLOADS_DIR, filename);
  const dest = path.join(THUMBS_DIR, filename);

  try {
    await sharp(src)
      .resize(300, 300, { fit: 'cover', withoutEnlargement: true })
      .jpeg({ quality: 80 })
      .toFile(dest.replace(/\.[^.]+$/, '.jpg'));
  } catch (e) {
    // non-image or corrupt — skip
  }
}

// ── POST /api/upload — file upload (ShareX + web) ──
app.post('/api/upload', requireAuth, upload.single('file'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ success: false, error: 'No file provided' });
  }

  await generateThumb(req.file.filename);

  const fileUrl = `${BASE_URL}/uploads/${req.file.filename}`;
  const deleteUrl = `${BASE_URL}/api/delete/${req.file.filename}?key=${API_KEY}`;

  res.status(201).json({
    success: true,
    url: fileUrl,
    thumb: `${BASE_URL}/uploads/.thumbs/${req.file.filename.replace(/\.[^.]+$/, '.jpg')}`,
    delete_url: deleteUrl,
    filename: req.file.filename,
    size: req.file.size
  });
});

// ── POST /api/paste — paste from clipboard (base64) ──
app.post('/api/paste', requireAuth, async (req, res) => {
  const { data, filename } = req.body;
  if (!data) return res.status(400).json({ success: false, error: 'No data' });

  const matches = data.match(/^data:image\/(\w+);base64,(.+)$/);
  if (!matches) return res.status(400).json({ success: false, error: 'Invalid image data' });

  const ext = matches[1] === 'jpeg' ? 'jpg' : matches[1];
  const buffer = Buffer.from(matches[2], 'base64');
  const id = crypto.randomBytes(5).toString('base32').toLowerCase().slice(0, 8);
  const name = filename || `${id}.${ext}`;
  const filePath = path.join(UPLOADS_DIR, name);

  fs.writeFileSync(filePath, buffer);
  await generateThumb(name);

  const fileUrl = `${BASE_URL}/uploads/${name}`;
  res.status(201).json({
    success: true,
    url: fileUrl,
    filename: name,
    size: buffer.length
  });
});

// ── DELETE /api/delete/:filename ──
app.delete('/api/delete/:filename', requireAuth, (req, res) => {
  const safe = path.basename(req.params.filename);
  const filePath = path.join(UPLOADS_DIR, safe);
  const thumbPath = path.join(THUMBS_DIR, safe.replace(/\.[^.]+$/, '.jpg'));

  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ success: false, error: 'File not found' });
  }

  fs.unlinkSync(filePath);
  if (fs.existsSync(thumbPath)) fs.unlinkSync(thumbPath);
  res.json({ success: true });
});

// ── GET /api/files ──
app.get('/api/files', (req, res) => {
  const files = fs.readdirSync(UPLOADS_DIR)
    .filter(f => !f.startsWith('.'))
    .map(f => {
      const stat = fs.statSync(path.join(UPLOADS_DIR, f));
      const ext = path.extname(f).toLowerCase().slice(1);
      const isImage = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'tiff'].includes(ext);
      const thumbName = f.replace(/\.[^.]+$/, '.jpg');
      const hasThumb = isImage && fs.existsSync(path.join(THUMBS_DIR, thumbName));

      return {
        name: f,
        url: `${BASE_URL}/uploads/${f}`,
        thumb: hasThumb ? `${BASE_URL}/uploads/.thumbs/${thumbName}` : null,
        ext,
        isImage,
        size: stat.size,
        uploaded: stat.mtime.toISOString()
      };
    })
    .sort((a, b) => new Date(b.uploaded) - new Date(a.uploaded));

  res.json({ success: true, count: files.length, files });
});

// ── GET /api/sharex-config ──
app.get('/api/sharex-config', (req, res) => {
  const config = {
    Version: '16.1.0',
    Name: 'Snap Server',
    DestinationType: 'ImageUploader, FileUploader',
    RequestMethod: 'POST',
    RequestURL: `${BASE_URL}/api/upload`,
    Headers: { 'x-api-key': API_KEY },
    Body: 'MultipartFormData',
    FileFormName: 'file',
    URL: '{json:url}',
    DeletionURL: '{json:delete_url}',
    ErrorMessage: '{json:error}'
  };

  res.setHeader('Content-Disposition', 'attachment; filename="snap-server.sxcu"');
  res.setHeader('Content-Type', 'application/json');
  res.json(config);
});

// ── GET /api/info ──
app.get('/api/info', (_req, res) => {
  const files = fs.readdirSync(UPLOADS_DIR).filter(f => !f.startsWith('.'));
  const totalSize = files.reduce((sum, f) => {
    return sum + fs.statSync(path.join(UPLOADS_DIR, f)).size;
  }, 0);

  res.json({
    success: true,
    version: '2.0.0',
    files: files.length,
    storageBytes: totalSize,
    storage: formatBytes(totalSize),
    uptime: Math.floor(process.uptime()),
    baseUrl: BASE_URL
  });
});

function formatBytes(bytes) {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

app.listen(port, () => {
  console.log(`\n  Snap Server running at ${BASE_URL}`);
  console.log(`  API Key: ${API_KEY}\n`);
});
