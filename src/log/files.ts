import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

// Fichiers locaux du téléphone (répertoire Documents de l'application).
// Aucune donnée ne quitte le téléphone sans action de l'utilisateur (feuille de partage iOS).

const CALIB_FILE = 'pdr-calibration.json';

export type Calibration = { k: number };

export function loadCalibration(): Calibration | null {
  try {
    const f = new File(Paths.document, CALIB_FILE);
    if (!f.exists) return null;
    const v = JSON.parse(f.textSync());
    return typeof v?.k === 'number' && v.k > 0 ? { k: v.k } : null;
  } catch {
    return null;
  }
}

export function saveCalibration(c: Calibration) {
  const f = new File(Paths.document, CALIB_FILE);
  if (!f.exists) f.create();
  f.writeSync(JSON.stringify(c));
}

const pad = (n: number) => String(n).padStart(2, '0');

// Écrit le CSV dans Documents puis ouvre la feuille de partage (AirDrop, Fichiers, mail…).
// Retourne le nom du fichier écrit.
export async function exportCsv(csv: string): Promise<string> {
  const d = new Date();
  const name = `pdr-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}.csv`;
  const f = new File(Paths.document, name);
  f.create({ overwrite: true });
  f.writeSync(csv);
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(f.uri, { mimeType: 'text/csv', UTI: 'public.comma-separated-values-text' });
  }
  return name;
}
