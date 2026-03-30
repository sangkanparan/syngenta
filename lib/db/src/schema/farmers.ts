import { pgTable, serial, text, integer, timestamp, pgEnum } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const supportTypeEnum = pgEnum("support_type", ["Benih", "Pupuk", "Pestisida", "Benih + Pupuk", "Paket Lengkap"]);

export const farmersTable = pgTable("farmers", {
  id: serial("id").primaryKey(),
  nama: text("nama").notNull(),
  luasLahan: text("luas_lahan").notNull(),
  supportType: text("support_type").notNull(),
  pinjaman: integer("pinjaman").notNull(),
  area: text("area").notNull().default("Tidak Diketahui"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  telegramUserId: text("telegram_user_id").notNull(),
});

export const insertFarmerSchema = createInsertSchema(farmersTable).omit({ id: true, createdAt: true });
export type InsertFarmer = z.infer<typeof insertFarmerSchema>;
export type Farmer = typeof farmersTable.$inferSelect;
