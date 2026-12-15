"use client";

import { ClipboardList, FileText, Send, X } from "lucide-react";
import { useEffect, useState } from "react";
import {
  CIRCULAR_TEMPLATES,
  SCHOOL_ACTION_FORMS,
  type CircularTemplate,
  type SchoolFormSpec,
} from "@/lib/templates";
import type { ActionFormType } from "@/lib/types";

interface TemplateFormModalProps {
  open: boolean;
  initialMode?: "templates" | "forms";
  onClose: () => void;
  onApplyTemplateText: (text: string) => void;
  onSubmitForm: (params: {
    formType: ActionFormType;
    summaryText: string;
    formData: Record<string, string>;
  }) => Promise<boolean>;
}

export function TemplateFormModal({
  open,
  initialMode = "templates",
  onClose,
  onApplyTemplateText,
  onSubmitForm,
}: TemplateFormModalProps) {
  const [mode, setMode] = useState<"templates" | "forms">(initialMode);
  const [selectedTpl, setSelectedTpl] = useState<CircularTemplate>(CIRCULAR_TEMPLATES[0]);
  const [selectedForm, setSelectedForm] = useState<SchoolFormSpec>(SCHOOL_ACTION_FORMS[0]);
  const [values, setValues] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setMode(initialMode);
      const defaults: Record<string, string> = {};
      for (const f of CIRCULAR_TEMPLATES[0].fields) {
        if (f.defaultValue) defaults[f.key] = f.defaultValue;
      }
      setValues(defaults);
    }
  }, [open, initialMode]);

  if (!open) return null;

  const selectTemplate = (tpl: CircularTemplate) => {
    setSelectedTpl(tpl);
    const defaults: Record<string, string> = {};
    for (const f of tpl.fields) {
      if (f.defaultValue) defaults[f.key] = f.defaultValue;
    }
    setValues(defaults);
  };

  const selectFormSpec = (spec: SchoolFormSpec) => {
    setSelectedForm(spec);
    setValues({});
  };

  const handleInsertTemplate = () => {
    const formatted = selectedTpl.format(values);
    onApplyTemplateText(formatted);
    onClose();
  };

  const handleSendForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const formData: Record<string, string> = {};
      for (const f of selectedForm.fields) {
        formData[f.label] = (values[f.key] || "").trim() || "—";
      }
      const summaryLines = Object.entries(formData).map(([k, v]) => `${k}: ${v}`);
      const ok = await onSubmitForm({
        formType: selectedForm.type,
        summaryText: `📋 ${selectedForm.title}\n${summaryLines.join("\n")}`,
        formData,
      });
      if (ok) onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="flex max-h-[86vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-[#202c33]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setMode("templates")}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold ${
                mode === "templates"
                  ? "bg-[#00a884] text-white"
                  : "bg-slate-100 text-slate-600 dark:bg-[#111b21] dark:text-slate-300"
              }`}
            >
              <FileText className="h-3.5 w-3.5" />
              Circular Templates
            </button>
            <button
              type="button"
              onClick={() => setMode("forms")}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold ${
                mode === "forms"
                  ? "bg-[#00a884] text-white"
                  : "bg-slate-100 text-slate-600 dark:bg-[#111b21] dark:text-slate-300"
              }`}
            >
              <ClipboardList className="h-3.5 w-3.5" />
              Quick Action Forms
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-black/5 dark:hover:bg-white/10"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {mode === "templates" ? (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-1.5">
                {CIRCULAR_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => selectTemplate(tpl)}
                    className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                      selectedTpl.id === tpl.id
                        ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                        : "bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-[#111b21] dark:text-slate-300"
                    }`}
                  >
                    {tpl.label}
                  </button>
                ))}
              </div>

              <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-700 dark:bg-[#111b21]">
                <div className="text-xs font-bold text-slate-900 dark:text-white">
                  {selectedTpl.title}
                </div>
                {selectedTpl.fields.map((f) => (
                  <div key={f.key}>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                      {f.label}
                    </label>
                    <input
                      type="text"
                      value={values[f.key] || ""}
                      onChange={(e) => setValues((p) => ({ ...p, [f.key]: e.target.value }))}
                      placeholder={f.placeholder}
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-[#00a884] dark:border-slate-700 dark:bg-[#202c33] dark:text-white"
                    />
                  </div>
                ))}
              </div>

              <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3 text-xs whitespace-pre-wrap text-slate-700 dark:border-emerald-900/40 dark:bg-[#111b21] dark:text-slate-200">
                {selectedTpl.format(values)}
              </div>

              <button
                type="button"
                onClick={handleInsertTemplate}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#00a884] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#008f6f]"
              >
                <Send className="h-3.5 w-3.5" />
                Insert Into Message Box
              </button>
            </div>
          ) : (
            <form onSubmit={handleSendForm} className="space-y-4">
              <div className="flex flex-wrap gap-1.5">
                {SCHOOL_ACTION_FORMS.map((spec) => (
                  <button
                    key={spec.type}
                    type="button"
                    onClick={() => selectFormSpec(spec)}
                    className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                      selectedForm.type === spec.type
                        ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                        : "bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-[#111b21] dark:text-slate-300"
                    }`}
                  >
                    {spec.label}
                  </button>
                ))}
              </div>

              <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-700 dark:bg-[#111b21]">
                <div className="text-xs font-bold text-slate-900 dark:text-white">
                  {selectedForm.title}
                </div>
                {selectedForm.fields.map((f) => (
                  <div key={f.key}>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                      {f.label}
                    </label>
                    <input
                      type="text"
                      required
                      value={values[f.key] || ""}
                      onChange={(e) => setValues((p) => ({ ...p, [f.key]: e.target.value }))}
                      placeholder={f.placeholder}
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-[#00a884] dark:border-slate-700 dark:bg-[#202c33] dark:text-white"
                    />
                  </div>
                ))}
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#00a884] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#008f6f] disabled:opacity-60"
              >
                <Send className="h-3.5 w-3.5" />
                {submitting ? "Submitting..." : `Submit ${selectedForm.label}`}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
