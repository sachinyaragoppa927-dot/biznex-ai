BIZNEX AI by Astra

AI-powered retail operations, GST billing, inventory ledger, and multilingual business assistant built for Indian kirana stores and SMBs.

Live Demo

Web App (AWS Amplify): https://main.d3148pan3m70y7.amplifyapp.com

Backend API (Render): https://biznex-ai-foip.onrender.com/api/v1

Demo Logins (password for all: Password123!):

Owner: owner_demo

Manager: manager_demo

Staff: staff_demo

Note: The free-tier backend spins down after 15 minutes of inactivity. The first load after a break may take ~30–60 seconds.

What It Solves

Small Indian retail shops lose revenue to stockouts, manual billing errors, uncollected customer credit (udhaar), and messy paper supplier invoices. BIZNEX AI combines a multi-tenant inventory ledger with practical AWS AI automation so shopkeepers can bill faster, scan bills and products with a phone camera, and query their shop data in plain language.

Core Architecture & Engineering Invariants

Multi-Tenant Isolation: Every database query is strictly scoped to business_id.

3-Role RBAC: OWNER, MANAGER, and STAFF access controls.

Append-Only Inventory Ledger: Immutable stock_movements history with strict no-negative-stock enforcement.

Atomic Transactions: All sales and purchase receipts run inside transaction.atomic() with select_for_update() row locking.

Controlled AI Tool-Calling: Natural-language queries call safe, scoped Python tools against live shop data—zero raw SQL generation.

AWS Services Used

AWS Amplify — Static hosting & CI/CD for the Next.js 14 PWA frontend (out/ export).

Amazon Cognito — User pool authentication & hosted login callback flow.

Amazon Bedrock (amazon.nova-lite-v1:0) — Business assistant tool-calling, multilingual translation fallback, and vision-based supplier invoice parsing fallback.

Amazon Textract (AnalyzeExpense) — Extracts supplier name, line items, quantities, and prices from wholesale tax invoices.

Amazon Rekognition (DetectLabels) — Auto-tags uploaded product photos for faster inventory cataloging.

Amazon Translate — Regional Indian language translation (en, hi, kn, ta, te, mr) with automatic Bedrock fallback when restricted by org SCP.

Amazon Polly — Voice synthesis (Kajal / Aditi) for spoken AI responses.

Amazon SES — Sends customer invoices and udhaar payment reminder emails.

Amazon SNS — Low-stock alert notifications.

Amazon S3 — Stores exported reports and uploaded assets.

Amazon DynamoDB — Audit logging (biznex_audit_log).

Amazon CloudWatch — Custom application metrics (BIZNEX/AI).

Real-world workaround note: On the student AWS account, an Organization SCP explicitly denies translate:TranslateText and Amazon Transcribe. BIZNEX AI automatically falls back to Amazon Bedrock Nova Lite for regional translation and uses the browser Web Speech API for voice input.

Tech Stack

Frontend: Next.js 14, React, TypeScript, Tailwind CSS (static export PWA)

Backend: Django, Django REST Framework, SimpleJWT, Gunicorn, Boto3

AI / Data: Amazon Bedrock, Textract, Rekognition, Translate, Polly, Pandas, ReportLab, OpenPyXL, Pillow

Local Setup

Backend

cd backend
pip install -r requirements.txt
python manage.py migrate
python manage.py seed_demo_data
python manage.py runserver


Frontend

cd frontend
npm install
npm run dev


Configure AWS credentials (AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, AWS_REGION, BEDROCK_MODEL_ID, S3_BUCKET_NAME, SES_SENDER_EMAIL) in backend .env and NEXT_PUBLIC_API_URL in frontend .env.local.

Built By

Sachin Yaragoppa (@sachinyaragoppa927-dot)
