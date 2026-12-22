const fs = require("node:fs"),
  esbuild = require("esbuild"),
  { Resvg } = require("@resvg/resvg-js");
const out = process.argv[2] || "release/ui";
fs.mkdirSync(out, { recursive: true });
for (const f of ["index.html", "style.css", "logo.svg", "cidade.svg"])
  fs.copyFileSync("ui/" + f, out + "/" + f);
for (const [src, dst] of [
  ["leaflet/dist/leaflet.css", "leaflet.css"],
  [
    "@fontsource-variable/manrope/files/manrope-latin-wght-normal.woff2",
    "manrope.woff2",
  ],
  ["../ui/Municipios.txt", "Municipios.txt"],
  ["leaflet/LICENSE", "Leaflet.txt"],
  ["lucide/LICENSE", "Lucide.txt"],
  ["@fontsource-variable/manrope/LICENSE", "Manrope.txt"],
])
  fs.copyFileSync("node_modules/" + src, out + "/" + dst);
const svg = fs.readFileSync("ui/logo.svg");
const png = new Resvg(svg, { fitTo: { mode: "width", value: 256 } })
  .render()
  .asPng();
let h = Buffer.alloc(22);
h[2] = 1;
h[4] = 1;
h[10] = 1;
h[12] = 32;
h.writeUInt32LE(png.length, 14);
h[18] = 22;
fs.writeFileSync("Entregas/rota.ico", Buffer.concat([h, png]));
esbuild.buildSync({
  entryPoints: ["ui/main.js"],
  bundle: true,
  minify: true,
  outfile: out + "/app.js",
});
