import type { ActionFormType } from "@/lib/types";

export interface CircularTemplate {
  id: string;
  label: string;
  badge: string;
  title: string;
  fields: Array<{ key: string; label: string; placeholder: string; defaultValue?: string }>;
  format: (values: Record<string, string>) => string;
}

export const CIRCULAR_TEMPLATES: CircularTemplate[] = [
  {
    id: "fee_reminder",
    label: "Fee Reminder",
    badge: "Accounts",
    title: "Term Fee Payment Reminder",
    fields: [
      { key: "term", label: "Term / Month", placeholder: "e.g. Q3 / January Fees" },
      { key: "dueDate", label: "Last Date", placeholder: "e.g. 20th Dec 2026" },
      { key: "classes", label: "Classes", placeholder: "e.g. Nursery to Class XII", defaultValue: "All Classes" },
    ],
    format: (v) =>
      `📢 SCHOOL ACCOUNTS NOTICE: ${v.term || "Tuition Fee"} Reminder\nDear Parents & Office Desk,\nPlease ensure pending dues for ${v.classes || "All Classes"} are cleared on or before ${v.dueDate || "the due date"}. Share receipt confirmation in Accounts Room.`,
  },
  {
    id: "holiday",
    label: "Holiday Notice",
    badge: "Circular",
    title: "Official School Holiday",
    fields: [
      { key: "date", label: "Holiday Date(s)", placeholder: "e.g. Friday, 25th Dec" },
      { key: "reason", label: "Occasion / Reason", placeholder: "e.g. Winter Break / Gazetted Holiday" },
      { key: "reopen", label: "School Reopens", placeholder: "e.g. Monday, 28th Dec at 8:00 AM" },
    ],
    format: (v) =>
      `📅 OFFICIAL HOLIDAY CIRCULAR\nSchool & administrative offices will remain closed on ${v.date || "scheduled date"} on account of ${v.reason || "official holiday"}. Regular classes & office duties resume on ${v.reopen || "next working day"}.`,
  },
  {
    id: "ptm",
    label: "PTM Schedule",
    badge: "Academics",
    title: "Parent-Teacher Meeting",
    fields: [
      { key: "date", label: "PTM Date", placeholder: "e.g. Saturday, 19th Dec" },
      { key: "timing", label: "Timings", placeholder: "e.g. 9:00 AM – 12:30 PM" },
      { key: "classes", label: "Classes / Wing", placeholder: "e.g. Classes I to X", defaultValue: "All Wings" },
    ],
    format: (v) =>
      `🤝 PTM NOTICE (${v.classes || "All Wings"})\nParent-Teacher Meeting is scheduled for ${v.date || "this Saturday"} from ${v.timing || "9:00 AM to 12:30 PM"}. Class teachers should keep progress reports & attendance sheets ready.`,
  },
  {
    id: "bus_delay",
    label: "Bus / Transport",
    badge: "Transport",
    title: "School Bus Route Update",
    fields: [
      { key: "route", label: "Route / Bus No.", placeholder: "e.g. Bus #4 (Sector 14)" },
      { key: "status", label: "Update / Delay", placeholder: "e.g. Running 15 mins late due to traffic" },
    ],
    format: (v) =>
      `🚌 TRANSPORT UPDATE — ${v.route || "School Bus"}\nUpdate: ${v.status || "Please note revised timing today."} Kindly coordinate with the transport desk and parents on this route.`,
  },
  {
    id: "exam_duty",
    label: "Exam / Duty",
    badge: "Exam Cell",
    title: "Exam & Invigilation Duty",
    fields: [
      { key: "exam", label: "Exam / Subject", placeholder: "e.g. Pre-Board Mathematics" },
      { key: "date", label: "Date & Reporting Time", placeholder: "e.g. Tomorrow, 8:15 AM" },
      { key: "venue", label: "Hall / Room", placeholder: "e.g. Exam Hall A & Block B" },
    ],
    format: (v) =>
      `📝 EXAM CELL NOTICE — ${v.exam || "Examination"}\nInvigilators & support staff are requested to report at ${v.venue || "Exam Hall"} by ${v.date || "8:15 AM"} to collect sealed question bundles.`,
  },
];

export interface SchoolFormSpec {
  type: ActionFormType;
  label: string;
  title: string;
  fields: Array<{ key: string; label: string; placeholder: string }>;
}

export const SCHOOL_ACTION_FORMS: SchoolFormSpec[] = [
  {
    type: "leave",
    label: "Leave Request",
    title: "Staff Leave Application",
    fields: [
      { key: "dates", label: "Leave Date(s)", placeholder: "e.g. 18 Dec – 19 Dec (2 days)" },
      { key: "reason", label: "Reason", placeholder: "e.g. Family function / Medical" },
      { key: "substitute", label: "Arrangement / Substitute", placeholder: "e.g. Covered by Mr. Sharma" },
    ],
  },
  {
    type: "gate_pass",
    label: "Gate Pass",
    title: "Student / Visitor Early-Exit Gate Pass",
    fields: [
      { key: "person", label: "Student / Visitor Name & Class", placeholder: "e.g. Aarav Verma (Class 7-B)" },
      { key: "guardian", label: "Picked Up By / ID", placeholder: "e.g. Mother (Mrs. Verma · Phone verified)" },
      { key: "time", label: "Exit Time & Reason", placeholder: "e.g. 12:15 PM · Dental Appointment" },
    ],
  },
  {
    type: "repair",
    label: "IT / Repair Ticket",
    title: "Maintenance & IT Support Ticket",
    fields: [
      { key: "location", label: "Office / Room", placeholder: "e.g. Accounts Office PC #2 / Lab 1" },
      { key: "issue", label: "Issue Description", placeholder: "e.g. Printer jammed / Wi-Fi router down" },
      { key: "urgency", label: "Urgency", placeholder: "e.g. High — needed before 2 PM" },
    ],
  },
];
