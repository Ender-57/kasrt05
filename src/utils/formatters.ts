import { MonthKey, MONTHS, Resident, RTProfile, FamilyMemberItem, YearlyPaymentsMap } from '../types';

/**
 * Mendapatkan tanggal hari ini dalam format YYYY-MM-DD menggunakan Zona Waktu Asia/Jakarta (WIB, UTC+7)
 */
export const getTodayJakarta = (): string => {
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    return formatter.format(new Date());
  } catch {
    const now = new Date();
    const utcMs = now.getTime() + now.getTimezoneOffset() * 60000;
    const wibDate = new Date(utcMs + 7 * 3600000);
    const y = wibDate.getFullYear();
    const m = String(wibDate.getMonth() + 1).padStart(2, '0');
    const d = String(wibDate.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
};

export const BASE_APP_YEAR = '2026';

/**
 * Mendapatkan tahun berjalan (YYYY) menggunakan Zona Waktu Asia/Jakarta (WIB)
 */
export const getCurrentYearJakarta = (): string => {
  try {
    const today = getTodayJakarta();
    const yearStr = today.slice(0, 4);
    if (/^\d{4}$/.test(yearStr)) {
      return yearStr;
    }
  } catch {}
  return BASE_APP_YEAR;
};

/**
 * Mengembalikan daftar tahun yang tersedia secara dinamis (dari data transaksi, pembayaran warga, serta tahun berjalan & berikutnya)
 */
export const getAvailableYears = (
  transactions?: Array<{ date?: string }>,
  residents?: Resident[],
  includePreviousYear: boolean = false,
  profile?: RTProfile
): string[] => {
  const currentYear = parseInt(getCurrentYearJakarta(), 10) || 2026;
  const yearSet = new Set<string>();

  if (includePreviousYear) {
    yearSet.add('2025');
  }

  const maxAutoYear = Math.max(currentYear + 4, 2030);
  for (let y = 2026; y <= maxAutoYear; y++) {
    yearSet.add(String(y));
  }

  transactions?.forEach((tx) => {
    const y = tx.date?.slice(0, 4);
    if (y && /^\d{4}$/.test(y)) {
      yearSet.add(y);
    }
  });

  residents?.forEach((r) => {
    if (r.paymentsByYear) {
      Object.keys(r.paymentsByYear).forEach((y) => {
        if (/^\d{4}$/.test(y)) {
          yearSet.add(y);
        }
      });
    }
  });

  if (profile?.yearlyMonthlyRates) {
    Object.keys(profile.yearlyMonthlyRates).forEach((y) => {
      if (/^\d{4}$/.test(y)) {
        yearSet.add(y);
      }
    });
  }

  return Array.from(yearSet).sort();
};

/**
 * Mengambil peta pembayaran iuran warga untuk tahun tertentu.
 * Tahun 2026 tetap kompatibel membaca field `resident.payments` secara otomatis.
 */
export const getResidentPaymentsForYear = (
  resident: Resident,
  year: string = BASE_APP_YEAR
): YearlyPaymentsMap => {
  if (resident.paymentsByYear && resident.paymentsByYear[year]) {
    return resident.paymentsByYear[year] || {};
  }
  if (year === BASE_APP_YEAR) {
    return resident.payments || {};
  }
  return {};
};

/**
 * Mengembalikan objek Resident baru dengan peta pembayaran yang diperbarui untuk tahun tertentu.
 * Tahun 2026 menyinkronkan `payments` sekaligus `paymentsByYear['2026']` demi kompatibilitas penuh.
 */
export const updateResidentPaymentsForYear = (
  resident: Resident,
  year: string,
  newYearPayments: YearlyPaymentsMap
): Resident => {
  return {
    ...resident,
    ...(year === BASE_APP_YEAR ? { payments: newYearPayments } : {}),
    paymentsByYear: {
      ...(resident.paymentsByYear || {}),
      [year]: newYearPayments,
    },
  };
};

export interface CumulativeUnpaidItem {
  year: string;
  month: MonthKey;
  label: string;
  expected: number;
  paid: number;
  arrears: number;
}

export interface CumulativeArrearsSummary {
  totalArrears: number;
  currentYearArrears: number;
  priorYearsArrears: number;
  unpaidCount: number;
  priorYearsCount: number;
  items: CumulativeUnpaidItem[];
}

/**
 * Menghitung rincian dan total akumulasi tunggakan warga secara kumulatif
 * mulai dari tahun dasar (2026) sampai bulan batas (cutoffMonth) pada tahun target.
 */
export const getCumulativeArrearsSummary = (
  resident: Resident,
  profile: RTProfile | undefined,
  cutoffMonth: MonthKey,
  targetYear: string = BASE_APP_YEAR,
  overrideYearPayments?: { year: string; payments: YearlyPaymentsMap }
): CumulativeArrearsSummary => {
  if (resident.isVacant) {
    return {
      totalArrears: 0,
      currentYearArrears: 0,
      priorYearsArrears: 0,
      unpaidCount: 0,
      priorYearsCount: 0,
      items: [],
    };
  }

  const startY = parseInt(BASE_APP_YEAR, 10) || 2026;
  const endY = parseInt(targetYear, 10) || startY;
  const cutoffIndex = MONTHS.indexOf(cutoffMonth);
  const effectiveEndIndex = cutoffIndex >= 0 ? cutoffIndex : 0;

  const items: CumulativeUnpaidItem[] = [];
  let totalArrears = 0;
  let currentYearArrears = 0;
  let priorYearsArrears = 0;
  let priorYearsCount = 0;

  for (let y = startY; y <= endY; y++) {
    const yStr = String(y);
    const yearPayments =
      overrideYearPayments && overrideYearPayments.year === yStr
        ? overrideYearPayments.payments
        : getResidentPaymentsForYear(resident, yStr);

    const monthsInYear = y < endY ? MONTHS : MONTHS.slice(0, effectiveEndIndex + 1);

    monthsInYear.forEach((m) => {
      const expected = getRateForResidentMonth(resident, m, profile, yStr);
      const p = yearPayments[m];
      const paid = p && p.paid ? p.amount : 0;
      if (!p || !p.paid || paid < expected) {
        const arrears = Math.max(0, expected - paid);
        items.push({
          year: yStr,
          month: m,
          label: `${m} ${yStr}`,
          expected,
          paid,
          arrears,
        });
        totalArrears += arrears;
        if (y < endY) {
          priorYearsArrears += arrears;
          priorYearsCount++;
        } else {
          currentYearArrears += arrears;
        }
      }
    });
  }

  return {
    totalArrears,
    currentYearArrears,
    priorYearsArrears,
    unpaidCount: items.length,
    priorYearsCount,
    items,
  };
};

/**
 * Mendapatkan nama bulan berjalan dalam bahasa Indonesia menggunakan Zona Waktu Asia/Jakarta (WIB)
 */
export const getCurrentMonthJakarta = (): MonthKey => {
  try {
    const today = getTodayJakarta();
    const parts = today.split('-');
    const m = parseInt(parts[1], 10);
    if (m >= 1 && m <= 12) {
      return MONTHS[m - 1];
    }
  } catch {}
  return 'Oktober';
};

/**
 * Format tanggal + waktu dengan locale id-ID dan Zona Waktu Asia/Jakarta (WIB)
 */
export const formatDateTimeJakarta = (date: Date = new Date(), options?: Intl.DateTimeFormatOptions): string => {
  return date.toLocaleString('id-ID', {
    timeZone: 'Asia/Jakarta',
    dateStyle: 'long',
    timeStyle: 'short',
    ...options,
  });
};

/**
 * Format tanggal saja dengan locale id-ID dan Zona Waktu Asia/Jakarta (WIB)
 */
export const formatDateJakarta = (date: Date = new Date(), options?: Intl.DateTimeFormatOptions): string => {
  return date.toLocaleDateString('id-ID', {
    timeZone: 'Asia/Jakarta',
    dateStyle: 'long',
    ...options,
  });
};

export const formatRupiah = (val: number): string => {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(val || 0);
};

export const formatNumber = (val: number): string => {
  return new Intl.NumberFormat('id-ID').format(val || 0);
};

export const formatPercent = (val: number, decimals: number = 2): string => {
  return (
    new Intl.NumberFormat('id-ID', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    }).format(val || 0) + '%'
  );
};

