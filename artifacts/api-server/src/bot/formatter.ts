// Konversi satuan lokal:
//   1 ru  = 14 m²
//   1 bau = 500 ru = 7.000 m²
//   1 Ha  = 10.000 m² ≈ 714,28 ru
const M2_PER_RU = 14;
const RU_PER_BAU = 500;
const M2_PER_HA = 10_000;

export function formatUang(input: string): { formatted: string; value: number } | null {
  const raw = input.trim().toLowerCase().replace(/\./g, "").replace(/,/g, "");

  const patterns: { regex: RegExp; multiplier: number }[] = [
    { regex: /^(\d+(?:\.\d+)?)\s*juta?$/, multiplier: 1_000_000 },
    { regex: /^(\d+(?:\.\d+)?)\s*jt$/, multiplier: 1_000_000 },
    { regex: /^(\d+(?:\.\d+)?)\s*j$/, multiplier: 1_000_000 },
    { regex: /^(\d+(?:\.\d+)?)\s*ribu?$/, multiplier: 1_000 },
    { regex: /^(\d+(?:\.\d+)?)\s*rb$/, multiplier: 1_000 },
    { regex: /^(\d+(?:\.\d+)?)\s*k$/, multiplier: 1_000 },
    { regex: /^(\d+(?:\.\d+)?)$/, multiplier: 1 },
  ];

  for (const { regex, multiplier } of patterns) {
    const match = raw.match(regex);
    if (match) {
      const num = parseFloat(match[1]) * multiplier;
      if (isNaN(num) || num <= 0) continue;
      const value = Math.round(num);
      const formatted = "Rp " + value.toLocaleString("id-ID");
      return { formatted, value };
    }
  }

  return null;
}

export function formatLuasLahan(input: string): string | null {
  const raw = input.trim().toLowerCase();

  // ── SATUAN RU ────────────────────────────────────────────────────────────────
  // 1 ru = 14 m²  →  ha = ru * 14 / 10.000
  // Contoh: 100ru, 100 ru, 250 ru
  const ruMatch = raw.match(/^(\d+(?:[,\.]\d+)?)\s*ru$/);
  if (ruMatch) {
    const ru = parseFloat(ruMatch[1].replace(",", "."));
    const ha = (ru * M2_PER_RU) / M2_PER_HA;
    return formatHektarDenganRu(ha, ru);
  }

  // ── SATUAN BAU / BAHU ─────────────────────────────────────────────────────────
  // 1 bau = 500 ru = 7.000 m²  →  ha = bau * 500 * 14 / 10.000 = bau * 0,7
  // Contoh: 1 bau, 2bau, sebau, 1.5 bahu, setengah bau
  const bauMatch = raw.match(/^(\d+(?:[,\.]\d+)?)\s*ba[uh]u?$/);
  if (bauMatch) {
    const bau = parseFloat(bauMatch[1].replace(",", "."));
    const ru = bau * RU_PER_BAU;
    const ha = (ru * M2_PER_RU) / M2_PER_HA;
    return formatHektarDenganRu(ha, ru, bau, "bau");
  }

  if (/^se[\s-]?ba[uh]u?$/.test(raw) || raw === "sebau" || raw === "sebahu") {
    const ru = RU_PER_BAU;
    const ha = (ru * M2_PER_RU) / M2_PER_HA;
    return formatHektarDenganRu(ha, ru, 1, "bau");
  }

  if (/^setengah\s*ba[uh]u?$/.test(raw)) {
    const ru = RU_PER_BAU / 2;
    const ha = (ru * M2_PER_RU) / M2_PER_HA;
    return formatHektarDenganRu(ha, ru, 0.5, "bau");
  }

  // ── SATUAN HEKTAR ─────────────────────────────────────────────────────────────
  const haPatterns: { regex: RegExp; handler: (m: RegExpMatchArray) => string }[] = [
    {
      regex: /^(\d+(?:[,\.]\d+)?)\s*ha(?:ktar)?$/,
      handler: (m) => formatHektar(m[1]),
    },
    {
      regex: /^(\d+(?:[,\.]\d+)?)\s*h$/,
      handler: (m) => formatHektar(m[1]),
    },
    {
      regex: /^(\d+(?:[,\.]\d+)?)\s*hektar$/,
      handler: (m) => formatHektar(m[1]),
    },
    {
      regex: /^satu\s*setengah\s*hektar$/,
      handler: () => "1,5 Ha",
    },
    {
      regex: /^setengah\s*hektar$/,
      handler: () => "0,5 Ha",
    },
    {
      regex: /^(\d+(?:[,\.]\d+)?)\s*m(?:2|²|eter)?(?:\s*persegi)?$/,
      handler: (m) => {
        const m2 = parseFloat(m[1].replace(",", "."));
        const ha = m2 / 10000;
        return formatHektar(ha.toString());
      },
    },
    {
      regex: /^(\d+(?:[,\.]\d+)?)\s*are?$/,
      handler: (m) => {
        const are = parseFloat(m[1].replace(",", "."));
        const ha = are / 100;
        return formatHektar(ha.toString());
      },
    },
  ];

  for (const { regex, handler } of haPatterns) {
    const match = raw.match(regex);
    if (match) return handler(match);
  }

  return null;
}

// Format angka hektar jadi string rapi
function formatHektar(numStr: string): string {
  const num = parseFloat(numStr.replace(",", "."));
  if (isNaN(num) || num <= 0) return numStr + " Ha";
  // Bulatkan ke 4 desimal, lalu hilangkan trailing zero
  const rounded = parseFloat(num.toFixed(4));
  const str = rounded % 1 === 0
    ? rounded.toFixed(0)
    : rounded.toFixed(4).replace(/\.?0+$/, "");
  return str.replace(".", ",") + " Ha";
}

// Format dengan keterangan ru/bau untuk transparansi konversi
function formatHektarDenganRu(
  ha: number,
  ru: number,
  bauNilai?: number,
  bauLabel?: string
): string {
  const haStr = formatHektar(ha.toString());
  // Bulatkan ru ke bilangan bulat
  const ruBulat = Math.round(ru);
  if (bauNilai !== undefined && bauLabel) {
    const bauStr = bauNilai % 1 === 0
      ? `${bauNilai} ${bauLabel}`
      : `${String(bauNilai).replace(".", ",")} ${bauLabel}`;
    return `${haStr} (${bauStr} / ${ruBulat} ru)`;
  }
  return `${haStr} (${ruBulat} ru)`;
}

export function formatNama(input: string): string {
  return input
    .trim()
    .split(/\s+/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(" ");
}

export function formatRupiah(value: number): string {
  return "Rp " + value.toLocaleString("id-ID");
}
