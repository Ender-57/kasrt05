import { Resident, CashTransaction, MonthKey, MONTHS, RTProfile } from '../types';
import {
  BASE_APP_YEAR,
  formatRupiah,
  getCumulativeArrearsSummary,
  getCurrentMonthJakarta,
  getCurrentYearJakarta,
  getRateForResidentMonth,
  getResidentPaymentsForYear,
  updateResidentPaymentsForYear,
} from './formatters';

/**
 * Redistributes payments for a resident that share the same receipt number
 * so that they match the monthly rates for the given year.
 */
export const redistributeResidentPayments = (
  resident: Resident,
  profile?: RTProfile,
  year: string = BASE_APP_YEAR
): { resident: Resident; changed: boolean } => {
  let cloned = JSON.parse(JSON.stringify(resident)) as Resident;
  let changed = false;

  const yearPayments = { ...getResidentPaymentsForYear(cloned, year) };
  if (!yearPayments || Object.keys(yearPayments).length === 0) {
    return { resident: cloned, changed: false };
  }

  // Group payments by receiptNo
  const receiptGroups = new Map<string, Array<{ month: MonthKey; amount: number }>>();

  Object.entries(yearPayments).forEach(([m, p]) => {
    if (p && p.paid && p.receiptNo) {
      const group = receiptGroups.get(p.receiptNo) || [];
      group.push({ month: m as MonthKey, amount: p.amount });
      receiptGroups.set(p.receiptNo, group);
    }
  });

  // For each group with > 1 payments
  receiptGroups.forEach((items) => {
    if (items.length <= 1) return;

    // Check if the amounts are evenly divided (all equal or very close due to rounding)
    const firstAmount = items[0].amount;
    const isEvenlyDivided = items.every((item) => Math.abs(item.amount - firstAmount) <= 5);

    if (!isEvenlyDivided) return;

    // Let's check if the standard rates for these months are different
    const months = items.map((item) => item.month);
    const rates = months.map((m) => getRateForResidentMonth(cloned, m, profile, year));
    const firstRate = rates[0];
    const hasDifferentRates = rates.some((r) => r !== firstRate);

    if (!hasDifferentRates) return;

    // Calculate the total amount paid in this receipt group
    const totalReceiptAmount = items.reduce((sum, item) => sum + item.amount, 0);

    // Sort the months chronologically
    const sortedMonths = [...months].sort((a, b) => MONTHS.indexOf(a) - MONTHS.indexOf(b));

    // Calculate standard rates
    const monthRates = sortedMonths.map((m) => {
      const rate = getRateForResidentMonth(cloned, m, profile, year);
      return { month: m, rate };
    });

    // Redistribute
    let remaining = totalReceiptAmount;
    const newAmounts = new Map<MonthKey, number>();

    monthRates.forEach((item, index) => {
      let allocated = 0;
      if (index === monthRates.length - 1) {
        allocated = remaining;
      } else {
        if (remaining >= item.rate) {
          allocated = item.rate;
        } else {
          allocated = remaining;
        }
      }
      newAmounts.set(item.month, allocated);
      remaining = Math.max(0, remaining - allocated);
    });

    // Check if the redistribution actually changes the amounts
    let isDifferent = false;
    items.forEach((item) => {
      const newAmt = newAmounts.get(item.month) || 0;
      if (newAmt !== item.amount) {
        isDifferent = true;
      }
    });

    if (isDifferent) {
      // Apply the redistribution
      sortedMonths.forEach((m) => {
        if (yearPayments[m]) {
          yearPayments[m] = {
            ...yearPayments[m]!,
            amount: newAmounts.get(m) || 0,
          };
        }
      });
      cloned = updateResidentPaymentsForYear(cloned, year, yearPayments);
      changed = true;
    }
  });

  return { resident: cloned, changed };
};

/**
 * Scans the database for any mismatches where a transaction is recorded in the cashbook (Buku Kas)
 * but the corresponding resident's iuran payment status (Iuran Warga) is not updated.
 * Supports multi-year transactions (2026, 2027, dst.).
 */