export const formatDateIndo = (dateStr: string): string => {
  if (!dateStr) return '-';
  try {
    // Menghindari masalah timezone offset dengan melakukan split jika formatnya YYYY-MM-DD
    const parts = dateStr.slice(0, 10).split('-');
    if (parts.length === 3) {
      const [y, m, d] = parts;
      if (y.length === 4 && m.length === 2 && d.length === 2) {
        return `${d}-${m}-${y}`;
      }
    }
    
    // Fallback jika berupa ISO string penuh atau objek Date
    const date = new Date(dateStr);
    if (isNaN(date.getTime())) return dateStr;
    const d = String(date.getDate()).padStart(2, '0');
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const y = date.getFullYear();
    return `${d}-${m}-${y}`;
  } catch {
    return dateStr;
  }
};

// Fungsi konversi angka ke terbilang bahasa Indonesia (untuk kuitansi kas)
export const terbilang = (angka: number): string => {
  const bilangan = [
    '',
    'Satu',
    'Dua',
    'Tiga',
    'Empat',
    'Lima',
    'Enam',
    'Tujuh',
    'Delapan',
    'Sembilan',
    'Sepuluh',
    'Sebelas',
  ];

  const n = Math.abs(Math.floor(angka));

  if (n < 12) {
    return bilangan[n];
  } else if (n < 20) {
    return terbilang(n - 10) + ' Belas';
  } else if (n < 100) {
    return terbilang(Math.floor(n / 10)) + ' Puluh ' + (n % 10 !== 0 ? terbilang(n % 10) : '');
  } else if (n < 200) {
    return 'Seratus ' + (n - 100 !== 0 ? terbilang(n - 100) : '');
  } else if (n < 1000) {
    return terbilang(Math.floor(n / 100)) + ' Ratus ' + (n % 100 !== 0 ? terbilang(n % 100) : '');
  } else if (n < 2000) {
    return 'Seribu ' + (n - 1000 !== 0 ? terbilang(n - 1000) : '');
  } else if (n < 1000000) {
    return terbilang(Math.floor(n / 1000)) + ' Ribu ' + (n % 1000 !== 0 ? terbilang(n % 1000) : '');
  } else if (n < 1000000000) {
    return (
      terbilang(Math.floor(n / 1000000)) +
      ' Juta ' +
      (n % 1000000 !== 0 ? terbilang(n % 1000000) : '')
    );
  } else if (n < 1000000000000) {
    return (
      terbilang(Math.floor(n / 1000000000)) +
      ' Miliar ' +
      (n % 1000000000 !== 0 ? terbilang(n % 1000000000) : '')
    );
  }
  return n.toString();
};

