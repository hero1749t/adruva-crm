import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Upload, FileText, AlertCircle, CheckCircle2, ArrowRight } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { useCustomFieldDefs } from "@/hooks/useCustomFields";
import {
  CRM_IMPORT_FIELDS,
  importLeadsCsv,
  downloadCsvTemplate,
  previewCsvHeaders,
  type ImportResult,
} from "@/lib/csv-utils";

interface ImportLeadsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const ImportLeadsDialog = ({ open, onOpenChange }: ImportLeadsDialogProps) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [csvHeaders, setCsvHeaders] = useState<string[]>([]);
  const [rowCount, setRowCount] = useState(0);
  const [columnMapping, setColumnMapping] = useState<Record<string, string>>({});
  const [importing, setImporting] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { data: customFieldDefs = [] } = useCustomFieldDefs("lead");

  const targetOptions = [
    { value: "ignore", label: "— Ignore Column —" },
    ...CRM_IMPORT_FIELDS.map((f) => ({
      value: f.key,
      label: f.required ? `${f.label} *` : f.label,
    })),
    ...customFieldDefs.map((d) => ({
      value: d.field_key,
      label: `${d.label} (Custom)`,
    })),
  ];

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (f && (f.type === "text/csv" || f.name.toLowerCase().endsWith(".csv"))) {
      setFile(f);
      setResult(null);
      try {
        const preview = await previewCsvHeaders(f);
        setCsvHeaders(preview.headers);
        setRowCount(preview.rowCount);
        setColumnMapping(preview.suggestedMapping);
      } catch (err: any) {
        toast({ title: "Failed to read CSV headers", description: err.message, variant: "destructive" });
      }
    } else if (f) {
      toast({ title: "Invalid file", description: "Please select a CSV file", variant: "destructive" });
    }
  };

  const handleImport = async () => {
    if (!file) return;
    setImporting(true);
    try {
      const res = await importLeadsCsv(file, columnMapping);
      setResult(res);
      if (res.success > 0) {
        queryClient.invalidateQueries({ queryKey: ["leads"] });
        queryClient.invalidateQueries({ queryKey: ["leads-kanban"] });
        toast({ title: `${res.success} leads imported successfully` });
      }
    } catch (err: any) {
      toast({ title: "Import failed", description: err.message, variant: "destructive" });
    } finally {
      setImporting(false);
    }
  };

  const handleClose = () => {
    setFile(null);
    setCsvHeaders([]);
    setRowCount(0);
    setColumnMapping({});
    setResult(null);
    onOpenChange(false);
  };

  const mappedTargets = new Set(Object.values(columnMapping).filter((v) => v && v !== "ignore"));
  const missingRequired = ["name", "email", "phone"].filter((f) => !mappedTargets.has(f));

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="font-display">Import Leads (Smart Mapping)</DialogTitle>
          <DialogDescription>
            Upload any scraped or standard CSV file. Columns auto-map to CRM & custom fields, and priorities (A/B/C) normalize to A1–C3.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <Button
            variant="outline"
            size="sm"
            className="w-full gap-2"
            onClick={downloadCsvTemplate}
          >
            <FileText className="h-4 w-4" />
            Download CSV Template
          </Button>

          <div
            onClick={() => fileRef.current?.click()}
            className="flex cursor-pointer flex-col items-center gap-2 rounded-lg border-2 border-dashed border-border p-5 transition-colors hover:border-primary/50 hover:bg-muted/30"
          >
            <Upload className="h-7 w-7 text-muted-foreground" />
            <p className="text-sm text-muted-foreground">
              {file ? `${file.name} (${rowCount} rows)` : "Click to select a CSV file"}
            </p>
            {file && (
              <p className="text-xs text-muted-foreground">
                {(file.size / 1024).toFixed(1)} KB
              </p>
            )}
            <input
              ref={fileRef}
              type="file"
              accept=".csv"
              className="hidden"
              onChange={handleFileChange}
            />
          </div>

          {csvHeaders.length > 0 && !result && (
            <div className="space-y-2 rounded-lg border border-border bg-muted/20 p-3">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[10px] font-medium uppercase tracking-widest text-primary">
                  Column Mapping ({csvHeaders.length} detected)
                </span>
                {missingRequired.length > 0 && (
                  <span className="text-[11px] text-destructive">
                    Map required: {missingRequired.join(", ")}
                  </span>
                )}
              </div>
              <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
                {csvHeaders.map((header) => (
                  <div key={header} className="flex items-center gap-2 text-xs">
                    <span className="w-40 truncate rounded bg-muted px-2 py-1.5 font-mono text-[11px] text-foreground" title={header}>
                      {header}
                    </span>
                    <ArrowRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    <Select
                      value={columnMapping[header] || "ignore"}
                      onValueChange={(v) =>
                        setColumnMapping((prev) => ({ ...prev, [header]: v }))
                      }
                    >
                      <SelectTrigger className="h-8 flex-1 border-border bg-background text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {targetOptions.map((opt) => (
                          <SelectItem key={opt.value} value={opt.value}>
                            {opt.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                ))}
              </div>
            </div>
          )}

          {result && (
            <div className="space-y-2 rounded-lg border border-border bg-muted/20 p-3">
              {result.success > 0 && (
                <div className="flex items-center gap-2 text-sm text-success">
                  <CheckCircle2 className="h-4 w-4" />
                  {result.success} leads imported successfully
                </div>
              )}
              {result.errors.length > 0 && (
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-sm text-destructive">
                    <AlertCircle className="h-4 w-4" />
                    {result.errors.length} error{result.errors.length > 1 ? "s" : ""}
                  </div>
                  <div className="max-h-[120px] overflow-y-auto text-xs text-muted-foreground">
                    {result.errors.map((e, i) => (
                      <p key={i}>Row {e.row}: {e.message}</p>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={handleClose}>
              {result ? "Close" : "Cancel"}
            </Button>
            {!result && (
              <Button
                onClick={handleImport}
                disabled={!file || importing || missingRequired.length > 0}
              >
                {importing ? "Importing…" : "Import"}
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default ImportLeadsDialog;
