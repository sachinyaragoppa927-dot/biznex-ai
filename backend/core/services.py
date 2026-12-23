import threading
from datetime import timedelta
from decimal import Decimal
import uuid

from django.db import transaction
from django.db.models import Sum
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from core.models import (
    Business,
    Customer,
    Product,
    Purchase,
    PurchaseItem,
    Sale,
    SaleItem,
    StockItem,
    StockMovement,
    Supplier,
    User,
)


def apply_stock_movement(
    *,
    business: Business,
    product: Product,
    movement_type: str,
    quantity_change: int,
    created_by: User,
    reason: str = "",
    reference: str = "",
    warehouse_id: str = "WH-MAIN",
) -> StockItem:
    """Atomically validate non-negative stock, update StockItem, and append immutable StockMovement."""
    if product.business_id != business.id:
        raise ValidationError("Product does not belong to your business.")

    stock_item, _ = StockItem.objects.select_for_update().get_or_create(
        business=business,
        product=product,
        warehouse_id=warehouse_id,
        defaults={"quantity": 0, "low_stock_threshold": 10},
    )

    new_quantity = stock_item.quantity + int(quantity_change)
    if new_quantity < 0:
        raise ValidationError(
            f"Insufficient stock for '{product.name}' (available: {stock_item.quantity}, requested change: {quantity_change})."
        )

    stock_item.quantity = new_quantity
    stock_item.save(update_fields=["quantity"])

    StockMovement.objects.create(
        business=business,
        product=product,
        warehouse_id=warehouse_id,
        type=movement_type,
        quantity_change=int(quantity_change),
        reason=reason,
        reference=reference,
        created_by=created_by,
    )

    def _cloud_hooks():
        from core.aws_services import log_audit_to_dynamodb, publish_low_stock_alert
        log_audit_to_dynamodb(
            business_id=business.id,
            event_type=movement_type,
            product_name=product.name,
            qty_delta=int(quantity_change),
            new_stock=new_quantity,
            actor=created_by.username,
            reference=reference,
        )
        if new_quantity <= stock_item.low_stock_threshold and int(quantity_change) < 0:
            publish_low_stock_alert(
                business_name=business.name,
                product_name=product.name,
                current_stock=new_quantity,
                threshold=stock_item.low_stock_threshold,
            )

    transaction.on_commit(lambda: threading.Thread(target=_cloud_hooks, daemon=True).start())
    return stock_item


@transaction.atomic
def create_atomic_sale(
    *,
    business: Business,
    user: User,
    items_data: list[dict],
    customer_id: int | None = None,
    discount: Decimal = Decimal("0.00"),
    tax_rate_percent: Decimal = Decimal("18.00"),
    payment_mode: str = "UPI",
    status: str = Sale.STATUS_PAID,
) -> Sale:
    """Create Sale + SaleItems + append-only sale_out StockMovements in one atomic DB transaction."""
    if not items_data:
        raise ValidationError("At least one sale item is required.")

    customer = None
    if customer_id is not None:
        customer = Customer.objects.filter(id=customer_id, business=business).first()
        if not customer:
            raise ValidationError("Customer not found for this business.")

    invoice_no = f"INV-{timezone.now().strftime('%Y%m%d')}-{uuid.uuid4().hex[:6].upper()}"

    resolved_lines = []
    subtotal = Decimal("0.00")

    for line in items_data:
        product = Product.objects.filter(
            id=line["product_id"], business=business, status=Product.STATUS_ACTIVE
        ).first()
        if not product:
            raise ValidationError(f"Active product ID {line['product_id']} not found.")

        qty = int(line["quantity"])
        if qty <= 0:
            raise ValidationError("Item quantity must be at least 1.")

        unit_price = Decimal(str(line.get("unit_price", product.selling_price)))
        line_total = (unit_price * qty).quantize(Decimal("0.01"))
        subtotal += line_total
        resolved_lines.append((product, qty, unit_price, line_total))

    discount_val = Decimal(str(discount or 0)).quantize(Decimal("0.01"))
    if discount_val < 0 or discount_val > subtotal:
        raise ValidationError("Discount must be between 0 and subtotal.")

    taxable = subtotal - discount_val
    tax_val = (taxable * Decimal(str(tax_rate_percent)) / Decimal("100")).quantize(
        Decimal("0.01")
    )
    total = (taxable + tax_val).quantize(Decimal("0.01"))

    sale = Sale.objects.create(
        business=business,
        invoice_no=invoice_no,
        customer=customer,
        created_by=user,
        subtotal=subtotal,
        discount=discount_val,
        tax=tax_val,
        total=total,
        payment_mode=payment_mode,
        status=status,
    )

    for product, qty, unit_price, line_total in resolved_lines:
        SaleItem.objects.create(
            sale=sale,
            product=product,
            quantity=qty,
            unit_price=unit_price,
            line_total=line_total,
        )
        apply_stock_movement(
            business=business,
            product=product,
            movement_type=StockMovement.TYPE_SALE_OUT,
            quantity_change=-qty,
            created_by=user,
            reason="Confirmed retail sale",
            reference=invoice_no,
        )

    return sale