export interface OfficerLookupResult {
  name: string;
  role: string;
  periodText?: string;
  isCustomPeriod?: boolean;
}

/**
 * Mendapatkan nama pejabat pengurus yang menjabat pada tanggal tertentu (sesuai periode input/bayar transaksi).
 * Jika ada riwayat pengurus dengan periode mencakup tanggal tersebut, nama pengurus dari periode tersebut yang dipakai.
 * Jika tidak ditemukan, fallback ke nama pejabat di profil utama.
 */
export const getOfficerForDate = (
  profile: {
    chairpersonName?: string;
    treasurerName?: string;
    secretaryName?: string;
    officers?: Array<{
      id: string;
      role: string;
      name: string;
      startPeriod: string;
      endPeriod?: string;
      isCurrent?: boolean;
    }>;
  },
  roleKey: 'Ketua RT' | 'Bendahara' | 'Sekretaris' | string,
  targetDateStr?: string
): OfficerLookupResult => {
  const officers = profile.officers || [];
  
  // Standarkan tanggal target YYYY-MM-DD (WIB / Jakarta)
  const targetDate = targetDateStr ? targetDateStr.slice(0, 10) : getTodayJakarta();
  const targetYearMonth = targetDate.slice(0, 7); // YYYY-MM

  // Normalisasi nama role
  const normRole = roleKey.trim().toLowerCase();

  // Cari di daftar officers yang cocok dengan role dan rentang waktu
  const matched = officers.find((off) => {
    const offRole = off.role.trim().toLowerCase();
    const isRoleMatch = offRole === normRole || 
      (normRole.includes('bendahara') && offRole.includes('bendahara')) ||
      (normRole.includes('ketua') && offRole.includes('ketua')) ||
      (normRole.includes('sekretaris') && offRole.includes('sekretaris'));

    if (!isRoleMatch) return false;

    // Cek periode (startPeriod format YYYY-MM atau YYYY-MM-DD)
    const start = (off.startPeriod || '').slice(0, 7);
    const end = (off.endPeriod || '').slice(0, 7);

    if (start && targetYearMonth < start) return false;
    if (end && targetYearMonth > end) return false;

    return true;
  });

  if (matched && matched.name?.trim()) {
    const startFormatted = matched.startPeriod ? formatDateIndo(matched.startPeriod) : '';
    const endFormatted = matched.endPeriod ? formatDateIndo(matched.endPeriod) : 'Sekarang';
    return {
      name: matched.name,
      role: matched.role,
      periodText: startFormatted ? `Periode ${startFormatted} - ${endFormatted}` : undefined,
      isCustomPeriod: true,
    };
  }

  // Fallback ke profil utama
  if (normRole.includes('ketua')) {
    return { name: profile.chairpersonName || '', role: 'Ketua RT' };
  }
  if (normRole.includes('bendahara')) {
    return { name: profile.treasurerName || '', role: 'Bendahara RT' };
  }
  if (normRole.includes('sekretaris')) {
    return { name: profile.secretaryName || '', role: 'Sekretaris RT' };
  }

  // Jika seksi lain dan tidak ada di list
  return { name: '-', role: roleKey };
};

