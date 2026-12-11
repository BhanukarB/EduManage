export interface ReceiptPdfInput {
  receiptNumber: string;
  organisationName: string;
  studentName: string;
  description: string;
  billingMonth: string | null;
  amountPaise: number;
  refundedPaise: number;
  methodLabel: string;
  referenceNumber: string | null;
  paidAtIso: string;
  paymentId: string;
}

function formatInr(paise: number): string {
  return `INR ${(paise / 100).toFixed(2)}`;
}

function escapePdfText(text: string): string {
  return text
    .replace(/[^\x20-\x7E]/g, '?')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

export function generateReceiptPdf(input: ReceiptPdfInput): Promise<Buffer> {
  const lines: string[] = [
    input.organisationName,
    'Payment Receipt',
    '',
    `Receipt Number: ${input.receiptNumber}`,
    `Payment ID: ${input.paymentId}`,
    `Student: ${input.studentName}`,
    `Fee Description: ${input.description}`,
    ...(input.billingMonth ? [`Billing Month: ${input.billingMonth}`] : []),
    `Amount Paid: ${formatInr(input.amountPaise)}`,
    `Payment Method: ${input.methodLabel}`,
    ...(input.referenceNumber
      ? [`Reference Number: ${input.referenceNumber}`]
      : []),
    `Paid At: ${input.paidAtIso}`,
    ...(input.refundedPaise > 0
      ? [`Refunded Amount: ${formatInr(input.refundedPaise)}`]
      : []),
    '',
    'Generated electronically from confirmed payment records.',
  ];

  const streamOps = ['BT', '/F1 12 Tf', '50 770 Td', '16 TL'];
  lines.forEach((line, index) => {
    const escaped = escapePdfText(line);
    if (index === 0) {
      streamOps.push(`/F1 16 Tf (${escaped}) Tj /F1 12 Tf`);
    } else {
      streamOps.push(`T* (${escaped}) Tj`);
    }
  });
  streamOps.push('ET');
  const stream = streamOps.join('\n');

  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n',
    `4 0 obj\n<< /Length ${Buffer.byteLength(stream, 'ascii')} >>\nstream\n${stream}\nendstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'ascii'));
    pdf += obj;
  }

  const xrefOffset = Buffer.byteLength(pdf, 'ascii');
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  return Promise.resolve(Buffer.from(pdf, 'ascii'));
}
