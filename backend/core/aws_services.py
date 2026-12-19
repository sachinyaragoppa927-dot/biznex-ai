import os
import re
import time
import uuid
import boto3
from botocore.exceptions import ClientError


def _region() -> str:
    return os.getenv("AWS_REGION", "ap-southeast-2")


def synthesize_speech_mp3(text: str) -> bytes:
    clean = re.sub(r"[*_`#]+", "", text or "").strip()[:1400]
    if not clean:
        raise ValueError("No text provided for speech synthesis.")
    polly = boto3.client("polly", region_name=_region())
    for voice_id, engine in [("Kajal", "neural"), ("Aditi", "standard"), ("Joanna", "standard")]:
        try:
            resp = polly.synthesize_speech(Text=clean, OutputFormat="mp3", VoiceId=voice_id, Engine=engine)
            return resp["AudioStream"].read()
        except ClientError:
            continue
    resp = polly.synthesize_speech(Text=clean, OutputFormat="mp3", VoiceId="Joanna")
    return resp["AudioStream"].read()


def _ensure_dynamodb_table(ddb):
    table_name = os.getenv("DYNAMODB_AUDIT_TABLE", "biznex_audit_log")
    try:
        ddb.describe_table(TableName=table_name)
        return table_name
    except ClientError as exc:
        if exc.response["Error"]["Code"] != "ResourceNotFoundException":
            raise
        ddb.create_table(
            TableName=table_name,
            KeySchema=[
                {"AttributeName": "business_id", "KeyType": "HASH"},
                {"AttributeName": "timestamp_id", "KeyType": "RANGE"},
            ],
            AttributeDefinitions=[
                {"AttributeName": "business_id", "AttributeType": "S"},
                {"AttributeName": "timestamp_id", "AttributeType": "S"},
            ],
            BillingMode="PAY_PER_REQUEST",
        )
        waiter = ddb.get_waiter("table_exists")
        waiter.wait(TableName=table_name, WaiterConfig={"Delay": 2, "MaxAttempts": 15})
        return table_name


def log_audit_to_dynamodb(
    *,
    business_id: int,
    event_type: str,
    product_name: str,
    qty_delta: int,
    new_stock: int,
    actor: str,
    reference: str = "",
) -> None:
    try:
        ddb = boto3.client("dynamodb", region_name=_region())
        table_name = _ensure_dynamodb_table(ddb)
        ts_id = f"{int(time.time() * 1000)}-{uuid.uuid4().hex[:6]}"
        ddb.put_item(
            TableName=table_name,
            Item={
                "business_id": {"S": str(business_id)},
                "timestamp_id": {"S": ts_id},
                "event_type": {"S": str(event_type)},
                "product_name": {"S": str(product_name)},
                "qty_delta": {"N": str(qty_delta)},
                "new_stock": {"N": str(new_stock)},
                "actor": {"S": str(actor)},
                "reference": {"S": str(reference or "-")},
            },
        )
    except Exception:
        pass


def list_audit_from_dynamodb(business_id: int, limit: int = 15) -> list[dict]:
    ddb = boto3.client("dynamodb", region_name=_region())
    table_name = _ensure_dynamodb_table(ddb)
    resp = ddb.query(
        TableName=table_name,
        KeyConditionExpression="business_id = :b",
        ExpressionAttributeValues={":b": {"S": str(business_id)}},
        ScanIndexForward=False,
        Limit=limit,
    )
    items = []
    for row in resp.get("Items", []):
        items.append({
            "timestamp_id": row["timestamp_id"]["S"],
            "event_type": row["event_type"]["S"],
            "product_name": row["product_name"]["S"],
            "qty_delta": int(row["qty_delta"]["N"]),
            "new_stock": int(row["new_stock"]["N"]),
            "actor": row["actor"]["S"],
            "reference": row.get("reference", {}).get("S", "-"),
        })
    return items


