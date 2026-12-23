import re
from datetime import timedelta
import json
import difflib
import math
import requests

from django.conf import settings
from django.db.models import Sum
from django.utils import timezone
import pandas as pd
from sklearn.linear_model import Ridge
from sklearn.metrics import mean_absolute_error

from core.models import (
    Business,
    DemandForecast,
    Product,
    Sale,
    SaleItem,
    StockItem,
    User,
)
from core.services import compute_business_summary


def generate_demand_forecasts(business: Business, horizon_days: int = 7) -> list[dict]:
    """Run Pandas + Scikit-learn Ridge regression per active product, labeling every output as an Estimate."""
    now = timezone.now()
    since = now - timedelta(days=60)
    products = Product.objects.filter(
        business=business, status=Product.STATUS_ACTIVE
    ).order_by("name")

    sale_rows = list(
        SaleItem.objects.filter(
            sale__business=business, sale__created_at__gte=since
        ).values("product_id", "quantity", "sale__created_at")
    )

    df_all = (
        pd.DataFrame(sale_rows)
        if sale_rows
        else pd.DataFrame(columns=["product_id", "quantity", "sale__created_at"])
    )
    if not df_all.empty:
        df_all["day"] = pd.to_datetime(df_all["sale__created_at"]).dt.normalize()

    results = []
    for product in products:
        stock_item = StockItem.objects.filter(
            business=business, product=product, warehouse_id="WH-MAIN"
        ).first()
        current_qty = stock_item.quantity if stock_item else 0
        threshold = stock_item.low_stock_threshold if stock_item else 10

        prod_df = (
            df_all[df_all["product_id"] == product.id]
            if not df_all.empty
            else pd.DataFrame()
        )

        if prod_df.empty:
            days_with_history = 0
            predicted_demand = 0.0
            mae = 0.0
            confidence = "Low Confidence"
        else:
            daily = (
                prod_df.groupby("day")["quantity"]
                .sum()
                .sort_index()
            )
            span_days = int((daily.index.max() - daily.index.min()).days) + 1
            days_with_history = max(len(daily), span_days)

            full_idx = pd.date_range(daily.index.min(), daily.index.max(), freq="D")
            daily = daily.reindex(full_idx, fill_value=0)

            X = pd.DataFrame(
                {
                    "t": range(len(daily)),
                    "dow": [d.dayofweek for d in daily.index],
                }
            )
            y = daily.values.astype(float)

            if len(daily) >= 4:
                model = Ridge(alpha=1.0)
                model.fit(X, y)
                preds_in = [max(0.0, float(v)) for v in model.predict(X)]
                mae = round(float(mean_absolute_error(y, preds_in)), 2)

                future_dates = pd.date_range(
                    daily.index.max() + pd.Timedelta(days=1),
                    periods=horizon_days,
                    freq="D",
                )
                X_future = pd.DataFrame(
                    {
                        "t": range(len(daily), len(daily) + horizon_days),
                        "dow": [d.dayofweek for d in future_dates],
                    }
                )
                future_preds = [max(0.0, float(v)) for v in model.predict(X_future)]
                predicted_demand = round(sum(future_preds), 1)
            else:
                avg_daily = float(y.mean()) if len(y) > 0 else 0.0
                predicted_demand = round(avg_daily * horizon_days, 1)
                mae = round(float(pd.Series(y).std() or 0.0), 2)

            if days_with_history < 14:
                confidence = "Low Confidence"
            elif days_with_history < 25:
                confidence = "Medium Confidence"
            else:
                confidence = "High Confidence"

        reorder_qty = max(
            0, int(math.ceil(predicted_demand + threshold - current_qty))
        )

        if mae is None or (isinstance(mae, float) and math.isnan(mae)):
            mae = 0.0
        if predicted_demand is None or (isinstance(predicted_demand, float) and math.isnan(predicted_demand)):
            predicted_demand = 0.0

        DemandForecast.objects.create(
            business=business,
            product=product,
            horizon_days=horizon_days,
            predicted_demand=predicted_demand,
            error_metric=mae,
            confidence_level=confidence,
            reorder_qty=reorder_qty,
        )

        results.append(
            {
                "product_id": product.id,
                "product_name": product.name,
                "sku": product.sku,
                "current_stock": current_qty,
                "horizon_days": horizon_days,
                "label": "Estimate",
                "predicted_demand": predicted_demand,
                "error_metric_mae": mae,
                "confidence_level": confidence,
                "history_days": days_with_history,
                "reorder_qty": reorder_qty,
            }
        )

    results.sort(key=lambda r: r["reorder_qty"], reverse=True)
    return results


