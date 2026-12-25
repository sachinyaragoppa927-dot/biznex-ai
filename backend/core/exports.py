import io
from pathlib import Path

from django.conf import settings
import openpyxl
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
from reportlab.lib.styles import getSampleStyleSheet

from core.models import Business, Sale


def maybe_store_export(filename: str, content: bytes, content_type: str) -> str:
    """Persist export to Amazon S3 if S3_BUCKET_NAME is configured, otherwise local media/."""
    if settings.S3_BUCKET_NAME:
        try:
            import boto3

            s3 = boto3.client("s3", region_name=settings.AWS_REGION)
            key = f"exports/{filename}"
            s3.put_object(
                Bucket=settings.S3_BUCKET_NAME,
                Key=key,
                Body=content,
                ContentType=content_type,
            )
            return key
        except Exception:
            pass

    export_dir = Path(settings.MEDIA_ROOT) / "exports"
    export_dir.mkdir(parents=True, exist_ok=True)
    target = export_dir / filename
    target.write_bytes(content)
    return str(target)


def build_invoice_pdf(sale: Sale) -> bytes:
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4, rightMargin=18 * mm, leftMargin=18 * mm)
    styles = getSampleStyleSheet()
    elements = []

    elements.append(Paragraph(f"<b>{sale.business.name}</b>", styles["Title"]))
    gstin_text = f"GSTIN: {sale.business.gstin}" if sale.business.gstin else "Retail Tax Invoice"
    elements.append(Paragraph(gstin_text, styles["Normal"]))
    elements.append(Spacer(1, 8))

    customer_name = sale.customer.name if sale.customer else "Walk-in Customer"
    meta = (
        f"<b>Invoice No:</b> {sale.invoice_no}<br/>"
        f"<b>Date:</b> {sale.created_at.strftime('%d %b %Y, %I:%M %p')}<br/>"
        f"<b>Customer:</b> {customer_name}<br/>"
        f"<b>Payment:</b> {sale.payment_mode} ({sale.status})"
    )
    elements.append(Paragraph(meta, styles["Normal"]))
    elements.append(Spacer(1, 12))

    rows = [["Item", "SKU", "Qty", "Unit Price (INR)", "Line Total (INR)"]]
    for item in sale.items.select_related("product").all():
        rows.append(
            [
                item.product.name,
                item.product.sku,
                str(item.quantity),
                f"{item.unit_price:,.2f}",
                f"{item.line_total:,.2f}",
            ]
        )

    table = Table(rows, colWidths=[65 * mm, 28 * mm, 16 * mm, 32 * mm, 32 * mm])
    table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#0f172a")),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#cbd5e1")),
                ("ALIGN", (2, 1), (-1, -1), "RIGHT"),
                ("PADDING", (0, 0), (-1, -1), 6),
            ]
        )
    )
    elements.append(table)
    elements.append(Spacer(1, 12))

    totals = (
        f"<b>Subtotal:</b> INR {sale.subtotal:,.2f}<br/>"
        f"<b>Discount:</b> INR {sale.discount:,.2f}<br/>"
        f"<b>GST / Tax:</b> INR {sale.tax:,.2f}<br/>"
        f"<b>Grand Total:</b> INR {sale.total:,.2f}"
    )
    elements.append(Paragraph(totals, styles["Normal"]))
    doc.build(elements)

    pdf_bytes = buf.getvalue()
    maybe_store_export(f"{sale.invoice_no}.pdf", pdf_bytes, "application/pdf")
    return pdf_bytes


