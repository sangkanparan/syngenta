export interface FarmerSession {
  step?:
    | "nama"
    | "luas"
    | "support"
    | "pinjaman"
    | "area"
    | "confirm"
    | "edit_nama"
    | "edit_luas"
    | "edit_pinjaman"
    | "edit_area"
    | "edit_tambah_pinjaman";
  nama?: string;
  luasLahan?: string;
  supportType?: string;
  pinjaman?: string;
  pinjamanValue?: number;
  area?: string;
  editId?: number;
  selectedIds?: number[];
}

export interface BotContext {
  session: FarmerSession;
}
