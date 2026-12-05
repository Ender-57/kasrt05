import React, { useState, useMemo, useEffect } from 'react';
import {
  Search,
  CheckCircle2,
  AlertTriangle,
  Receipt,
  PlusCircle,
  Home,
  Check,
  CreditCard,
  Edit2,
  Trash2,
  Eye,
  Info,
  RotateCcw,
  Edit3,
  Paperclip,
  Copy,
  ShieldCheck,
  X,
  MessageCircle,
  Printer,
  Share2,
  Calendar,
} from 'lucide-react';
import { jsPDF } from 'jspdf';
import { Resident, MonthKey, MONTHS, RTProfile, CashTransaction, IncidentalDuesProgram, YearlyPaymentsMap } from '../types';
import {
  formatRupiah,
  formatAttachmentFileName,
  getTodayJakarta,
  formatDateTimeJakarta,
  formatDateJakarta,
  getCleanRtRwTitle,
  getCurrentMonthJakarta,
  getCurrentYearJakarta,
  getAvailableYears,
  getResidentPaymentsForYear,
  updateResidentPaymentsForYear,
  getRateForResidentMonth,
  getBaseRateForMonth,
  getCumulativeArrearsSummary,
  CumulativeArrearsSummary,
} from '../utils/formatters';
import { runSelfHealing } from '../utils/selfHealing';
import { PaymentCorrectionModal } from './PaymentCorrectionModal';
import { ResidentFormModal } from './ResidentFormModal';
import { IncidentalDuesView } from './IncidentalDuesView';
import { CurrencyInput } from './CurrencyInput';
import { uploadFileToGoogleDrive } from '../services/googleDrive';
import { getAccessToken, googleSignIn } from '../services/auth';

const readFileAsDataUrl = (file: File): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
};

interface DuesTableProps {
  residents: Resident[];
  transactions: CashTransaction[];
  isAdmin: boolean;
  profile: RTProfile;
  onUpdateResidents: (newResidents: Resident[]) => void;
  onAddTransaction: (tx: Omit<CashTransaction, 'id'>) => void;
  onViewReceipt: (
    resident: Resident,
    months: MonthKey[],
    amount: number,
    method: string,
    receiptNo: string,
    date: string,
    adminFee?: number,
    year?: string
  ) => void;
  incidentalPrograms?: IncidentalDuesProgram[];
  onSaveIncidentalProgram?: (program: IncidentalDuesProgram) => Promise<void>;
  onDeleteIncidentalProgram?: (id: string) => Promise<void>;
  activeDuesTab?: 'MONTHLY' | 'INCIDENTAL';
}

