from django.http import HttpResponse
from django.conf import settings
from django.contrib.auth import authenticate
from django.db import transaction
from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.tokens import RefreshToken

from core.ai_engine import (
    answer_business_question,
    generate_category_forecasts,
    generate_demand_forecasts,
    parse_voice_order_text,
    scan_supplier_bill_image,
)
from core.exports import build_invoice_pdf, build_summary_excel, build_summary_pdf, maybe_store_export
from core.models import (
    Business,
    Category,
    Customer,
    Product,
    Purchase,
    Sale,
    StockItem,
    StockMovement,
    Supplier,
    User,
)
from core.permissions import (
    HasBusinessContext,
    IsOwner,
    IsOwnerOrManager,
    IsOwnerOrManagerForWrite,
)
from core.serializers import (
    CategorySerializer,
    CreateStaffSerializer,
    CustomerSerializer,
    ProductSerializer,
    PurchaseCreateSerializer,
    PurchaseSerializer,
    RegisterBusinessSerializer,
    SaleCreateSerializer,
    SaleSerializer,
    StockAdjustSerializer,
    StockItemSerializer,
    StockMovementSerializer,
    SupplierSerializer,
    UserSerializer,
)
from core.services import (
    apply_stock_movement,
    compute_business_summary,
    confirm_purchase_order,
    create_atomic_sale,
    create_purchase_order,
)


def _token_payload(user: User) -> dict:
    refresh = RefreshToken.for_user(user)
    return {
        "access": str(refresh.access_token),
        "refresh": str(refresh),
        "user": UserSerializer(user).data,
    }