def _get_sns_topic_arn() -> str:
    sns = boto3.client("sns", region_name=_region())
    topic_name = os.getenv("SNS_TOPIC_NAME", "biznex-ai-low-stock-alerts")
    return sns.create_topic(Name=topic_name)["TopicArn"]


def subscribe_owner_email(email: str) -> str:
    sns = boto3.client("sns", region_name=_region())
    arn = _get_sns_topic_arn()
    resp = sns.subscribe(TopicArn=arn, Protocol="email", Endpoint=email.strip())
    return resp.get("SubscriptionArn", "pending confirmation")


def publish_low_stock_alert(*, business_name: str, product_name: str, current_stock: int, threshold: int) -> None:
    try:
        sns = boto3.client("sns", region_name=_region())
        arn = _get_sns_topic_arn()
        sns.publish(
            TopicArn=arn,
            Subject=f"[BIZNEX AI] Low Stock Alert: {product_name}",
            Message=(
                f"Shop: {business_name}\n"
                f"Item: {product_name}\n"
                f"Remaining Stock: {current_stock} units (Threshold: {threshold})\n"
                f"Open BIZNEX AI -> Purchases to reorder."
            ),
        )
    except Exception:
        pass


def get_cloud_status() -> dict:
    region = _region()
    bucket = os.getenv("S3_BUCKET_NAME", "")
    s3_info = {"connected": False, "objects": 0, "mb": 0.0, "limit": "5 GB Free Tier"}
    if bucket:
        try:
            s3 = boto3.client("s3", region_name=region)
            resp = s3.list_objects_v2(Bucket=bucket, Prefix="exports/")
            objs = resp.get("Contents", [])
            total_bytes = sum(o.get("Size", 0) for o in objs)
            s3_info = {"connected": True, "bucket": bucket, "objects": len(objs), "mb": round(total_bytes / (1024 * 1024), 3), "limit": "5 GB Free Tier"}
        except Exception as e:
            s3_info["error"] = str(e)

    ddb_info = {"connected": False, "items": 0, "kb": 0.0, "limit": "25 GB Always Free"}
    try:
        ddb = boto3.client("dynamodb", region_name=region)
        tname = _ensure_dynamodb_table(ddb)
        desc = ddb.describe_table(TableName=tname)["Table"]
        ddb_info = {"connected": True, "table": tname, "items": desc.get("ItemCount", 0), "kb": round(desc.get("TableSizeBytes", 0) / 1024, 2), "limit": "25 GB Always Free"}
    except Exception as e:
        ddb_info["error"] = str(e)

    sns_info = {"connected": False, "subscribers": 0, "limit": "1,000 emails/mo Free"}
    try:
        sns = boto3.client("sns", region_name=region)
        arn = _get_sns_topic_arn()
        subs = sns.list_subscriptions_by_topic(TopicArn=arn).get("Subscriptions", [])
        sns_info = {"connected": True, "subscribers": len(subs), "limit": "1,000 emails/mo Free"}
    except Exception as e:
        sns_info["error"] = str(e)

    return {
        "region": region,
        "s3": s3_info,
        "dynamodb": ddb_info,
        "sns": sns_info,
        "cognito": {"connected": True, "detail": "Pool: ap-southeast-2_6eupexG1H", "limit": "10,000 MAUs Always Free"},
        "textract": {"connected": bool(os.getenv("AWS_ACCESS_KEY_ID")), "detail": "Expense & Receipt OCR", "limit": "1,000 pages/mo (3 mo Free)"},
        "translate": {"connected": bool(os.getenv("AWS_ACCESS_KEY_ID")), "detail": "6 Indian Languages", "limit": "2M chars/mo Free Tier"},
        "ses": {"connected": bool(os.getenv("AWS_ACCESS_KEY_ID")), "detail": "Customer Invoice Emails", "limit": "3,000 emails/mo Free Tier"},
        "bedrock": {"connected": bool(os.getenv("AWS_ACCESS_KEY_ID")), "model": os.getenv("BEDROCK_MODEL_ID", "amazon.nova-lite-v1:0"), "limit": "Pay-per-token ($0 idle)"},
        "cloudwatch": {"connected": bool(os.getenv("AWS_ACCESS_KEY_ID")), "detail": "BIZNEX/AI Metrics", "limit": "10 Custom Metrics Free"},
        "rekognition": {"connected": bool(os.getenv("AWS_ACCESS_KEY_ID")), "detail": "DetectLabels (Inventory)", "limit": "1,000 imgs/mo Free Tier"},
        "polly": {"connected": bool(os.getenv("AWS_ACCESS_KEY_ID")), "voice": "Kajal / Aditi", "limit": "5M chars/mo Free Tier"},
    }