@transaction.atomic
def create_purchase_order(
    *,
    business: Business,
    user: User,
    supplier_id: int | None,
    items_data: list[dict],
    reference_no: str = "",
) -> Purchase:
    if not items_data:
        raise ValidationError("At least one purchase item is required.")

    supplier = None
    if supplier_id is not None:
        supplier = Supplier.objects.filter(id=supplier_id, business=business).first()
        if not supplier:
            raise ValidationError("Supplier not found for this business.")

    ref = reference_no.strip() or f"PO-{timezone.now().strftime('%Y%m%d')}-{uuid.uuid4().hex[:5].upper()}"

    purchase = Purchase.objects.create(
        business=business,
        supplier=supplier,
        created_by=user,
        reference_no=ref,
        status=Purchase.STATUS_DRAFT,
        total=Decimal("0.00"),
    )

    total = Decimal("0.00")
    for line in items_data:
        product = Product.objects.filter(id=line["product_id"], business=business).first()
        if not product:
            raise ValidationError(f"Product ID {line['product_id']} not found.")
        qty = int(line["quantity"])
        if qty <= 0:
            raise ValidationError("Purchase quantity must be at least 1.")
        unit_cost = Decimal(str(line.get("unit_cost", product.purchase_price)))
        total += (unit_cost * qty).quantize(Decimal("0.01"))
        PurchaseItem.objects.create(
            purchase=purchase,
            product=product,
            quantity=qty,
            unit_cost=unit_cost,
        )

    purchase.total = total
    purchase.save(update_fields=["total"])
    return purchase


@transaction.atomic
def confirm_purchase_order(*, business: Business, user: User, purchase: Purchase) -> Purchase:
    if purchase.business_id != business.id:
        raise ValidationError("Purchase does not belong to your business.")
    if purchase.status == Purchase.STATUS_CONFIRMED:
        raise ValidationError("Purchase order is already confirmed.")

    for item in purchase.items.select_related("product").all():
        apply_stock_movement(
            business=business,
            product=item.product,
            movement_type=StockMovement.TYPE_PURCHASE_IN,
            quantity_change=item.quantity,
            created_by=user,
            reason=f"Purchase order received ({purchase.reference_no})",
            reference=purchase.reference_no,
        )

    purchase.status = Purchase.STATUS_CONFIRMED
    purchase.received_at = timezone.now()
    purchase.save(update_fields=["status", "received_at"])
    return purchase


