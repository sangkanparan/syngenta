import { Telegraf, Markup, Context } from "telegraf";
import { db, farmersTable } from "@workspace/db";
import type { Farmer } from "@workspace/db";
import { eq, desc } from "drizzle-orm";
import { logger } from "../lib/logger.js";
import { formatUang, formatLuasLahan, formatNama, formatRupiah } from "./formatter.js";
import { generateLaporanPDF } from "./pdf.js";
import type { FarmerSession } from "./session.js";

const sessions = new Map<number, FarmerSession>();
const PAGE_SIZE = 5;

function getSession(userId: number): FarmerSession {
  if (!sessions.has(userId)) sessions.set(userId, {});
  return sessions.get(userId)!;
}

function clearSession(userId: number) {
  sessions.set(userId, {});
}

// ── HELPER: Bangun teks + keyboard halaman Lihat Data ────────────────────────
function buildLihatDataPage(data: Farmer[], page: number) {
  const totalPages = Math.ceil(data.length / PAGE_SIZE);
  const start = page * PAGE_SIZE;
  const pageData = data.slice(start, start + PAGE_SIZE);

  let text = `📊 *DATA PETANI TERSIMPAN*\nTotal: ${data.length} petani | Halaman ${page + 1} dari ${totalPages}\n\n`;
  pageData.forEach((f, i) => {
    const tgl = new Date(f.createdAt).toLocaleDateString("id-ID", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
    text += `*${start + i + 1}. ${f.nama}*\n`;
    text += `   📐 Luas: ${f.luasLahan}\n`;
    text += `   🌱 Suport: ${f.supportType}\n`;
    text += `   💰 Pinjaman: ${formatRupiah(f.pinjaman)}\n`;
    text += `   📅 Tanggal: ${tgl}\n\n`;
  });

  const total = data.reduce((s, f) => s + f.pinjaman, 0);
  text += `💵 *TOTAL SEMUA: ${formatRupiah(total)}*`;

  const navRow: ReturnType<typeof Markup.button.callback>[] = [];
  if (page > 0) navRow.push(Markup.button.callback("◀️ Sebelumnya", `lihat_p_${page - 1}`));
  if (page < totalPages - 1) navRow.push(Markup.button.callback("Selanjutnya ▶️", `lihat_p_${page + 1}`));

  const keyboard = [];
  if (navRow.length > 0) keyboard.push(navRow);
  keyboard.push([
    Markup.button.callback("✏️ Edit Data", "edit_data"),
    Markup.button.callback("🖨️ Export Pilihan", "export_pilih"),
  ]);
  keyboard.push([Markup.button.callback("⬅️ Menu Utama", "back_menu")]);

  return { text, keyboard };
}

// ── HELPER: Bangun teks + keyboard Export Pilihan ────────────────────────────
function buildExportPilihKeyboard(data: Farmer[], selectedIds: number[]) {
  const jumlah = selectedIds.length;

  let text =
    `🖨️ *EXPORT PILIHAN*\n` +
    `Ketuk nama petani untuk memilih/batal pilih.\n` +
    `Terpilih: *${jumlah} dari ${data.length} petani*\n\n`;

  if (jumlah > 0) {
    const total = data
      .filter((f) => selectedIds.includes(f.id))
      .reduce((s, f) => s + f.pinjaman, 0);
    text += `💰 Total terpilih: *${formatRupiah(total)}*`;
  }

  const toggleButtons = data.map((f) => {
    const isSelected = selectedIds.includes(f.id);
    const icon = isSelected ? "✅" : "⬜";
    const label = `${icon} ${f.nama} — ${formatRupiah(f.pinjaman)}`;
    return [Markup.button.callback(label, `toggle_${f.id}`)];
  });

  const bottomRow = [];
  if (jumlah > 0) {
    bottomRow.push(
      Markup.button.callback(
        `🖨️ Cetak ${jumlah} Data Terpilih`,
        "cetak_pilihan"
      )
    );
  }

  const keyboard = [
    ...toggleButtons,
    ...(bottomRow.length ? [bottomRow] : []),
    [
      Markup.button.callback("✅ Pilih Semua", "pilih_semua"),
      Markup.button.callback("❌ Hapus Pilihan", "hapus_pilihan"),
    ],
    [Markup.button.callback("⬅️ Kembali", "back_menu")],
  ];

  return { text, keyboard };
}

export function createBot(token: string): Telegraf {
  const bot = new Telegraf(token);

  function mainMenu(ctx: Context) {
    return ctx.reply(
      "📋 *MENU UTAMA*\nSelamat datang di Bot Pembukuan Lapangan Syngenta.\nPilih menu di bawah ini:",
      {
        parse_mode: "Markdown",
        ...Markup.inlineKeyboard([
          [Markup.button.callback("📝 Input Data Baru", "input_baru")],
          [
            Markup.button.callback("📊 Lihat Data", "lihat_data"),
            Markup.button.callback("✏️ Edit Data", "edit_data"),
          ],
          [Markup.button.callback("🖨️ Cetak Semua (PDF)", "cetak_pdf")],
          [Markup.button.callback("🗑️ Hapus Semua Data Saya", "hapus_data")],
        ]),
      }
    );
  }

  // ── START & MENU ────────────────────────────────────────────────────────────
  bot.start((ctx) => {
    clearSession(ctx.from.id);
    return mainMenu(ctx);
  });

  bot.command("menu", (ctx) => {
    clearSession(ctx.from.id);
    return mainMenu(ctx);
  });

  // ── INPUT DATA BARU ─────────────────────────────────────────────────────────
  bot.action("input_baru", async (ctx) => {
    await ctx.answerCbQuery();
    clearSession(ctx.from!.id);
    const session = getSession(ctx.from!.id);
    session.step = "nama";
    await ctx.reply(
      "📝 *INPUT DATA BARU*\n\nLangkah 1 dari 5\n\n👤 Siapa *nama petaninya?*\n_(Bisa pakai Voice Note atau ketik langsung)_",
      { parse_mode: "Markdown" }
    );
  });

  // ── LIHAT DATA (halaman pertama) ────────────────────────────────────────────
  bot.action("lihat_data", async (ctx) => {
    await ctx.answerCbQuery();
    clearSession(ctx.from!.id);
    const userId = ctx.from!.id.toString();
    const data = await db
      .select()
      .from(farmersTable)
      .where(eq(farmersTable.telegramUserId, userId))
      .orderBy(desc(farmersTable.createdAt));

    if (data.length === 0) {
      await ctx.reply(
        "📭 Belum ada data tersimpan.\n\nGunakan menu *Input Data Baru* untuk menambahkan data petani.",
        {
          parse_mode: "Markdown",
          ...Markup.inlineKeyboard([[Markup.button.callback("⬅️ Kembali", "back_menu")]]),
        }
      );
      return;
    }

    const { text, keyboard } = buildLihatDataPage(data, 0);
    await ctx.reply(text, {
      parse_mode: "Markdown",
      ...Markup.inlineKeyboard(keyboard),
    });
  });

  // ── LIHAT DATA (paginasi — edit pesan yang sama) ────────────────────────────
  bot.action(/^lihat_p_(\d+)$/, async (ctx) => {
    await ctx.answerCbQuery();
    const page = parseInt(ctx.match[1]);
    const userId = ctx.from!.id.toString();
    const data = await db
      .select()
      .from(farmersTable)
      .where(eq(farmersTable.telegramUserId, userId))
      .orderBy(desc(farmersTable.createdAt));

    if (data.length === 0) return;

    const { text, keyboard } = buildLihatDataPage(data, page);
    await ctx.editMessageText(text, {
      parse_mode: "Markdown",
      ...Markup.inlineKeyboard(keyboard),
    });
  });

  // ── EXPORT PILIHAN (buka picker) ────────────────────────────────────────────
  bot.action("export_pilih", async (ctx) => {
    await ctx.answerCbQuery();
    const userId = ctx.from!.id.toString();
    const session = getSession(ctx.from!.id);
    session.selectedIds = [];

    const data = await db
      .select()
      .from(farmersTable)
      .where(eq(farmersTable.telegramUserId, userId))
      .orderBy(desc(farmersTable.createdAt))
      .limit(25);

    if (data.length === 0) {
      await ctx.reply("📭 Belum ada data.", {
        ...Markup.inlineKeyboard([[Markup.button.callback("⬅️ Kembali", "back_menu")]]),
      });
      return;
    }

    const { text, keyboard } = buildExportPilihKeyboard(data, []);
    await ctx.reply(text, {
      parse_mode: "Markdown",
      ...Markup.inlineKeyboard(keyboard),
    });
  });

  // ── TOGGLE SATU RECORD (edit pesan yang sama) ───────────────────────────────
  bot.action(/^toggle_(\d+)$/, async (ctx) => {
    await ctx.answerCbQuery();
    const farmerId = parseInt(ctx.match[1]);
    const userId = ctx.from!.id.toString();
    const session = getSession(ctx.from!.id);

    if (!session.selectedIds) session.selectedIds = [];

    const idx = session.selectedIds.indexOf(farmerId);
    if (idx === -1) {
      session.selectedIds.push(farmerId);
    } else {
      session.selectedIds.splice(idx, 1);
    }

    const data = await db
      .select()
      .from(farmersTable)
      .where(eq(farmersTable.telegramUserId, userId))
      .orderBy(desc(farmersTable.createdAt))
      .limit(25);

    const { text, keyboard } = buildExportPilihKeyboard(data, session.selectedIds);
    await ctx.editMessageText(text, {
      parse_mode: "Markdown",
      ...Markup.inlineKeyboard(keyboard),
    });
  });

  // ── PILIH SEMUA ─────────────────────────────────────────────────────────────
  bot.action("pilih_semua", async (ctx) => {
    await ctx.answerCbQuery();
    const userId = ctx.from!.id.toString();
    const session = getSession(ctx.from!.id);

    const data = await db
      .select()
      .from(farmersTable)
      .where(eq(farmersTable.telegramUserId, userId))
      .orderBy(desc(farmersTable.createdAt))
      .limit(25);

    session.selectedIds = data.map((f) => f.id);

    const { text, keyboard } = buildExportPilihKeyboard(data, session.selectedIds);
    await ctx.editMessageText(text, {
      parse_mode: "Markdown",
      ...Markup.inlineKeyboard(keyboard),
    });
  });

  // ── HAPUS SEMUA PILIHAN ─────────────────────────────────────────────────────
  bot.action("hapus_pilihan", async (ctx) => {
    await ctx.answerCbQuery();
    const userId = ctx.from!.id.toString();
    const session = getSession(ctx.from!.id);
    session.selectedIds = [];

    const data = await db
      .select()
      .from(farmersTable)
      .where(eq(farmersTable.telegramUserId, userId))
      .orderBy(desc(farmersTable.createdAt))
      .limit(25);

    const { text, keyboard } = buildExportPilihKeyboard(data, []);
    await ctx.editMessageText(text, {
      parse_mode: "Markdown",
      ...Markup.inlineKeyboard(keyboard),
    });
  });

  // ── CETAK PILIHAN (PDF hanya data terpilih) ─────────────────────────────────
  bot.action("cetak_pilihan", async (ctx) => {
    await ctx.answerCbQuery();
    const session = getSession(ctx.from!.id);
    const selectedIds = session.selectedIds ?? [];

    if (selectedIds.length === 0) {
      await ctx.reply("⚠️ Belum ada data yang dipilih.");
      return;
    }

    const waitMsg = await ctx.reply(
      `⏳ Membuat PDF untuk *${selectedIds.length} petani terpilih*...`,
      { parse_mode: "Markdown" }
    );

    try {
      // Ambil hanya data yang dipilih, pertahankan urutan pilihan
      const data = await db
        .select()
        .from(farmersTable)
        .where(eq(farmersTable.telegramUserId, ctx.from!.id.toString()))
        .orderBy(desc(farmersTable.createdAt));

      const filtered = data.filter((f) => selectedIds.includes(f.id));

      if (filtered.length === 0) {
        await ctx.reply("❌ Data tidak ditemukan.");
        return;
      }

      const area = filtered[0]?.area ?? "Wilayah Umum";
      const pdfBuffer = await generateLaporanPDF(filtered, area);
      const total = filtered.reduce((s, f) => s + f.pinjaman, 0);
      const filename = `Laporan_Pilihan_${new Date().toISOString().slice(0, 10)}.pdf`;

      await ctx.replyWithDocument(
        { source: pdfBuffer, filename },
        {
          caption:
            `📄 *Laporan Export Pilihan*\n` +
            `👥 Petani: ${filtered.length} orang\n` +
            `💰 Total Pinjaman: *${formatRupiah(total)}*`,
          parse_mode: "Markdown",
          ...Markup.inlineKeyboard([
            [Markup.button.callback("🔄 Pilih Lagi", "export_pilih")],
            [Markup.button.callback("⬅️ Menu Utama", "back_menu")],
          ]),
        }
      );

      await ctx.telegram.deleteMessage(ctx.chat!.id, waitMsg.message_id);
      session.selectedIds = [];
    } catch (err) {
      logger.error({ err }, "Gagal membuat PDF pilihan");
      await ctx.reply("❌ Gagal membuat PDF. Coba lagi nanti.");
    }
  });

  // ── CETAK SEMUA PDF ─────────────────────────────────────────────────────────
  bot.action("cetak_pdf", async (ctx) => {
    await ctx.answerCbQuery();
    const userId = ctx.from!.id.toString();
    const data = await db
      .select()
      .from(farmersTable)
      .where(eq(farmersTable.telegramUserId, userId))
      .orderBy(desc(farmersTable.createdAt));

    if (data.length === 0) {
      await ctx.reply(
        "📭 Belum ada data untuk dicetak.\n\nMasukkan data petani terlebih dahulu.",
        {
          parse_mode: "Markdown",
          ...Markup.inlineKeyboard([[Markup.button.callback("⬅️ Kembali", "back_menu")]]),
        }
      );
      return;
    }

    const waitMsg = await ctx.reply(
      `⏳ Membuat PDF untuk *${data.length} petani*, mohon tunggu...`,
      { parse_mode: "Markdown" }
    );

    try {
      const area = data[0]?.area ?? "Wilayah Umum";
      const pdfBuffer = await generateLaporanPDF(data, area);
      const total = data.reduce((s, f) => s + f.pinjaman, 0);
      const filename = `Laporan_Syngenta_${new Date().toISOString().slice(0, 10)}.pdf`;

      await ctx.replyWithDocument(
        { source: pdfBuffer, filename },
        {
          caption:
            `📄 *Laporan Pembukuan Lapangan — Cetak Semua*\n` +
            `📍 Area: ${area}\n` +
            `👥 Petani: ${data.length} orang\n` +
            `💰 Total Pinjaman: *${formatRupiah(total)}*`,
          parse_mode: "Markdown",
          ...Markup.inlineKeyboard([[Markup.button.callback("⬅️ Kembali", "back_menu")]]),
        }
      );

      await ctx.telegram.deleteMessage(ctx.chat!.id, waitMsg.message_id);
    } catch (err) {
      logger.error({ err }, "Gagal membuat PDF");
      await ctx.reply("❌ Gagal membuat PDF. Coba lagi nanti.", {
        ...Markup.inlineKeyboard([[Markup.button.callback("⬅️ Kembali", "back_menu")]]),
      });
    }
  });

  // ── EDIT DATA ───────────────────────────────────────────────────────────────
  bot.action("edit_data", async (ctx) => {
    await ctx.answerCbQuery();
    clearSession(ctx.from!.id);
    const userId = ctx.from!.id.toString();
    const data = await db
      .select()
      .from(farmersTable)
      .where(eq(farmersTable.telegramUserId, userId))
      .orderBy(desc(farmersTable.createdAt))
      .limit(20);

    if (data.length === 0) {
      await ctx.reply("📭 Belum ada data untuk diedit.", {
        ...Markup.inlineKeyboard([[Markup.button.callback("⬅️ Kembali", "back_menu")]]),
      });
      return;
    }

    const buttons = data.map((f, i) =>
      [Markup.button.callback(`${i + 1}. ${f.nama} — ${formatRupiah(f.pinjaman)}`, `editsel_${f.id}`)]
    );
    buttons.push([Markup.button.callback("⬅️ Kembali", "back_menu")]);

    await ctx.reply(
      "✏️ *EDIT DATA PETANI*\n\nPilih petani yang ingin diedit:",
      {
        parse_mode: "Markdown",
        ...Markup.inlineKeyboard(buttons),
      }
    );
  });

  bot.action(/^editsel_(\d+)$/, async (ctx) => {
    await ctx.answerCbQuery();
    const farmerId = parseInt(ctx.match[1]);
    const userId = ctx.from!.id.toString();

    const [farmer] = await db
      .select()
      .from(farmersTable)
      .where(eq(farmersTable.id, farmerId));

    if (!farmer || farmer.telegramUserId !== userId) {
      await ctx.reply("❌ Data tidak ditemukan.");
      return;
    }

    const session = getSession(ctx.from!.id);
    session.editId = farmerId;

    await ctx.reply(
      `✏️ *Edit Data: ${farmer.nama}*\n\n` +
        `📐 Luas Lahan : ${farmer.luasLahan}\n` +
        `🌱 Suport      : ${farmer.supportType}\n` +
        `💰 Pinjaman   : ${formatRupiah(farmer.pinjaman)}\n` +
        `📍 Area         : ${farmer.area}\n\n` +
        `Pilih field yang ingin diubah:`,
      {
        parse_mode: "Markdown",
        ...Markup.inlineKeyboard([
          [
            Markup.button.callback("👤 Nama", `editfield_${farmerId}_nama`),
            Markup.button.callback("📐 Luas", `editfield_${farmerId}_luas`),
          ],
          [
            Markup.button.callback("🌱 Ganti Suport", `editfield_${farmerId}_support`),
            Markup.button.callback("💰 Ganti Pinjaman", `editfield_${farmerId}_pinjaman`),
          ],
          [
            Markup.button.callback("➕ Tambah Pinjaman", `editfield_${farmerId}_tambah_pinjaman`),
            Markup.button.callback("➕ Tambah Suport", `editfield_${farmerId}_tambah_support`),
          ],
          [Markup.button.callback("📍 Area / Lokasi", `editfield_${farmerId}_area`)],
          [Markup.button.callback("⬅️ Kembali ke Daftar", "edit_data")],
        ]),
      }
    );
  });

  bot.action(/^editfield_(\d+)_(nama|luas|support|pinjaman|area|tambah_pinjaman|tambah_support)$/, async (ctx) => {
    await ctx.answerCbQuery();
    const farmerId = parseInt(ctx.match[1]);
    const field = ctx.match[2];
    const session = getSession(ctx.from!.id);
    session.editId = farmerId;

    if (field === "support") {
      session.step = undefined;
      await ctx.reply("🌱 Pilih *suport baru* (mengganti yang lama):", {
        parse_mode: "Markdown",
        ...Markup.inlineKeyboard([
          [
            Markup.button.callback("🌾 Benih", `editsupport_${farmerId}_Benih`),
            Markup.button.callback("🧪 Pupuk", `editsupport_${farmerId}_Pupuk`),
          ],
          [
            Markup.button.callback("💊 Pestisida", `editsupport_${farmerId}_Pestisida`),
            Markup.button.callback("🌾+🧪 Benih + Pupuk", `editsupport_${farmerId}_Benih + Pupuk`),
          ],
          [Markup.button.callback("📦 Paket Lengkap", `editsupport_${farmerId}_Paket Lengkap`)],
        ]),
      });

    } else if (field === "tambah_support") {
      // Ambil data petani untuk tampilkan suport saat ini
      const [farmer] = await db.select().from(farmersTable).where(eq(farmersTable.id, farmerId));
      session.step = undefined;
      await ctx.reply(
        `➕ *Tambah Suport*\nSuport saat ini: *${farmer?.supportType ?? "-"}*\n\nPilih suport yang ingin ditambahkan:`,
        {
          parse_mode: "Markdown",
          ...Markup.inlineKeyboard([
            [
              Markup.button.callback("🌾 Benih", `editaddsuport_${farmerId}_Benih`),
              Markup.button.callback("🧪 Pupuk", `editaddsuport_${farmerId}_Pupuk`),
            ],
            [
              Markup.button.callback("💊 Pestisida", `editaddsuport_${farmerId}_Pestisida`),
              Markup.button.callback("🌾+🧪 Benih+Pupuk", `editaddsuport_${farmerId}_Benih+Pupuk`),
            ],
            [Markup.button.callback("📦 Paket Lengkap", `editaddsuport_${farmerId}_Paket Lengkap`)],
          ]),
        }
      );

    } else if (field === "tambah_pinjaman") {
      session.step = "edit_tambah_pinjaman";
      // Ambil data petani untuk tampilkan pinjaman saat ini
      const [farmer] = await db.select().from(farmersTable).where(eq(farmersTable.id, farmerId));
      await ctx.reply(
        `➕ *Tambah Pinjaman*\nPinjaman saat ini: *${formatRupiah(farmer?.pinjaman ?? 0)}*\n\n` +
        `💰 Masukkan *jumlah yang ditambahkan*:\n_(Contoh: 500 ribu, 1 juta, 750k)_`,
        { parse_mode: "Markdown" }
      );

    } else {
      const prompts: Record<string, string> = {
        nama:     "👤 Ketik *nama baru* petani:",
        luas:     "📐 Ketik *luas lahan baru*:\n_(Contoh: 2 ha, 100 ru, 1 bau)_",
        pinjaman: "💰 Ketik *jumlah pinjaman baru* (mengganti yang lama):\n_(Contoh: 750 ribu, 1.5 juta)_",
        area:     "📍 Ketik *area/lokasi baru*:",
      };
      session.step = `edit_${field}` as FarmerSession["step"];
      await ctx.reply(prompts[field], { parse_mode: "Markdown" });
    }
  });

  // Ganti suport (replace)
  bot.action(/^editsupport_(\d+)_(.+)$/, async (ctx) => {
    await ctx.answerCbQuery();
    const farmerId = parseInt(ctx.match[1]);
    const newSupport = ctx.match[2];
    const userId = ctx.from!.id.toString();

    const [farmer] = await db.select().from(farmersTable).where(eq(farmersTable.id, farmerId));
    if (!farmer || farmer.telegramUserId !== userId) {
      await ctx.reply("❌ Data tidak ditemukan.");
      return;
    }

    await db.update(farmersTable).set({ supportType: newSupport }).where(eq(farmersTable.id, farmerId));
    clearSession(ctx.from!.id);

    await ctx.reply(
      `✅ *Suport berhasil diganti!*\n\n🌱 Suport lama: *${farmer.supportType}*\n🌱 Suport baru: *${newSupport}*`,
      {
        parse_mode: "Markdown",
        ...Markup.inlineKeyboard([
          [Markup.button.callback("✏️ Edit Lagi", `editsel_${farmerId}`)],
          [Markup.button.callback("⬅️ Menu Utama", "back_menu")],
        ]),
      }
    );
  });

  // Tambah suport (append ke yang sudah ada)
  bot.action(/^editaddsuport_(\d+)_(.+)$/, async (ctx) => {
    await ctx.answerCbQuery();
    const farmerId = parseInt(ctx.match[1]);
    const tambahan = ctx.match[2];
    const userId = ctx.from!.id.toString();

    const [farmer] = await db.select().from(farmersTable).where(eq(farmersTable.id, farmerId));
    if (!farmer || farmer.telegramUserId !== userId) {
      await ctx.reply("❌ Data tidak ditemukan.");
      return;
    }

    // Cek jika suport tambahan belum ada
    const existing = farmer.supportType ?? "";
    if (existing.toLowerCase().includes(tambahan.toLowerCase())) {
      await ctx.reply(
        `⚠️ *${tambahan}* sudah ada di suport petani ini.\n\nSuport saat ini: *${existing}*`,
        {
          parse_mode: "Markdown",
          ...Markup.inlineKeyboard([
            [Markup.button.callback("✏️ Edit Lagi", `editsel_${farmerId}`)],
            [Markup.button.callback("⬅️ Menu Utama", "back_menu")],
          ]),
        }
      );
      return;
    }

    const newSupport = existing ? `${existing} + ${tambahan}` : tambahan;
    await db.update(farmersTable).set({ supportType: newSupport }).where(eq(farmersTable.id, farmerId));
    clearSession(ctx.from!.id);

    await ctx.reply(
      `✅ *Suport berhasil ditambahkan!*\n\n🌱 Suport lama : *${existing}*\n➕ Tambahan    : *${tambahan}*\n🌱 Suport baru : *${newSupport}*`,
      {
        parse_mode: "Markdown",
        ...Markup.inlineKeyboard([
          [Markup.button.callback("✏️ Edit Lagi", `editsel_${farmerId}`)],
          [Markup.button.callback("⬅️ Menu Utama", "back_menu")],
        ]),
      }
    );
  });

  // ── HAPUS DATA ──────────────────────────────────────────────────────────────
  bot.action("hapus_data", async (ctx) => {
    await ctx.answerCbQuery();
    await ctx.reply(
      "⚠️ *KONFIRMASI HAPUS DATA*\n\nApakah Anda yakin ingin menghapus *semua data* yang tersimpan?\n\nTindakan ini tidak bisa dibatalkan!",
      {
        parse_mode: "Markdown",
        ...Markup.inlineKeyboard([
          [
            Markup.button.callback("✅ Ya, Hapus Semua", "konfirm_hapus"),
            Markup.button.callback("❌ Batal", "back_menu"),
          ],
        ]),
      }
    );
  });

  bot.action("konfirm_hapus", async (ctx) => {
    await ctx.answerCbQuery();
    const userId = ctx.from!.id.toString();
    await db.delete(farmersTable).where(eq(farmersTable.telegramUserId, userId));
    await ctx.reply("✅ Semua data berhasil dihapus.", {
      ...Markup.inlineKeyboard([[Markup.button.callback("⬅️ Kembali ke Menu", "back_menu")]]),
    });
  });

  // ── UTILITY ACTIONS ─────────────────────────────────────────────────────────
  bot.action("back_menu", async (ctx) => {
    await ctx.answerCbQuery();
    clearSession(ctx.from!.id);
    return mainMenu(ctx);
  });

  bot.action(/^support_(.+)$/, async (ctx) => {
    await ctx.answerCbQuery();
    const session = getSession(ctx.from!.id);
    const supportType = ctx.match[1];
    session.supportType = supportType;
    session.step = "pinjaman";
    await ctx.reply(
      `✅ Suport dipilih: *${supportType}*\n\nLangkah 4 dari 5\n\n💰 Berapa *jumlah pinjamannya?*\n_(Contoh: 750 ribu, 1.5 juta, 500k)_`,
      { parse_mode: "Markdown" }
    );
  });

  bot.action("konfirm_simpan", async (ctx) => {
    await ctx.answerCbQuery();
    const session = getSession(ctx.from!.id);
    if (!session.nama || !session.luasLahan || !session.supportType || !session.pinjamanValue || !session.area) {
      await ctx.reply("❌ Data tidak lengkap. Mulai ulang dengan /menu");
      clearSession(ctx.from!.id);
      return;
    }

    await db.insert(farmersTable).values({
      nama: session.nama,
      luasLahan: session.luasLahan,
      supportType: session.supportType,
      pinjaman: session.pinjamanValue,
      area: session.area,
      telegramUserId: ctx.from!.id.toString(),
    });

    clearSession(ctx.from!.id);

    await ctx.reply(
      "✅ *Data berhasil disimpan!*\n\nData petani telah masuk ke database pembukuan.",
      {
        parse_mode: "Markdown",
        ...Markup.inlineKeyboard([
          [Markup.button.callback("📝 Input Data Lagi", "input_baru")],
          [Markup.button.callback("🖨️ Cetak Semua (PDF)", "cetak_pdf")],
          [Markup.button.callback("⬅️ Menu Utama", "back_menu")],
        ]),
      }
    );
  });

  bot.action("ulangi_input", async (ctx) => {
    await ctx.answerCbQuery();
    clearSession(ctx.from!.id);
    const session = getSession(ctx.from!.id);
    session.step = "nama";
    await ctx.reply(
      "🔄 *Mengulang Input Data*\n\nLangkah 1 dari 5\n\n👤 Siapa *nama petaninya?*",
      { parse_mode: "Markdown" }
    );
  });

  // ── MESSAGE HANDLER ─────────────────────────────────────────────────────────
  bot.on("message", async (ctx) => {
    const userId = (ctx.from as { id: number }).id;
    const session = getSession(userId);

    if (!session.step) {
      return mainMenu(ctx);
    }

    let text = "";
    if ("text" in ctx.message && ctx.message.text) {
      text = ctx.message.text.trim();
    } else if ("voice" in ctx.message) {
      await ctx.reply(
        "🎤 *Voice Note diterima!*\n\nMaaf, saat ini belum mendukung transkripsi otomatis.\nMohon ketik jawaban Anda secara manual.",
        { parse_mode: "Markdown" }
      );
      return;
    } else {
      return;
    }

    if (text.startsWith("/")) return;

    // ── Alur Edit ──
    if (session.step === "edit_nama" && session.editId) {
      const nama = formatNama(text);
      await db.update(farmersTable).set({ nama }).where(eq(farmersTable.id, session.editId));
      const editId = session.editId;
      clearSession(userId);
      await ctx.reply(`✅ *Nama berhasil diperbarui!*\n\n👤 Nama baru: *${nama}*`, {
        parse_mode: "Markdown",
        ...Markup.inlineKeyboard([
          [Markup.button.callback("✏️ Edit Lagi", `editsel_${editId}`)],
          [Markup.button.callback("⬅️ Menu Utama", "back_menu")],
        ]),
      });
      return;
    }

    if (session.step === "edit_luas" && session.editId) {
      const luas = formatLuasLahan(text);
      if (!luas) {
        await ctx.reply(
          `❌ Format luas lahan tidak dikenali.\nCoba: *2 ha*, *100 ru*, *1 bau*, *2000 m*`,
          { parse_mode: "Markdown" }
        );
        return;
      }
      await db.update(farmersTable).set({ luasLahan: luas }).where(eq(farmersTable.id, session.editId));
      const editId = session.editId;
      clearSession(userId);
      await ctx.reply(`✅ *Luas lahan berhasil diperbarui!*\n\n📐 Luas baru: *${luas}*`, {
        parse_mode: "Markdown",
        ...Markup.inlineKeyboard([
          [Markup.button.callback("✏️ Edit Lagi", `editsel_${editId}`)],
          [Markup.button.callback("⬅️ Menu Utama", "back_menu")],
        ]),
      });
      return;
    }

    if (session.step === "edit_pinjaman" && session.editId) {
      const result = formatUang(text);
      if (!result) {
        await ctx.reply(
          `❌ Format uang tidak dikenali.\nCoba: *500 ribu*, *1.5 juta*, *750000*`,
          { parse_mode: "Markdown" }
        );
        return;
      }
      await db.update(farmersTable).set({ pinjaman: result.value }).where(eq(farmersTable.id, session.editId));
      const editId = session.editId;
      clearSession(userId);
      await ctx.reply(`✅ *Pinjaman berhasil diganti!*\n\n💰 Pinjaman baru: *${result.formatted}*`, {
        parse_mode: "Markdown",
        ...Markup.inlineKeyboard([
          [Markup.button.callback("✏️ Edit Lagi", `editsel_${editId}`)],
          [Markup.button.callback("⬅️ Menu Utama", "back_menu")],
        ]),
      });
      return;
    }

    if (session.step === "edit_tambah_pinjaman" && session.editId) {
      const result = formatUang(text);
      if (!result) {
        await ctx.reply(
          `❌ Format uang tidak dikenali.\nCoba: *500 ribu*, *1.5 juta*, *750000*`,
          { parse_mode: "Markdown" }
        );
        return;
      }
      // Ambil pinjaman saat ini, tambahkan
      const [farmer] = await db.select().from(farmersTable).where(eq(farmersTable.id, session.editId));
      const pinjamanLama = farmer?.pinjaman ?? 0;
      const pinjamanBaru = pinjamanLama + result.value;
      await db.update(farmersTable).set({ pinjaman: pinjamanBaru }).where(eq(farmersTable.id, session.editId));
      const editId = session.editId;
      clearSession(userId);
      await ctx.reply(
        `✅ *Pinjaman berhasil ditambahkan!*\n\n` +
        `💰 Pinjaman lama : *${formatRupiah(pinjamanLama)}*\n` +
        `➕ Tambahan       : *${result.formatted}*\n` +
        `💰 Pinjaman baru : *${formatRupiah(pinjamanBaru)}*`,
        {
          parse_mode: "Markdown",
          ...Markup.inlineKeyboard([
            [Markup.button.callback("✏️ Edit Lagi", `editsel_${editId}`)],
            [Markup.button.callback("⬅️ Menu Utama", "back_menu")],
          ]),
        }
      );
      return;
    }

    if (session.step === "edit_area" && session.editId) {
      const area = formatNama(text);
      await db.update(farmersTable).set({ area }).where(eq(farmersTable.id, session.editId));
      const editId = session.editId;
      clearSession(userId);
      await ctx.reply(`✅ *Area berhasil diperbarui!*\n\n📍 Area baru: *${area}*`, {
        parse_mode: "Markdown",
        ...Markup.inlineKeyboard([
          [Markup.button.callback("✏️ Edit Lagi", `editsel_${editId}`)],
          [Markup.button.callback("⬅️ Menu Utama", "back_menu")],
        ]),
      });
      return;
    }

    // ── Alur Input Baru ──
    switch (session.step) {
      case "nama": {
        const nama = formatNama(text);
        session.nama = nama;
        session.step = "luas";
        await ctx.reply(
          `✅ Nama: *${nama}*\n\nLangkah 2 dari 5\n\n📐 Berapa *luasan lahannya?*\n_(Contoh: 2 ha, 1.5 hektar, 100 ru, 1 bau, 2000 m)_`,
          { parse_mode: "Markdown" }
        );
        break;
      }

      case "luas": {
        const luasFormatted = formatLuasLahan(text);
        if (!luasFormatted) {
          await ctx.reply(
            `❌ Format luas lahan tidak dikenali: "*${text}*"\n\nCoba format:\n• *2 ha* atau *2 hektar*\n• *100 ru* atau *250 ru*\n• *1 bau* atau *sebau*\n• *2000 m*\n• *satu setengah hektar*`,
            { parse_mode: "Markdown" }
          );
          return;
        }
        session.luasLahan = luasFormatted;
        session.step = "support";
        await ctx.reply(
          `✅ Luas Lahan: *${luasFormatted}*\n\nLangkah 3 dari 5\n\n🌱 *Suport apa yang diberikan?*\nPilih salah satu:`,
          {
            parse_mode: "Markdown",
            ...Markup.inlineKeyboard([
              [
                Markup.button.callback("🌾 Benih", "support_Benih"),
                Markup.button.callback("🧪 Pupuk", "support_Pupuk"),
              ],
              [
                Markup.button.callback("💊 Pestisida", "support_Pestisida"),
                Markup.button.callback("🌾+🧪 Benih + Pupuk", "support_Benih + Pupuk"),
              ],
              [Markup.button.callback("📦 Paket Lengkap", "support_Paket Lengkap")],
            ]),
          }
        );
        break;
      }

      case "pinjaman": {
        const result = formatUang(text);
        if (!result) {
          await ctx.reply(
            `❌ Format uang tidak dikenali: "*${text}*"\n\nCoba format:\n• *500 ribu* atau *500k*\n• *1.5 juta* atau *1.5j*\n• *750000*`,
            { parse_mode: "Markdown" }
          );
          return;
        }
        session.pinjaman = result.formatted;
        session.pinjamanValue = result.value;
        session.step = "area";
        await ctx.reply(
          `✅ Pinjaman: *${result.formatted}*\n\nLangkah 5 dari 5\n\n📍 *Area / Lokasi kerja?*\n_(Contoh: Kanigoro, Blitar Selatan, Tulungagung)_`,
          { parse_mode: "Markdown" }
        );
        break;
      }

      case "area": {
        const area = formatNama(text);
        session.area = area;
        session.step = "confirm";

        const ringkasan =
          `📋 *RINGKASAN DATA BARU*\n` +
          `━━━━━━━━━━━━━━━━━━━━\n` +
          `👤 Nama Petani : *${session.nama}*\n` +
          `📐 Luas Lahan  : *${session.luasLahan}*\n` +
          `🌱 Suport       : *${session.supportType}*\n` +
          `💰 Pinjaman    : *${session.pinjaman}*\n` +
          `📍 Area          : *${area}*\n` +
          `━━━━━━━━━━━━━━━━━━━━\n` +
          `Apakah data di atas sudah benar?`;

        await ctx.reply(ringkasan, {
          parse_mode: "Markdown",
          ...Markup.inlineKeyboard([
            [
              Markup.button.callback("✅ Simpan", "konfirm_simpan"),
              Markup.button.callback("❌ Ulangi", "ulangi_input"),
            ],
          ]),
        });
        break;
      }

      default:
        return mainMenu(ctx);
    }
  });

  return bot;
}
