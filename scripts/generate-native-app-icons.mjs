import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const root = process.cwd();
const sage = "#7D8B75";
const archive = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 88 88">
  <rect width="88" height="88" fill="${sage}"/>
  <g fill="none" stroke="#FFFFFF" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">
    <path d="M13 72V42C13 24.9 26.9 11 44 11s31 13.9 31 31v30"/>
    <path d="M27 72V43c0-9.4 7.6-17 17-17s17 7.6 17 17v29"/>
    <path d="M44 43v29M9 72h70"/>
  </g>
</svg>`;

const source = Buffer.from(archive);
const outputs = [
  ["android/app/src/main/res/mipmap-mdpi/ic_launcher.png", 48],
  ["android/app/src/main/res/mipmap-hdpi/ic_launcher.png", 72],
  ["android/app/src/main/res/mipmap-xhdpi/ic_launcher.png", 96],
  ["android/app/src/main/res/mipmap-xxhdpi/ic_launcher.png", 144],
  ["android/app/src/main/res/mipmap-xxxhdpi/ic_launcher.png", 192],
  ["android/app/src/main/res/mipmap-mdpi/ic_launcher_round.png", 48],
  ["android/app/src/main/res/mipmap-hdpi/ic_launcher_round.png", 72],
  ["android/app/src/main/res/mipmap-xhdpi/ic_launcher_round.png", 96],
  ["android/app/src/main/res/mipmap-xxhdpi/ic_launcher_round.png", 144],
  ["android/app/src/main/res/mipmap-xxxhdpi/ic_launcher_round.png", 192],
  ["ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png", 1024],
];

for (const [relative, size] of outputs) {
  const target = path.join(root, relative);
  await fs.mkdir(path.dirname(target), { recursive: true });
  const raster = sharp(source).resize(size, size, { fit: "fill" });
  if (relative.includes("_round")) {
    const mask = Buffer.from(`<svg width="${size}" height="${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}" fill="#fff"/></svg>`);
    raster.composite([{ input: mask, blend: "dest-in" }]);
  }
  await raster.png({ compressionLevel: 9 }).toFile(target);
  const metadata = await sharp(target).metadata();
  if (metadata.width !== size || metadata.height !== size || metadata.format !== "png") {
    throw new Error(`Invalid generated app icon: ${relative}`);
  }
  console.log(`✓ ${relative} (${size}x${size})`);
}