def generate_category_forecasts(business: Business, product_forecasts: list[dict]) -> list[dict]:
    """Aggregate product-level Ridge forecasts by category to show which stock type to prioritize."""
    product_ids = [r["product_id"] for r in product_forecasts]
    cat_map = {
        p.id: (p.category.name if p.category else "Uncategorized")
        for p in Product.objects.filter(business=business, id__in=product_ids).select_related("category")
    }
    grouped: dict[str, dict] = {}
    total_predicted = 0.0
    for row in product_forecasts:
        cat_name = cat_map.get(row["product_id"], "Uncategorized")
        pred = float(row.get("predicted_demand") or 0.0)
        reorder = int(row.get("reorder_qty") or 0)
        total_predicted += pred
        entry = grouped.setdefault(
            cat_name,
            {
                "category": cat_name,
                "predicted_demand": 0.0,
                "total_reorder_qty": 0,
                "product_count": 0,
                "top_product": row["product_name"],
                "_top_pred": -1.0,
            },
        )
        entry["predicted_demand"] += pred
        entry["total_reorder_qty"] += reorder
        entry["product_count"] += 1
        if pred > entry["_top_pred"]:
            entry["_top_pred"] = pred
            entry["top_product"] = row["product_name"]

    output = []
    for entry in grouped.values():
        share = round((entry["predicted_demand"] / total_predicted) * 100, 1) if total_predicted > 0 else 0.0
        output.append(
            {
                "category": entry["category"],
                "predicted_demand": round(entry["predicted_demand"], 2),
                "demand_share_percent": share,
                "total_reorder_qty": entry["total_reorder_qty"],
                "product_count": entry["product_count"],
                "top_product": entry["top_product"],
            }
        )
    output.sort(key=lambda r: r["predicted_demand"], reverse=True)
    return output


# --- Controlled, business_id-scoped backend tool functions for the AI Assistant ---


def tool_get_sales_summary(business: Business, include_profit: bool) -> dict:
    return {
        "daily": compute_business_summary(
            business=business, range_key="daily", include_profit=include_profit
        ),
        "weekly": compute_business_summary(
            business=business, range_key="weekly", include_profit=include_profit
        ),
        "monthly": compute_business_summary(
            business=business, range_key="monthly", include_profit=include_profit
        ),
    }


def tool_get_product_catalog(business: Business) -> list[dict]:
    stock_map = {
        s.product_id: s.quantity
        for s in StockItem.objects.filter(business=business, product__status=Product.STATUS_ACTIVE)
    }
    products = Product.objects.filter(business=business, status=Product.STATUS_ACTIVE).order_by("name")
    return [
        {
            "product": p.name,
            "sku": p.sku,
            "selling_price": float(getattr(p, "selling_price", getattr(p, "price", 0)) or 0),
            "unit": p.unit,
            "quantity": int(stock_map.get(p.id, 0)),
        }
        for p in products
    ]


def tool_get_low_stock_items(business: Business) -> list[dict]:
    qs = StockItem.objects.filter(
        business=business,
        product__status=Product.STATUS_ACTIVE,
        low_stock_threshold__gt=0,
    ).select_related("product")
    return [
        {
            "product": s.product.name,
            "sku": s.product.sku,
            "quantity": s.quantity,
            "threshold": s.low_stock_threshold,
            "unit": s.product.unit,
        }
        for s in qs
        if s.quantity <= s.low_stock_threshold
    ]


def tool_get_top_products(business: Business, days: int = 30) -> list[dict]:
    since = timezone.now() - timedelta(days=days)
    rows = (
        SaleItem.objects.filter(sale__business=business, sale__created_at__gte=since)
        .values("product__name", "product__sku")
        .annotate(units_sold=Sum("quantity"), revenue=Sum("line_total"))
        .order_by("-revenue")[:5]
    )
    return [
        {
            "product": r["product__name"],
            "sku": r["product__sku"],
            "units_sold": int(r["units_sold"] or 0),
            "revenue": float(r["revenue"] or 0),
        }
        for r in rows
    ]


def tool_get_top_categories(business: Business, days: int = 30) -> list[dict]:
    since = timezone.now() - timedelta(days=days)
    rows = (
        SaleItem.objects.filter(sale__business=business, sale__created_at__gte=since)
        .values("product__category__name")
        .annotate(units_sold=Sum("quantity"), revenue=Sum("line_total"))
        .order_by("-units_sold", "-revenue")
    )
    return [
        {
            "category": r["product__category__name"] or "Uncategorized",
            "units_sold": int(r["units_sold"] or 0),
            "revenue": float(r["revenue"] or 0),
        }
        for r in rows
    ]