def compute_business_summary(
    *, business: Business, range_key: str = "monthly", include_profit: bool = True
) -> dict:
    now = timezone.now()
    if range_key == "daily":
        start = now.replace(hour=0, minute=0, second=0, microsecond=0)
    elif range_key == "weekly":
        start = now - timedelta(days=7)
    else:
        start = now - timedelta(days=30)

    sales_qs = Sale.objects.filter(business=business, created_at__gte=start)
    total_revenue = sales_qs.aggregate(v=Sum("total"))["v"] or Decimal("0.00")
    sales_count = sales_qs.count()

    sale_items_qs = SaleItem.objects.filter(sale__in=sales_qs).select_related(
        "product", "product__category"
    )

    # Top-selling products (which stock is selling more)
    top_product_rows = (
        sale_items_qs.values(
            "product_id",
            "product__name",
            "product__sku",
            "product__category__name",
        )
        .annotate(
            units_sold=Sum("quantity"),
            revenue=Sum("line_total"),
        )
        .order_by("-units_sold", "-revenue")[:10]
    )
    top_selling_products = [
        {
            "product_id": row["product_id"],
            "name": row["product__name"],
            "sku": row["product__sku"],
            "category": row["product__category__name"] or "Uncategorized",
            "units_sold": int(row["units_sold"] or 0),
            "revenue": float(row["revenue"] or Decimal("0.00")),
        }
        for row in top_product_rows
    ]

    # Top-selling categories (ranked #1, #2, ...)
    top_cat_rows = (
        sale_items_qs.values("product__category__name")
        .annotate(
            units_sold=Sum("quantity"),
            revenue=Sum("line_total"),
        )
        .order_by("-units_sold", "-revenue")[:10]
    )
    top_selling_categories = [
        {
            "category": row["product__category__name"] or "Uncategorized",
            "units_sold": int(row["units_sold"] or 0),
            "revenue": float(row["revenue"] or Decimal("0.00")),
        }
        for row in top_cat_rows
    ]

    # Compute COGS & Gross Profit for Owner/Manager only
    cogs = Decimal("0.00")
    if include_profit:
        for si in sale_items_qs:
            cogs += si.product.purchase_price * si.quantity

    low_stock_qs = StockItem.objects.filter(
        business=business,
        product__status=Product.STATUS_ACTIVE,
        low_stock_threshold__gt=0,
    ).select_related("product")
    low_stock_items = [
        {
            "product_id": s.product_id,
            "name": s.product.name,
            "sku": s.product.sku,
            "quantity": s.quantity,
            "low_stock_threshold": s.low_stock_threshold,
        }
        for s in low_stock_qs
        if s.quantity <= s.low_stock_threshold
    ]

    # Dead-stock Cash-Trap: active stocked items with 0 sales in last 30 days
    thirty_days_ago = now - timedelta(days=30)
    sold_product_ids = set(
        SaleItem.objects.filter(
            sale__business=business, sale__created_at__gte=thirty_days_ago
        ).values_list("product_id", flat=True)
    )
    dead_stock = []
    dead_stock_value = Decimal("0.00")
    for s in StockItem.objects.filter(
        business=business, product__status=Product.STATUS_ACTIVE, quantity__gt=0
    ).select_related("product"):
        if s.product_id not in sold_product_ids:
            val = (s.product.purchase_price * s.quantity).quantize(Decimal("0.01"))
            dead_stock_value += val
            dead_stock.append(
                {
                    "product_id": s.product_id,
                    "name": s.product.name,
                    "sku": s.product.sku,
                    "quantity": s.quantity,
                    "locked_value": float(val) if include_profit else None,
                }
            )

    customer_dues = (
        Sale.objects.filter(business=business, status=Sale.STATUS_CREDIT).aggregate(
            v=Sum("total")
        )["v"]
        or Decimal("0.00")
    )

    payload = {
        "range": range_key,
        "sales_count": sales_count,
        "total_revenue": float(total_revenue),
        "customer_dues": float(customer_dues),
        "low_stock_count": len(low_stock_items),
        "low_stock_items": low_stock_items,
        "dead_stock_count": len(dead_stock),
        "dead_stock_items": dead_stock[:10],
        "top_product": top_selling_products[0] if top_selling_products else None,
        "top_selling_products": top_selling_products,
        "top_category": top_selling_categories[0] if top_selling_categories else None,
        "next_category": top_selling_categories[1] if len(top_selling_categories) > 1 else None,
        "top_selling_categories": top_selling_categories,
    }

    if include_profit:
        gross_profit = (total_revenue - cogs).quantize(Decimal("0.01"))
        margin_pct = (
            round(float(gross_profit / total_revenue * 100), 2)
            if total_revenue > 0
            else 0.0
        )
        payload["cogs"] = float(cogs)
        payload["gross_profit"] = float(gross_profit)
        payload["gross_margin_percent"] = margin_pct
        payload["dead_stock_locked_value"] = float(dead_stock_value)

    return payload