export const runSelfHealing = (
  residents: Resident[],
  transactions: CashTransaction[],
  profile?: RTProfile,
  activeYear: string = BASE_APP_YEAR
): { healedResidents: Resident[]; healedCount: number } => {
  let healedCount = 0;
  const houseNoToResidentMap = new Map<string, Resident>();
  residents.forEach((r) => {
    houseNoToResidentMap.set(r.houseNo.trim(), r);
  });

  // Clone residents to prevent mutation
  const updatedResidentsMap = new Map<string, Resident>(
    residents.map((r) => [r.id, JSON.parse(JSON.stringify(r))])
  );

  const currentYear = getCurrentYearJakarta();
  const recalcArrearsForYear = (res: Resident, targetYear: string): number => {
    if (res.isVacant) return 0;
    const cutoff: MonthKey =
      targetYear === currentYear
        ? getCurrentMonthJakarta()
        : Number(targetYear) < Number(currentYear)
        ? 'Desember'
        : 'Januari';
    return getCumulativeArrearsSummary(res, profile, cutoff, targetYear).totalArrears;
  };

  // We only look at income transactions in the "Iuran Warga" category
  const duesTransactions = transactions.filter(
    (tx) => tx.type === 'MASUK' && tx.category === 'Iuran Warga'
  );

  duesTransactions.forEach((tx) => {
    const desc = tx.description || '';

    // 1. Find the resident house number from description
    const houseNoMatch = desc.match(/No\.\s*([^\s(]+)/i);
    if (!houseNoMatch) return;

    const houseNo = houseNoMatch[1].trim();
    const resident = houseNoToResidentMap.get(houseNo);
    if (!resident) return;

    let clonedResident = updatedResidentsMap.get(resident.id);
    if (!clonedResident) return;

    // 2. Identify target year from description (e.g. "Bulan Januari 2027") or tx.date
    const descYearMatch = desc.match(/\b(20\d{2})\b/);
    const dateYear = tx.date && /^\d{4}/.test(tx.date) ? tx.date.slice(0, 4) : '';
    const txYear = descYearMatch?.[1] || dateYear || BASE_APP_YEAR;

    // 3. Identify which months are mentioned in the description
    const foundMonths: MonthKey[] = [];
    MONTHS.forEach((m) => {
      const regex = new RegExp(`\\b${m}\\b`, 'i');
      if (regex.test(desc)) {
        foundMonths.push(m);
      }
    });

    if (foundMonths.length === 0) return;

    // 4. For each found month in txYear, ensure it is marked as paid
    const perMonthAmount = Math.round(tx.amount / foundMonths.length);
    const yearPayments = { ...getResidentPaymentsForYear(clonedResident, txYear) };
    let residentChanged = false;

    foundMonths.forEach((m) => {
      const payment = yearPayments[m];
      if (!payment || !payment.paid) {
        const fallbackRate = getRateForResidentMonth(clonedResident!, m, profile, txYear);
        yearPayments[m] = {
          paid: true,
          amount: payment?.amount || perMonthAmount || fallbackRate,
          paidAt: tx.date,
          receiptNo: tx.receiptNumber || `KW-AUTO-${tx.id.slice(-4)}`,
          note: payment?.note || 'Sinkronisasi Otomatis Kas',
          paymentMethod: 'Tunai',
        };
        residentChanged = true;
        healedCount++;
      }
    });

    if (residentChanged) {
      clonedResident = updateResidentPaymentsForYear(clonedResident, txYear, yearPayments);
      const arrears = recalcArrearsForYear(clonedResident, activeYear);
      clonedResident.arrearsAmount = arrears;
      clonedResident.arrearsStatusText = arrears === 0 ? 'LUNAS' : formatRupiah(arrears);
      updatedResidentsMap.set(clonedResident.id, clonedResident);
    }
  });

  // 5. Run payment redistribution across all years present for each resident
  updatedResidentsMap.forEach((residentItem, id) => {
    let currentResident = residentItem;
    const yearsToCheck = new Set<string>([BASE_APP_YEAR, activeYear]);
    if (currentResident.paymentsByYear) {
      Object.keys(currentResident.paymentsByYear).forEach((y) => yearsToCheck.add(y));
    }

    let anyYearChanged = false;
    yearsToCheck.forEach((year) => {
      const { resident: redistributed, changed } = redistributeResidentPayments(currentResident, profile, year);
      if (changed) {
        currentResident = redistributed;
        anyYearChanged = true;
        healedCount++;
      }
    });

    if (anyYearChanged) {
      const arrears = recalcArrearsForYear(currentResident, activeYear);
      currentResident.arrearsAmount = arrears;
      currentResident.arrearsStatusText = arrears === 0 ? 'LUNAS' : formatRupiah(arrears);
      updatedResidentsMap.set(id, currentResident);
    }
  });

  const healedResidents = Array.from(updatedResidentsMap.values());
  return { healedResidents, healedCount };
};