export const DuesTable: React.FC<DuesTableProps> = ({
  residents,
  transactions,
  isAdmin,
  profile,
  onUpdateResidents,
  onAddTransaction,
  onViewReceipt,
  incidentalPrograms = [],
  onSaveIncidentalProgram,
  onDeleteIncidentalProgram,
  activeDuesTab = 'MONTHLY',
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [filterTab, setFilterTab] = useState<'ALL' | 'LUNAS' | 'NUNGGAK' | 'KOSONG'>('ALL');
  const [copiedBankNo, setCopiedBankNo] = useState(false);
  const [selectedArrearsResident, setSelectedArrearsResident] = useState<Resident | null>(null);
  const [isSharing, setIsSharing] = useState(false);

  const currentYearStr = useMemo(() => getCurrentYearJakarta(), []);
  const [selectedYear, setSelectedYear] = useState<string>(() =>
    Number(currentYearStr) >= 2026 ? currentYearStr : '2026'
  );
  const availableYears = useMemo(
    () => getAvailableYears(transactions, residents, false, profile),
    [transactions, residents, profile]
  );

  const handleCopyBankNo = () => {
    const accountNo = profile.bankAccountNo || '1030013542580';
    navigator.clipboard.writeText(accountNo);
    setCopiedBankNo(true);
    setTimeout(() => setCopiedBankNo(false), 2000);
  };

  const [pdfShareNotice, setPdfShareNotice] = useState<{
    fileName: string;
    waUrl: string;
    pdfUrl: string;
  } | null>(null);

  useEffect(() => {
    setPdfShareNotice((prev) => {
      if (prev?.pdfUrl) URL.revokeObjectURL(prev.pdfUrl);
      return null;
    });
  }, [selectedArrearsResident]);

  const handleShareWhatsApp = async (resident: Resident, summary: CumulativeArrearsSummary) => {
    setIsSharing(true);
    const totalArrears = summary.totalArrears;
    const unpaidMonths = summary.items;
    const periodLabel =
      Number(selectedYear) > 2026
        ? `Akumulasi 2026 s.d. ${cutoffMonth} ${selectedYear}`
        : `s.d. ${cutoffMonth} ${selectedYear}`;

    const safeName = resident.name.replace(/[^a-zA-Z0-9\s_-]/g, '').trim().replace(/\s+/g, '_');
    const safeHouse = resident.houseNo.replace(/[^a-zA-Z0-9_-]/g, '');
    const pdfFileName = `Tagihan_Iuran_No_${safeHouse}_${safeName || 'Warga'}.pdf`;

    const unpaidMonthsStr = unpaidMonths.map((u) => u.label).join(', ');
    const waMessage =
      `📢 *PENGINGAT PEMBAYARAN IURAN WARGA RT ${profile.rtNumber}*\n\n` +
      `Yth. Bapak/Ibu *${resident.name}* (Rumah No. *${resident.houseNo}*),\n\n` +
      `Berikut kami kirimkan rincian tagihan iuran rutin bulanan warga (*${periodLabel}*):\n` +
      `• *Nama Warga:* ${resident.name}\n` +
      `• *Total Tunggakan:* *${formatRupiah(totalArrears)}*\n` +
      (summary.priorYearsArrears > 0
        ? `  _(Tahun Sebelumnya: ${formatRupiah(summary.priorYearsArrears)} | Tahun ${selectedYear}: ${formatRupiah(summary.currentYearArrears)})_\n`
        : '') +
      `• *Rincian Bulan:* ${unpaidMonthsStr}\n\n` +
      `Mohon agar segera melakukan pembayaran transfer ke rekening Bendahara RT:\n` +
      `• *Bank:* ${profile.bankName || 'Mandiri'}\n` +
      `• *No. Rekening:* *${profile.bankAccountNo || '1030013542580'}*\n` +
      `• *Atas Nama:* ${profile.bankAccountHolder || profile.treasurerName || 'Bendahara RT'}\n\n` +
      `_(Terlampir file PDF kartu tagihan resmi sebagai rincian)_\n` +
      `Terima kasih banyak atas kerja sama dan partisipasi Anda demi kenyamanan lingkungan kita bersama. 🙏✨`;

    const cleanPhone = resident.phone ? resident.phone.replace(/\D/g, '') : '';
    const formattedPhone = cleanPhone
      ? cleanPhone.startsWith('0')
        ? '62' + cleanPhone.slice(1)
        : cleanPhone.startsWith('8')
        ? '62' + cleanPhone
        : cleanPhone
      : '';

    const waUrl = formattedPhone
      ? `https://wa.me/${formattedPhone}?text=${encodeURIComponent(waMessage)}`
      : `https://api.whatsapp.com/send?text=${encodeURIComponent(waMessage)}`;

    let pdfBlob: Blob | null = null;
    let pdfUrl = '';

    try {
      const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
      const pageWidth = 210;
      const margin = 16;
      const contentWidth = pageWidth - margin * 2;
      const rtTitle = getCleanRtRwTitle(profile).toUpperCase();
      const treasurerOfficer = profile.officers?.find((o) => o.role.toLowerCase().includes('bendahara'));
      const treasurerName = treasurerOfficer?.name || profile.treasurerName || 'Bendahara RT';

      // Top Official Banner
      doc.setFillColor(6, 95, 70); // emerald-800
      doc.rect(0, 0, pageWidth, 32, 'F');
      doc.setTextColor(255, 255, 255);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(14);
      doc.text('KARTU TAGIHAN & PENGINGAT IURAN WARGA', pageWidth / 2, 13, { align: 'center' });
      doc.setFontSize(10.5);
      doc.text(rtTitle, pageWidth / 2, 20, { align: 'center' });
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(209, 250, 229);
      doc.text(
        `Desa ${profile.subdistrict || 'Satriajaya'}, Kec. ${profile.district || 'Tambun Utara'}, ${profile.city || 'Kab. Bekasi'}`,
        pageWidth / 2,
        26.5,
        { align: 'center' }
      );

      let y = 40;

      // Resident & Period Info Card
      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(203, 213, 225);
      doc.roundedRect(margin, y, contentWidth, 22, 3, 3, 'FD');

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(100, 116, 139);
      doc.text('NAMA WARGA / KEPALA KELUARGA', margin + 5, y + 6);
      doc.text('PERIODE TAGIHAN', margin + contentWidth / 2 + 4, y + 6);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10.5);
      doc.setTextColor(15, 23, 42);
      doc.text(`${resident.name} (Rumah No. ${resident.houseNo})`, margin + 5, y + 12);
      doc.text(periodLabel, margin + contentWidth / 2 + 4, y + 12);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(100, 116, 139);
      doc.text(`Tanggal Cetak: ${formatDateJakarta(new Date())}`, margin + 5, y + 18);
      if (resident.phone) {
        doc.text(`No. HP/WA: ${resident.phone}`, margin + contentWidth / 2 + 4, y + 18);
      }

      y += 28;

      // Total Tunggakan Highlight Box
      const boxHeight = summary.priorYearsArrears > 0 ? 31 : 25;
      doc.setFillColor(255, 251, 235);
      doc.setDrawColor(245, 158, 11);
      doc.roundedRect(margin, y, contentWidth, boxHeight, 3, 3, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(146, 64, 14);
      doc.text(`TOTAL TUNGGAKAN (${periodLabel.toUpperCase()})`, pageWidth / 2, y + 6.5, { align: 'center' });

      doc.setFontSize(18);
      doc.setTextColor(180, 83, 9);
      doc.text(formatRupiah(totalArrears), pageWidth / 2, y + 15.5, { align: 'center' });

      doc.setFontSize(8.5);
      doc.setTextColor(120, 53, 15);
      doc.text(`${unpaidMonths.length} Bulan Belum Lunas`, pageWidth / 2, y + 21.5, { align: 'center' });

      if (summary.priorYearsArrears > 0) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.text(
          `Rincian: Tahun Sebelumnya ${formatRupiah(summary.priorYearsArrears)}  |  Tahun ${selectedYear} ${formatRupiah(summary.currentYearArrears)}`,
          pageWidth / 2,
          y + 27.5,
          { align: 'center' }
        );
      }

      y += boxHeight + 8;

      // Table Title
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      doc.setTextColor(30, 41, 59);
      doc.text('RINCIAN BULAN BELUM DIBAYAR', margin, y);
      y += 3;

      const drawTableHeader = (startY: number) => {
        doc.setFillColor(4, 120, 87);
        doc.rect(margin, startY, contentWidth, 8, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.5);
        doc.setTextColor(255, 255, 255);
        doc.text('NO', margin + 4, startY + 5.5);
        doc.text('BULAN & TAHUN', margin + 16, startY + 5.5);
        doc.text('STATUS / KETERANGAN', margin + 72, startY + 5.5);
        doc.text('TUNGGAKAN', pageWidth - margin - 4, startY + 5.5, { align: 'right' });
        return startY + 8;
      };

      y = drawTableHeader(y);

      unpaidMonths.forEach((item, index) => {
        if (y > 262) {
          doc.addPage();
          y = 20;
          y = drawTableHeader(y);
        }

        if (index % 2 === 1) {
          doc.setFillColor(248, 250, 252);
          doc.rect(margin, y, contentWidth, 7.5, 'F');
        }
        doc.setDrawColor(226, 232, 240);
        doc.line(margin, y + 7.5, margin + contentWidth, y + 7.5);

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.5);
        doc.setTextColor(51, 65, 85);
        doc.text(String(index + 1), margin + 4, y + 5);

        doc.setFont('helvetica', 'bold');
        doc.setTextColor(15, 23, 42);
        doc.text(item.label, margin + 16, y + 5);

        doc.setFont('helvetica', 'normal');
        doc.setTextColor(item.paid > 0 ? 180 : 100, item.paid > 0 ? 83 : 116, item.paid > 0 ? 9 : 139);
        const statusDesc =
          item.paid > 0
            ? `Sudah cicil ${formatRupiah(item.paid)} dari ${formatRupiah(item.expected)}`
            : `Belum dibayar (Tarif ${formatRupiah(item.expected)})`;
        doc.text(statusDesc, margin + 72, y + 5);

        doc.setFont('helvetica', 'bold');
        doc.setTextColor(180, 83, 9);
        doc.text(formatRupiah(item.arrears), pageWidth - margin - 4, y + 5, { align: 'right' });

        y += 7.5;
      });

      // Total Row
      if (y > 258) {
        doc.addPage();
        y = 20;
      }
      doc.setFillColor(254, 243, 199);
      doc.rect(margin, y, contentWidth, 8.5, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor(146, 64, 14);
      doc.text('TOTAL AKUMULASI TUNGGAKAN', margin + 4, y + 5.8);
      doc.text(formatRupiah(totalArrears), pageWidth - margin - 4, y + 5.8, { align: 'right' });

      y += 16;

      // Bank Transfer Box
      if (y > 235) {
        doc.addPage();
        y = 20;
      }
      doc.setFillColor(15, 23, 42);
      doc.roundedRect(margin, y, contentWidth, 28, 3, 3, 'F');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(52, 211, 153);
      doc.text('PENYALURAN TRANSFER IURAN WARGA', margin + 5, y + 6.5);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.setTextColor(255, 255, 255);
      doc.text(
        `Bank ${profile.bankName || 'Mandiri'} — No. Rekening: ${profile.bankAccountNo || '1030013542580'}`,
        margin + 5,
        y + 14
      );

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      doc.setTextColor(226, 232, 240);
      doc.text(
        `Atas Nama: ${profile.bankAccountHolder || profile.treasurerName || 'Bendahara RT'}`,
        margin + 5,
        y + 19.5
      );

      doc.setFontSize(8);
      doc.setTextColor(253, 230, 138);
      doc.text(
        `* ${profile.bankTransferNote || 'Sertakan Nama dan Nomor Rumah pada Keterangan pada saat transfer'}`,
        margin + 5,
        y + 24.5
      );

      y += 36;
      if (y > 268) {
        doc.addPage();
        y = 22;
      }

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(100, 116, 139);
      doc.text(
        `* Harap kirimkan bukti transfer via WhatsApp ke Bendahara RT (${treasurerName}) setelah melakukan pembayaran.`,
        margin,
        y
      );

      pdfBlob = doc.output('blob');
      pdfUrl = URL.createObjectURL(pdfBlob);

      // Attempt native Web Share with PDF file (works on Android/iOS/supported browsers)
      let sharedNatively = false;
      const pdfFile = new File([pdfBlob], pdfFileName, { type: 'application/pdf' });
      if (navigator.canShare && navigator.canShare({ files: [pdfFile] })) {
        try {
          await navigator.share({
            files: [pdfFile],
            title: `Tagihan Iuran RT - Rumah No. ${resident.houseNo}`,
            text: waMessage,
          });
          sharedNatively = true;
        } catch (shareErr: any) {
          if (shareErr?.name === 'AbortError') {
            URL.revokeObjectURL(pdfUrl);
            setIsSharing(false);
            return;
          }
          console.warn('Native PDF share fallback to download + WA:', shareErr);
        }
      }

      if (!sharedNatively) {
        const link = document.createElement('a');
        link.href = pdfUrl;
        link.download = pdfFileName;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);

        setPdfShareNotice({
          fileName: pdfFileName,
          waUrl,
          pdfUrl,
        });

        // Open WhatsApp Web / App link using anchor click or window.open
        const waAnchor = document.createElement('a');
        waAnchor.href = waUrl;
        waAnchor.target = '_blank';
        waAnchor.rel = 'noopener noreferrer';
        document.body.appendChild(waAnchor);
        waAnchor.click();
        document.body.removeChild(waAnchor);
      } else {
        URL.revokeObjectURL(pdfUrl);
      }
    } catch (error) {
      console.error('Error generating billing PDF:', error);
    } finally {
      setIsSharing(false);
    }
  };

  const balance = useMemo(() => {
    let masuk = 0;
    let keluar = 0;
    transactions.forEach((tx) => {
      if (tx.type === 'MASUK') masuk += tx.amount;
      else keluar += tx.amount;
    });
    return masuk - keluar;
  }, [transactions]);

  const [isSelfHealingSyncing, setIsSelfHealingSyncing] = useState(false);
  const healingSummary = useMemo(() => {
    return runSelfHealing(residents, transactions, profile, selectedYear);
  }, [residents, transactions, profile, selectedYear]);

  // Quick Payment Modal State
  const [isPayModalOpen, setIsPayModalOpen] = useState(false);
  const [selectedResidentId, setSelectedResidentId] = useState<string>('');
  const [selectedMonths, setSelectedMonths] = useState<MonthKey[]>([]);
  const [paymentMethod, setPaymentMethod] = useState<'Tunai' | 'Transfer Bank' | 'QRIS RT'>('Tunai');
  const [customPayAmount, setCustomPayAmount] = useState<number | null>(null);
  const [paymentNote, setPaymentNote] = useState('');
  const [adminFee, setAdminFee] = useState<number | ''>('');
  const [syncAdminFeeToCashbook, setSyncAdminFeeToCashbook] = useState(true);
  const [adminFeeType, setAdminFeeType] = useState<'KELUAR' | 'MASUK'>('KELUAR');
  const [syncToCashbook, setSyncToCashbook] = useState(true);
  const [formFile, setFormFile] = useState<File | null>(null);
  const [isUploadingDrive, setIsUploadingDrive] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<string>('');
  const [isDriveConnected, setIsDriveConnected] = useState<boolean>(() => Boolean(getAccessToken()));

  useEffect(() => {
    setIsDriveConnected(Boolean(getAccessToken()));
  }, [isPayModalOpen]);

  const handleConnectGoogleDrive = async () => {
    try {
      setIsUploadingDrive(true);
      setUploadStatus('Menghubungkan Akun Google...');
      const res = await googleSignIn();
      if (res?.accessToken) {
        setIsDriveConnected(true);
      }
    } catch (err) {
      console.warn('Google sign-in error:', err);
    } finally {
      setIsUploadingDrive(false);
      setUploadStatus('');
    }
  };

  // Edit / Add Resident Modal State
  const [isResidentModalOpen, setIsResidentModalOpen] = useState(false);
  const [editingResident, setEditingResident] = useState<Resident | null>(null);

  // Payment Correction Modal State
  const [isCorrectionModalOpen, setIsCorrectionModalOpen] = useState(false);
  const [correctionResident, setCorrectionResident] = useState<Resident | null>(null);
  const [correctionInitialMonth, setCorrectionInitialMonth] = useState<MonthKey | null>(null);

  // Helper for Indonesian 3-letter month abbreviation
  const getMonthAbbr = (m: MonthKey): string => {
    if (m === 'Agustus') return 'AGS';
    if (m === 'Oktober') return 'OKT';
    if (m === 'Desember') return 'DES';
    return m.slice(0, 3).toUpperCase();
  };

  // Dynamic cutoff month: defaults to current month for current year, December for past years, January for future years
  const [cutoffMonth, setCutoffMonth] = useState<MonthKey>(() => getCurrentMonthJakarta());

  const handleYearChange = (newYear: string) => {
    setSelectedYear(newYear);
    const numNew = parseInt(newYear, 10);
    const numCurr = parseInt(currentYearStr, 10);
    if (newYear === currentYearStr) {
      setCutoffMonth(getCurrentMonthJakarta());
    } else if (!isNaN(numNew) && !isNaN(numCurr) && numNew < numCurr) {
      setCutoffMonth('Desember');
    } else {
      setCutoffMonth('Januari');
    }
  };

  // Dynamic cumulative calculation of resident arrears from 2026 through selected cutoffMonth & selectedYear
  const calculateArrearsForResident = (
    r: Resident,
    paymentsMap: YearlyPaymentsMap,
    targetCutoff: MonthKey = cutoffMonth,
    targetYear: string = selectedYear
  ): number => {
    return getCumulativeArrearsSummary(r, profile, targetCutoff, targetYear, {
      year: targetYear,
      payments: paymentsMap,
    }).totalArrears;
  };

  // Helper for detailed cumulative unpaid months breakdown across years (2026 s.d. targetCutoff targetYear)
  const getUnpaidMonthsDetails = (
    r: Resident,
    targetCutoff: MonthKey = cutoffMonth,
    targetYear: string = selectedYear
  ) => {
    return getCumulativeArrearsSummary(r, profile, targetCutoff, targetYear).items;
  };

  const handleOpenCorrectionModal = (resident: Resident, month?: MonthKey) => {
    setCorrectionResident(resident);
    setCorrectionInitialMonth(month || null);
    setIsCorrectionModalOpen(true);
  };

  const handleApplyCorrection = (
    residentId: string,
    month: MonthKey,
    action: 'UPDATE' | 'VOID',
    newData?: {
      amount: number;
      paymentMethod: 'Tunai' | 'Transfer Bank' | 'QRIS RT';
      paidAt: string;
      reason: string;
    },
    cashAdjustment?: {
      adjustCashbook: boolean;
      amountDifference: number;
      reason: string;
    }
  ) => {
    const today = getTodayJakarta();

    const updated = residents.map((r) => {
      if (r.id !== residentId) return r;

      const newPayments = { ...getResidentPaymentsForYear(r, selectedYear) };

      if (action === 'VOID') {
        delete newPayments[month];
      } else if (action === 'UPDATE' && newData) {
        const existing = newPayments[month];
        newPayments[month] = {
          paid: true,
          amount: newData.amount,
          paidAt: newData.paidAt,
          paymentMethod: newData.paymentMethod,
          receiptNo: existing?.receiptNo || `KW-KOR-${r.houseNo}`,
          note: newData.reason ? `Koreksi: ${newData.reason}` : existing?.note,
          isCorrected: true,
          correctionNote: newData.reason,
          correctedAt: today,
        };
      }

      const recalculatedArrears = calculateArrearsForResident(r, newPayments, cutoffMonth, selectedYear);

      return updateResidentPaymentsForYear(
        {
          ...r,
          arrearsAmount: recalculatedArrears,
          arrearsStatusText: recalculatedArrears === 0 ? 'LUNAS' : formatRupiah(recalculatedArrears),
        },
        selectedYear,
        newPayments
      );
    });

    onUpdateResidents(updated);

    // Apply Cashbook adjustment if requested
    if (cashAdjustment && cashAdjustment.adjustCashbook && cashAdjustment.amountDifference !== 0) {
      const isIncrease = cashAdjustment.amountDifference > 0;
      onAddTransaction({
        date: today,
        type: isIncrease ? 'MASUK' : 'KELUAR',
        category: 'Iuran Warga',
        description: cashAdjustment.reason,
        amount: Math.abs(cashAdjustment.amountDifference),
        recordedBy: profile.treasurerName || 'Bendahara',
        receiptNumber: `KOR-${Date.now().toString().slice(-4)}`,
      });
    }
  };

  // Default monthly rate helper
  const getRateForMonth = (resident: Resident, month: MonthKey): number => {
    return getRateForResidentMonth(resident, month, profile, selectedYear);
  };

  // Filtered residents list
  const filteredResidents = useMemo(() => {
    return residents.filter((r) => {
      const matchSearch =
        r.houseNo.toLowerCase().includes(searchTerm.toLowerCase()) ||
        r.name.toLowerCase().includes(searchTerm.toLowerCase());

      if (!matchSearch) return false;

      const yearPayments = getResidentPaymentsForYear(r, selectedYear);
      const dynamicArrears = calculateArrearsForResident(r, yearPayments, cutoffMonth, selectedYear);

      if (filterTab === 'KOSONG') return r.isVacant;
      if (filterTab === 'LUNAS') return !r.isVacant && dynamicArrears === 0;
      if (filterTab === 'NUNGGAK') return !r.isVacant && dynamicArrears > 0;

      return true;
    });
  }, [residents, searchTerm, filterTab, cutoffMonth, selectedYear, profile]);

  const handlePrintTable = () => {
    const printWindow = window.open('', '_blank');
    if (!printWindow) {
      alert('Gagal membuka jendela cetak. Pastikan browser Anda tidak memblokir pop-up.');
      return;
    }

    const itemsToPrint = filteredResidents;
    const monthHeaders = MONTHS.map(m => `<th style="border: 1px solid #94a3b8; padding: 6px; font-size: 10px; text-align: center;">${m.slice(0, 3)}</th>`).join('');

    const rows = itemsToPrint.map((r) => {
      const isVacant = r.isVacant;
      const yearPayments = getResidentPaymentsForYear(r, selectedYear);
      const arrearsSummary = isVacant
        ? { totalArrears: 0, priorYearsArrears: 0 }
        : getCumulativeArrearsSummary(r, profile, cutoffMonth, selectedYear, {
            year: selectedYear,
            payments: yearPayments,
          });
      const dynamicArrears = arrearsSummary.totalArrears;
      const tunggakanText = isVacant
        ? '-'
        : arrearsSummary.priorYearsArrears > 0
        ? `${formatRupiah(dynamicArrears)}<br/><span style="font-size:8px;color:#92400e;font-weight:normal;">(incl. th lalu ${formatRupiah(arrearsSummary.priorYearsArrears)})</span>`
        : formatRupiah(dynamicArrears);
      
      const monthlyCells = MONTHS.map(m => {
        const p = yearPayments[m];
        const rate = getRateForMonth(r, m);
        const isPartial = p?.paid && p.amount < rate;
        const shortfall = rate - (p?.amount || 0);

        if (isVacant) {
          return `<td style="border: 1px solid #cbd5e1; padding: 4px; font-size: 10px; text-align: center; color: #94a3b8;">-</td>`;
        }

        if (p?.paid) {
          if (isPartial) {
            return `<td style="border: 1px solid #fcd34d; background-color: #fffbeb; padding: 4px 2px; font-size: 8.5px; text-align: center; color: #92400e; font-weight: bold;">
              <span style="display: inline-block; background-color: #fef3c7; color: #b45309; padding: 1px 3px; border-radius: 3px; font-size: 7.5px; border: 1px solid #fde68a;">Cicil</span><br/>
              <span style="font-size: 8.5px; font-weight: bold; color: #b45309;">${formatRupiah(p.amount)}</span><br/>
              <span style="font-size: 7.5px; font-weight: normal; color: #d97706;">(Kurang ${formatRupiah(shortfall)})</span>
            </td>`;
          } else {
            return `<td style="border: 1px solid #cbd5e1; background-color: #ecfdf5; padding: 4px 2px; font-size: 8.5px; text-align: center; color: #047857; font-weight: bold;">
              Lunas<br/>
              <span style="font-size: 8px; font-weight: normal; color: #334155;">${formatRupiah(p.amount)}</span>
            </td>`;
          }
        } else {
          return `<td style="border: 1px solid #cbd5e1; padding: 4px 6px; font-size: 11px; text-align: center; color: #dc2626; font-weight: bold;">-</td>`;
        }
      }).join('');

      return `
        <tr>
          <td style="border: 1px solid #94a3b8; padding: 6px; font-size: 10px; text-align: center; font-weight: bold;">${r.houseNo}</td>
          <td style="border: 1px solid #94a3b8; padding: 6px; font-size: 10px; font-weight: 500;">${isVacant ? '<em>KOSONG (Rumah Kosong)</em>' : r.name}</td>
          <td style="border: 1px solid #94a3b8; padding: 6px; font-size: 10px; text-align: right; font-weight: bold; color: ${dynamicArrears > 0 ? '#b45309' : '#1e293b'}">${tunggakanText}</td>
          ${monthlyCells}
        </tr>
      `;
    }).join('');

    const titleText = filterTab === 'LUNAS' ? 'LAPORAN REKAPITULASI WARGA - STATUS LUNAS' :
                    filterTab === 'NUNGGAK' ? 'LAPORAN REKAPITULASI WARGA - STATUS MENUNGGAK' :
                    filterTab === 'KOSONG' ? 'LAPORAN REKAPITULASI - DAFTAR RUMAH KOSONG' :
                    'LAPORAN REKAPITULASI BULANAN IURAN RUTIN WARGA';

    const timestamp = formatDateTimeJakarta(new Date());
    const treasurerOfficer = profile.officers?.find((o) => o.role.toLowerCase().includes('bendahara'));
    const treasurerName = treasurerOfficer?.name || profile.treasurerName || 'Bendahara RT';

    const chairpersonOfficer = profile.officers?.find((o) => o.role.toLowerCase().includes('ketua'));
    const chairpersonName = chairpersonOfficer?.name || profile.chairpersonName || 'Ketua RT';

    printWindow.document.write(`
      <html>
        <head>
          <title>${titleText} - RT ${profile.rtNumber}</title>
          <style>
            @media print {
              @page {
                size: A4 landscape;
                margin: 10mm 15mm;
              }
              body {
                -webkit-print-color-adjust: exact;
                print-color-adjust: exact;
              }
            }
            body {
              font-family: 'Segoe UI', system-ui, -apple-system, sans-serif;
              color: #1e293b;
              margin: 0;
              padding: 0;
              font-size: 11px;
              background-color: #ffffff;
            }
            .header {
              text-align: center;
              margin-bottom: 15px;
              border-bottom: 3px double #1e293b;
              padding-bottom: 10px;
            }
            .header h1 {
              margin: 0 0 2px 0;
              font-size: 18px;
              font-weight: 800;
              text-transform: uppercase;
              letter-spacing: 0.5px;
              color: #0f172a;
            }
            .header p {
              margin: 0;
              font-size: 11px;
              color: #475569;
              font-weight: 500;
            }
            .report-meta {
              display: flex;
              justify-content: space-between;
              margin-bottom: 12px;
              font-size: 10px;
              font-weight: 600;
              color: #334155;
              background-color: #f8fafc;
              padding: 6px 10px;
              border-radius: 6px;
              border: 1px solid #e2e8f0;
            }
            table {
              width: 100%;
              border-collapse: collapse;
              margin-bottom: 20px;
            }
            th {
              background-color: #f1f5f9;
              color: #0f172a;
              font-weight: bold;
              text-align: center;
              text-transform: uppercase;
            }
            tr:nth-child(even) {
              background-color: #f8fafc;
            }
            .footer-notes {
              display: flex;
              justify-content: space-between;
              margin-top: 30px;
              page-break-inside: avoid;
            }
            .signature-block {
              text-align: center;
              width: 220px;
            }
            .signature-space {
              height: 45px;
            }
            .signature-name {
              font-weight: 700;
              border-bottom: 1.5px solid #1e293b;
              display: inline-block;
              padding: 0 15px;
              margin: 0;
              color: #0f172a;
            }
            .system-note {
              text-align: center;
              font-size: 8px;
              color: #94a3b8;
              margin-top: 25px;
              border-top: 1px dashed #cbd5e1;
              padding-top: 8px;
            }
          </style>
        </head>
        <body>
          <div class="header">
            <h1>${getCleanRtRwTitle(profile).toUpperCase()}</h1>
            <p>Desa ${profile.subdistrict}, Kec. ${profile.district}, ${profile.city}, Jawa Barat</p>
            <h2 style="margin: 8px 0 0 0; font-size: 13px; font-weight: 700; letter-spacing: 0.5px; color: #0f172a; text-transform: uppercase;">${titleText} (TAHUN ${selectedYear})</h2>
          </div>
          
          <div class="report-meta">
            <div>Kategori Filter: <span style="color: #0284c7; font-weight: bold;">${filterTab === 'ALL' ? 'Semua Rumah' : filterTab === 'LUNAS' ? 'Lunas' : filterTab === 'NUNGGAK' ? 'Menunggak' : 'Rumah Kosong'}</span></div>
            <div>Tunggakan s.d.: <span style="color: #b45309; font-weight: bold;">${Number(selectedYear) > 2026 ? `Akumulasi 2026 s.d. ${cutoffMonth} ${selectedYear}` : `${cutoffMonth} ${selectedYear}`}</span></div>
            <div>
              Status: 
              <span style="display:inline-block; padding:1px 4px; background:#ecfdf5; border:1px solid #a7f3d0; border-radius:3px; color:#047857; font-size:8.5px; margin-right:3px;">✓ Lunas</span>
              <span style="display:inline-block; padding:1px 4px; background:#fffbeb; border:1px solid #fde68a; border-radius:3px; color:#b45309; font-size:8.5px; margin-right:3px;">⚠ Cicil</span>
              <span style="display:inline-block; padding:1px 4px; background:#fef2f2; border:1px solid #fecaca; border-radius:3px; color:#dc2626; font-size:8.5px;">- Nunggak</span>
            </div>
            <div>Tanggal Cetak: <span>${timestamp}</span></div>
          </div>

          <table>
            <thead>
              <tr>
                <th style="border: 1px solid #94a3b8; padding: 6px; font-size: 10px; width: 55px; text-align: center;">NO. RMH</th>
                <th style="border: 1px solid #94a3b8; padding: 6px; font-size: 10px; text-align: left;">NAMA WARGA</th>
                <th style="border: 1px solid #94a3b8; padding: 6px; font-size: 10px; text-align: right; width: 110px;">TUNGGAKAN</th>
                ${monthHeaders}
              </tr>
            </thead>
            <tbody>
              ${rows}
            </tbody>
          </table>

          <div class="footer-notes">
            <div class="signature-block">
              <p style="margin: 0 0 8px 0; font-size: 10px; color: #475569;">Mengetahui,</p>
              <p style="margin: 0 0 10px 0; font-size: 10px; color: #475569; font-weight: 600;">Ketua RT ${profile.rtNumber},</p>
              <div class="signature-space"></div>
              <p class="signature-name">${chairpersonName}</p>
            </div>
            
            <div class="signature-block">
              <p style="margin: 0 0 2px 0; font-size: 10px; color: #475569;">${profile.city}, ${formatDateJakarta(new Date())}</p>
              <p style="margin: 0 0 10px 0; font-size: 10px; color: #475569; font-weight: 600;">Bendahara Pengurus RT,</p>
              <div class="signature-space"></div>
              <p class="signature-name">${treasurerName}</p>
            </div>
          </div>

          <div class="system-note">
            Laporan kas lingkungan RT. Dicatat secara transparan, otomatis, dan akuntabel di Aplikasi Buku Kas RT.
          </div>

          <script>
            window.onload = function() {
              window.print();
            }
          </script>
        </body>
      </html>
    `);
    printWindow.document.close();
  };

  // Aggregate stats
  const stats = useMemo(() => {
    let totalCollected = 0;
    let totalArrears = 0;
    let lunasCount = 0;
    let nunggakCount = 0;
    let vacantCount = 0;

    residents.forEach((r) => {
      if (r.isVacant) {
        vacantCount++;
        return;
      }

      const yearPayments = getResidentPaymentsForYear(r, selectedYear);
      const dynamicArrears = calculateArrearsForResident(r, yearPayments, cutoffMonth, selectedYear);
      totalArrears += dynamicArrears;
      if (dynamicArrears === 0) {
        lunasCount++;
      } else {
        nunggakCount++;
      }

      Object.values(yearPayments).forEach((p) => {
        if (p?.paid) {
          totalCollected += p.amount;
        }
      });
    });

    const populatedCount = residents.length - vacantCount;
    const complianceRate = populatedCount > 0 ? Math.round((lunasCount / populatedCount) * 100) : 0;

    return {
      totalCollected,
      totalArrears,
      lunasCount,
      nunggakCount,
      vacantCount,
      totalHouses: residents.length,
      complianceRate,
    };
  }, [residents, cutoffMonth, selectedYear, profile]);

  // Open Pay Modal for a specific resident
  const handleOpenPayModal = (resident: Resident, preselectMonth?: MonthKey) => {
    setSelectedResidentId(resident.id);
    if (preselectMonth) {
      setSelectedMonths([preselectMonth]);
    } else {
      const yearPayments = getResidentPaymentsForYear(resident, selectedYear);
      // Find first incomplete month (either unpaid or partially paid)
      const firstIncomplete = MONTHS.find((m) => {
        const p = yearPayments[m];
        const rate = getRateForMonth(resident, m);
        return !p?.paid || p.amount < rate;
      });
      setSelectedMonths(firstIncomplete ? [firstIncomplete] : []);
    }
    setCustomPayAmount(null);
    setPaymentNote('');
    setAdminFee('');
    setSyncAdminFeeToCashbook(true);
    setAdminFeeType('KELUAR');
    setIsPayModalOpen(true);
  };

  // Calculate calculated amount for selected months, taking into account partial payments/shortfall
  const selectedResident = residents.find((r) => r.id === selectedResidentId);
  const calculatedPayAmount = useMemo(() => {
    if (!selectedResident) return 0;
    if (customPayAmount !== null && customPayAmount >= 0) return customPayAmount;
    const yearPayments = getResidentPaymentsForYear(selectedResident, selectedYear);
    return selectedMonths.reduce((sum, m) => {
      const fullRate = getRateForMonth(selectedResident, m);
      const existingPayment = yearPayments[m];
      const existingAmount = existingPayment?.paid ? existingPayment.amount : 0;
      const shortfall = Math.max(0, fullRate - existingAmount);
      return sum + (shortfall > 0 ? shortfall : fullRate);
    }, 0);
  }, [selectedResident, selectedMonths, customPayAmount, selectedYear, profile]);

  // Submit payment
  const handleSubmitPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedResident || selectedMonths.length === 0) return;

    let attachmentName = undefined;
    let attachmentUrl = undefined;

    const today = getTodayJakarta();
    
    // Generate receipt number based on input date (DDMM) and houseNo
    const [yStr, mStr, dStr] = today.split('-');
    const dd = dStr;
    const mm = mStr;
    const baseReceiptNo = `KW-${dd}${mm}-${selectedResident.houseNo}`;

    // Scan for existing payments in the system across all years to assign a unique sequence suffix if paid on the same day
    const existingReceiptNumbers = new Set<string>();
    residents.forEach((r) => {
      if (r.payments) {
        Object.values(r.payments).forEach((p) => {
          if (p && p.receiptNo) {
            existingReceiptNumbers.add(p.receiptNo);
          }
        });
      }
      if (r.paymentsByYear) {
        Object.values(r.paymentsByYear).forEach((ym) => {
          Object.values(ym || {}).forEach((p) => {
            if (p && p.receiptNo) {
              existingReceiptNumbers.add(p.receiptNo);
            }
          });
        });
      }
    });

    let receiptNo = baseReceiptNo;
    let counter = 1;
    while (existingReceiptNumbers.has(receiptNo)) {
      counter++;
      receiptNo = `${baseReceiptNo}-${counter}`;
    }

    const duesDescription = `Iuran warga No. ${selectedResident.houseNo} (${selectedResident.name}) - Bulan ${selectedMonths.join(', ')} ${selectedYear}`;

    if (formFile) {
      try {
        setIsUploadingDrive(true);
        setUploadStatus('Memeriksa akun Google...');
        let token = getAccessToken();

        if (!token) {
          setUploadStatus('Menghubungkan akun Google...');
          try {
            const res = await googleSignIn();
            token = res?.accessToken || null;
            if (token) setIsDriveConnected(true);
          } catch (signInErr) {
            console.warn('Google sign-in skipped:', signInErr);
          }
        }

        const formattedFileName = formatAttachmentFileName(today, duesDescription, formFile.name);

        if (token) {
          setUploadStatus('Mengunggah bukti ke Google Drive...');
          const driveRes = await uploadFileToGoogleDrive(token, formFile, formattedFileName);
          attachmentName = driveRes.name || formattedFileName;
          attachmentUrl = driveRes.webViewLink;
        } else {
          attachmentName = formattedFileName;
          if (formFile.size < 650 * 1024) {
            attachmentUrl = await readFileAsDataUrl(formFile);
          } else {
            attachmentUrl = URL.createObjectURL(formFile);
          }
        }
      } catch (err: unknown) {
        console.error('Drive upload error:', err);
        const formattedFileName = formatAttachmentFileName(today, duesDescription, formFile.name);
        attachmentName = formattedFileName;
        if (formFile.size < 650 * 1024) {
          attachmentUrl = await readFileAsDataUrl(formFile);
        } else {
          attachmentUrl = URL.createObjectURL(formFile);
        }
      } finally {
        setIsUploadingDrive(false);
        setUploadStatus('');
      }
    }

    const updated = residents.map((r) => {
      if (r.id !== selectedResident.id) return r;

      const newPayments = { ...getResidentPaymentsForYear(r, selectedYear) };
      const numericAdminFee = typeof adminFee === 'number' ? adminFee : Number(adminFee) || 0;

      // Sort selected months chronologically
      const sortedSelectedMonths = [...selectedMonths].sort((a, b) => MONTHS.indexOf(a) - MONTHS.indexOf(b));

      // Calculate the shortfall for each of the selected months
      const monthShortfalls = sortedSelectedMonths.map((m) => {
        const rate = getRateForMonth(r, m);
        const existing = newPayments[m];
        const existingAmount = existing?.paid ? existing.amount : 0;
        const shortfall = Math.max(0, rate - existingAmount);
        return {
          month: m,
          rate,
          existingAmount,
          shortfall,
        };
      });

      const totalShortfall = monthShortfalls.reduce((sum, item) => sum + item.shortfall, 0);

      // Distribute calculatedPayAmount chronologically
      let remaining = calculatedPayAmount;

      monthShortfalls.forEach((item, index) => {
        let allocated = 0;

        if (totalShortfall === 0) {
          // If already fully paid (totalShortfall = 0), fall back to dividing evenly
          allocated = Math.round(calculatedPayAmount / sortedSelectedMonths.length);
        } else if (index === monthShortfalls.length - 1) {
          // Last selected month gets the remaining portion to avoid rounding issues
          allocated = remaining;
        } else {
          // Fill shortfall for this month
          if (remaining >= item.shortfall) {
            allocated = item.shortfall;
          } else {
            allocated = remaining;
          }
        }

        remaining = Math.max(0, remaining - allocated);
        const totalAmountForMonth = item.existingAmount + allocated;

        const existing = newPayments[item.month];
        const paymentNoteValue = paymentNote 
          ? (existing?.note ? `${existing.note}; ${paymentNote}` : paymentNote)
          : item.existingAmount > 0 
          ? `Pelunasan cicilan (sebelumnya titip ${formatRupiah(item.existingAmount)})`
          : null;

        newPayments[item.month] = {
          paid: totalAmountForMonth > 0,
          amount: totalAmountForMonth,
          paidAt: today,
          receiptNo,
          paymentMethod,
          adminFee: numericAdminFee > 0 ? numericAdminFee : undefined,
          note: paymentNoteValue !== null ? paymentNoteValue : undefined,
        };
      });

      const recalculatedArrears = calculateArrearsForResident(r, newPayments, cutoffMonth, selectedYear);

      return updateResidentPaymentsForYear(
        {
          ...r,
          arrearsAmount: recalculatedArrears,
          arrearsStatusText: recalculatedArrears === 0 ? 'LUNAS' : formatRupiah(recalculatedArrears),
        },
        selectedYear,
        newPayments
      );
    });

    onUpdateResidents(updated);

    // Optionally sync into Cashbook as MASUK transaction
    if (syncToCashbook) {
      const txPayload: Omit<CashTransaction, 'id'> = {
        date: today,
        type: 'MASUK',
        category: 'Iuran Warga',
        description: `Iuran warga No. ${selectedResident.houseNo} (${selectedResident.name}) - Bulan ${selectedMonths.join(', ')} ${selectedYear}`,
        amount: calculatedPayAmount,
        recordedBy: profile.treasurerName || 'Bendahara RT',
        receiptNumber: receiptNo,
      };

      if (attachmentName !== undefined) {
        txPayload.attachmentName = attachmentName;
      }
      if (attachmentUrl !== undefined) {
        txPayload.attachmentUrl = attachmentUrl;
      }

      onAddTransaction(txPayload);
    }

    // Sync Biaya Admin (Opsional) ke Buku Kas
    const numericAdminFee = typeof adminFee === 'number' ? adminFee : Number(adminFee) || 0;
    if (numericAdminFee > 0 && syncAdminFeeToCashbook) {
      const adminTxPayload: Omit<CashTransaction, 'id'> = {
        date: today,
        type: adminFeeType,
        category: 'Biaya Bank / Administrasi',
        description:
          adminFeeType === 'KELUAR'
            ? `Biaya Admin Bank/Transaksi - Iuran No. ${selectedResident.houseNo} (${selectedResident.name}) - ${receiptNo}`
            : `Biaya Admin Tambahan Warga - Iuran No. ${selectedResident.houseNo} (${selectedResident.name}) - ${receiptNo}`,
        amount: numericAdminFee,
        recordedBy: profile.treasurerName || 'Bendahara RT',
        receiptNumber: `ADM-${receiptNo.replace(/^KW-/, '')}`,
      };

      // Jeda singkat agar timestamp ID unik di Firebase
      setTimeout(() => {
        onAddTransaction(adminTxPayload);
      }, 80);
    }

    setIsPayModalOpen(false);
    setFormFile(null);
    setAdminFee('');

    // Open receipt modal right away
    onViewReceipt(
      selectedResident,
      selectedMonths,
      calculatedPayAmount,
      paymentMethod,
      receiptNo,
      today,
      numericAdminFee > 0 ? numericAdminFee : undefined,
      selectedYear
    );
  };

  // Open Edit or Add Resident Modal
  const handleOpenResidentModal = (res?: Resident) => {
    setEditingResident(res || null);
    setIsResidentModalOpen(true);
  };

  const handleSaveResident = (data: Partial<Resident>) => {
    if (editingResident) {
      const updated = residents.map((r) =>
        r.id === editingResident.id
          ? {
              ...r,
              ...data,
            }
          : r
      );
      onUpdateResidents(updated);
    } else {
      const newRes: Resident = {
        id: `res-${Date.now()}`,
        houseNo: data.houseNo || '00',
        name: data.name || 'Warga Baru',
        isVacant: data.isVacant || false,
        arrearsAmount: data.arrearsAmount || 0,
        arrearsStatusText: data.arrearsAmount === 0 ? 'LUNAS' : formatRupiah(data.arrearsAmount || 0),
        customMonthlyRate: data.customMonthlyRate,
        customRateReason: data.customRateReason,
        phone: data.phone,
        nik: data.nik,
        kkNumber: data.kkNumber,
        spouseName: data.spouseName,
        spouseNik: data.spouseNik,
        children: data.children || [],
        otherFamilyMembers: data.otherFamilyMembers || [],
        houseStatus: data.houseStatus || 'Milik Sendiri',
        totalOccupants: data.totalOccupants || 1,
        notes: data.notes,
        payments: {},
      };
      onUpdateResidents([...residents, newRes]);
    }
  };

  const handleDeleteResident = (id: string, name: string) => {
    if (window.confirm(`Hapus data rumah/warga ${name}? Tindakan ini tidak dapat dibatalkan.`)) {
      onUpdateResidents(residents.filter((r) => r.id !== id));
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Banner: Rekening Mandiri RT matching User's Google Sheet */}
      <div className="bg-gradient-to-r from-amber-50 via-orange-50/40 to-white p-4 sm:p-5 rounded-2xl border border-amber-200/80 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start sm:items-center gap-3.5">
          <div className="w-16 h-11 sm:h-12 rounded-xl bg-white border border-slate-200/90 p-1 flex items-center justify-center shrink-0 shadow-2xs overflow-hidden">
            <img
              src="https://blob.cloudcomputing.id/images/49f2ba7c-d5b8-48dc-887e-252ce3a27865/bank-mandiri-logo-l-min.jpg"
              alt="Bank Mandiri"
              className="w-full h-full object-contain"
              loading="lazy"
            />
          </div>
          <div>
            <span className="text-xs text-slate-600 font-medium block">
              Pembayaran Iuran RT dapat dilakukan melalui transfer ke nomor rekening Bendahara berikut:
            </span>
            <div className="flex flex-wrap items-center gap-2 mt-0.5">
              <div className="inline-flex items-center gap-1.5 bg-white px-2.5 py-0.5 rounded-lg border border-slate-200 shadow-2xs">
                <span className="font-mono text-sm sm:text-base font-extrabold text-slate-900 tracking-wider">
                  {profile.bankAccountNo || '1030013542580'}
                </span>
                <button
                  type="button"
                  onClick={handleCopyBankNo}
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-slate-100 hover:bg-emerald-50 text-slate-600 hover:text-emerald-700 rounded text-[11px] font-semibold transition-colors cursor-pointer border border-slate-200"
                  title="Salin nomor rekening ke clipboard"
                >
                  {copiedBankNo ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                      <span className="text-emerald-600 font-bold">Tersalin!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5 text-slate-500" />
                      <span>Salin</span>
                    </>
                  )}
                </button>
              </div>
              <span className="text-xs font-bold text-slate-800">
                atas nama <span className="text-blue-900 font-extrabold">{profile.bankAccountHolder || profile.treasurerName || 'Bendahara RT'}</span>
              </span>
            </div>
            <p className="text-[11px] text-amber-800 italic mt-1">
              * {profile.bankTransferNote || 'Sertakan Nama dan Nomor Rumah pada Keterangan pada saat transfer'}
            </p>
          </div>
        </div>

        <div className="shrink-0 flex items-center gap-2 self-start md:self-center">
          <div className="px-4 py-2.5 bg-gradient-to-br from-emerald-950 via-slate-900 to-black border border-emerald-800/60 text-white rounded-xl shadow-xs">
            <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-300/90 block">
              SALDO KAS RT
            </span>
            <span className="text-lg font-extrabold font-mono text-emerald-400">
              {formatRupiah(balance)}
            </span>
          </div>
        </div>
      </div>

      {/* Self-Healing / Data Synchronization Banner */}
      {healingSummary.healedCount > 0 && (
        <div className="bg-gradient-to-r from-amber-50 to-orange-50 border-l-4 border-amber-500 p-4 rounded-xl shadow-xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 animate-fade-in">
          <div className="flex items-start gap-3">
            <div className="p-2 bg-amber-100 text-amber-800 rounded-lg shrink-0 mt-0.5 sm:mt-0">
              <AlertTriangle className="w-5 h-5 text-amber-700" />
            </div>
            <div>
              <h4 className="font-bold text-xs sm:text-sm text-slate-900 leading-tight">
                Sinkronisasi Pembayaran Diperlukan ({healingSummary.healedCount} Rekod)
              </h4>
              <p className="text-[11px] text-slate-600 mt-1">
                Terdapat {healingSummary.healedCount} transaksi pembayaran iuran di Buku Kas yang belum tercatat pada daftar Iuran Warga (karena kendala penulisan database sebelumnya).
              </p>
            </div>
          </div>
          {isAdmin ? (
            <button
              type="button"
              disabled={isSelfHealingSyncing}
              onClick={async () => {
                try {
                  setIsSelfHealingSyncing(true);
                  await onUpdateResidents(healingSummary.healedResidents);
                  alert(`Berhasil menyelaraskan ${healingSummary.healedCount} pembayaran iuran warga secara aman!`);
                } catch (err) {
                  alert("Gagal melakukan sinkronisasi: " + (err instanceof Error ? err.message : String(err)));
                } finally {
                  setIsSelfHealingSyncing(false);
                }
              }}
              className="w-full sm:w-auto shrink-0 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer shadow-xs"
            >
              <RotateCcw className={`w-3.5 h-3.5 ${isSelfHealingSyncing ? 'animate-spin' : ''}`} />
              <span>{isSelfHealingSyncing ? 'Menyinkronkan...' : 'Sinkronkan & Amankan Data'}</span>
            </button>
          ) : (
            <div className="text-[11px] font-semibold text-amber-800 bg-amber-100/50 px-2.5 py-1 rounded-lg border border-amber-200">
              Menunggu Pengurus menyelaraskan...
            </div>
          )}
        </div>
      )}

      {activeDuesTab === 'MONTHLY' ? (
        <>
          {/* Top Statistic Highlights */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs min-w-0 overflow-hidden">
              <div className="flex items-center justify-between text-slate-500 mb-1 gap-1">
                <span className="text-xs font-semibold uppercase tracking-wider truncate">Total Rumah</span>
                <Home className="w-4 h-4 text-slate-400 shrink-0" />
              </div>
              <div className="text-xl sm:text-2xl font-bold text-slate-900 font-mono truncate">
                {stats.totalHouses} <span className="text-xs font-normal text-slate-500">Rumah</span>
              </div>
              <div className="text-[11px] text-slate-500 mt-1 flex items-center gap-1.5 truncate">
                <span className="text-emerald-600 font-semibold">{stats.totalHouses - stats.vacantCount} Terisi</span>
                <span>•</span>
                <span className="text-slate-400">{stats.vacantCount} Kosong</span>
              </div>
            </div>

            <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs min-w-0 overflow-hidden">
              <div className="flex items-center justify-between text-slate-500 mb-1 gap-1">
                <span className="text-xs font-semibold uppercase tracking-wider truncate">Iuran Terkumpul</span>
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              </div>
              <div className="text-lg sm:text-xl lg:text-2xl font-bold text-emerald-700 font-mono tracking-tight truncate" title={formatRupiah(stats.totalCollected)}>
                {formatRupiah(stats.totalCollected)}
              </div>
              <div className="text-[11px] text-emerald-600 font-medium mt-1 truncate">
                {selectedYear === currentYearStr ? `Tahun ${selectedYear} Berjalan` : `Buku Iuran Tahun ${selectedYear}`}
              </div>
            </div>

            <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs min-w-0 overflow-hidden">
              <div className="flex items-center justify-between text-slate-500 mb-1 gap-1">
                <span className="text-xs font-semibold uppercase tracking-wider truncate">Total Tunggakan</span>
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              </div>
              <div className="text-lg sm:text-xl lg:text-2xl font-bold text-amber-700 font-mono tracking-tight truncate" title={formatRupiah(stats.totalArrears)}>
                {formatRupiah(stats.totalArrears)}
              </div>
              <div className="text-[11px] text-amber-600 font-medium mt-1 truncate" title={Number(selectedYear) > 2026 ? `Akumulasi tunggakan 2026 s.d. ${cutoffMonth} ${selectedYear}` : `Tunggakan s.d. ${cutoffMonth} ${selectedYear}`}>
                {stats.nunggakCount} Rumah Menunggak ({Number(selectedYear) > 2026 ? `2026 s.d. ${cutoffMonth}` : `s.d. ${cutoffMonth}`})
              </div>
            </div>

            <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs min-w-0 overflow-hidden">
              <div className="flex items-center justify-between text-slate-500 mb-1 gap-1">
                <span className="text-xs font-semibold uppercase tracking-wider truncate">Kepatuhan Warga</span>
                <span className="text-xs font-bold text-indigo-600 font-mono shrink-0">{stats.complianceRate}%</span>
              </div>
              <div className="text-xl sm:text-2xl font-bold text-indigo-700 font-mono truncate">
                {stats.lunasCount} <span className="text-xs font-normal text-slate-500">LUNAS</span>
              </div>
              <div className="w-full bg-slate-100 rounded-full h-1.5 mt-2 overflow-hidden">
                <div
                  className="bg-indigo-600 h-1.5 rounded-full transition-all duration-500"
                  style={{ width: `${stats.complianceRate}%` }}
                ></div>
              </div>
            </div>
          </div>

          {/* Unified Card: Tarif & Tahun Buku + Cek Tunggakan + Filter, Pencarian & Cetak PDF */}
          <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden divide-y divide-slate-200/80">
            {/* Row 1: Official Tariff Notice & Tahun Buku Selector */}
            <div className="bg-slate-900 text-white p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-emerald-500/20 text-emerald-400 rounded-xl shrink-0">
                  <Info className="w-4 h-4" />
                </div>
                <div>
                  <p className="font-semibold text-slate-200 text-sm">Tarif Iuran Rutin Bulanan Warga (Tahun {selectedYear})</p>
                  <p className="text-slate-400 mt-0.5">
                    {(() => {
                      const janRate = getBaseRateForMonth('Januari', profile, selectedYear);
                      const junRate = getBaseRateForMonth('Juni', profile, selectedYear);
                      const decRate = getBaseRateForMonth('Desember', profile, selectedYear);
                      if (janRate === junRate && junRate === decRate) {
                        return (
                          <>
                            • <strong>Tarif Umum {selectedYear}:</strong> Rp {(janRate / 1000).toLocaleString('id-ID')}k / bulan (Januari - Desember)
                          </>
                        );
                      }
                      return (
                        <>
                          • <strong>Tarif Umum {selectedYear}:</strong> Rp {(janRate / 1000).toLocaleString('id-ID')}k (Jan-Mei) &amp; Rp {(junRate / 1000).toLocaleString('id-ID')}k (Jun-Des)
                        </>
                      );
                    })()}
                    {profile.defaultMonthlyRate ? ` / Default Rp ${(profile.defaultMonthlyRate / 1000).toLocaleString('id-ID')}k` : ''}
                  </p>
                </div>
              </div>

              <div className="inline-flex items-center gap-2 bg-slate-800/90 px-3 py-2 rounded-xl border border-slate-700/80 self-start sm:self-center shrink-0">
                <Calendar className="w-4 h-4 text-emerald-400 shrink-0" />
                <span className="text-xs font-semibold text-slate-300 whitespace-nowrap">Tahun Buku:</span>
                <select
                  value={selectedYear}
                  onChange={(e) => handleYearChange(e.target.value)}
                  className="bg-slate-900 border border-emerald-500/50 rounded-lg px-2.5 py-1 text-xs font-extrabold text-emerald-300 focus:outline-hidden focus:ring-2 focus:ring-emerald-400 cursor-pointer"
                  title="Pilih tahun pembukuan iuran warga"
                >
                  {availableYears.map((yr) => (
                    <option key={yr} value={yr} className="bg-slate-900 text-white">
                      Tahun {yr}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Row 2: Quick Resident Arrears Lookup */}
            <div className="bg-emerald-50/50 p-3.5 sm:px-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-emerald-100 text-emerald-800 rounded-xl shrink-0">
                  <Search className="w-4 h-4 text-emerald-700" />
                </div>
                <div>
                  <h3 className="font-bold text-xs sm:text-sm text-slate-900 leading-tight">
                    Cek Data Tunggakan Anda di sini !!
                  </h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Pilih nomor rumah &amp; nama warga untuk melihat rincian akumulasi tunggakan ({Number(selectedYear) > 2026 ? `2026 s.d. ${cutoffMonth} ${selectedYear}` : `s.d. ${cutoffMonth} ${selectedYear}`})
                  </p>
                </div>
              </div>

              <div className="relative w-full sm:w-80 shrink-0">
                <select
                  value=""
                  onChange={(e) => {
                    const resId = e.target.value;
                    if (resId) {
                      const found = residents.find((r) => r.id === resId);
                      if (found) {
                        setSelectedArrearsResident(found);
                      }
                    }
                  }}
                  className="w-full pl-3.5 pr-8 py-2 bg-white hover:bg-emerald-50/70 border border-emerald-300 rounded-xl text-xs font-bold text-emerald-950 focus:outline-hidden focus:ring-2 focus:ring-emerald-500 cursor-pointer transition-colors shadow-2xs"
                >
                  <option value="" disabled>
                    Klik untuk cari data anda!
                  </option>
                  {residents
                    .slice()
                    .sort((a, b) => a.houseNo.localeCompare(b.houseNo, undefined, { numeric: true }))
                    .map((r) => (
                      <option key={r.id} value={r.id}>
                        No. {r.houseNo} - {r.name} {r.isVacant ? '(Rumah Kosong)' : ''}
                      </option>
                    ))}
                </select>
              </div>
            </div>

            {/* Row 3: Filter Pills, Search & Print PDF */}
            <div className="p-3.5 sm:px-4 flex flex-col md:flex-row items-center justify-between gap-3">
              {/* Filter Pills */}
              <div className="flex items-center gap-1.5 w-full md:w-auto overflow-x-auto pb-1 md:pb-0">
                <button
                  onClick={() => setFilterTab('ALL')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                    filterTab === 'ALL'
                      ? 'bg-slate-900 text-white shadow-2xs'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  Semua Rumah ({residents.length})
                </button>
                <button
                  onClick={() => setFilterTab('LUNAS')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                    filterTab === 'LUNAS'
                      ? 'bg-emerald-600 text-white shadow-2xs'
                      : 'text-emerald-700 hover:bg-emerald-50'
                  }`}
                >
                  Lunas ({stats.lunasCount})
                </button>
                <button
                  onClick={() => setFilterTab('NUNGGAK')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                    filterTab === 'NUNGGAK'
                      ? 'bg-amber-600 text-white shadow-2xs'
                      : 'text-amber-700 hover:bg-amber-50'
                  }`}
                >
                  Menunggak ({stats.nunggakCount})
                </button>
                <button
                  onClick={() => setFilterTab('KOSONG')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                    filterTab === 'KOSONG'
                      ? 'bg-slate-600 text-white shadow-2xs'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  Rumah Kosong ({stats.vacantCount})
                </button>
              </div>

              {/* Search & Print actions */}
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full md:w-auto">
                <div className="relative w-full md:w-64">
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Cari no. rumah / nama warga..."
                    className="w-full pl-9 pr-3.5 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 placeholder:text-slate-400 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 transition-colors"
                  />
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                </div>
                <button
                  type="button"
                  onClick={handlePrintTable}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 bg-rose-600 hover:bg-rose-500 active:bg-rose-700 text-white font-semibold text-xs rounded-xl transition-colors shadow-2xs border border-rose-700 cursor-pointer whitespace-nowrap"
                  title="Cetak tabel rekap iuran ke PDF/Kertas"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Cetak PDF</span>
                </button>
              </div>
            </div>
          </div>

      {/* Main Dues Table (Exact matrix matching user CSV) */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
        <div className="bg-emerald-50/90 border-b border-emerald-200 px-3 py-2 text-[11px] text-emerald-900 flex items-center justify-between sm:hidden font-semibold">
          <div className="flex items-center gap-1.5">
            <Info className="w-4 h-4 shrink-0 text-emerald-700 animate-pulse" />
            <span>Geser tabel ke samping (kiri/kanan) untuk melihat bulan lainnya ↔</span>
          </div>
        </div>
        <div className="overflow-x-auto max-h-[650px] overflow-y-auto">
          <table className="w-full text-left text-xs border-collapse min-w-[1200px]">
            <thead>
              <tr className="bg-emerald-600 text-white font-bold border-b border-emerald-500 select-none text-[11px]">
                <th className="py-3 px-3 w-16 text-center border-r border-emerald-500 sticky top-0 left-0 z-20 bg-emerald-600 shadow-[1px_0_0_0_#10b981]">NO. RMH</th>
                <th className="py-3 px-3.5 min-w-[150px] border-r border-emerald-500 sticky top-0 left-16 z-20 bg-emerald-600 shadow-[1px_0_0_0_#10b981]">NAMA WARGA</th>
                <th className="py-2.5 px-3 min-w-[160px] border-r border-emerald-500 sticky top-0 z-10 bg-emerald-600">
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="font-bold text-white uppercase tracking-tight">
                      TUNGGAKAN Sd. {getMonthAbbr(cutoffMonth)}
                    </span>
                    <select
                      value={cutoffMonth}
                      onChange={(e) => setCutoffMonth(e.target.value as MonthKey)}
                      title="Pilih batas bulan perhitungan tunggakan"
                      className="text-[10px] font-normal py-0.5 px-1.5 bg-emerald-700 border border-emerald-500 rounded text-white hover:bg-emerald-800 focus:outline-hidden cursor-pointer"
                    >
                      {MONTHS.map((m) => (
                        <option key={m} value={m} className="bg-emerald-800 text-white">
                          Sd. {getMonthAbbr(m)}
                        </option>
                      ))}
                    </select>
                  </div>
                </th>
                {MONTHS.map((m) => (
                  <th
                    key={m}
                    className="py-3 px-2 text-center min-w-[80px] border-r border-emerald-500 last:border-r-0 sticky top-0 z-10 bg-emerald-600"
                  >
                    <span className="block text-white">{m.slice(0, 3)}</span>
                    <span className="block text-[9px] font-normal text-emerald-200">
                      {Math.round(getBaseRateForMonth(m, profile, selectedYear) / 1000)}k
                    </span>
                  </th>
                ))}
                <th className="py-3 px-3.5 text-right min-w-[110px] border-l border-emerald-500 sticky top-0 z-10 bg-emerald-600 text-white">
                  TOTAL BAYAR
                </th>
                {isAdmin && <th className="py-3 px-3 text-center w-24 sticky top-0 z-10 bg-emerald-600 text-white">AKSI</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-normal">
              {filteredResidents.length === 0 ? (
                <tr>
                  <td colSpan={16} className="py-12 text-center text-slate-400">
                    Tidak ada data warga yang cocok dengan pencarian.
                  </td>
                </tr>
              ) : (
                filteredResidents.map((r, idx) => {
                  let totalPaid = 0;
                  const yearPayments = getResidentPaymentsForYear(r, selectedYear);
                  const arrearsSummary = getCumulativeArrearsSummary(r, profile, cutoffMonth, selectedYear, {
                    year: selectedYear,
                    payments: yearPayments,
                  });
                  const currentArrears = arrearsSummary.totalArrears;
                  return (
                    <tr
                      key={r.id}
                      className={`hover:bg-slate-50/80 transition-colors ${
                        r.isVacant ? 'bg-slate-50/50 text-slate-400' : ''
                      }`}
                    >
                      {/* House Number (Sticky Left for Mobile) */}
                      <td className="py-2.5 px-3 text-center font-mono font-bold text-slate-900 border-r border-slate-100 sticky left-0 z-10 bg-white group-hover:bg-slate-50 shadow-[1px_0_0_0_#f1f5f9]">
                        {r.houseNo}
                      </td>

                      {/* Resident Name (Sticky Left for Mobile) */}
                      <td className="py-2.5 px-3.5 border-r border-slate-100 font-medium sticky left-16 z-10 bg-white group-hover:bg-slate-50 shadow-[1px_0_0_0_#f1f5f9]">
                        <div className="flex items-center justify-between gap-1.5 flex-wrap">
                          <span className={r.isVacant ? 'italic text-slate-400' : 'text-slate-800'}>
                            {r.name}
                          </span>
                          <div className="flex items-center gap-1 flex-wrap">
                            {r.customMonthlyRate !== undefined && r.customMonthlyRate > 0 ? (
                              <span 
                                className="px-1.5 py-0.5 text-[9px] font-mono bg-purple-100 text-purple-800 border border-purple-300 rounded font-bold shadow-2xs"
                                title={r.customRateReason ? `Tarif Khusus: ${r.customRateReason} (Rp ${r.customMonthlyRate.toLocaleString('id-ID')}/bln)` : `Tarif Khusus: Rp ${r.customMonthlyRate.toLocaleString('id-ID')}/bln`}
                              >
                                Khusus Rp{(r.customMonthlyRate / 1000).toLocaleString('id-ID')}k
                              </span>
                            ) : r.discountAmount && r.discountAmount > 0 ? (
                              <span 
                                className="px-1.5 py-0.2 text-[9px] font-mono bg-amber-50 text-amber-800 border border-amber-300 rounded font-bold"
                                title={r.discountReason ? `Diskon: ${r.discountReason}` : 'Mendapat Potongan Diskon Iuran'}
                              >
                                Diskon -Rp{(r.discountAmount / 1000).toLocaleString('id-ID')}k
                              </span>
                            ) : null}
                          </div>
                        </div>
                      </td>

                      {/* Arrears Status */}
                      <td className="py-2.5 px-3 border-r border-slate-100">
                        {r.isVacant ? (
                          <span className="text-slate-400 text-center block">-</span>
                        ) : currentArrears === 0 ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">
                            <Check className="w-3 h-3" />
                            <span>LUNAS</span>
                          </span>
                        ) : (
                          <div className="flex flex-col items-start gap-0.5">
                            <button
                              type="button"
                              onClick={() => setSelectedArrearsResident(r)}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 hover:bg-amber-200 text-amber-800 font-mono transition-colors cursor-pointer"
                              title="Klik untuk melihat rincian bulan tunggakan"
                            >
                              {formatRupiah(currentArrears)}
                            </button>
                            {arrearsSummary.priorYearsArrears > 0 && (
                              <span className="text-[9px] text-amber-700 font-medium pl-1">
                                Termasuk th lalu: {formatRupiah(arrearsSummary.priorYearsArrears)}
                              </span>
                            )}
                          </div>
                        )}
                      </td>

                      {/* Month Matrix (Jan - Des) */}
                      {MONTHS.map((m) => {
                        const payment = yearPayments[m];
                        const rate = getRateForMonth(r, m);
                        const isPartial = payment?.paid && payment.amount < rate;
                        const shortfall = rate - (payment?.amount || 0);

                        if (payment?.paid) {
                          totalPaid += payment.amount;
                        }

                        return (
                          <td
                            key={m}
                            className="py-1.5 px-1.5 text-center border-r border-slate-100 font-mono text-[11px]"
                          >
                            {r.isVacant ? (
                              <span className="text-slate-300">-</span>
                            ) : payment?.paid ? (
                              <div
                                className={`w-full py-1 px-1 rounded border flex flex-col items-center justify-center transition-all ${
                                  isPartial
                                    ? 'bg-amber-50 text-amber-900 border-amber-300 shadow-2xs'
                                    : payment.isCorrected
                                    ? 'bg-amber-50/70 text-amber-900 border-amber-200'
                                    : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                }`}
                                title={
                                  isPartial
                                    ? `Cicil/Titip: Terbayar Rp${payment.amount.toLocaleString()} dari Rp${rate.toLocaleString()} (Kurang Rp${shortfall.toLocaleString()})`
                                    : `Lunas Rp${payment.amount.toLocaleString()}`
                                }
                              >
                                <div className="flex items-center gap-0.5">
                                  <span className="font-semibold text-[10px]">
                                    Rp{(payment.amount / 1000).toFixed(0)}k
                                  </span>
                                  {isPartial ? (
                                    <span
                                      className="text-[8px] font-bold text-amber-700 bg-amber-200/80 px-1 py-0.2 rounded font-sans leading-none"
                                      title={`Kurang Rp${shortfall.toLocaleString()}`}
                                    >
                                      Cicil
                                    </span>
                                  ) : payment.isCorrected ? (
                                    <span
                                      className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0"
                                      title={`Pernah dikoreksi: ${payment.correctionNote || ''}`}
                                    ></span>
                                  ) : null}
                                </div>
                                <div className="flex items-center gap-1 mt-0.5">
                                  <button
                                    onClick={() => {
                                      const monthIdx = String(MONTHS.indexOf(m) + 1).padStart(2, '0');
                                      onViewReceipt(
                                        r,
                                        [m],
                                        payment.amount,
                                        payment.paymentMethod || 'Tunai',
                                        payment.receiptNo || 'KW-AUTO',
                                        payment.paidAt || `${selectedYear}-${monthIdx}-01`,
                                        payment.adminFee,
                                        selectedYear
                                      );
                                    }}
                                    title="Lihat kuitansi"
                                    className="p-0.5 text-emerald-700 hover:text-emerald-950 hover:bg-emerald-100 rounded transition-colors cursor-pointer"
                                  >
                                    <Receipt className="w-2.5 h-2.5" />
                                  </button>

                                  {/* If partial, show quick button to pay remainder */}
                                  {isAdmin && isPartial && (
                                    <button
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleOpenPayModal(r, m);
                                      }}
                                      title={`Masukkan pelunasan kekurangan ${m} (Kurang Rp${shortfall.toLocaleString()})`}
                                      className="p-0.5 text-emerald-700 hover:text-emerald-900 hover:bg-emerald-200/60 rounded transition-colors cursor-pointer font-bold text-[10px]"
                                    >
                                      +
                                    </button>
                                  )}

                                  {isAdmin && (
                                    <button
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleOpenCorrectionModal(r, m);
                                      }}
                                      title={`Koreksi / batalkan iuran ${m} ${selectedYear}`}
                                      className="p-0.5 text-amber-600 hover:text-amber-900 hover:bg-amber-100 rounded transition-colors cursor-pointer"
                                    >
                                      <RotateCcw className="w-2.5 h-2.5" />
                                    </button>
                                  )}
                                </div>
                              </div>
                            ) : isAdmin ? (
                              <button
                                onClick={() => handleOpenPayModal(r, m)}
                                title={`Catat bayar ${m} ${selectedYear}`}
                                className="w-full py-1 text-slate-300 hover:text-emerald-700 hover:bg-emerald-50/50 rounded transition-colors text-center cursor-pointer"
                              >
                                +
                              </button>
                            ) : (
                              <span className="text-slate-300">-</span>
                            )}
                          </td>
                        );
                      })}

                      {/* Total Paid */}
                      <td className="py-2.5 px-3.5 text-right font-mono font-bold text-slate-800 border-l border-slate-100 bg-slate-50/30">
                        {r.isVacant ? '-' : formatRupiah(totalPaid)}
                      </td>

                      {/* Actions for Admin */}
                      {isAdmin && (
                        <td className="py-2 px-2 text-center">
                          <div className="flex items-center justify-center gap-1">
                            {!r.isVacant && (
                              <>
                                <button
                                  onClick={() => handleOpenPayModal(r)}
                                  title="Catat pembayaran iuran"
                                  className="p-1 text-emerald-600 hover:bg-emerald-50 rounded cursor-pointer"
                                >
                                  <CreditCard className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  onClick={() => handleOpenCorrectionModal(r)}
                                  title="Koreksi / Batalkan Pembayaran Rumah Ini"
                                  className="p-1 text-amber-600 hover:bg-amber-50 rounded cursor-pointer"
                                >
                                  <RotateCcw className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                            <button
                              onClick={() => handleOpenResidentModal(r)}
                              title="Edit data rumah/warga"
                              className="p-1 text-slate-500 hover:bg-slate-100 rounded cursor-pointer"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => handleDeleteResident(r.id, r.name)}
                              title="Hapus data"
                              className="p-1 text-rose-500 hover:bg-rose-50 rounded cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Table footer count */}
        <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-200 text-xs text-slate-500 flex items-center justify-between">
          <span>
            Menampilkan <strong>{filteredResidents.length}</strong> dari total {residents.length} rumah
          </span>
          <span className="text-slate-400">
            Klik nomor nominal iuran hijau untuk melihat Kuitansi Digital RT
          </span>
        </div>
      </div>
    </>
      ) : (
        <IncidentalDuesView
          residents={residents}
          isAdmin={isAdmin}
          profile={profile}
          onAddTransaction={onAddTransaction}
          incidentalPrograms={incidentalPrograms}
          onSaveIncidentalProgram={onSaveIncidentalProgram}
          onDeleteIncidentalProgram={onDeleteIncidentalProgram}
        />
      )}

      {/* QUICK PAYMENT MODAL (for Admin) */}
      {isPayModalOpen && selectedResident && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="relative w-full max-w-lg max-h-[90vh] flex flex-col bg-white rounded-2xl shadow-2xl overflow-hidden animate-in fade-in zoom-in duration-200">
            <div className="flex items-center justify-between px-6 py-4 bg-slate-900 text-white shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-emerald-500/20 text-emerald-400 rounded-lg">
                  <CreditCard className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-semibold text-base">Catat Pembayaran Iuran ({selectedYear})</h3>
                  <p className="text-xs text-slate-400">
                    No. Rumah {selectedResident.houseNo} • {selectedResident.name}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setIsPayModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSubmitPayment} className="p-6 space-y-4 overflow-y-auto flex-1 text-xs">
              {/* Select Resident if needed */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Pilih Warga / Rumah
                </label>
                <select
                  value={selectedResidentId}
                  onChange={(e) => {
                    setSelectedResidentId(e.target.value);
                    setSelectedMonths([]);
                  }}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs text-slate-800 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
                >
                  {residents
                    .filter((r) => !r.isVacant)
                    .map((r) => {
                      const yp = getResidentPaymentsForYear(r, selectedYear);
                      const dynamicArrears = calculateArrearsForResident(r, yp, cutoffMonth, selectedYear);
                      return (
                        <option key={r.id} value={r.id}>
                          No. {r.houseNo} — {r.name} ({dynamicArrears === 0 ? 'LUNAS' : `Tunggakan: ${formatRupiah(dynamicArrears)}`})
                        </option>
                      );
                    })}
                </select>
              </div>

              {(() => {
                const payArrearsSummary = getCumulativeArrearsSummary(selectedResident, profile, cutoffMonth, selectedYear);
                if (payArrearsSummary.priorYearsArrears <= 0) return null;
                const priorItems = payArrearsSummary.items.filter((i) => i.year !== selectedYear);
                const firstPrior = priorItems[0];
                return (
                  <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl space-y-1.5 text-[11px] text-amber-900">
                    <div className="font-bold flex items-center justify-between gap-2">
                      <span>Tunggakan Tahun Sebelumnya: {formatRupiah(payArrearsSummary.priorYearsArrears)}</span>
                      {firstPrior && (
                        <button
                          type="button"
                          onClick={() => {
                            handleYearChange(firstPrior.year);
                            handleOpenPayModal(selectedResident, firstPrior.month);
                          }}
                          className="px-2 py-0.5 bg-amber-600 hover:bg-amber-700 text-white rounded-md font-bold text-[10px] cursor-pointer shrink-0"
                        >
                          Bayar Th {firstPrior.year} Dulu
                        </button>
                      )}
                    </div>
                    <p className="text-[10px] text-amber-800 leading-relaxed">
                      Belum lunas: {priorItems.map((i) => i.label).join(', ')}
                    </p>
                  </div>
                );
              })()}

              {/* Month Selection */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Pilih Bulan yang Dibayar (Tahun {selectedYear})
                </label>
                <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                  {MONTHS.map((m) => {
                    const selectedResPayments = getResidentPaymentsForYear(selectedResident, selectedYear);
                    const payment = selectedResPayments[m];
                    const rate = getRateForMonth(selectedResident, m);
                    const existingAmount = payment?.paid ? payment.amount : 0;
                    const isFullyPaid = existingAmount >= rate;
                    const isPartial = payment?.paid && existingAmount > 0 && existingAmount < rate;
                    const shortfall = Math.max(0, rate - existingAmount);
                    const isChecked = selectedMonths.includes(m);

                    return (
                      <button
                        key={m}
                        type="button"
                        onClick={() => {
                          if (isFullyPaid) return;
                          if (isChecked) {
                            setSelectedMonths(selectedMonths.filter((x) => x !== m));
                          } else {
                            setSelectedMonths([...selectedMonths, m]);
                          }
                        }}
                        disabled={isFullyPaid}
                        className={`p-2 rounded-xl text-xs font-medium border text-left transition-all ${
                          isFullyPaid
                            ? 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed'
                            : isChecked
                            ? 'bg-emerald-600 text-white border-emerald-600 shadow-2xs font-semibold cursor-pointer'
                            : isPartial
                            ? 'bg-amber-50/90 text-amber-900 border-amber-300 hover:border-amber-400 cursor-pointer'
                            : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300 cursor-pointer'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-semibold">{m}</span>
                          {isFullyPaid ? (
                            <Check className="w-3 h-3 text-slate-400" />
                          ) : isPartial ? (
                            <span className="text-[9px] font-bold px-1 py-0.2 bg-amber-200 text-amber-800 rounded">
                              Cicil
                            </span>
                          ) : null}
                        </div>
                        <div
                          className={`text-[10px] mt-0.5 font-mono ${
                            isChecked
                              ? 'text-emerald-100'
                              : isPartial
                              ? 'text-amber-700 font-bold'
                              : 'text-slate-400'
                          }`}
                        >
                          {isFullyPaid
                            ? 'Sudah Lunas'
                            : isPartial
                            ? `Titip Rp${(existingAmount / 1000).toFixed(0)}k (Kurang Rp${(shortfall / 1000).toFixed(0)}k)`
                            : `Rp${rate / 1000}rb`}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Payment Method */}
              <div className="grid grid-cols-3 gap-2">
                {(['Tunai', 'Transfer Bank', 'QRIS RT'] as const).map((method) => (
                  <button
                    key={method}
                    type="button"
                    onClick={() => setPaymentMethod(method)}
                    className={`py-2 px-3 text-xs font-semibold rounded-xl border text-center transition-colors cursor-pointer ${
                      paymentMethod === method
                        ? 'bg-slate-900 text-white border-slate-900 shadow-2xs'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {method}
                  </button>
                ))}
              </div>

              {/* Total Calculation Display */}
              <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3.5 flex items-center justify-between">
                <div>
                  <span className="text-xs text-emerald-800 font-medium block">
                    Total Yang Diterima ({selectedMonths.length} Bulan):
                  </span>
                  <span className="text-lg font-bold text-emerald-900 font-mono">
                    {formatRupiah(calculatedPayAmount)}
                  </span>
                </div>
                <div className="text-right">
                  <label className="text-[10px] text-emerald-700 block">Ubah nominal khusus?</label>
                  <CurrencyInput
                    value={customPayAmount !== null ? customPayAmount : ''}
                    placeholder="Contoh: 140.000"
                    onChange={(val) => setCustomPayAmount(val > 0 ? val : null)}
                    className="w-32 px-2 py-1 bg-white border border-emerald-300 rounded-lg text-xs text-slate-900 font-mono text-right font-semibold"
                  />
                </div>
              </div>

              {/* Note / Remarks */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Catatan Kuitansi (Opsional)
                </label>
                <input
                  type="text"
                  value={paymentNote}
                  onChange={(e) => setPaymentNote(e.target.value)}
                  placeholder="Contoh: Titip lewat Pak Bambang / Transfer BCA"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs text-slate-800 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              {/* Upload Bukti File Foto / PDF */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-semibold text-slate-700">
                    Upload Bukti Transfer / Kwitansi (Foto / PDF) - Opsional
                  </label>
                  {isDriveConnected ? (
                    <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full font-medium border border-emerald-200">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                      Google Drive Terhubung
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={handleConnectGoogleDrive}
                      className="inline-flex items-center gap-1 text-[11px] text-blue-600 hover:text-blue-800 font-semibold cursor-pointer underline hover:no-underline"
                    >
                      + Hubungkan Google Drive
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="file"
                    accept="image/*,application/pdf"
                    onChange={(e) => setFormFile(e.target.files?.[0] || null)}
                    className="w-full px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-xl text-xs text-slate-700 file:mr-3 file:py-1 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-emerald-50 file:text-emerald-700 hover:file:bg-emerald-100 cursor-pointer"
                  />
                </div>
                {formFile && (
                  <p className="text-[11px] text-emerald-700 font-medium mt-1">
                    Terpilih: <strong>{formFile.name}</strong>{' '}
                    {isDriveConnected
                      ? '(Akan diunggah ke Google Drive)'
                      : '(Akan disimpan langsung)'}
                  </p>
                )}
                <p className="text-[10px] text-slate-400 mt-1">
                  {isDriveConnected
                    ? 'File akan otomatis diunggah dan disimpan ke folder "Bukti Kas & Iuran RT" di Google Drive Anda.'
                    : 'Untuk menyimpan bukti permanen ke Google Drive, silakan klik "+ Hubungkan Google Drive".'}
                </p>
              </div>

              {/* Biaya Admin (Opsional) */}
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <div>
                    <label className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                      <span>Biaya Admin (Opsional)</span>
                      <span className="text-[10px] text-slate-500 font-normal">(Transfer / Bank / QRIS)</span>
                    </label>
                    <p className="text-[10px] text-slate-400 mt-0.5">
                      Tambahkan biaya admin transaksi jika ada (misal BI-Fast, transfer beda bank, dsb.)
                    </p>
                  </div>
                  {adminFee !== '' && Number(adminFee) > 0 && (
                    <span className="text-xs font-mono font-bold text-amber-800 bg-amber-100 border border-amber-300 px-2 py-0.5 rounded-md">
                      {formatRupiah(Number(adminFee))}
                    </span>
                  )}
                </div>

                <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-center">
                  <div className="flex-1">
                    <CurrencyInput
                      value={adminFee}
                      onChange={(val) => setAdminFee(val > 0 ? val : '')}
                      prefix="Rp"
                      placeholder="0 (Contoh: 2.500)"
                      className="w-full pr-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs text-slate-800 font-mono focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>

                  {/* Preset Buttons */}
                  <div className="flex items-center gap-1 shrink-0">
                    {[
                      { label: '+2.500', val: 2500, title: 'BI-Fast Rp 2.500' },
                      { label: '+6.500', val: 6500, title: 'Antar Bank Rp 6.500' },
                      { label: '+1.000', val: 1000, title: 'Biaya Rp 1.000' },
                    ].map((preset) => (
                      <button
                        key={preset.val}
                        type="button"
                        onClick={() => setAdminFee(adminFee === preset.val ? '' : preset.val)}
                        className={`px-2 py-1 text-[11px] font-semibold rounded-lg border transition-colors cursor-pointer ${
                          adminFee === preset.val
                            ? 'bg-amber-100 border-amber-400 text-amber-900 shadow-2xs'
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                        }`}
                        title={preset.title}
                      >
                        {preset.label}
                      </button>
                    ))}
                    {adminFee !== '' && (
                      <button
                        type="button"
                        onClick={() => setAdminFee('')}
                        className="px-2 py-1 text-[11px] text-rose-600 hover:bg-rose-50 border border-transparent rounded-lg cursor-pointer font-medium"
                        title="Hapus Biaya Admin"
                      >
                        Reset
                      </button>
                    )}
                  </div>
                </div>

                {/* Sync Biaya Admin Options */}
                {adminFee !== '' && Number(adminFee) > 0 && (
                  <div className="pt-2 border-t border-slate-200 space-y-2">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={syncAdminFeeToCashbook}
                        onChange={(e) => setSyncAdminFeeToCashbook(e.target.checked)}
                        className="rounded text-emerald-600 focus:ring-emerald-500 w-4 h-4 cursor-pointer"
                      />
                      <span className="text-xs font-semibold text-slate-800 select-none">
                        Sinkronkan Biaya Admin ke Buku Kas
                      </span>
                    </label>

                    {syncAdminFeeToCashbook && (
                      <div className="pl-6 space-y-1.5 text-[11px]">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-slate-500 font-medium">Catat di Buku Kas sebagai:</span>
                          <div className="inline-flex rounded-lg border border-slate-300 overflow-hidden text-[11px] shadow-3xs">
                            <button
                              type="button"
                              onClick={() => setAdminFeeType('KELUAR')}
                              className={`px-2.5 py-1 font-bold transition-colors cursor-pointer ${
                                adminFeeType === 'KELUAR'
                                  ? 'bg-rose-600 text-white'
                                  : 'bg-white text-slate-600 hover:bg-slate-100'
                              }`}
                            >
                              Pengeluaran (Biaya Bank)
                            </button>
                            <button
                              type="button"
                              onClick={() => setAdminFeeType('MASUK')}
                              className={`px-2.5 py-1 font-bold transition-colors cursor-pointer ${
                                adminFeeType === 'MASUK'
                                  ? 'bg-emerald-600 text-white'
                                  : 'bg-white text-slate-600 hover:bg-slate-100'
                              }`}
                            >
                              Pemasukan (Admin Tambahan)
                            </button>
                          </div>
                        </div>
                        <p className="text-[10px] text-slate-500 italic">
                          {adminFeeType === 'KELUAR'
                            ? '• Akan otomatis dicatat di Buku Kas sebagai Pengeluaran dengan kategori "Biaya Bank / Administrasi".'
                            : '• Akan otomatis dicatat di Buku Kas sebagai Pemasukan dengan kategori "Biaya Bank / Administrasi".'}
                        </p>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Checkbox: Auto-sync to Cashbook */}
              <label className="flex items-center gap-2 p-2.5 bg-slate-50 rounded-xl border border-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={syncToCashbook}
                  onChange={(e) => setSyncToCashbook(e.target.checked)}
                  className="rounded text-emerald-600 focus:ring-emerald-500 w-4 h-4 cursor-pointer"
                />
                <span className="text-xs text-slate-700 font-medium select-none">
                  Otomatis catat ke Buku Kas Masuk (Pemasukan RT)
                </span>
              </label>

              {/* Actions */}
              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setIsPayModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={selectedMonths.length === 0 || isUploadingDrive}
                  className={`px-5 py-2.5 text-xs font-semibold text-white rounded-xl shadow-xs transition-colors cursor-pointer flex items-center gap-2 ${
                    selectedMonths.length === 0
                      ? 'bg-slate-300 cursor-not-allowed'
                      : 'bg-emerald-600 hover:bg-emerald-700'
                  }`}
                >
                  {isUploadingDrive ? (
                    <>
                      <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      <span>{uploadStatus || 'Mengunggah...'}</span>
                    </>
                  ) : (
                    <span>Simpan & Terbitkan Kuitansi</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* COMPREHENSIVE EDIT / ADD RESIDENT MODAL */}
      <ResidentFormModal
        isOpen={isResidentModalOpen}
        onClose={() => setIsResidentModalOpen(false)}
        resident={editingResident}
        profile={profile}
        year={selectedYear}
        onSave={handleSaveResident}
      />

      {/* PAYMENT CORRECTION / VOID MODAL */}
      <PaymentCorrectionModal
        isOpen={isCorrectionModalOpen}
        onClose={() => setIsCorrectionModalOpen(false)}
        resident={correctionResident}
        initialMonth={correctionInitialMonth}
        year={selectedYear}
        profile={profile}
        onApplyCorrection={handleApplyCorrection}
      />

      {/* MODAL: INFORMASI DETAIL TUNGGAKAN / STATUS LUNAS */}
      {selectedArrearsResident && (() => {
        const arrearsSummary = getCumulativeArrearsSummary(
          selectedArrearsResident,
          profile,
          cutoffMonth,
          selectedYear
        );
        const totalArrears = arrearsSummary.totalArrears;
        const unpaidMonths = arrearsSummary.items;

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-200">
            <div className="relative w-full max-w-lg bg-white rounded-2xl shadow-2xl overflow-hidden border border-slate-200 max-h-[90vh] flex flex-col">
              {/* Modal Header */}
              <div className="flex items-center justify-between px-5 py-4 bg-slate-900 text-white shrink-0">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 bg-emerald-500/20 text-emerald-400 rounded-xl">
                    <CreditCard className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-bold text-base leading-tight">
                      Informasi Detail Tunggakan
                    </h3>
                    <p className="text-xs text-slate-300">
                      Rumah No. {selectedArrearsResident.houseNo} • {selectedArrearsResident.name}
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => setSelectedArrearsResident(null)}
                  className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Modal Body */}
              <div className="p-5 overflow-y-auto space-y-4 text-xs">
                {totalArrears > 0 ? (
                  <>
                    {/* WRAPPER FOR IMAGE CAPTURE */}
                    <div id="arrears-card-to-capture" className="p-4 bg-white border border-slate-200 rounded-2xl space-y-3.5 shadow-xs">
                      {/* Header Slip Tagihan */}
                      <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                        <div>
                          <span className="text-[10px] font-extrabold text-emerald-700 tracking-wider uppercase block">
                            Kartu Tagihan
                          </span>
                          <h4 className="font-bold text-slate-800 text-xs uppercase leading-tight">
                            {getCleanRtRwTitle(profile)}
                          </h4>
                        </div>
                        <span className="px-2 py-0.5 text-[9px] font-bold bg-amber-100 text-amber-800 rounded">
                          PENGINGAT PEMBAYARAN
                        </span>
                      </div>

                      {/* Data Resident */}
                      <div className="grid grid-cols-2 gap-2 text-[11px] bg-slate-50 p-2.5 rounded-xl border border-slate-100 font-semibold text-slate-800">
                        <div>
                          <div className="text-[9px] text-slate-400 font-bold uppercase">Nama Warga</div>
                          <div className="text-slate-900">{selectedArrearsResident.name}</div>
                        </div>
                        <div>
                          <div className="text-[9px] text-slate-400 font-bold uppercase">No. Rumah</div>
                          <div className="text-slate-900">Rumah No. {selectedArrearsResident.houseNo}</div>
                        </div>
                      </div>

                      {/* Summary Card */}
                      <div className="p-3.5 bg-amber-50/70 border border-amber-200 rounded-xl text-center space-y-1">
                        <span className="text-[9px] font-extrabold text-amber-900 uppercase tracking-wider block">
                          TOTAL TUNGGAKAN ({Number(selectedYear) > 2026 ? `AKUMULASI 2026 S.D. ${cutoffMonth.toUpperCase()} ${selectedYear}` : `S.D. ${cutoffMonth.toUpperCase()} ${selectedYear}`})
                        </span>
                        <div className="text-xl font-black text-amber-700 font-mono">
                          {formatRupiah(totalArrears)}
                        </div>
                        <span className="px-2 py-0.5 text-[9px] font-bold bg-amber-200/80 text-amber-900 rounded-md inline-block">
                          {unpaidMonths.length} Bulan Belum Lunas
                        </span>
                        {arrearsSummary.priorYearsArrears > 0 && (
                          <div className="text-[10px] text-amber-900 pt-1 border-t border-amber-200/70 mt-1.5 flex items-center justify-center gap-3 flex-wrap">
                            <span>Tahun Sebelumnya: <strong>{formatRupiah(arrearsSummary.priorYearsArrears)}</strong></span>
                            <span>•</span>
                            <span>Tahun {selectedYear}: <strong>{formatRupiah(arrearsSummary.currentYearArrears)}</strong></span>
                          </div>
                        )}
                      </div>

                      {/* Rincian Bulan */}
                      <div className="space-y-1">
                        <div className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                          Rincian Bulan Belum Dibayar:
                        </div>
                        <div className="border border-slate-200 rounded-lg overflow-hidden divide-y divide-slate-100 text-[11px]">
                          {unpaidMonths.map((item) => (
                            <div key={`${item.year}-${item.month}`} className="px-2.5 py-1.5 flex items-center justify-between gap-2 bg-slate-50/30">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-semibold text-slate-800">{item.label}</span>
                                {item.year !== selectedYear && (
                                  <span className="px-1.5 py-0.2 text-[9px] font-bold bg-amber-100 text-amber-800 rounded">
                                    Th {item.year}
                                  </span>
                                )}
                                {item.paid > 0 && (
                                  <span className="text-[9px] text-slate-500">
                                    (Sudah cicil {formatRupiah(item.paid)})
                                  </span>
                                )}
                              </div>
                              <span className="font-mono font-bold text-amber-700 shrink-0">{formatRupiah(item.arrears)}</span>
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* Rekening Transfer */}
                      <div className="p-3 bg-slate-900 text-white rounded-xl space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-[9px] text-emerald-400 uppercase font-bold tracking-wider">
                            Penyaluran Transfer Iuran:
                          </span>
                          <span className="text-[9px] text-slate-300 font-bold bg-slate-800 px-2 py-0.5 rounded">
                            {profile.bankName || 'Mandiri'}
                          </span>
                        </div>
                        <div className="p-2.5 bg-slate-800 rounded-lg border border-slate-700 flex items-center justify-between gap-2">
                          <div>
                            <div className="text-[10px] text-slate-400">Nomor Rekening Bendahara:</div>
                            <div className="font-mono font-extrabold text-sm text-emerald-300 tracking-wider">
                              {profile.bankAccountNo || '1030013542580'}
                            </div>
                            <div className="text-[10px] text-slate-300">
                              a.n {profile.bankAccountHolder || profile.treasurerName || 'Bendahara RT'}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={handleCopyBankNo}
                            className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-500 active:bg-emerald-700 text-white rounded-lg text-[11px] font-bold transition-colors cursor-pointer shrink-0 border border-emerald-500"
                          >
                            {copiedBankNo ? 'Tersalin!' : 'Salin'}
                          </button>
                        </div>
                      </div>

                      <div className="text-[9px] text-slate-400 italic text-center">
                        * Harap lampirkan bukti transfer saat melakukan konfirmasi.
                      </div>
                    </div>

                    {isAdmin && unpaidMonths.length > 0 && (
                      <div className="flex flex-wrap items-center justify-between gap-2 p-3 bg-emerald-50/70 border border-emerald-200 rounded-xl">
                        <span className="text-[11px] font-semibold text-emerald-950">
                          Catat pelunasan mulai {unpaidMonths[0].label}:
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            const firstUnpaid = unpaidMonths[0];
                            setSelectedArrearsResident(null);
                            if (firstUnpaid.year !== selectedYear) {
                              handleYearChange(firstUnpaid.year);
                            }
                            handleOpenPayModal(selectedArrearsResident, firstUnpaid.month);
                          }}
                          className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[11px] font-bold transition-colors cursor-pointer"
                        >
                          Bayar Tunggakan ({unpaidMonths[0].year})
                        </button>
                      </div>
                    )}

                    {/* Community Appeal & Instructions */}
                    <div className="p-3.5 bg-blue-50 border border-blue-200 rounded-xl text-blue-900 text-xs leading-relaxed space-y-1.5">
                      <div className="font-bold flex items-center gap-1.5 text-blue-950">
                        <ShieldCheck className="w-4 h-4 text-blue-700 shrink-0" />
                        <span>Pentingnya Iuran Untuk Lingkungan Kita</span>
                      </div>
                      <p>
                        Mohon untuk dapat <strong>segera melakukan pembayaran iuran warga</strong>, karena kas RT ini digunakan secara penuh untuk kepentingan bersama dalam menjaga <strong>keamanan (siskamling), kebersihan lingkungan, penerangan jalan</strong>, serta operasional warga RT {profile.rtNumber} / RW {profile.rwNumber} Desa {profile.subdistrict}.
                      </p>
                    </div>

                    {/* WhatsApp Confirmation Link to Treasurer */}
                    {(() => {
                      const treasurerOfficer = profile.officers?.find((o) =>
                        o.role.toLowerCase().includes('bendahara') && (!o.endPeriod || o.endPeriod >= new Date().toISOString().slice(0, 10))
                      ) || profile.officers?.find((o) => o.role.toLowerCase().includes('bendahara'));

                      const treasurerName = treasurerOfficer?.name || profile.treasurerName || 'Bendahara RT';
                      const treasurerPhone = treasurerOfficer?.phone || '081399887766';

                      const formatWaPhone = (phoneStr: string) => {
                        let cleaned = phoneStr.replace(/\D/g, '');
                        if (cleaned.startsWith('0')) {
                          cleaned = '62' + cleaned.slice(1);
                        }
                        return cleaned || '6281399887766';
                      };

                      const waMessage =
                        `Yth. ${treasurerName},\n` +
                        `Saya *${selectedArrearsResident.name}* (Rumah No. *${selectedArrearsResident.houseNo}*) ingin melakukan konfirmasi pembayaran iuran RT.\n\n` +
                        `• Total Tunggakan: *${formatRupiah(totalArrears)}* (${Number(selectedYear) > 2026 ? `2026 s.d. ${cutoffMonth} ${selectedYear}` : `s.d. ${cutoffMonth} ${selectedYear}`})\n` +
                        `• Rincian Bulan: ${unpaidMonths.map((u) => u.label).join(', ')}\n\n` +
                        `Mohon verifikasi & catat pembayaran iuran kami. Terima kasih!`;

                      const waUrl = `https://api.whatsapp.com/send?phone=${formatWaPhone(treasurerPhone)}&text=${encodeURIComponent(waMessage)}`;

                      return (
                        <div className="p-4 bg-emerald-50 border border-emerald-300 rounded-xl space-y-2.5">
                          <div className="flex items-center justify-between">
                            <span className="font-bold text-xs text-emerald-950 flex items-center gap-1.5">
                              <MessageCircle className="w-4 h-4 text-emerald-600 shrink-0" />
                              <span>Konfirmasi Pembayaran via WhatsApp</span>
                            </span>
                            <span className="text-[10px] font-bold bg-emerald-200 text-emerald-900 px-2 py-0.5 rounded-full">
                              Bendahara RT
                            </span>
                          </div>
                          <p className="text-[11px] text-emerald-900 leading-relaxed">
                            Setelah melakukan transfer, silakan klik tombol di bawah ini untuk mengirimkan konfirmasi & bukti pembayaran langsung kepada Bendahara Pengurus RT (<strong>{treasurerName}</strong>).
                          </p>
                          <a
                            href={waUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 active:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs transition-all cursor-pointer border border-emerald-500 hover:shadow-md"
                          >
                            <svg className="w-4 h-4 fill-current shrink-0" viewBox="0 0 24 24">
                              <path d="M12.031 0C5.385 0 0 5.385 0 12.031c0 2.124.553 4.197 1.605 6.02L0 24l6.182-1.576a11.976 11.976 0 005.849 1.511h.005c6.645 0 12.03-5.385 12.03-12.031A11.97 11.97 0 0012.031 0zM12.03 21.942h-.004a9.932 9.932 0 01-5.063-1.385l-.363-.215-3.761.958.973-3.664-.236-.375a9.923 9.923 0 01-1.528-5.228C2.048 6.516 6.52 2.044 12.031 2.044c2.67 0 5.179 1.04 7.067 2.928 1.888 1.888 2.927 4.398 2.927 7.068-.001 5.512-4.474 9.902-9.995 9.902zm5.48-7.481c-.301-.15-1.782-.88-2.058-.98-.276-.1-.477-.15-.678.15-.201.3-.777.98-.953 1.18-.175.2-.351.226-.652.075-.301-.15-1.272-.469-2.423-1.5-1.152-1.028-1.928-2.298-2.154-2.686-.226-.388-.024-.598.126-.748.135-.135.301-.351.452-.527.15-.175.201-.301.301-.502.1-.201.05-.376-.025-.527-.075-.15-.678-1.631-.928-2.234-.244-.588-.493-.509-.678-.518-.175-.01-.376-.01-.577-.01s-.527.075-.803.376c-.276.301-1.054 1.03-1.054 2.51 0 1.48 1.08 2.91 1.23 3.11.15.2 2.124 3.243 5.145 4.548.718.311 1.279.497 1.716.638.721.229 1.377.197 1.896.115.578-.092 1.782-.728 2.033-1.431.251-.703.251-1.305.176-1.43-.075-.126-.276-.201-.577-.352z"/>
                            </svg>
                            <span>Konfirmasi WA ke Bendahara ({treasurerName})</span>
                          </a>
                        </div>
                      );
                    })()}
                  </>
                ) : (
                  /* Lunas Success Celebration */
                  <div className="py-6 text-center space-y-4">
                    <div className="w-16 h-16 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto shadow-xs border border-emerald-200">
                      <CheckCircle2 className="w-10 h-10" />
                    </div>
                    <div className="space-y-1.5 max-w-sm mx-auto">
                      <span className="inline-block px-3 py-1 bg-emerald-100 text-emerald-800 rounded-full text-xs font-bold uppercase tracking-wider">
                        Status: LUNAS
                      </span>
                      <h4 className="text-base sm:text-lg font-extrabold text-slate-900 pt-1">
                        Terima Kasih Telah Tertib Membayar!
                      </h4>
                      <p className="text-xs text-slate-600 leading-relaxed">
                        Terima kasih banyak kepada Bpk/Ibu <strong>{selectedArrearsResident.name}</strong> (Rumah No. {selectedArrearsResident.houseNo}) yang telah <strong>tertib dan selalu disiplin membayar iuran warga</strong> {Number(selectedYear) > 2026 ? `dari tahun 2026 s.d. ${cutoffMonth} ${selectedYear}` : `s.d. bulan ${cutoffMonth} ${selectedYear}`}.
                      </p>
                    </div>
                    <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-900 text-xs leading-relaxed text-left max-w-md mx-auto space-y-2">
                      <p className="font-bold flex items-center gap-1.5 text-emerald-950">
                        <ShieldCheck className="w-4 h-4 text-emerald-700" />
                        <span>Kontribusi Anda Sangat Berharga!</span>
                      </p>
                      <p className="text-[11px] text-emerald-800">
                        Kedisiplinan pembayaran iuran Anda sangat mendukung kelancaran operasional, kebersihan, penerangan, serta keamanan lingkungan tempat tinggal kita bersama di RT {profile.rtNumber} / RW {profile.rwNumber} Desa {profile.subdistrict}.
                      </p>
                    </div>

                    {/* WhatsApp Contact for Lunas Residents */}
                    {(() => {
                      const treasurerOfficer = profile.officers?.find((o) =>
                        o.role.toLowerCase().includes('bendahara') && (!o.endPeriod || o.endPeriod >= new Date().toISOString().slice(0, 10))
                      ) || profile.officers?.find((o) => o.role.toLowerCase().includes('bendahara'));

                      const treasurerName = treasurerOfficer?.name || profile.treasurerName || 'Bendahara RT';
                      const treasurerPhone = treasurerOfficer?.phone || '081399887766';

                      const formatWaPhone = (phoneStr: string) => {
                        let cleaned = phoneStr.replace(/\D/g, '');
                        if (cleaned.startsWith('0')) {
                          cleaned = '62' + cleaned.slice(1);
                        }
                        return cleaned || '6281399887766';
                      };

                      const waMessage =
                        `Yth. ${treasurerName},\n` +
                        `Saya *${selectedArrearsResident.name}* (Rumah No. *${selectedArrearsResident.houseNo}*).\n` +
                        `Status iuran warga kami terpantau LUNAS. Terima kasih!`;

                      const waUrl = `https://api.whatsapp.com/send?phone=${formatWaPhone(treasurerPhone)}&text=${encodeURIComponent(waMessage)}`;

                      return (
                        <div className="pt-2 max-w-md mx-auto">
                          <a
                            href={waUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center justify-center gap-2 px-4 py-2 bg-emerald-100 hover:bg-emerald-200 text-emerald-800 font-semibold text-xs rounded-xl transition-colors cursor-pointer border border-emerald-300"
                          >
                            <MessageCircle className="w-4 h-4 text-emerald-700" />
                            <span>Hubungi Bendahara RT ({treasurerName})</span>
                          </a>
                        </div>
                      );
                    })()}
                  </div>
                )}
              </div>

              {pdfShareNotice && totalArrears > 0 && (
                <div className="px-4 py-3 bg-emerald-50 border-t border-emerald-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-emerald-950 shrink-0">
                  <div className="space-y-0.5">
                    <p className="font-bold flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span>File PDF Tagihan Berhasil Dibuat ({pdfShareNotice.fileName})</span>
                    </p>
                    <p className="text-[11px] text-emerald-800">
                      File PDF telah diunduh ke perangkat Anda. Lampirkan file PDF tersebut pada chat WhatsApp warga.
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <a
                      href={pdfShareNotice.pdfUrl}
                      download={pdfShareNotice.fileName}
                      className="px-2.5 py-1.5 bg-white hover:bg-emerald-100 text-emerald-800 border border-emerald-300 rounded-lg font-semibold text-[11px]"
                    >
                      Unduh PDF
                    </a>
                    <a
                      href={pdfShareNotice.waUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-bold text-[11px]"
                    >
                      Buka WhatsApp
                    </a>
                  </div>
                </div>
              )}

              {/* Modal Footer */}
              <div className="p-4 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 shrink-0">
                <span className="text-[11px] text-slate-500 font-medium hidden sm:inline">
                  RT {profile.rtNumber} / RW {profile.rwNumber} Desa {profile.subdistrict}
                </span>
                <div className="flex items-center justify-end gap-2 w-full sm:w-auto">
                  {totalArrears > 0 && (
                    <button
                      type="button"
                      disabled={isSharing}
                      onClick={() => handleShareWhatsApp(selectedArrearsResident, arrearsSummary)}
                      className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-3.5 py-2.5 bg-emerald-600 hover:bg-emerald-500 active:bg-emerald-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white font-bold text-xs rounded-xl shadow-xs hover:shadow-md transition-all cursor-pointer border border-emerald-500"
                    >
                      <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24">
                        <path d="M12.031 0C5.385 0 0 5.385 0 12.031c0 2.124.553 4.197 1.605 6.02L0 24l6.182-1.576a11.976 11.976 0 005.849 1.511h.005c6.645 0 12.03-5.385 12.03-12.031A11.97 11.97 0 0012.031 0zM12.03 21.942h-.004a9.932 9.932 0 01-5.063-1.385l-.363-.215-3.761.958.973-3.664-.236-.375a9.923 9.923 0 01-1.528-5.228C2.048 6.516 6.52 2.044 12.031 2.044c2.67 0 5.179 1.04 7.067 2.928 1.888 1.888 2.927 4.398 2.927 7.068-.001 5.512-4.474 9.902-9.995 9.902zm5.48-7.481c-.301-.15-1.782-.88-2.058-.98-.276-.1-.477-.15-.678.15-.201.3-.777.98-.953 1.18-.175.2-.351.226-.652.075-.301-.15-1.272-.469-2.423-1.5-1.152-1.028-1.928-2.298-2.154-2.686-.226-.388-.024-.598.126-.748.135-.135.301-.351.452-.527.15-.175.201-.301.301-.502.1-.201.05-.376-.025-.527-.075-.15-.678-1.631-.928-2.234-.244-.588-.493-.509-.678-.518-.175-.01-.376-.01-.577-.01s-.527.075-.803.376c-.276.301-1.054 1.03-1.054 2.51 0 1.48 1.08 2.91 1.23 3.11.15.2 2.124 3.243 5.145 4.548.718.311 1.279.497 1.716.638.721.229 1.377.197 1.896.115.578-.092 1.782-.728 2.033-1.431.251-.703.251-1.305.176-1.43-.075-.126-.276-.201-.577-.352z"/>
                      </svg>
                      <span>{isSharing ? 'Membuat PDF...' : 'Kirim Pengingat WA (PDF)'}</span>
                    </button>
                  )}
                  <button
                    onClick={() => setSelectedArrearsResident(null)}
                    className="flex-1 sm:flex-initial px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs rounded-xl transition-colors cursor-pointer shadow-xs"
                  >
                    Tutup Informasi
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