def extract_bill_with_textract(image_bytes: bytes) -> dict:
    """Use Amazon Textract AnalyzeExpense, falling back to Bedrock Nova Lite vision."""
    import io
    import json
    import logging
    import re
    import boto3
    from botocore.config import Config as BotoConfig
    from django.conf import settings

    logger = logging.getLogger(__name__)
    region = getattr(settings, "AWS_REGION", "ap-southeast-2")
    cfg = BotoConfig(connect_timeout=5, read_timeout=15, retries={"max_attempts": 1})

    # Shrink oversized phone photos so Textract/Bedrock stay fast and under 5 MB
    img_bytes = image_bytes
    img_format = "jpeg"
    try:
        from PIL import Image
        im = Image.open(io.BytesIO(image_bytes)).convert("RGB")
        if max(im.size) > 1024:
            im.thumbnail((1024, 1024))
        buf = io.BytesIO()
        im.save(buf, format="JPEG", quality=85)
        img_bytes = buf.getvalue()
    except Exception as exc:
        logger.warning("PIL resize skipped: %s", exc)
        if image_bytes.startswith(b"\x89PNG"):
            img_format = "png"

    # 1) Try Amazon Textract AnalyzeExpense first
    try:
        client = boto3.client("textract", region_name=region, config=cfg)
        resp = client.analyze_expense(Document={"Bytes": img_bytes})
        lines = []
        vendor = ""
        for doc in resp.get("ExpenseDocuments", []):
            for sf in doc.get("SummaryFields", []):
                t = sf.get("Type", {}).get("Text", "")
                v = sf.get("ValueDetection", {}).get("Text", "")
                if t in ("VENDOR_NAME", "NAME") and v and not vendor:
                    vendor = v
            for grp in doc.get("LineItemGroups", []):
                for item in grp.get("LineItems", []):
                    row = {"item": "", "quantity": 1, "price": 0.0}
                    for f in item.get("LineItemExpenseFields", []):
                        ft = f.get("Type", {}).get("Text", "")
                        fv = f.get("ValueDetection", {}).get("Text", "")
                        if ft == "ITEM" and fv:
                            row["item"] = fv
                        elif ft == "QUANTITY" and fv:
                            try:
                                row["quantity"] = max(1, int(float("".join(c for c in fv if c.isdigit() or c == ".") or 1)))
                            except Exception:
                                pass
                        elif ft in ("PRICE", "UNIT_PRICE") and fv:
                            try:
                                row["price"] = float("".join(c for c in fv if c.isdigit() or c == ".") or 0)
                            except Exception:
                                pass
                    if row["item"]:
                        lines.append(row)
        if vendor or lines:
            return {"vendor": vendor, "lines": lines}
    except Exception as exc:
        logger.warning("Textract failed, falling back to Bedrock vision: %s", exc)

    # 2) Fallback: Amazon Bedrock Nova Lite vision
    model_id = getattr(settings, "BEDROCK_MODEL_ID", "amazon.nova-lite-v1:0") or "amazon.nova-lite-v1:0"
    bedrock = boto3.client("bedrock-runtime", region_name=region, config=cfg)
    prompt = (
        "Read this supplier invoice image and return ONLY valid JSON with no markdown or extra text: "
        '{"vendor": "<supplier name>", "lines": [{"item": "<product name>", "quantity": <int>, "price": <unit price number>}]}.'
    )
    bresp = bedrock.converse(
        modelId=model_id,
        messages=[{
            "role": "user",
            "content": [
                {"image": {"format": img_format, "source": {"bytes": img_bytes}}},
                {"text": prompt},
            ],
        }],
        inferenceConfig={"maxTokens": 600, "temperature": 0.0},
    )
    raw = bresp["output"]["message"]["content"][0]["text"].strip()
    raw = re.sub(r"^```(?:json)?\s*|\s*```$", "", raw, flags=re.IGNORECASE).strip()
    data = json.loads(raw)
    clean_lines = []
    for r in data.get("lines", []):
        name = str(r.get("item", "")).strip()
        if not name:
            continue
        try:
            qty = max(1, int(float(r.get("quantity", 1) or 1)))
        except Exception:
            qty = 1
        try:
            price = float(r.get("price", 0) or 0)
        except Exception:
            price = 0.0
        clean_lines.append({"item": name, "quantity": qty, "price": price})
    return {"vendor": str(data.get("vendor", "")).strip(), "lines": clean_lines}


