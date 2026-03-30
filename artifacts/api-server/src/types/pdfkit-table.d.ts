declare module "pdfkit-table" {
  import PDFDocument from "pdfkit";

  interface TableHeader {
    label: string;
    width?: number;
    align?: "left" | "center" | "right";
    headerColor?: string;
    headerOpacity?: number;
  }

  interface TableOptions {
    prepareHeader?: () => void;
    prepareRow?: (
      row: string[],
      indexColumn: number,
      indexRow: number,
      rectRow: { x: number; y: number; width: number; height: number },
      rectCell: { x: number; y: number; width: number; height: number }
    ) => string | void;
    width?: number;
    x?: number;
    y?: number;
  }

  interface Table {
    headers: TableHeader[];
    rows: string[][];
  }

  class PdfTable extends PDFDocument {
    table(table: Table, options?: TableOptions): Promise<void>;
  }

  export = PdfTable;
}
