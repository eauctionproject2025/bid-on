import fs from "fs";
import path from "path";
import multer from "multer";

const uploadDir = path.resolve(process.env.UPLOAD_DIR || "uploads");
fs.mkdirSync(uploadDir, { recursive: true });

// Whitelist only raster formats that cannot carry script. SVG is rejected
// explicitly: it is XML and can embed JavaScript (stored XSS when served
// from /uploads). Extension and mimetype must agree.
const ALLOWED: Record<string, string[]> = {
  ".jpg": ["image/jpeg"],
  ".jpeg": ["image/jpeg"],
  ".png": ["image/png"],
  ".webp": ["image/webp"],
};

export function isAllowedImage(originalname: string, mimetype: string) {
  const ext = path.extname(originalname).toLowerCase();
  const mimes = ALLOWED[ext];
  return Boolean(mimes && mimes.includes(mimetype.toLowerCase()));
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadDir),
  filename: (_req, file, cb) => {
    const unique = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
    // Extension comes from the whitelist check in fileFilter (lowercased),
    // never from an arbitrary user-supplied suffix.
    cb(null, unique + path.extname(file.originalname).toLowerCase());
  },
});

export const imageUpload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!isAllowedImage(file.originalname, file.mimetype)) {
      cb(
        new Error(
          "Invalid file: only JPG, PNG or WebP images are allowed"
        )
      );
      return;
    }
    cb(null, true);
  },
});