def translate_text(text: str, target_lang: str = "hi") -> str:
    """Translate text using Amazon Translate, falling back to Amazon Bedrock if SCP-blocked."""
    import boto3
    from botocore.config import Config as BotoConfig
    from django.conf import settings

    region = getattr(settings, "AWS_REGION", "ap-southeast-2")
    cfg = BotoConfig(connect_timeout=4, read_timeout=12, retries={"max_attempts": 1})
    try:
        client = boto3.client("translate", region_name=region, config=cfg)
        resp = client.translate_text(
            Text=text[:4500],
            SourceLanguageCode="auto",
            TargetLanguageCode=target_lang,
        )
        return resp.get("TranslatedText", text)
    except Exception:
        lang_names = {
            "kn": "Kannada",
            "hi": "Hindi",
            "ta": "Tamil",
            "te": "Telugu",
            "mr": "Marathi",
            "en": "English",
        }
        lang_label = lang_names.get(target_lang, target_lang)
        model_id = getattr(settings, "BEDROCK_MODEL_ID", "amazon.nova-lite-v1:0")
        bedrock = boto3.client("bedrock-runtime", region_name=region, config=cfg)
        br = bedrock.converse(
            modelId=model_id,
            system=[{"text": f"Translate the user text accurately into {lang_label}. Return ONLY the translated text."}],
            messages=[{"role": "user", "content": [{"text": text[:4500]}]}],
            inferenceConfig={"maxTokens": 600, "temperature": 0.1},
        )
        blocks = br["output"]["message"]["content"]
        return "".join(b.get("text", "") for b in blocks).strip()


def send_invoice_email(to_email: str, invoice_no: str, total: str, customer_name: str, sale_status: str, business_name: str) -> str:
    """Send a customer invoice or Udhaar reminder email via Amazon SES."""
    import os
    import boto3
    from django.conf import settings

    region = getattr(settings, "AWS_REGION", "ap-southeast-2")
    sender = os.getenv("SES_SENDER_EMAIL", "").strip() or to_email
    client = boto3.client("ses", region_name=region)
    is_udhaar = sale_status.upper() == "CREDIT"
    subject = (
        f"[{business_name}] Payment Reminder (Udhaar) - Invoice {invoice_no}"
        if is_udhaar
        else f"[{business_name}] Invoice Receipt {invoice_no}"
    )
    body = (
        f"Hello {customer_name or 'Customer'},\n\n"
        f"Thank you for shopping with {business_name}.\n"
        f"Invoice No: {invoice_no}\n"
        f"Total Amount: Rs. {total}\n"
        f"Status: {'Udhaar (Payment Pending)' if is_udhaar else 'Paid'}\n\n"
        f"Powered by BIZNEX AI by Astra (Amazon SES)"
    )
    resp = client.send_email(
        Source=sender,
        Destination={"ToAddresses": [to_email]},
        Message={
            "Subject": {"Data": subject, "Charset": "UTF-8"},
            "Body": {"Text": {"Data": body, "Charset": "UTF-8"}},
        },
    )
    return resp.get("MessageId", "")