class RegisterBusinessView(APIView):
    permission_classes = [AllowAny]

    @transaction.atomic
    def post(self, request):
        ser = RegisterBusinessSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        d = ser.validated_data

        if User.objects.filter(username=d["username"]).exists():
            return Response(
                {"error": "Username already exists."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        business = Business.objects.create(name=d["business_name"], gstin=d["gstin"])
        user = User.objects.create_user(
            username=d["username"],
            email=d["email"],
            password=d["password"],
            business=business,
            role=User.ROLE_OWNER,
        )
        business.owner = user
        business.save(update_fields=["owner"])

        return Response(_token_payload(user), status=status.HTTP_201_CREATED)


class LoginView(APIView):
    permission_classes = [AllowAny]

    def post(self, request):
        username = (request.data.get("username") or "").strip()
        password = request.data.get("password") or ""
        user = authenticate(username=username, password=password)
        if not user or not user.is_active:
            return Response(
                {"error": "Invalid username or password."},
                status=status.HTTP_401_UNAUTHORIZED,
            )
        return Response(_token_payload(user), status=status.HTTP_200_OK)


class StaffListCreateView(APIView):
    permission_classes = [IsOwner]

    def get(self, request):
        staff = User.objects.filter(business=request.user.business).order_by("id")
        return Response({"users": UserSerializer(staff, many=True).data})

    def post(self, request):
        ser = CreateStaffSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        d = ser.validated_data
        if User.objects.filter(username=d["username"]).exists():
            return Response(
                {"error": "Username already exists."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        member = User.objects.create_user(
            username=d["username"],
            email=d["email"],
            password=d["password"],
            business=request.user.business,
            role=d["role"],
        )
        return Response(UserSerializer(member).data, status=status.HTTP_201_CREATED)


class CategoryListCreateView(APIView):
    permission_classes = [IsOwnerOrManagerForWrite]

    def get(self, request):
        qs = Category.objects.filter(business=request.user.business).order_by("name")
        return Response({"categories": CategorySerializer(qs, many=True).data})

    def post(self, request):
        ser = CategorySerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        cat = ser.save(business=request.user.business)
        return Response(CategorySerializer(cat).data, status=status.HTTP_201_CREATED)


class ProductListCreateView(APIView):
    permission_classes = [IsOwnerOrManagerForWrite]

    def get(self, request):
        qs = (
            Product.objects.filter(business=request.user.business)
            .select_related("category")
            .prefetch_related("stock_items")
            .order_by("name")
        )
        ser = ProductSerializer(qs, many=True, context={"request": request})
        return Response({"products": ser.data})

    @transaction.atomic
    def post(self, request):
        ser = ProductSerializer(data=request.data, context={"request": request})
        ser.is_valid(raise_exception=True)
        initial_stock = ser.validated_data.pop("initial_stock", 0)
        threshold = ser.validated_data.pop("threshold", 10)
        category = ser.validated_data.get("category")
        if category and category.business_id != request.user.business_id:
            return Response(
                {"error": "Category does not belong to your business."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        product = ser.save(business=request.user.business)
        StockItem.objects.create(
            business=request.user.business,
            product=product,
            warehouse_id="WH-MAIN",
            quantity=0,
            low_stock_threshold=threshold,
        )
        if initial_stock > 0:
            apply_stock_movement(
                business=request.user.business,
                product=product,
                movement_type=StockMovement.TYPE_STOCK_IN,
                quantity_change=initial_stock,
                created_by=request.user,
                reason="Opening stock",
                reference="OPENING",
            )

        return Response(
            ProductSerializer(product, context={"request": request}).data,
            status=status.HTTP_201_CREATED,
        )


class ProductDetailView(APIView):
    permission_classes = [IsOwnerOrManagerForWrite]

    def get_object(self, request, pk: int) -> Product:
        return get_object_or_404(Product, id=pk, business=request.user.business)

    def get(self, request, pk: int):
        product = self.get_object(request, pk)
        return Response(ProductSerializer(product, context={"request": request}).data)

    def patch(self, request, pk: int):
        product = self.get_object(request, pk)
        ser = ProductSerializer(
            product, data=request.data, partial=True, context={"request": request}
        )
        ser.is_valid(raise_exception=True)
        ser.validated_data.pop("initial_stock", None)
        threshold = ser.validated_data.pop("threshold", None)
        ser.save()
        if threshold is not None:
            StockItem.objects.filter(
                business=request.user.business, product=product, warehouse_id="WH-MAIN"
            ).update(low_stock_threshold=threshold)
        return Response(ProductSerializer(product, context={"request": request}).data)


class InventoryStockListView(APIView):
    permission_classes = [HasBusinessContext]

    def get(self, request):
        qs = StockItem.objects.filter(business=request.user.business).select_related(
            "product"
        )
        return Response({"stock": StockItemSerializer(qs, many=True).data})


class InventoryAdjustView(APIView):
    permission_classes = [IsOwnerOrManager]

    @transaction.atomic
    def post(self, request):
        ser = StockAdjustSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        d = ser.validated_data

        product = get_object_or_404(
            Product, id=d["product_id"], business=request.user.business
        )
        qty_change = d["quantity_change"]
        if d["type"] == StockMovement.TYPE_STOCK_OUT and qty_change > 0:
            qty_change = -qty_change

        stock_item = apply_stock_movement(
            business=request.user.business,
            product=product,
            movement_type=d["type"],
            quantity_change=qty_change,
            created_by=request.user,
            reason=d.get("reason", ""),
            reference=d.get("reference", ""),
        )
        if "low_stock_threshold" in d:
            stock_item.low_stock_threshold = d["low_stock_threshold"]
            stock_item.save(update_fields=["low_stock_threshold"])

        return Response(StockItemSerializer(stock_item).data)


class InventoryMovementListView(APIView):
    permission_classes = [HasBusinessContext]

    def get(self, request):
        qs = StockMovement.objects.filter(
            business=request.user.business
        ).select_related("product", "created_by")
        product_id = request.query_params.get("product_id")
        if product_id:
            qs = qs.filter(product_id=product_id)
        return Response({"movements": StockMovementSerializer(qs[:100], many=True).data})


class CustomerListCreateView(APIView):
    permission_classes = [HasBusinessContext]

    def get(self, request):
        qs = Customer.objects.filter(business=request.user.business).order_by("name")
        return Response({"customers": CustomerSerializer(qs, many=True).data})

    def post(self, request):
        ser = CustomerSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        customer = ser.save(business=request.user.business)
        return Response(CustomerSerializer(customer).data, status=status.HTTP_201_CREATED)


class SupplierListCreateView(APIView):
    permission_classes = [IsOwnerOrManagerForWrite]

    def get(self, request):
        qs = Supplier.objects.filter(business=request.user.business).order_by("name")
        return Response({"suppliers": SupplierSerializer(qs, many=True).data})

    def post(self, request):
        ser = SupplierSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        supplier = ser.save(business=request.user.business)
        return Response(SupplierSerializer(supplier).data, status=status.HTTP_201_CREATED)


class SaleListCreateView(APIView):
    permission_classes = [HasBusinessContext]

    def get(self, request):
        qs = (
            Sale.objects.filter(business=request.user.business)
            .select_related("customer", "created_by")
            .prefetch_related("items__product")[:100]
        )
        return Response({"sales": SaleSerializer(qs, many=True).data})

    def post(self, request):
        ser = SaleCreateSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        d = ser.validated_data

        sale = create_atomic_sale(
            business=request.user.business,
            user=request.user,
            items_data=d["items"],
            customer_id=d.get("customer_id"),
            discount=d.get("discount", 0),
            tax_rate_percent=d.get("tax_rate_percent", 18),
            payment_mode=d.get("payment_mode", "UPI"),
            status=d.get("status", Sale.STATUS_PAID),
        )
        return Response(SaleSerializer(sale).data, status=status.HTTP_201_CREATED)


class SaleInvoicePdfView(APIView):
    permission_classes = [HasBusinessContext]

    def get(self, request, pk: int):
        sale = get_object_or_404(Sale, id=pk, business=request.user.business)
        pdf_bytes = build_invoice_pdf(sale)
        resp = HttpResponse(pdf_bytes, content_type="application/pdf")
        resp["Content-Disposition"] = f'attachment; filename="{sale.invoice_no}.pdf"'
        return resp


class PurchaseListCreateView(APIView):
    permission_classes = [IsOwnerOrManager]

    def get(self, request):
        qs = (
            Purchase.objects.filter(business=request.user.business)
            .select_related("supplier")
            .prefetch_related("items__product")[:100]
        )
        return Response({"purchases": PurchaseSerializer(qs, many=True).data})

    def post(self, request):
        ser = PurchaseCreateSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        d = ser.validated_data
        purchase = create_purchase_order(
            business=request.user.business,
            user=request.user,
            supplier_id=d.get("supplier_id"),
            items_data=d["items"],
            reference_no=d.get("reference_no", ""),
        )
        return Response(PurchaseSerializer(purchase).data, status=status.HTTP_201_CREATED)


class PurchaseConfirmView(APIView):
    permission_classes = [IsOwnerOrManager]

    def post(self, request, pk: int):
        purchase = get_object_or_404(Purchase, id=pk, business=request.user.business)
        confirmed = confirm_purchase_order(
            business=request.user.business, user=request.user, purchase=purchase
        )
        return Response(PurchaseSerializer(confirmed).data)


class ReportSummaryView(APIView):
    permission_classes = [IsOwnerOrManager]

    def get(self, request):
        range_key = request.query_params.get("range", "monthly").lower()
        if range_key not in {"daily", "weekly", "monthly"}:
            range_key = "monthly"
        summary = compute_business_summary(
            business=request.user.business, range_key=range_key, include_profit=True
        )
        return Response(summary)


class ReportExportView(APIView):
    permission_classes = [IsOwnerOrManager]

    def get(self, request):
        range_key = request.query_params.get("range", "monthly").lower()
        fmt = request.query_params.get("file_type", "pdf").lower()
        summary = compute_business_summary(
            business=request.user.business, range_key=range_key, include_profit=True
        )
        if fmt == "xlsx":
            content = build_summary_excel(request.user.business, summary)
            resp = HttpResponse(
                content,
                content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            )
            resp["Content-Disposition"] = f'attachment; filename="biznex-{range_key}.xlsx"'
            return resp

        content = build_summary_pdf(request.user.business, summary)
        resp = HttpResponse(content, content_type="application/pdf")
        resp["Content-Disposition"] = f'attachment; filename="biznex-{range_key}.pdf"'
        return resp


class AiForecastView(APIView):
    permission_classes = [IsOwnerOrManager]

    def get(self, request):
        horizon = int(request.query_params.get("horizon_days", 7))
        horizon = max(1, min(30, horizon))
        forecasts = generate_demand_forecasts(request.user.business, horizon_days=horizon)
        category_forecasts = generate_category_forecasts(
            request.user.business, horizon_days=horizon
        )
        return Response(
            {
                "horizon_days": horizon,
                "forecasts": forecasts,
                "category_forecasts": category_forecasts,
                "top_predicted_category": category_forecasts[0] if category_forecasts else None,
            }
        )


class AiAssistantView(APIView):
    permission_classes = [IsOwner]

    def post(self, request):
        question = (request.data.get("question") or "").strip()
        if not question:
            return Response(
                {"error": "Please enter a business question."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        result = answer_business_question(
            business=request.user.business, user=request.user, question=question
        )
        return Response(result)


class SystemStatusView(APIView):
    permission_classes = [HasBusinessContext]

    def get(self, request):
        return Response({
            "ai_provider": "Amazon Bedrock (Nova Lite)" if settings.AI_PROVIDER == "bedrock" else f"Local / {settings.AI_PROVIDER.upper()}",
            "storage": f"Amazon S3 ({settings.S3_BUCKET_NAME})" if settings.S3_BUCKET_NAME else "Local Media Storage",
            "database": "Amazon RDS PostgreSQL" if "postgresql" in settings.DATABASES["default"]["ENGINE"] else "SQLite Dev Engine",
            "region": settings.AWS_REGION,
        })


class PurchaseScanBillView(APIView):
    permission_classes = [IsOwnerOrManager]

    def post(self, request):
        upload = request.FILES.get("file")
        if not upload:
            return Response({"error": "Upload a supplier bill photo (JPG/PNG)."}, status=400)
        image_bytes = upload.read()
        stored = maybe_store_export(f"bill-{upload.name}", image_bytes, upload.content_type or "image/jpeg")
        scan = scan_supplier_bill_image(business=request.user.business, image_bytes=image_bytes, content_type=upload.content_type or "image/jpeg")
        items = [{"product_id": r["product_id"], "quantity": r["quantity"], **({"unit_cost": r["unit_cost"]} if r.get("unit_cost") else {})} for r in scan["items"]]
        supplier = Supplier.objects.filter(business=request.user.business).first()
        po = create_purchase_order(business=request.user.business, user=request.user, supplier_id=supplier.id if supplier else None, items_data=items)
        return Response({"provider": scan["provider"], "stored_bill": stored, "purchase": PurchaseSerializer(po).data}, status=201)


class VoiceBillParseView(APIView):
    permission_classes = [HasBusinessContext]

    def post(self, request):
        transcript = (request.data.get("transcript") or "").strip()
        if not transcript:
            return Response({"error": "Transcript required."}, status=400)
        return Response(parse_voice_order_text(business=request.user.business, transcript=transcript))


class PurchaseDetailView(APIView):
    permission_classes = [IsOwnerOrManager]

    def delete(self, request, pk: int):
        po = get_object_or_404(Purchase, id=pk, business=request.user.business)
        if po.status == Purchase.STATUS_CONFIRMED:
            return Response(
                {"error": "Confirmed supplier orders cannot be deleted for audit safety."},
                status=400,
            )
        po.delete()
        return Response({"deleted": True})


class AiSpeakView(APIView):
    permission_classes = [HasBusinessContext]

    def post(self, request):
        from core.aws_services import synthesize_speech_mp3
        text = (request.data.get("text") or "").strip()
        if not text:
            return Response({"error": "Text is required."}, status=status.HTTP_400_BAD_REQUEST)
        try:
            mp3 = synthesize_speech_mp3(text)
            return HttpResponse(mp3, content_type="audio/mpeg")
        except Exception as exc:
            return Response({"error": str(exc)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


class AwsSnsSubscribeView(APIView):
    permission_classes = [IsOwnerOrManager]

    def post(self, request):
        from core.aws_services import subscribe_owner_email
        email = (request.data.get("email") or "").strip()
        if "@" not in email:
            return Response({"error": "Valid email required."}, status=status.HTTP_400_BAD_REQUEST)
        try:
            arn = subscribe_owner_email(email)
            return Response({"status": "Confirmation email sent via Amazon SNS", "subscription": arn})
        except Exception as exc:
            return Response({"error": str(exc)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


class AwsAuditLogView(APIView):
    permission_classes = [IsOwnerOrManager]

    def get(self, request):
        from core.aws_services import list_audit_from_dynamodb
        try:
            items = list_audit_from_dynamodb(request.user.business_id)
            return Response({"table": "biznex_audit_log", "items": items})
        except Exception as exc:
            return Response({"error": str(exc), "items": []}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


class AwsCloudStatusView(APIView):
    permission_classes = [IsOwnerOrManager]

    def get(self, request):
        from core.aws_services import get_cloud_status
        return Response(get_cloud_status())


class AiTranslateView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        text = (request.data.get("text") or "").strip()
        target_lang = (request.data.get("target_lang") or "hi").strip()
        if not text:
            return Response({"detail": "Text is required."}, status=status.HTTP_400_BAD_REQUEST)
        try:
            from core.aws_services import translate_text
            translated = translate_text(text, target_lang)
            return Response({"translated_text": translated, "target_lang": target_lang, "provider": "amazon-translate"})
        except Exception as exc:
            return Response({"detail": f"Translate failed: {exc}"}, status=status.HTTP_502_BAD_GATEWAY)


class SendInvoiceEmailView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, pk):
        to_email = (request.data.get("email") or "").strip()
        if not to_email:
            return Response({"detail": "Recipient email is required."}, status=status.HTTP_400_BAD_REQUEST)
        sale = Sale.objects.filter(id=pk, business=request.user.business).select_related("customer", "business").first()
        if not sale:
            return Response({"detail": "Sale not found."}, status=status.HTTP_404_NOT_FOUND)
        try:
            from core.aws_services import send_invoice_email
            msg_id = send_invoice_email(
                to_email=to_email,
                invoice_no=sale.invoice_no,
                total=f"{sale.total:.2f}",
                customer_name=sale.customer.name if sale.customer else "Walk-in Customer",
                sale_status=sale.status,
                business_name=sale.business.name,
            )
            return Response({"status": "sent", "message_id": msg_id, "provider": "amazon-ses"})
        except Exception as exc:
            return Response({"detail": f"SES error: {exc}"}, status=status.HTTP_502_BAD_GATEWAY)


class CognitoLoginView(APIView):
    permission_classes = [AllowAny]

    def post(self, request):
        import requests as http_requests
        code = (request.data.get("code") or "").strip()
        redirect_uri = (request.data.get("redirect_uri") or "http://localhost:3000/auth/callback").strip()
        code_verifier = (request.data.get("code_verifier") or "").strip()
        if not code:
            return Response({"detail": "Authorization code is required."}, status=status.HTTP_400_BAD_REQUEST)

        token_data = {
            "grant_type": "authorization_code",
            "client_id": "10g8cb78f9lkhdsppusj9dvbah",
            "code": code,
            "redirect_uri": redirect_uri,
        }
        if code_verifier:
            token_data["code_verifier"] = code_verifier

        tok_resp = http_requests.post("https://ap-southeast-26eupexg1h.auth.ap-southeast-2.amazoncognito.com/oauth2/token", data=token_data, timeout=15)
        if tok_resp.status_code != 200:
            print("COGNITO TOKEN ERROR:", tok_resp.text, token_data)
            return Response({"detail": f"Cognito token exchange failed: {tok_resp.text}"}, status=status.HTTP_401_UNAUTHORIZED)

        access_tok = tok_resp.json().get("access_token", "")
        u_resp = http_requests.get(
            "https://ap-southeast-26eupexg1h.auth.ap-southeast-2.amazoncognito.com/oauth2/userInfo",
            headers={"Authorization": f"Bearer {access_tok}"},
            timeout=15,
        )
        if u_resp.status_code != 200:
            return Response({"detail": "Failed to fetch Cognito user profile."}, status=status.HTTP_401_UNAUTHORIZED)

        info = u_resp.json()
        email = (info.get("email") or "").strip().lower()
        name = (info.get("name") or email.split("@")[0] or "Owner").strip()
        if not email:
            return Response({"detail": "Cognito account did not provide an email."}, status=status.HTTP_400_BAD_REQUEST)

        user = User.objects.filter(email=email).first()
        if not user:
            with transaction.atomic():
                biz = Business.objects.create(name=f"{name}'s Store")
                base_un = email.split("@")[0][:24] or "owner"
                un = base_un
                n = 1
                while User.objects.filter(username=un).exists():
                    un = f"{base_un}_{n}"
                    n += 1
                user = User.objects.create_user(
                    username=un,
                    email=email,
                    first_name=name[:30],
                    role=User.ROLE_OWNER,
                    business=biz,
                )
        return Response(_token_payload(user))


class AiTranscribeView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        audio = request.FILES.get("audio")
        lang = (request.data.get("language_code") or "en-IN").strip()
        if not audio:
            return Response({"detail": "Audio file is required."}, status=status.HTTP_400_BAD_REQUEST)
        fmt = "webm"
        name = (audio.name or "").lower()
        for ext in ("wav", "mp3", "mp4", "ogg", "flac", "webm"):
            if name.endswith("." + ext):
                fmt = ext
                break
        try:
            from core.aws_services import transcribe_audio_bytes
            text = transcribe_audio_bytes(audio.read(), media_format=fmt, language_code=lang)
            return Response({"transcript": text, "language_code": lang, "provider": "amazon-transcribe"})
        except Exception as exc:
            return Response({"detail": f"Transcribe error: {exc}"}, status=status.HTTP_502_BAD_GATEWAY)


class RekognitionDetectView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        img = request.FILES.get("image")
        if not img:
            return Response({"error": "Image file is required."}, status=400)
        try:
            from .aws_services import detect_product_labels
            labels = detect_product_labels(img.read())
            return Response({"labels": labels})
        except Exception as exc:
            return Response({"error": f"Rekognition error: {exc}"}, status=500)