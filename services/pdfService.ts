import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";

export const generateSanctionLetter = (
  userName: string,
  loanAmount: number,
  tenureMonths: number
) => {
  const doc = new jsPDF();
  const interestRate = 12; // Fixed rate for demo
  
  // Calculate EMI
  // P * r * (1 + r)^n / ((1 + r)^n - 1)
  const r = interestRate / (12 * 100);
  const emi = (loanAmount * r * Math.pow(1 + r, tenureMonths)) / (Math.pow(1 + r, tenureMonths) - 1);

  // --- Design ---
  
  // Header Background
  doc.setFillColor(236, 72, 153); // Pink-500
  doc.rect(0, 0, 210, 50, 'F');
  
  // Logo Placeholder
  doc.setFillColor(255, 255, 255);
  doc.circle(25, 25, 12, 'F');
  doc.setTextColor(236, 72, 153); // Pink-500
  doc.setFontSize(10);
  doc.setFont("helvetica", "bold");
  doc.text("LO", 21, 28);

  // Company Name & Address
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(22);
  doc.text("Loner Financial", 45, 22);
  
  doc.setFontSize(10);
  doc.setFont("helvetica", "normal");
  doc.text("123 AI Boulevard, Silicon Valley, CA 94025", 45, 32);
  doc.text("support@loner.ai | +1 (800) 123-4567", 45, 38);

  // Title
  doc.setTextColor(0, 0, 0);
  doc.setFontSize(18);
  doc.setFont("helvetica", "bold");
  doc.text("SANCTION LETTER", 105, 70, { align: "center" });
  doc.line(80, 72, 130, 72);

  // Body
  doc.setFontSize(11);
  doc.setFont("helvetica", "normal");
  const today = new Date().toLocaleDateString();
  
  doc.text(`Date: ${today}`, 15, 90);
  doc.text(`Dear ${userName},`, 15, 100);

  const bodyText = `We are pleased to inform you that your application for a personal loan has been APPROVED based on your credit score and income verification. This letter serves as an official confirmation of your loan details.`;
  const splitText = doc.splitTextToSize(bodyText, 180);
  doc.text(splitText, 15, 110);

  // Table
  const tableData = [
    ["Applicant Name", userName],
    ["Loan Amount", `$${loanAmount.toLocaleString()}`],
    ["Interest Rate", `${interestRate}% per annum`],
    ["Tenure", `${tenureMonths} Months`],
    ["Monthly EMI", `$${emi.toFixed(2)}`]
  ];

  autoTable(doc, {
    startY: 135,
    head: [['Description', 'Details']],
    body: tableData,
    theme: 'grid',
    headStyles: { fillColor: [236, 72, 153], textColor: [255, 255, 255], halign: 'center' }, // Pink header
    columnStyles: { 0: { fontStyle: 'bold' }, 1: { halign: 'right' } },
    alternateRowStyles: { fillColor: [253, 242, 248] }, // Pink-50
    styles: { fontSize: 11, cellPadding: 6 }
  });

  // Footer
  const finalY = (doc as any).lastAutoTable.finalY + 30;
  
  doc.setDrawColor(0, 0, 0);
  doc.line(15, finalY, 75, finalY); // Signature Line
  
  doc.setFont("helvetica", "normal");
  doc.text("Authorized Signatory", 15, finalY + 5);
  doc.setFont("helvetica", "bold");
  doc.text("Loner Underwriting Team", 15, finalY + 12);
  
  doc.setFontSize(9);
  doc.setTextColor(150, 150, 150);
  doc.text("This is a computer-generated document and does not require a physical signature.", 105, 280, { align: "center" });

  doc.save(`Sanction_Letter_${userName.replace(/\s+/g, '_')}.pdf`);
};