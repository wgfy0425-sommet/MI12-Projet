// scripts/plan-svg.mjs — exporte le plan PG1 (src/map/pg1Plan.ts) en SVG pour le rapport.
//   node scripts/plan-svg.mjs [sortie.svg]      (défaut : docs/pg1-plan.svg)
import { writeFileSync } from 'node:fs';
import { PG1, SCALE_REF_M } from '../src/map/pg1Plan.ts';

const k = 10; // px SVG par mètre
const W = PG1.widthM * k, H = PG1.heightM * k;
const X = (p) => (p.x * k).toFixed(1), Y = (p) => ((PG1.heightM - p.y) * k).toFixed(1);
const fill = { building: '#e8ecf2', hall: '#fdf3d8', corridor: '#fdf3d8' };
const out = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W.toFixed(0)} ${H.toFixed(0)}" width="${W.toFixed(0)}" height="${H.toFixed(0)}" font-family="Helvetica, Arial, sans-serif">`,
  `<rect width="100%" height="100%" fill="#fbfbf9"/>`];
for (const s of PG1.shapes) {
  out.push(s.kind === 'circle'
    ? `<circle cx="${X(s.c)}" cy="${Y(s.c)}" r="${(s.r * k).toFixed(1)}" fill="${fill.building}" stroke="#4a5568" stroke-width="2.5"/>`
    : `<polygon points="${s.pts.map((p) => `${X(p)},${Y(p)}`).join(' ')}" fill="${fill[s.role]}" stroke="#4a5568" stroke-width="2.5" stroke-linejoin="round"/>`);
}
for (const l of PG1.labels) {
  const fs = l.size === 'big' ? 45 : 24;
  out.push(`<text x="${X(l.at)}" y="${(+Y(l.at) + fs * 0.35).toFixed(1)}" font-size="${fs}" ${l.size === 'big' ? 'font-weight="bold"' : ''} fill="#2d3748" text-anchor="middle">${l.text}</text>`);
}
const [a, b] = PG1.scaleRef;
out.push(`<line x1="${X(a)}" y1="${Y(a)}" x2="${X(b)}" y2="${Y(b)}" stroke="#d33" stroke-width="3" stroke-dasharray="8 6"/>`,
  `<text x="${((+X(a) + +X(b)) / 2).toFixed(1)}" y="${(+Y(a) + 26).toFixed(1)}" font-size="20" fill="#d33" text-anchor="middle">référence d'échelle ${SCALE_REF_M} m</text>`,
  `<circle cx="${X(PG1.start)}" cy="${Y(PG1.start)}" r="9" fill="#0a7" stroke="#fff" stroke-width="3"/>`,
  `<text x="${(+X(PG1.start) + 14).toFixed(1)}" y="${(+Y(PG1.start) + 30).toFixed(1)}" font-size="20" fill="#0a7">départ</text>`,
  `<line x1="${W - 140}" y1="${H - 25}" x2="${W - 40}" y2="${H - 25}" stroke="#2d3748" stroke-width="4"/>`,
  `<text x="${W - 90}" y="${H - 38}" font-size="22" fill="#2d3748" text-anchor="middle">10 m</text>`,
  `<text x="20" y="${H - 15}" font-size="16" fill="#718096">PG1 (UTC) — tracé schématique d'après le plan d'évacuation</text>`, '</svg>');
const dest = process.argv[2] ?? new URL('../docs/pg1-plan.svg', import.meta.url);
writeFileSync(dest, out.join('\n'));
console.log(`plan ${PG1.widthM.toFixed(1)} m × ${PG1.heightM.toFixed(1)} m -> ${dest}`);