/**
 * Formats uploaded attachment filename into YYYYMMDD-Keterangan.ext
 * Example: 2026-09-24, "Kasbon Rosam", "image.jpeg" -> "20260924-Kasbon Rosam.jpeg"
 */
export const formatAttachmentFileName = (
  dateStr: string,
  description: string,
  originalFileName: string
): string => {
  // 1. Format date into YYYYMMDD
  let yyyymmdd = '';
  if (dateStr) {
    const cleaned = dateStr.trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(cleaned)) {
      yyyymmdd = cleaned.slice(0, 10).replace(/-/g, '');
    } else {
      const d = new Date(cleaned);
      if (!isNaN(d.getTime())) {
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        yyyymmdd = `${y}${m}${day}`;
      }
    }
  }

  if (!yyyymmdd) {
    const today = new Date();
    const y = today.getFullYear();
    const m = String(today.getMonth() + 1).padStart(2, '0');
    const day = String(today.getDate()).padStart(2, '0');
    yyyymmdd = `${y}${m}${day}`;
  }

  // 2. Sanitize description (remove illegal filename characters: / \ ? % * : | " < >)
  const cleanDesc = (description || 'Bukti')
    .trim()
    .replace(/[/\\?%*:|"<>]/g, '-')
    .replace(/\s+/g, ' ');

  // 3. Extract original file extension if present
  let ext = '';
  if (originalFileName && originalFileName.includes('.')) {
    const parts = originalFileName.split('.');
    const rawExt = parts[parts.length - 1];
    if (rawExt && rawExt.length <= 5) {
      ext = `.${rawExt.toLowerCase()}`;
    }
  }

  return `${yyyymmdd}-${cleanDesc}${ext}`;
};

/**
 * Membersihkan nama profil RT dari awalan/pengulangan RT/RW atau 'WARGA RT ...'
 * Contoh: 'RT 05 / RW 08 Satriajaya' -> 'Satriajaya'
 * Contoh: 'RT 05 / RW 08 WARGA RT 05 / RW 08' -> 'Satriajaya'
 */
export const getCleanProfileName = (profile: { rtNumber?: string; rwNumber?: string; name?: string; subdistrict?: string }): string => {
  const rt = profile.rtNumber || '05';
  const rw = profile.rwNumber || '08';
  let rawName = (profile.name || '').trim();

  // Strip repeated patterns of RT xx / RW yy or WARGA RT xx / RW yy
  rawName = rawName
    .replace(new RegExp(`^RT\\s*0*${parseInt(rt, 10) || '5'}\\s*\\/\\s*RW\\s*0*${parseInt(rw, 10) || '8'}\\s*`, 'gi'), '')
    .replace(new RegExp(`^WARGA\\s*RT\\s*0*${parseInt(rt, 10) || '5'}\\s*\\/\\s*RW\\s*0*${parseInt(rw, 10) || '8'}\\s*`, 'gi'), '')
    .replace(/^WARGA\s*RT\s*\d+\s*\/\s*RW\s*\d+\s*/gi, '')
    .replace(/^RT\s*\d+\s*\/\s*RW\s*\d+\s*/gi, '')
    .replace(/^WARGA\s*/gi, '')
    .trim();

  if (!rawName || rawName.toLowerCase() === 'rt' || rawName.toLowerCase() === 'rw') {
    return profile.subdistrict || 'Satriajaya';
  }

  return rawName;
};

/**
 * Mengembalikan judul gabungan RT/RW + Nama tanpa pengulangan kata.
 * Mengikuti instruksi user: "Hindari penggunaan kata yang berulang RT 05 / RW 08 WARGA RT 05 / RW 08, gunakan RT 05 / RW 08 saja"
 */
export const getCleanRtRwTitle = (profile: { rtNumber?: string; rwNumber?: string; name?: string; subdistrict?: string }): string => {
  const rt = profile.rtNumber || '05';
  const rw = profile.rwNumber || '08';
  const baseRtRw = `RT ${rt} / RW ${rw}`;
  const cleanName = getCleanProfileName(profile);

  if (!cleanName || cleanName.toLowerCase() === profile.subdistrict?.toLowerCase()) {
    return `${baseRtRw} ${cleanName}`.trim();
  }

  return `${baseRtRw} ${cleanName}`.trim();
};

/**
 * Menghitung tarif iuran standar/dasar untuk bulan dan tahun tertentu berdasarkan pengaturan umum RTProfile
 */
export const getBaseRateForMonth = (
  month: MonthKey,
  profile?: RTProfile,
  year: string = BASE_APP_YEAR
): number => {
  if (profile?.yearlyMonthlyRates?.[year]?.[month] !== undefined) {
    return profile.yearlyMonthlyRates[year]![month]!;
  }

  const numericYear = parseInt(year, 10);
  if (!isNaN(numericYear) && numericYear > 2026) {
    if (profile?.defaultMonthlyRate !== undefined && profile.defaultMonthlyRate > 0) {
      return profile.defaultMonthlyRate;
    }
    if (profile?.monthlyRates?.Desember !== undefined) {
      return profile.monthlyRates.Desember;
    }
    return 70000;
  }

  if (profile?.monthlyRates && profile.monthlyRates[month] !== undefined) {
    return profile.monthlyRates[month]!;
  }
  if (profile?.defaultMonthlyRate !== undefined && profile.defaultMonthlyRate > 0) {
    return profile.defaultMonthlyRate;
  }
  // Default standar 2026: Jan-Mei 60rb, Jun-Des 70rb
  return ['Januari', 'Februari', 'Maret', 'April', 'Mei'].includes(month) ? 60000 : 70000;
};

/**
 * Menghitung besaran iuran final untuk warga tertentu pada bulan & tahun tertentu
 * Memperhitungkan: Tarif khusus (customMonthlyRate) ATAU Tarif Umum dikurangi Diskon Nominal (discountAmount)
 */
export const getRateForResidentMonth = (
  resident: Resident,
  month: MonthKey,
  profile?: RTProfile,
  year: string = BASE_APP_YEAR
): number => {
  if (resident.isVacant) return 0;

  // Jika ada tarif khusus manual
  if (resident.customMonthlyRate !== undefined && resident.customMonthlyRate > 0) {
    return resident.customMonthlyRate;
  }

  // Tarif standar umum bulan tersebut
  const baseRate = getBaseRateForMonth(month, profile, year);

  // Potongan/diskon nominal per warga
  const discount = resident.discountAmount || 0;
  return Math.max(0, baseRate - discount);
};

/**
 * Format string atau number dengan pemisah titik ribuan (gaya Indonesia):
 * Contoh: 1000 -> "1.000", 15000 -> "15.000", 1500000 -> "1.500.000"
 */
export const formatThousands = (val: number | string | undefined | null): string => {
  if (val === undefined || val === null || val === '') return '';
  const cleanStr = String(val).replace(/[^0-9]/g, '');
  if (!cleanStr) return '';
  const num = parseInt(cleanStr, 10);
  if (isNaN(num)) return '';
  return num.toLocaleString('id-ID');
};

/**
 * Parse string berpemisah titik menjadi angka mentah (number):
 * Contoh: "15.000" -> 15000, "1.500.000" -> 1500000
 */
export const parseThousands = (val: string | number | undefined | null): number => {
  if (val === undefined || val === null || val === '') return 0;
  if (typeof val === 'number') return isNaN(val) ? 0 : val;
  const cleanStr = String(val).replace(/[^0-9]/g, '');
  return cleanStr ? parseInt(cleanStr, 10) : 0;
};

/**
 * Format nomor HP/WA ke format internasional standar Indonesia (62xxx)
 */
export const formatWaNumber = (phone: string | undefined | null): string => {
  if (!phone) return '';
  let cleaned = phone.replace(/[^0-9]/g, '');
  if (cleaned.startsWith('0')) {
    cleaned = '62' + cleaned.slice(1);
  } else if (cleaned.startsWith('8')) {
    cleaned = '62' + cleaned;
  }
  return cleaned;
};

/**
 * Buat tautan link WhatsApp langsung (https://wa.me/628xxx?text=...)
 */
export const getWhatsAppUrl = (phone: string | undefined | null, text?: string): string => {
  const formatted = formatWaNumber(phone);
  const textParam = text ? `text=${encodeURIComponent(text)}` : '';
  if (!formatted) {
    return text ? `https://api.whatsapp.com/send?${textParam}` : '';
  }
  return `https://api.whatsapp.com/send?phone=${formatted}${textParam ? `&${textParam}` : ''}`;
};

/**
 * Buat tautan WhatsApp bebas pilih kontak/grup (tanpa mengunci nomor penerima tertentu)
 */
export const getWhatsAppShareUrl = (text: string): string => {
  return `https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`;
};

/**
 * Ekstraksi nama anggota keluarga dari string atau FamilyMemberItem
 */
export const getMemberName = (m: string | FamilyMemberItem | undefined | null): string => {
  if (!m) return '';
  if (typeof m === 'string') return m;
  return m.name || '';
};

/**
 * Ekstraksi NIK anggota keluarga dari string atau FamilyMemberItem
 */
export const getMemberNik = (m: string | FamilyMemberItem | undefined | null): string | undefined => {
  if (!m || typeof m === 'string') return undefined;
  return m.nik?.trim() || undefined;
};

/**
 * Ekstraksi No. HP / WhatsApp anggota keluarga dari string atau FamilyMemberItem
 */
export const getMemberPhone = (m: string | FamilyMemberItem | undefined | null): string | undefined => {
  if (!m || typeof m === 'string') return undefined;
  return m.phone?.trim() || undefined;
};

/**
 * Ekstraksi Hubungan Keluarga dari string atau FamilyMemberItem
 */
export const getMemberRelation = (m: string | FamilyMemberItem | undefined | null): string | undefined => {
  if (!m || typeof m === 'string') return undefined;
  return m.relation?.trim() || undefined;
};


