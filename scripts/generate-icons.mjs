import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { execSync } from "node:child_process";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const iconsDir = path.resolve(rootDir, "public", "icons");
const publicDir = path.resolve(rootDir, "public");
const appDir = path.resolve(rootDir, "src", "app");

if (!fs.existsSync(iconsDir)) {
  fs.mkdirSync(iconsDir, { recursive: true });
}

// ── SAHFEE "PROOF OF OWNERSHIP" ICON SPECIFICATION ──
// Symbolism:
// 1. Protective Shield: Immutability & fraud-free barrier against ghost listings.
// 2. Keyhole of Custody: Proof of physical possession & ownership ("holding the key").
// 3. Affirmative Checkmark: Certified authenticity & validated chain-of-custody.
// 4. Transparent background: Zero background block, seamless on dark or light themes.

export const SAHFEE_ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512" fill="none">
  <defs>
    <linearGradient id="sahfeeGrad" x1="10%" y1="0%" x2="90%" y2="100%">
      <stop offset="0%" stop-color="#10b981"/>
      <stop offset="50%" stop-color="#059669"/>
      <stop offset="100%" stop-color="#0d9488"/>
    </linearGradient>
    <linearGradient id="rimGrad" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="0.35"/>
      <stop offset="100%" stop-color="#ffffff" stop-opacity="0.04"/>
    </linearGradient>
  </defs>

  <!-- 1. The Shield Body (Authentic Provenance & Armor) -->
  <path d="M 72 32 
           L 440 32 
           Q 476 32 476 68 
           C 476 270 372 424 256 484 
           C 140 424 36 270 36 68 
           Q 36 32 72 32 Z" 
        fill="url(#sahfeeGrad)" />

  <!-- 2. Polished Inset Bevel Rim -->
  <path d="M 84 50 
           L 428 50 
           Q 456 50 456 78 
           C 456 258 360 398 256 454 
           C 152 398 56 258 56 78 
           Q 56 50 84 50 Z" 
        fill="none" 
        stroke="url(#rimGrad)" 
        stroke-width="6" />

  <!-- 3. Keyhole of Custody (Physical Possession & Title) -->
  <path d="M 256 130 
           C 279.2 130 298 148.8 298 172 
           C 298 189.1 287.8 203.9 273.2 210.4 
           L 282 254 
           C 282 259.5 277.5 264 272 264 
           L 240 264 
           C 234.5 264 230 259.5 230 254 
           L 238.8 210.4 
           C 224.2 203.9 214 189.1 214 172 
           C 214 148.8 232.8 130 256 130 Z" 
        fill="#050508" />
  <path d="M 256 130 
           C 279.2 130 298 148.8 298 172 
           C 298 189.1 287.8 203.9 273.2 210.4 
           L 282 254 
           C 282 259.5 277.5 264 272 264 
           L 240 264 
           C 234.5 264 230 259.5 230 254 
           L 238.8 210.4 
           C 224.2 203.9 214 189.1 214 172 
           C 214 148.8 232.8 130 256 130 Z" 
        fill="none" 
        stroke="rgba(255,255,255,0.22)" 
        stroke-width="3.5" />

  <!-- 4. Affirmative Checkmark (Proof of Ownership) -->
  <path d="M 138 280 L 230 372 L 374 204" 
        fill="none" 
        stroke="#ffffff" 
        stroke-width="46" 
        stroke-linecap="round" 
        stroke-linejoin="round" />
