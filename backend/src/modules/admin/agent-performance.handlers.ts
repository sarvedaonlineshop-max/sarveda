import ExcelJS from "exceljs";
import type { NextFunction, Request, Response } from "express";
import { z } from "zod";

import { prisma } from "../../config/db";
import { resolveCustomReportRange } from "./reports.handlers";
import { AGENT_COMMISSION_RATE, buildAgentPerformanceReport } from "./agent-performance";

const querySchema = z.object({
  agentId: z.string().uuid(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
});

function paiseToInr(paise: number): number {
  return Math.round(paise) / 100;
}

export async function listReportAgents(_req: Request, res: Response, next: NextFunction) {
  try {
    const agents = await prisma.user.findMany({
      where: { deletedAt: null, role: { in: ["ADMIN", "SUPER_ADMIN"] } },
      select: { id: true, name: true, email: true },
      orderBy: [{ name: "asc" }, { email: "asc" }]
    });
    res.json({ success: true, data: { agents } });
  } catch (err) {
    next(err);
  }
}

export async function exportAgentPerformance(req: Request, res: Response, next: NextFunction) {
  try {
    const parsed = querySchema.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        error: "Choose an admin and a start and end date",
        code: "VALIDATION_ERROR"
      });
      return;
    }
    const range = resolveCustomReportRange(parsed.data.from, parsed.data.to);
    const report = await buildAgentPerformanceReport(parsed.data.agentId, range.from, range.to);

    const wb = new ExcelJS.Workbook();
    wb.creator = "Sarveda Admin";
    wb.created = new Date();

    const summary = wb.addWorksheet("Summary");
    summary.columns = [
      { header: "Field", key: "field", width: 28 },
      { header: "Value", key: "value", width: 36 }
    ];
    summary.getRow(1).font = { bold: true };
    summary.addRows([
      { field: "Admin", value: report.agent.name?.trim() || report.agent.email },
      { field: "Email", value: report.agent.email },
      { field: "From", value: parsed.data.from },
      { field: "To", value: parsed.data.to },
      { field: "Sales attended", value: report.salesAttended },
      { field: "Order value (INR)", value: paiseToInr(report.orderValueInPaise) },
      { field: "Commission rate", value: `${AGENT_COMMISSION_RATE * 100}%` },
      { field: "Incentive (INR)", value: paiseToInr(report.commissionInPaise) },
      {
        field: "Rule",
        value:
          "Incentive is 2% of successful order value. Pending, cancelled, and refunded orders are excluded. A sale counts when this admin owns the chat or the CRM deal for that order."
      }
    ]);

    const orders = wb.addWorksheet("Orders");
    orders.columns = [
      { header: "Order", key: "orderNumber", width: 18 },
      { header: "Date", key: "placedAt", width: 22 },
      { header: "Customer", key: "customerName", width: 24 },
      { header: "Email", key: "email", width: 28 },
      { header: "Status", key: "status", width: 14 },
      { header: "Order value (INR)", key: "orderValueInr", width: 18 },
      { header: "Commission 2% (INR)", key: "commissionInr", width: 20 }
    ];
    orders.getRow(1).font = { bold: true };
    for (const order of report.orders) {
      orders.addRow({
        orderNumber: order.orderNumber,
        placedAt: order.placedAt ? order.placedAt.toISOString() : "",
        customerName: order.customerName,
        email: order.email,
        status: order.status,
        orderValueInr: paiseToInr(order.orderValueInPaise),
        commissionInr: paiseToInr(order.commissionInPaise)
      });
    }

    const slug = report.agent.email.split("@")[0]?.replace(/[^a-z0-9]+/gi, "-") || "agent";
    const filename = `sarveda-agent-performance-${slug}-${range.label}.xlsx`;
    const buffer = Buffer.from(await wb.xlsx.writeBuffer());
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.send(buffer);
  } catch (err) {
    if (err instanceof Error && /date|range|admin/i.test(err.message)) {
      res.status(400).json({ success: false, error: err.message, code: "VALIDATION_ERROR" });
      return;
    }
    next(err);
  }
}