def tool_get_customer_dues(business: Business) -> list[dict]:
    rows = (
        Sale.objects.filter(business=business, status=Sale.STATUS_CREDIT)
        .values("customer__name", "customer__phone")
        .annotate(due_amount=Sum("total"))
        .order_by("-due_amount")[:10]
    )
    return [
        {
            "customer": r["customer__name"] or "Walk-in Customer",
            "phone": r["customer__phone"] or "",
            "due_amount": float(r["due_amount"] or 0),
        }
        for r in rows
    ]


def _call_glm(system_prompt: str, user_prompt: str) -> str:
    resp = requests.post(
        settings.GLM_API_URL,
        headers={
            "Authorization": f"Bearer {settings.GLM_API_KEY}",
            "Content-Type": "application/json",
        },
        json={
            "model": settings.GLM_MODEL,
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
            "temperature": 0.2,
            "max_tokens": 500,
        },
        timeout=25,
    )
    resp.raise_for_status()
    data = resp.json()
    return data["choices"][0]["message"]["content"].strip()


def _call_bedrock(system_prompt: str, user_prompt: str) -> str:
    import boto3
    from botocore.config import Config

    client = boto3.client(
        "bedrock-runtime",
        region_name=settings.AWS_REGION,
        config=Config(connect_timeout=4, read_timeout=10, retries={"max_attempts": 1}),
    )
    resp = client.converse(
        modelId=settings.BEDROCK_MODEL_ID,
        system=[{"text": system_prompt}],
        messages=[{"role": "user", "content": [{"text": user_prompt}]}],
        inferenceConfig={"maxTokens": 500, "temperature": 0.2},
    )
    blocks = resp["output"]["message"]["content"]
    return "".join(b.get("text", "") for b in blocks).strip()


def _match_products_from_query(question: str, catalog: list[dict]) -> list[dict]:
    stop = {"what", "is", "the", "price", "rate", "cost", "mrp", "tell", "me", "of", "for", "how", "much", "in", "stock", "available", "check", "give", "show"}
    q_tokens = [t for t in re.findall(r"[a-z0-9]+", question.lower()) if t not in stop and len(t) >= 2]
    if not q_tokens or not catalog:
        return []
    scored = []
    for item in catalog:
        p_tokens = re.findall(r"[a-z0-9]+", f"{item['product']} {item['sku']}".lower())
        score = 0.0
        for qt in q_tokens:
            if qt in p_tokens:
                score += 2.0
            else:
                best_ratio = max((difflib.SequenceMatcher(None, qt, pt).ratio() for pt in p_tokens), default=0.0)
                if best_ratio >= 0.68:
                    score += best_ratio
        if score >= 1.35:
            scored.append((score, item))
    scored.sort(key=lambda x: x[0], reverse=True)
    return [item for _, item in scored[:4]]


