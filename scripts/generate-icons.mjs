/**
 * Génère les icônes de la PWA (SVG, PNG et favicon.ico) à partir d'un dessin
 * vectoriel sans police : `npm run icons`.
 *
 * Sorties :
 *   public/icons/icon.svg               icône « any » (coins arrondis)
 *   public/icons/icon-maskable.svg      icône « maskable » (fond plein cadre)
 *   public/icons/icon-192.png, icon-512.png
 *   public/icons/icon-maskable-192.png, icon-maskable-512.png
 *   public/icons/apple-touch-icon.png   180 × 180, fond plein (iOS arrondit lui-même)
 *   app/favicon.ico                     16, 32 et 48 px
 */
import { mkdir, writeFile } from "node:fs/promises";
import sharp from "sharp";

const INK = "#121212";
const PAPER = "#FAF9F6";
const ACCENT = "#8E1B23";

/** Une « une » de journal stylisée, contenue dans la zone de sécurité des icônes maskable. */
function iconSvg({ rounded, scale = 1 }) {
  const background = rounded
    ? `<rect width="512" height="512" rx="112" fill="${INK}"/>`
    : `<rect width="512" height="512" fill="${INK}"/>`;
  const textLines = [220, 238, 256, 274]
    .map((y) => `<rect x="262" y="${y}" width="82" height="8" rx="4"/>`)
    .join("");
  const bodyLines = [300, 318, 336, 354]
    .map((y, i) => `<rect x="168" y="${y}" width="${i === 3 ? 116 : 176}" height="8" rx="4"/>`)
    .join("");

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  ${background}
  <g transform="translate(256 256) scale(${scale}) translate(-256 -256)">
  <rect x="140" y="120" width="232" height="272" rx="14" fill="${PAPER}"/>
  <rect x="168" y="150" width="176" height="34" rx="5" fill="${INK}"/>
  <rect x="168" y="196" width="176" height="4" rx="2" fill="${INK}"/>
  <rect x="168" y="218" width="80" height="64" rx="5" fill="${ACCENT}"/>
  <g fill="${INK}" fill-opacity="0.78">${textLines}${bodyLines}</g>
  </g>
</svg>
`;
}

async function png(svg, size) {
  return sharp(Buffer.from(svg), { density: 384 })
    .resize(size, size)
    .png({ compressionLevel: 9, palette: false })
    .toBuffer();
}

/** Assemble un fichier .ico contenant des images PNG (format accepté par tous les navigateurs). */
function toIco(images) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  const directory = Buffer.alloc(16 * images.length);
  let offset = header.length + directory.length;
  images.forEach(({ size, buffer }, index) => {
    const o = index * 16;
    directory.writeUInt8(size >= 256 ? 0 : size, o);
    directory.writeUInt8(size >= 256 ? 0 : size, o + 1);
    directory.writeUInt8(0, o + 2);
    directory.writeUInt8(0, o + 3);
    directory.writeUInt16LE(1, o + 4);
    directory.writeUInt16LE(32, o + 6);
    directory.writeUInt32LE(buffer.length, o + 8);
    directory.writeUInt32LE(offset, o + 12);
    offset += buffer.length;
  });
  return Buffer.concat([header, directory, ...images.map((image) => image.buffer)]);
}

const iconsDir = new URL("../public/icons/", import.meta.url);
const appDir = new URL("../app/", import.meta.url);
await mkdir(iconsDir, { recursive: true });

// Icône « any » et Apple : dessin agrandi. Icône maskable : dessin réduit pour
// rester dans la zone de sécurité (cercle de 80 % du diamètre).
const anySvg = iconSvg({ rounded: true, scale: 1.22 });
const appleSvg = iconSvg({ rounded: false, scale: 1.22 });
const maskableSvg = iconSvg({ rounded: false, scale: 1 });

await writeFile(new URL("icon.svg", iconsDir), anySvg);
await writeFile(new URL("icon-maskable.svg", iconsDir), maskableSvg);

const outputs = [
  ["icon-192.png", anySvg, 192],
  ["icon-512.png", anySvg, 512],
  ["icon-maskable-192.png", maskableSvg, 192],
  ["icon-maskable-512.png", maskableSvg, 512],
  ["apple-touch-icon.png", appleSvg, 180],
];
for (const [name, svg, size] of outputs) {
  await writeFile(new URL(name, iconsDir), await png(svg, size));
}

const favicon = toIco(
  await Promise.all([16, 32, 48].map(async (size) => ({ size, buffer: await png(anySvg, size) }))),
);
await writeFile(new URL("favicon.ico", appDir), favicon);

console.log("Icônes générées dans public/icons/ et app/favicon.ico");
