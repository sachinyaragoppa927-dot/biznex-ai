# BIZNEX AI by Astra

**AI-Powered Multi-Tenant Retail & Inventory OS for Indian Kirana & MSME Stores**

BIZNEX AI replaces error-prone paper registers and disconnected billing tools with an atomic, voice-enabled, multi-tenant retail platform powered by **9 live AWS services** (plus **AWS Amplify** hosting).

---

## Core Architecture & Engineering Guarantees

- **Multi-Tenant Isolation:** Every query, ledger entry, and AI tool call is strictly scoped by `business_id`.
- **3-Role RBAC:** Enforced permissions for `OWNER`, `MANAGER`, and `STAFF`.
- **Atomic Checkout & Stock Integrity:** Sales and purchases use `transaction.atomic()` + `select_for_update()` with strict no-negative-stock enforcement.
- **Append-Only Stock Ledger:** Every inventory change is recorded in an immutable `stock_movements` ledger.
- **Safe AI Tool-Calling:** Amazon Bedrock (`amazon.nova-lite-v1:0`) queries structured business tools—never exposing raw SQL to the LLM.

---

## System Architecture

```mermaid
flowchart LR
    User["Shopkeeper / Staff (Next.js + Tailwind)"] -->|JWT / OAuth2| Cognito["Amazon Cognito"]
    User -->|REST API| Django["Django REST Backend"]
    User -->|Camera Scan| Barcode["html5-qrcode Scanner"]
    User -->|Mic Input| WebSpeech["Web Speech API (en/hi/kn/ta)"]

    Django -->|Atomic Ledger| DB[("PostgreSQL / SQLite")]
    Django -->|AI Insights| Bedrock["Amazon Bedrock (Nova Lite)"]
    Django -->|Bill OCR| Textract["Amazon Textract"]
    Django -->|Regional UI| Translate["Amazon Translate (6 Languages)"]
    Django -->|Voice Readback| Polly["Amazon Polly (Kajal / Aditi)"]
    Django -->|Invoice Emails| SES["Amazon SES"]
    Django -->|Low-Stock Alerts| SNS["Amazon SNS"]
    Django -->|PDF & Media| S3["Amazon S3"]
    Django -->|Audit Trail| DynamoDB["Amazon DynamoDB"]
```

---

## 9 Live AWS Services (`ap-southeast-2`)

| AWS Service | Role in BIZNEX AI |
| :--- | :--- |
| **Amazon Bedrock** | Powers **Astra AI Insights** (`amazon.nova-lite-v1:0`) with controlled tool-calling over live sales & stock data |
| **Amazon Textract** | Scans supplier bill photos (`AnalyzeExpense`) on `/purchases` to auto-fill line items & totals |
| **Amazon Translate** | Translates AI insights into 6 Indian languages (`English`, `Kannada`, `Hindi`, `Tamil`, `Telugu`, `Marathi`) |
| **Amazon Polly** | Reads AI summaries aloud using Indian voices (`Kajal` Neural / `Aditi` Standard) |
| **Amazon SES** | Emails customer invoices directly from `/billing` |
| **Amazon SNS** | Sends real-time low-stock alerts to store owners |
| **Amazon S3** | Stores generated invoice PDFs, CSV exports, and bill uploads |
| **Amazon DynamoDB** | Stores the immutable `biznex_audit_log` for sensitive operations |
| **Amazon Cognito** | Managed OAuth2/OIDC sign-in (`Sign in with Amazon Cognito`) |

*Frontend deployment configured for **AWS Amplify Hosting** via `amplify.yml`.*

---

## Key Features

- **Fast Billing & Camera Barcode Scanner (`/billing`):** Scan product barcodes using any laptop/phone camera (`html5-qrcode`), generate atomic bills, and email invoices via Amazon SES.
- **Smart Purchases & Bill OCR (`/purchases`):** Upload supplier bills and extract items automatically with Amazon Textract.
- **AI Business Copilot (`/ai`):** Ask questions by typing or speaking (`en-IN`, `hi-IN`, `kn-IN`, `ta-IN`), translate answers into regional languages, and listen via Amazon Polly.
- **Cloud Health Dashboard (`/settings`):** Live status monitor for all 9 connected AWS services.

---

## Local Setup

### 1. Backend (Django)

```bash
cd backend
python -m venv .venv
# Windows: .venv\Scripts\activate | Mac/Linux: source .venv/bin/activate
pip install -r requirements.txt
python manage.py migrate
python manage.py test
python manage.py runserver
```

### 2. Frontend (Next.js)

```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:3000`.

### Demo Accounts

| Role | Username | Password |
| :--- | :--- | :--- |
| **Owner** | `owner_demo` | `Password123!` |
| **Manager** | `manager_demo` | `Password123!` |
| **Staff** | `staff_demo` | `Password123!` |

---

## 2.5-Minute Demo Flow

1. **Login (`/settings`):** Sign in with `owner_demo` or **Amazon Cognito** and show all **9 green AWS service cards**.
2. **Billing (`/billing`):** Open **Scan Barcode (Camera)**, complete an atomic checkout, and send the invoice email via **Amazon SES**.
3. **Purchases (`/purchases`):** Upload a supplier bill image and extract items with **Amazon Textract**.
4. **AI Insights (`/ai`):** Ask a business question using **Voice Input**, translate the insight into **Kannada/Hindi** with **Amazon Translate**, and play the audio with **Amazon Polly**.