def _grounded_local_answer(question: str, context_data: dict, include_profit: bool) -> str:
    q = question.lower()
    catalog = context_data.get("product_catalog", [])
    matched_products = _match_products_from_query(question, catalog)
    if matched_products:
        lines = [
            f"- {p['product']} ({p['sku']}): ₹{p['selling_price']:,.2f} / {p['unit']} (In stock: {p['quantity']} {p['unit']})"
            for p in matched_products
        ]
        return "Here are the matching product details from your inventory:\n" + "\n".join(lines)
    if any(k in q for k in ["price", "rate", "cost", "mrp"]):
        return "I couldn't find a matching product in your active catalog. Please check the exact product name or SKU on the Inventory page."

    low_stock = context_data["low_stock_items"]
    top_products = context_data["top_products"]
    top_categories = context_data.get("top_categories", [])
    monthly = context_data["sales_summary"]["monthly"]
    weekly = context_data["sales_summary"]["weekly"]
    dues = context_data["customer_dues"]

    if any(k in q for k in ["category", "categories", "type of stock", "snack", "food"]):
        if not top_categories:
            return "No category sales have been recorded in the last 30 days yet."
        lines = [
            f"- {c['category']}: {c['units_sold']} units (₹{c['revenue']:,.2f})"
            for c in top_categories[:5]
        ]
        return "Top-selling categories over the last 30 days:\n" + "\n".join(lines)

    if any(k in q for k in ["low", "run out", "reorder", "stock"]):
        if not low_stock:
            return "All active products are currently above their low-stock thresholds."
        lines = [
            f"- {item['product']} ({item['sku']}): {item['quantity']} {item['unit']} left (threshold {item['threshold']})"
            for item in low_stock[:6]
        ]
        return "Here are the items currently at or below your low-stock threshold:\n" + "\n".join(lines)

    if any(k in q for k in ["due", "udhaar", "credit", "owe"]):
        if not dues:
            return "There are currently no pending customer credit dues."
        lines = [f"- {d['customer']}: ₹{d['due_amount']:,.2f}" for d in dues[:5]]
        return "Pending customer dues:\n" + "\n".join(lines)

    if any(k in q for k in ["top", "best", "selling", "fast"]):
        if not top_products:
            return "No sales have been recorded in the last 30 days yet."
        lines = [
            f"- {p['product']}: {p['units_sold']} units (₹{p['revenue']:,.2f})"
            for p in top_products
        ]
        return "Top-selling products over the last 30 days:\n" + "\n".join(lines)

    profit_note = (
        f" Estimated gross profit is ₹{monthly.get('gross_profit', 0):,.2f} ({monthly.get('gross_margin_percent', 0)}% margin)."
        if include_profit
        else ""
    )
    return (
        f"Over the last 7 days you recorded {weekly['sales_count']} sales totaling ₹{weekly['total_revenue']:,.2f}, "
        f"and over the last 30 days {monthly['sales_count']} sales totaling ₹{monthly['total_revenue']:,.2f}.{profit_note} "
        f"You currently have {len(low_stock)} low-stock item(s) and ₹{monthly['customer_dues']:,.2f} in customer dues."
    )


def answer_business_question(*, business: Business, user: User, question: str) -> dict:
    """Execute pre-approved business_id-scoped tools first, then synthesize a grounded answer."""
    include_profit = user.role in {User.ROLE_OWNER, User.ROLE_MANAGER}

    tool_results = {
        "sales_summary": tool_get_sales_summary(business, include_profit=include_profit),
        "low_stock_items": tool_get_low_stock_items(business),
        "top_products": tool_get_top_products(business),
        "top_categories": tool_get_top_categories(business),
        "customer_dues": tool_get_customer_dues(business),
        "product_catalog": tool_get_product_catalog(business),
    }

    system_prompt = (
        "You are BIZNEX AI, a concise, accurate business assistant for an Indian retail shopkeeper. "
        "Answer ONLY using the authorized JSON business metrics provided below. "
        "Never output JSON, code blocks, curly braces, or raw field names. Speak in plain, friendly shopkeeper English with short bullet points and INR (₹) amounts only."
    )
    user_prompt = (
        f"Authorized Business Data for {business.name}:\n"
        f"{json.dumps(tool_results, indent=2)}\n\n"
        f"User Question: {question}"
    )

    provider_used = settings.AI_PROVIDER
    answer_text = ""

    try:
        if settings.AI_PROVIDER == "glm" and settings.GLM_API_KEY:
            answer_text = _call_glm(system_prompt, user_prompt)
        elif settings.AI_PROVIDER == "bedrock":
            answer_text = _call_bedrock(system_prompt, user_prompt)
        else:
            provider_used = "grounded-local"
            answer_text = _grounded_local_answer(question, tool_results, include_profit)
    except Exception as exc:
        print("[AI_ENGINE] Bedrock/LLM fallback reason:", repr(exc))
        provider_used = "grounded-local-fallback"
        answer_text = _grounded_local_answer(question, tool_results, include_profit)

    return {
        "question": question,
        "provider": provider_used,
        "answer": answer_text,
        "cited_metrics": {
            "weekly_revenue": tool_results["sales_summary"]["weekly"]["total_revenue"],
            "monthly_revenue": tool_results["sales_summary"]["monthly"]["total_revenue"],
            "low_stock_count": len(tool_results["low_stock_items"]),
            "customer_dues": tool_results["sales_summary"]["monthly"]["customer_dues"],
        },
    }


WORD_NUMBERS = {
    "one": 1, "ek": 1, "ondu": 1, "a": 1,
    "two": 2, "do": 2, "eradu": 2,
    "three": 3, "teen": 3, "mooru": 3,
    "four": 4, "char": 4, "naalku": 4,
    "five": 5, "paanch": 5, "aidu": 5,
    "six": 6, "che": 6, "aaru": 6,
    "seven": 7, "saat": 7, "elu": 7,
    "eight": 8, "aath": 8, "entu": 8,
    "nine": 9, "nau": 9, "ombattu": 9,
    "ten": 10, "das": 10, "hattu": 10,
}