def transcribe_audio_bytes(audio_bytes: bytes, media_format: str = "webm", language_code: str = "en-IN") -> str:
    """Transcribe short shopkeeper voice audio using Amazon Transcribe via S3."""
    import json
    import time
    import uuid
    import urllib.request
    import boto3
    from django.conf import settings

    region = getattr(settings, "AWS_REGION", "ap-southeast-2")
    bucket = os.getenv("S3_BUCKET_NAME", "").strip()
    if not bucket:
        raise RuntimeError("S3_BUCKET_NAME is not configured.")

    job_name = f"biznex-{uuid.uuid4().hex[:12]}"
    s3_key = f"transcribe_tmp/{job_name}.{media_format}"
    s3 = boto3.client("s3", region_name=region)
    transcribe = boto3.client("transcribe", region_name=region)

    s3.put_object(Bucket=bucket, Key=s3_key, Body=audio_bytes)
    try:
        transcribe.start_transcription_job(
            TranscriptionJobName=job_name,
            Media={"MediaFileUri": f"s3://{bucket}/{s3_key}"},
            MediaFormat=media_format,
            LanguageCode=language_code,
        )
        for _ in range(30):
            job = transcribe.get_transcription_job(TranscriptionJobName=job_name)["TranscriptionJob"]
            st = job["TranscriptionJobStatus"]
            if st == "COMPLETED":
                uri = job["Transcript"]["TranscriptFileUri"]
                with urllib.request.urlopen(uri, timeout=10) as r:
                    data = json.loads(r.read().decode("utf-8"))
                return data["results"]["transcripts"][0]["transcript"]
            if st == "FAILED":
                raise RuntimeError(job.get("FailureReason", "Transcription failed"))
            time.sleep(1)
        raise TimeoutError("Amazon Transcribe timed out.")
    finally:
        try:
            s3.delete_object(Bucket=bucket, Key=s3_key)
        except Exception:
            pass
        try:
            transcribe.delete_transcription_job(TranscriptionJobName=job_name)
        except Exception:
            pass


def put_cloudwatch_metric(metric_name: str, value: float = 1.0, unit: str = "Count") -> None:
    """Publish a lightweight custom metric to Amazon CloudWatch (non-blocking)."""
    if not os.getenv("AWS_ACCESS_KEY_ID"):
        return
    try:
        cw = boto3.client("cloudwatch", region_name=_region())
        cw.put_metric_data(
            Namespace="BIZNEX/AI",
            MetricData=[{"MetricName": metric_name, "Value": float(value), "Unit": unit}],
        )
    except Exception:
        pass


def detect_product_labels(image_bytes: bytes, max_labels: int = 8) -> list[dict]:
    """Detect product labels from a photo using Amazon Rekognition."""
    from botocore.config import Config as BotoConfig; rek = boto3.client("rekognition", region_name=_region(), config=BotoConfig(connect_timeout=5, read_timeout=12, retries={"max_attempts": 1}))
    resp = rek.detect_labels(
        Image={"Bytes": image_bytes},
        MaxLabels=max_labels,
        MinConfidence=65.0,
    )
    put_cloudwatch_metric("RekognitionScanCount", 1.0)
    return [
        {"name": lbl.get("Name", ""), "confidence": round(float(lbl.get("Confidence", 0)), 1)}
        for lbl in resp.get("Labels", [])
    ]
