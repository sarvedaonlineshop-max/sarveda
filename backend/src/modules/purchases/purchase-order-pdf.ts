import PDFDocument from "pdfkit";

export type PurchaseOrderPdfInput = {
  poNumber: string;
  orderDate: Date;
  vendorName: string;
  vendorGstin: string | null;
  fulfillment: "DROPSHIP" | "WAREHOUSE";
  warehouseLines: string[];
  paymentTerms: string | null;
  expectedDelivery: string | null;
  notes: string | null;
  lines: Array<{ itemName: string; sku: string | null; quantity: number; rateInPaise: number; lineTotalInPaise: number }>;
  totalInPaise: number;
};

function inr(paise: number): string {
  return `Rs. ${(paise / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function dateLabel(d: Date): string {
  return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
}

export function buildPurchaseOrderPdf(input: PurchaseOrderPdfInput): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 48 });
    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    doc.fontSize(18).fillColor("#1c352a").text("Sarveda purchase order", { align: "left" });
    doc.moveDown(0.3);
    doc.fontSize(12).fillColor("#2c2420").text(input.poNumber);
    doc.fontSize(10).fillColor("#5c534c").text(`Date: ${dateLabel(input.orderDate)}`);
    doc.moveDown(0.8);

    doc.fontSize(11).fillColor("#1c352a").text("Vendor");
    doc.fontSize(10).fillColor("#2c2420").text(input.vendorName);
    if (input.vendorGstin) doc.text(`GSTIN: ${input.vendorGstin}`);
    doc.moveDown(0.6);

    doc.fontSize(11).fillColor("#1c352a").text("Fulfilment");
    if (input.fulfillment === "DROPSHIP") {
      doc.fontSize(10).fillColor("#2c2420").text("Dropshipping");
      doc.text(
        "Ship to the customer. Sarveda will share the shipping label separately. The customer address is not printed on this purchase order."
      );
    } else {
      doc.fontSize(10).fillColor("#2c2420").text("To Sarveda warehouse");
      for (const line of input.warehouseLines) doc.text(line);
    }
    doc.moveDown(0.6);

    if (input.paymentTerms) doc.fontSize(10).text(`Payment terms: ${input.paymentTerms}`);
    if (input.expectedDelivery) doc.text(`Expected delivery: ${input.expectedDelivery}`);
    doc.moveDown(0.8);

    doc.moveTo(48, doc.y).lineTo(547, doc.y).strokeColor("#e8e2d9").stroke();
    doc.moveDown(0.5);
    doc.fontSize(9).fillColor("#1c352a").text("Items");
    doc.moveDown(0.3);
    doc.fillColor("#2c2420").fontSize(10);
    for (const line of input.lines) {
      const sku = line.sku ? ` (${line.sku})` : "";
      doc.text(`${line.itemName}${sku}`);
      doc.fontSize(9).fillColor("#5c534c").text(
        `Qty ${line.quantity}    Rate ${inr(line.rateInPaise)}    Amount ${inr(line.lineTotalInPaise)}`
      );
      doc.moveDown(0.35);
      doc.fontSize(10).fillColor("#2c2420");
    }

    doc.moveDown(0.4);
    doc.fontSize(12).fillColor("#1c352a").text(`Total ${inr(input.totalInPaise)}`, { align: "right" });
    if (input.notes) {
      doc.moveDown(0.8);
      doc.fontSize(10).fillColor("#5c534c").text("Notes");
      doc.fillColor("#2c2420").text(input.notes);
    }
    doc.end();
  });
}