def parse_voice_order_text(*, business: Business, transcript: str) -> dict:
    products = list(Product.objects.filter(business=business, status=Product.STATUS_ACTIVE))
    segments = re.split(r"\b(?:and|aur|mattu|,|\+)\b", transcript.lower().strip())
    matched, seen = [], set()
    for seg in segments:
        tokens = re.findall(r"[a-z0-9]+", seg.strip())
        if not tokens:
            continue
        qty = 1
        for tok in tokens:
            if tok.isdigit() and 1 <= int(tok) <= 100:
                qty = int(tok); break
            if tok in WORD_NUMBERS:
                qty = WORD_NUMBERS[tok]; break
        best_prod, best_score = None, 0
        seg_words = set(tokens)
        for p in products:
            p_words = set(re.findall(r"[a-z0-9]+", f"{p.name} {p.sku}".lower()))
            score = len(seg_words & p_words) + (3 if p.sku.lower() in seg else 0)
            if score > best_score:
                best_score, best_prod = score, p
        if best_prod and best_score >= 1 and best_prod.id not in seen:
            seen.add(best_prod.id)
            matched.append({
                "product_id": best_prod.id,
                "product_name": best_prod.name,
                "sku": best_prod.sku,
                "quantity": qty,
                "selling_price": str(best_prod.selling_price),
            })
    return {"transcript": transcript, "matched_items": matched}


def scan_supplier_bill_image(*, business: Business, image_bytes: bytes, content_type: str) -> dict:
    products = list(Product.objects.filter(business=business, status=Product.STATUS_ACTIVE))
    catalog = [{"product_id": p.id, "name": p.name, "sku": p.sku, "purchase_price": float(p.purchase_price)} for p in products]
    fmt = "png" if "png" in content_type.lower() else "jpeg"
    provider_used, extracted_items = "local-demo-scanner", []
    extracted = extracted_items

    try:
        from core.aws_services import extract_bill_with_textract
        tx = extract_bill_with_textract(image_bytes)
        for line in tx.get("lines", []):
            words = set(line["item"].lower().split())
            best = max(products, key=lambda p: len(words & set(p.name.lower().split())), default=None)
            if best and len(words & set(best.name.lower().split())) > 0:
                extracted_items.append({
                    "product_id": best.id,
                    "quantity": line["quantity"],
                    "unit_cost": line["price"] or None,
                })
        if extracted_items:
            provider_used = "amazon-textract"
    except Exception:
        pass

    if not extracted_items and settings.AI_PROVIDER == "bedrock":
        try:
            import boto3
            client = boto3.client("bedrock-runtime", region_name=settings.AWS_REGION)
            prompt = (
                "First verify if this image is a real invoice, receipt, or supplier bill. If it is NOT a bill (e.g. a timetable, selfie, or unrelated photo), return ONLY []. Otherwise match items to this catalog:\n"
                f"{json.dumps(catalog)}\nReturn ONLY JSON array: "
                '[{"product_id": int, "quantity": int, "unit_cost": float}]'
            )
            resp = client.converse(
                modelId=settings.BEDROCK_MODEL_ID,
                messages=[{"role": "user", "content": [
                    {"image": {"format": fmt, "source": {"bytes": image_bytes}}},
                    {"text": prompt},
                ]}],
                inferenceConfig={"maxTokens": 500, "temperature": 0.1},
            )
            raw = "".join(b.get("text", "") for b in resp["output"]["message"]["content"]).strip()
            cleaned = re.sub(r"^```(?:json)?\s*|\s*```$", "", raw, flags=re.I | re.S).strip()
            valid_ids = {p.id for p in products}
            for row in json.loads(cleaned):
                pid = int(row.get("product_id", 0))
                if pid in valid_ids:
                    extracted.append({
                        "product_id": pid,
                        "quantity": max(1, int(row.get("quantity", 1))),
                        "unit_cost": float(row.get("unit_cost", 0)) or None,
                    })
            if extracted:
                provider_used = "amazon-bedrock-nova-lite"
        except Exception:
            extracted = []

    if settings.AI_PROVIDER == "bedrock" and not extracted:
        return {"provider": "amazon-bedrock-nova-lite", "items": []}
    if not extracted:
        for s in StockItem.objects.filter(business=business, product__status=Product.STATUS_ACTIVE).select_related("product").order_by("quantity")[:3]:
            extracted.append({"product_id": s.product_id, "quantity": max(10, s.low_stock_threshold), "unit_cost": float(s.product.purchase_price)})
    return {"provider": provider_used, "items": extracted}