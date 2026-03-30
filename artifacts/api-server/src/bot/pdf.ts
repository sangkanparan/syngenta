import path from "path";
import fs from "fs";
import PdfTable from "pdfkit-table";
import type { Farmer } from "@workspace/db";
import { formatRupiah } from "./formatter.js";

const LOGO_PATH = path.join(process.cwd(), "assets", "syngenta-logo.png");
const BRAND_BLUE = "#1a237e";
const ACCENT_GREEN = "#2e7d32";
const LIGHT_ROW = "#eef2fb";

export async function generateLaporanPDF(
  farmers: Farmer[],
  area: string
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const margin = 40;
    const doc = new PdfTable({ margin, size: "A4" });
    const chunks: Buffer[] = [];

    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const pageWidth = doc.page.width - margin * 2;   // 515
    const tanggalCetak = new Date().toLocaleDateString("id-ID", {
      day: "numeric",
      month: "long",
      year: "numeric",
    });

    // ── KOP SURAT ────────────────────────────────────────────────────────────
    const headerTop = 30;
    const headerH   = 85;

    // Background putih dengan border bawah biru tebal
    doc
      .rect(margin, headerTop, pageWidth, headerH)
      .fillColor("#ffffff")
      .fill();

    // ── Logo (kiri) ──
    const logoW = 170;
    const logoH = 57;
    const logoX = margin + 4;
    const logoY = headerTop + (headerH - logoH) / 2;

    if (fs.existsSync(LOGO_PATH)) {
      doc.image(LOGO_PATH, logoX, logoY, { width: logoW, height: logoH });
    } else {
      // Fallback teks jika logo tidak ada
      doc
        .font("Helvetica-Bold")
        .fontSize(22)
        .fillColor(BRAND_BLUE)
        .text("SYNGENTA", logoX, logoY + 12, { width: logoW });
    }

    // Garis pembatas vertikal di antara logo dan teks judul
    doc
      .moveTo(margin + logoW + 14, headerTop + 12)
      .lineTo(margin + logoW + 14, headerTop + headerH - 12)
      .strokeColor("#cccccc")
      .lineWidth(1)
      .stroke();

    // ── Teks judul (kanan logo) ──
    const titleX = margin + logoW + 24;
    const titleW = pageWidth - logoW - 28;

    doc
      .font("Helvetica-Bold")
      .fontSize(13)
      .fillColor(BRAND_BLUE)
      .text("LAPORAN PEMBUKUAN LAPANGAN", titleX, headerTop + 18, {
        width: titleW,
        lineGap: 3,
      });

    doc
      .font("Helvetica")
      .fontSize(10)
      .fillColor("#444444")
      .text("PT Syngenta Indonesia", titleX, doc.y + 2, { width: titleW });

    // Garis bawah header — tebal biru
    doc
      .moveTo(margin, headerTop + headerH)
      .lineTo(margin + pageWidth, headerTop + headerH)
      .strokeColor(BRAND_BLUE)
      .lineWidth(3)
      .stroke();

    // Garis hijau tipis di bawah biru
    doc
      .moveTo(margin, headerTop + headerH + 3)
      .lineTo(margin + pageWidth, headerTop + headerH + 3)
      .strokeColor(ACCENT_GREEN)
      .lineWidth(1.5)
      .stroke();

    // ── INFO BARIS ───────────────────────────────────────────────────────────
    const infoY = headerTop + headerH + 14;
    const col = pageWidth / 3;

    const infoItems = [
      { label: "Area / Wilayah", value: area },
      { label: "Tanggal Cetak", value: tanggalCetak },
      { label: "Jumlah Petani", value: `${farmers.length} Orang` },
    ];

    infoItems.forEach((item, i) => {
      const x = margin + i * col;
      doc
        .font("Helvetica-Bold")
        .fontSize(8)
        .fillColor("#888888")
        .text(item.label.toUpperCase(), x, infoY, { width: col - 10 });
      doc
        .font("Helvetica-Bold")
        .fontSize(10)
        .fillColor(BRAND_BLUE)
        .text(item.value, x, infoY + 12, { width: col - 10 });
    });

    // Garis tipis bawah info
    doc
      .moveTo(margin, infoY + 30)
      .lineTo(margin + pageWidth, infoY + 30)
      .strokeColor("#dddddd")
      .lineWidth(0.8)
      .stroke();

    // ── TABEL ────────────────────────────────────────────────────────────────
    doc.y = infoY + 38;

    const totalPinjaman = farmers.reduce((sum, f) => sum + f.pinjaman, 0);

    const tableRows = farmers.map((f, idx) => [
      (idx + 1).toString(),
      f.nama,
      f.luasLahan,
      f.supportType,
      formatRupiah(f.pinjaman),
      new Date(f.createdAt).toLocaleDateString("id-ID", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
      }),
    ]);

    // Total lebar kolom = 515 = pageWidth (A4 - 2×margin)
    const table = {
      headers: [
        { label: "No",          width: 28,  align: "center", headerColor: BRAND_BLUE, headerOpacity: 1 },
        { label: "Nama Petani", width: 140, align: "left",   headerColor: BRAND_BLUE, headerOpacity: 1 },
        { label: "Luas Lahan",  width: 82,  align: "center", headerColor: BRAND_BLUE, headerOpacity: 1 },
        { label: "Suport",      width: 100, align: "center", headerColor: BRAND_BLUE, headerOpacity: 1 },
        { label: "Pinjaman",    width: 100, align: "right",  headerColor: BRAND_BLUE, headerOpacity: 1 },
        { label: "Tanggal",     width: 65,  align: "center", headerColor: BRAND_BLUE, headerOpacity: 1 },
      ],
      rows: tableRows,
    };

    (doc as any).table(table, {
      x: margin,                // paksa mulai dari margin kiri
      y: doc.y,
      prepareHeader: () => {
        doc.font("Helvetica-Bold").fontSize(9).fillColor("white");
      },
      prepareRow: (
        _row: string[],
        _indexColumn: number,
        indexRow: number,
        _rectRow: { x: number; y: number; width: number; height: number },
        _rectCell: { x: number; y: number; width: number; height: number }
      ) => {
        doc.font("Helvetica").fontSize(9).fillColor("#1a1a1a");
        return indexRow % 2 === 0 ? LIGHT_ROW : "#ffffff";
      },
    });

    // ── BARIS TOTAL ──────────────────────────────────────────────────────────
    doc.moveDown(0.4);
    const totalY = doc.y;
    const totalH = 26;

    doc
      .rect(margin, totalY, pageWidth, totalH)
      .fillColor(BRAND_BLUE)
      .fill();

    doc
      .fillColor("white")
      .font("Helvetica-Bold")
      .fontSize(10)
      .text("TOTAL PINJAMAN", margin + 10, totalY + 8, {
        width: pageWidth / 2,
        align: "left",
      });

    doc
      .text(formatRupiah(totalPinjaman), margin, totalY + 8, {
        width: pageWidth - 10,
        align: "right",
      });

    // ── FOOTER ───────────────────────────────────────────────────────────────
    doc.moveDown(2.5);
    doc
      .moveTo(margin, doc.y)
      .lineTo(margin + pageWidth, doc.y)
      .strokeColor("#eeeeee")
      .lineWidth(0.8)
      .stroke();

    doc.moveDown(0.4);
    doc
      .fillColor("#999999")
      .font("Helvetica")
      .fontSize(7.5)
      .text(
        `© ${new Date().getFullYear()} Dokumen ini dicetak secara otomatis oleh Sangkan Paran x Hokireceh | Dicetak pada: ${tanggalCetak}`,
        margin,
        doc.y,
        { width: pageWidth, align: "center" }
      );

    doc.end();
  });
}