</svg>`;

// Maskable icon with safe-area padding for Android PWA launchers
export const SAHFEE_MASKABLE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <rect width="512" height="512" fill="#050508" />
  <g transform="translate(64, 64) scale(0.75)">
    <!-- 1. The Shield Body -->
    <path d="M 72 32 
             L 440 32 
             Q 476 32 476 68 
             C 476 270 372 424 256 484 
             C 140 424 36 270 36 68 
             Q 36 32 72 32 Z" 
          fill="url(#maskGrad)" />

    <defs>
      <linearGradient id="maskGrad" x1="10%" y1="0%" x2="90%" y2="100%">
        <stop offset="0%" stop-color="#10b981"/>
        <stop offset="50%" stop-color="#059669"/>
        <stop offset="100%" stop-color="#0d9488"/>
      </linearGradient>
    </defs>

    <!-- Keyhole -->
    <path d="M 256 130 
             C 279.2 130 298 148.8 298 172 
             C 298 189.1 287.8 203.9 273.2 210.4 
             L 282 254 
             C 282 259.5 277.5 264 272 264 
             L 240 264 
             C 234.5 264 230 259.5 230 254 
             L 238.8 210.4 
             C 224.2 203.9 214 189.1 214 172 
             C 214 148.8 232.8 130 256 130 Z" 
          fill="#050508" />

    <!-- Checkmark -->
    <path d="M 138 280 L 230 372 L 374 204" 
          fill="none" 
          stroke="#ffffff" 
          stroke-width="46" 
          stroke-linecap="round" 
          stroke-linejoin="round" />
  </g>
</svg>`;

async function generateAll() {
  console.log("Generating Sahfee 'Proof of Ownership' Icons...");

  const svgBuffer = Buffer.from(SAHFEE_ICON_SVG);
  const maskableBuffer = Buffer.from(SAHFEE_MASKABLE_SVG);

  // 1. Write SVGs
  fs.writeFileSync(path.join(iconsDir, "icon.svg"), SAHFEE_ICON_SVG);
  fs.writeFileSync(path.join(appDir, "icon.svg"), SAHFEE_ICON_SVG);
  console.log("✓ Saved icon.svg in public/icons/ and src/app/");

  // 2. Generate PNGs with transparent background
  await sharp(svgBuffer).resize(512, 512).png().toFile(path.join(iconsDir, "icon-512x512.png"));
  await sharp(svgBuffer).resize(192, 192).png().toFile(path.join(iconsDir, "icon-192x192.png"));
  await sharp(svgBuffer).resize(180, 180).png().toFile(path.join(iconsDir, "apple-touch-icon.png"));
  await sharp(maskableBuffer).resize(512, 512).png().toFile(path.join(iconsDir, "icon-maskable-512x512.png"));
  console.log("✓ Saved icon-512x512.png, icon-192x192.png, icon-maskable-512x512.png, apple-touch-icon.png");

  // 3. Generate Multi-Resolution Favicon ICO (16x16, 32x32, 48x48)
  const icoSizes = [16, 32, 48];
  const pngBuffers = await Promise.all(
    icoSizes.map(size => sharp(svgBuffer).resize(size, size).png().toBuffer())
  );

  const tmpDir = path.join(rootDir, ".tmp_icons");
  if (!fs.existsSync(tmpDir)) fs.mkdirSync(tmpDir, { recursive: true });
  
  for (let i = 0; i < icoSizes.length; i++) {
    fs.writeFileSync(path.join(tmpDir, `icon_${icoSizes[i]}.png`), pngBuffers[i]);
  }

  const pyScriptFile = path.join(tmpDir, "make_ico.py");
  const pyCode = `
from PIL import Image
import os

tmp = r"${tmpDir}"
img16 = Image.open(os.path.join(tmp, "icon_16.png"))
img32 = Image.open(os.path.join(tmp, "icon_32.png"))
img48 = Image.open(os.path.join(tmp, "icon_48.png"))

app_ico = r"${path.join(appDir, "favicon.ico")}"
pub_ico = r"${path.join(publicDir, "favicon.ico")}"

img48.save(app_ico, format="ICO", sizes=[(16, 16), (32, 32), (48, 48)])
img48.save(pub_ico, format="ICO", sizes=[(16, 16), (32, 32), (48, 48)])
print("ICO files written successfully.")
`;
  fs.writeFileSync(pyScriptFile, pyCode);
  execSync(`python3 "${pyScriptFile}"`);
  
  // Cleanup tmp
  fs.rmSync(tmpDir, { recursive: true, force: true });
  console.log("✓ Saved multi-resolution favicon.ico in src/app/ and public/");
  console.log("All Sahfee icons generated successfully!");
}

generateAll().catch(err => {
  console.error("Error generating icons:", err);
  process.exit(1);
});
