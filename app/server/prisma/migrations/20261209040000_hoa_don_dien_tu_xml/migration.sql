-- PL-66 (CHUA-DOI-CHIEU, Issue #37): hóa đơn điện tử đầu vào đọc từ XML. Tiền là số nguyên đồng.
CREATE TABLE "InboundEInvoice" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "parserCode" TEXT NOT NULL,
    "legalStatus" TEXT NOT NULL DEFAULT 'CHUA-DOI-CHIEU',
    "sellerName" TEXT NOT NULL,
    "sellerTaxCode" TEXT NOT NULL,
    "sellerAddress" TEXT,
    "buyerName" TEXT,
    "buyerTaxCode" TEXT,
    "series" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "issuedOn" DATE NOT NULL,
    "currency" TEXT NOT NULL,
    "amountBeforeTax" BIGINT NOT NULL,
    "vatAmount" BIGINT NOT NULL,
    "totalAmount" BIGINT NOT NULL,
    "amountInWords" TEXT,
    "taxAuthorityCode" TEXT,
    "warnings" JSONB NOT NULL,
    "sourceXml" TEXT NOT NULL,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "InboundEInvoice_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "InboundEInvoiceLine" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "invoiceId" UUID NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "unit" TEXT,
    "quantity" DECIMAL(20,4) NOT NULL,
    "unitPrice" BIGINT NOT NULL,
    "lineTotal" BIGINT NOT NULL,
    "vatRateLabel" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "InboundEInvoiceLine_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "InboundEInvoice_sellerTaxCode_series_number_key" ON "InboundEInvoice"("sellerTaxCode", "series", "number");
CREATE INDEX "InboundEInvoice_projectId_issuedOn_idx" ON "InboundEInvoice"("projectId", "issuedOn");
CREATE INDEX "InboundEInvoiceLine_invoiceId_idx" ON "InboundEInvoiceLine"("invoiceId");

ALTER TABLE "InboundEInvoiceLine" ADD CONSTRAINT "InboundEInvoiceLine_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "InboundEInvoice"("id") ON DELETE CASCADE ON UPDATE CASCADE;