def build_summary_pdf(business: Business, summary: dict) -> bytes:
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4, rightMargin=18 * mm, leftMargin=18 * mm)
    styles = getSampleStyleSheet()
    elements = [
        Paragraph(f"<b>{business.name} — Business Report ({summary['range'].title()})</b>", styles["Title"]),
        Spacer(1, 10),
    ]

    top_product = summary.get("top_product")
    top_category = summary.get("top_category")
    next_category = summary.get("next_category")

    kpi_rows = [
        ["Metric", "Value"],
        ["Sales Count", str(summary["sales_count"])],
        ["Total Revenue", f"INR {summary['total_revenue']:,.2f}"],
        ["Customer Dues (Credit)", f"INR {summary['customer_dues']:,.2f}"],
        ["Low-Stock Items", str(summary["low_stock_count"])],
        ["Dead-Stock Items (30d+)", str(summary["dead_stock_count"])],
    ]
    if "gross_profit" in summary:
        kpi_rows.append(["Gross Profit", f"INR {summary['gross_profit']:,.2f}"])
        kpi_rows.append(["Gross Margin", f"{summary['gross_margin_percent']}%"])
    if top_product:
        kpi_rows.append(
            [
                "Top-Selling Product",
                f"{top_product['name']} ({top_product['units_sold']} units, INR {top_product['revenue']:,.2f})",
            ]
        )
    if top_category:
        kpi_rows.append(
            [
                "#1 Category Sold",
                f"{top_category['category']} ({top_category['units_sold']} units, INR {top_category['revenue']:,.2f})",
            ]
        )
    if next_category:
        kpi_rows.append(
            [
                "#2 Next Category",
                f"{next_category['category']} ({next_category['units_sold']} units, INR {next_category['revenue']:,.2f})",
            ]
        )

    base_style = [
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#0f172a")),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
        ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#cbd5e1")),
        ("PADDING", (0, 0), (-1, -1), 6),
    ]

    t = Table(kpi_rows, colWidths=[70 * mm, 100 * mm])
    t.setStyle(TableStyle(base_style))
    elements.append(t)

    top_products = summary.get("top_selling_products") or []
    if top_products:
        elements.append(Spacer(1, 14))
        elements.append(Paragraph("<b>Top-Selling Products</b>", styles["Heading2"]))
        prod_rows = [["Rank", "Product", "Category", "Units Sold", "Revenue (INR)"]]
        for idx, p in enumerate(top_products[:10], start=1):
            prod_rows.append(
                [
                    f"#{idx}",
                    p["name"],
                    p.get("category") or "Uncategorized",
                    str(p["units_sold"]),
                    f"{p['revenue']:,.2f}",
                ]
            )
        pt = Table(prod_rows, colWidths=[16 * mm, 64 * mm, 36 * mm, 24 * mm, 30 * mm])
        pt.setStyle(
            TableStyle(
                base_style + [("ALIGN", (3, 1), (-1, -1), "RIGHT")]
            )
        )
        elements.append(pt)

    top_categories = summary.get("top_selling_categories") or []
    if top_categories:
        elements.append(Spacer(1, 14))
        elements.append(Paragraph("<b>Category Sales Ranking</b>", styles["Heading2"]))
        cat_rows = [["Rank", "Category", "Units Sold", "Revenue (INR)"]]
        for idx, c in enumerate(top_categories[:10], start=1):
            cat_rows.append(
                [
                    f"#{idx}",
                    c["category"],
                    str(c["units_sold"]),
                    f"{c['revenue']:,.2f}",
                ]
            )
        ct = Table(cat_rows, colWidths=[20 * mm, 82 * mm, 32 * mm, 36 * mm])
        ct.setStyle(
            TableStyle(
                base_style + [("ALIGN", (2, 1), (-1, -1), "RIGHT")]
            )
        )
        elements.append(ct)

    doc.build(elements)

    pdf_bytes = buf.getvalue()
    maybe_store_export(f"report-{business.id}-{summary['range']}.pdf", pdf_bytes, "application/pdf")
    return pdf_bytes


def build_summary_excel(business: Business, summary: dict) -> bytes:
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Business Summary"
    ws.append(["Business", business.name])
    ws.append(["Range", summary["range"].title()])
    ws.append([])
    ws.append(["Metric", "Value"])
    ws.append(["Sales Count", summary["sales_count"]])
    ws.append(["Total Revenue (INR)", summary["total_revenue"]])
    ws.append(["Customer Dues (INR)", summary["customer_dues"]])
    ws.append(["Low Stock Items", summary["low_stock_count"]])
    if "gross_profit" in summary:
        ws.append(["Gross Profit (INR)", summary["gross_profit"]])
        ws.append(["Gross Margin (%)", summary["gross_margin_percent"]])

    top_product = summary.get("top_product")
    top_category = summary.get("top_category")
    next_category = summary.get("next_category")
    if top_product:
        ws.append(
            [
                "Top-Selling Product",
                f"{top_product['name']} ({top_product['units_sold']} units, INR {top_product['revenue']:,.2f})",
            ]
        )
    if top_category:
        ws.append(
            [
                "#1 Category Sold",
                f"{top_category['category']} ({top_category['units_sold']} units, INR {top_category['revenue']:,.2f})",
            ]
        )
    if next_category:
        ws.append(
            [
                "#2 Next Category",
                f"{next_category['category']} ({next_category['units_sold']} units, INR {next_category['revenue']:,.2f})",
            ]
        )

    ws_prod = wb.create_sheet("Top Products")
    ws_prod.append(["Rank", "Product", "SKU", "Category", "Units Sold", "Revenue (INR)"])
    for idx, p in enumerate(summary.get("top_selling_products") or [], start=1):
        ws_prod.append(
            [
                idx,
                p["name"],
                p.get("sku", ""),
                p.get("category", "Uncategorized"),
                p["units_sold"],
                p["revenue"],
            ]
        )

    ws_cat = wb.create_sheet("Top Categories")
    ws_cat.append(["Rank", "Category", "Units Sold", "Revenue (INR)"])
    for idx, c in enumerate(summary.get("top_selling_categories") or [], start=1):
        ws_cat.append([idx, c["category"], c["units_sold"], c["revenue"]])

    ws_low = wb.create_sheet("Low Stock Alerts")
    ws_low.append(["Product", "SKU", "Current Qty", "Threshold"])
    for item in summary["low_stock_items"]:
        ws_low.append(
            [item["name"], item["sku"], item["quantity"], item["low_stock_threshold"]]
        )

    buf = io.BytesIO()
    wb.save(buf)
    xlsx_bytes = buf.getvalue()
    maybe_store_export(
        f"report-{business.id}-{summary['range']}.xlsx",
        xlsx_bytes,
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    )
    return xlsx_bytes