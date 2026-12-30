import React, { useEffect, useState } from "react";
import { Button, DatePicker, Input, InputNumber, Select, message } from "antd";
import { CopyOutlined, DeleteOutlined, DownloadOutlined, PlusOutlined } from "@ant-design/icons";
import dayjs, { type Dayjs } from "dayjs";
import { fmt } from "./utils/settlement";
import { downloadTableImage, renderTableImage, type ImageRow, type TableImage } from "./utils/tableImage";

interface Row {
  key: string;
  name: string;
  total: number | null;
}
interface Sheet {
  title: string;
  rows: Row[];
  commission: number | null;
  commissionIn: "%" | "amount";
  payment: number | null;
  oldType: "due" | "payment";
  old: number | null;
}

const newRow = (): Row => ({ key: `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name: "", total: null });
const empty = (): Sheet => ({ title: "", rows: [newRow()], commission: null, commissionIn: "%", payment: null, oldType: "due", old: null });
const round2 = (v: number) => Math.round(v * 100) / 100;
const storeKey = (date: string) => `commission-sheet:${date}`;

const load = (date: string): Sheet => {
  try {
    const saved = JSON.parse(localStorage.getItem(storeKey(date)) || "null");
    if (saved && Array.isArray(saved.rows)) return { ...empty(), ...saved };
  } catch {
    // start with an empty sheet
  }
  return empty();
};

// One day's sheet: game totals, less commission, less what was paid, then any old due or payment.
const Page: React.FC<{ date: Dayjs }> = ({ date }) => {
  const day = date.format("YYYY-MM-DD");
  const [sheet, setSheet] = useState(() => load(day));
  const set = (change: Partial<Sheet>) => setSheet((s) => ({ ...s, ...change }));
  const setRow = (key: string, change: Partial<Row>) => setSheet((s) => ({ ...s, rows: s.rows.map((r) => (r.key === key ? { ...r, ...change } : r)) }));

  useEffect(() => {
    try {
      localStorage.setItem(storeKey(day), JSON.stringify(sheet));
    } catch {
      // keeping the sheet is a convenience
    }
  }, [day, sheet]);

  const total = round2(sheet.rows.reduce((sum, r) => sum + (r.total || 0), 0));
  const commission = sheet.commissionIn === "%" ? round2((total * (sheet.commission || 0)) / 100) : sheet.commission || 0;
  const remaining = round2(total - commission);
  const balance = round2(remaining - (sheet.payment || 0));
  // a due adds to the final, a payment takes away from it
  const final = round2(balance + (sheet.oldType === "due" ? 1 : -1) * (sheet.old || 0));
  const balanceLabel = balance < 0 ? "Payment" : "Due";
  const finalLabel = final < 0 ? "Final payment" : "Final due";
  const commissionLabel = sheet.commissionIn === "%" ? `Commission ${sheet.commission || 0}%` : "Commission";

  const image = (): TableImage => {
    const line = (label: string, value: number, extra: Partial<ImageRow> = {}): ImageRow => ({ cells: [label, fmt(value)], ...extra });
    const bold = { bold: true, shaded: true };
    const rows: ImageRow[] = [
      ...sheet.rows.filter((r) => r.name.trim() || r.total).map((r) => line(r.name.trim() || "—", r.total || 0)),
      line("Total", total, bold),
      line(commissionLabel, commission),
      line("Remaining", remaining, bold),
      line("Paid", sheet.payment || 0),
      line(balanceLabel, balance, { ...bold, tone: balance < 0 ? "negative" : "positive" }),
      ...(sheet.old ? [line(sheet.oldType === "due" ? "Old due" : "Old payment", sheet.old)] : []),
      line(finalLabel, final, { ...bold, tone: final < 0 ? "negative" : "positive" }),
    ];
    return {
      title: sheet.title.trim() || "Sheet",
      subtitle: date.format("DD-MM-YYYY"),
      centered: true,
      sections: [{ columns: [{ header: "Game" }, { header: "Total", align: "right" }], rows }],
      fileName: `${(sheet.title.trim() || "Sheet").replace(/[^\w\- ]+/g, "")}_${day}.png`,
    };
  };
  const download = () => {
    downloadTableImage(image()).catch(() => message.error("Could not create the image"));
  };
  const copy = async () => {
    try {
      await navigator.clipboard.write([new ClipboardItem({ "image/png": renderTableImage(image()) })]);
      message.success("Image copied. Paste it where you want to send it.");
    } catch {
      download();
      message.info("Couldn't copy the image here, so it was downloaded instead.");
    }
  };

  const amount = (value: number | null, onChange: (v: number | null) => void, label: string) => (
    <InputNumber value={value} onChange={onChange} aria-label={label} placeholder="0" controls={false} inputMode="decimal" />
  );
  const result = (label: string, value: number, strong = false) => (
    <div className={`day-sheet__line${strong ? " day-sheet__line--strong" : ""}`}>
      <span>{label}</span>
      <span className={strong && value < 0 ? "day-sheet__negative" : ""}>{fmt(value)}</span>
    </div>
  );

  return (
    <div className="day-sheet">
      <Input value={sheet.title} onChange={(e) => set({ title: e.target.value })} placeholder="Name on the sheet (optional)" aria-label="Sheet name" />
      {sheet.rows.map((r) => (
        <div key={r.key} className="day-sheet__line">
          <Input value={r.name} onChange={(e) => setRow(r.key, { name: e.target.value })} placeholder="Game name" aria-label="Game name" />
          {amount(r.total, (v) => setRow(r.key, { total: v }), "Game total")}
          <Button type="text" danger icon={<DeleteOutlined />} aria-label={`Remove ${r.name || "row"}`} onClick={() => set({ rows: sheet.rows.filter((x) => x.key !== r.key) })} />
        </div>
      ))}
      <Button type="dashed" icon={<PlusOutlined />} onClick={() => set({ rows: [...sheet.rows, newRow()] })}>
        Add game
      </Button>
      {result("Total", total, true)}
      <div className="day-sheet__line">
        <span>Commission</span>
        <Select<Sheet["commissionIn"]>
          value={sheet.commissionIn}
          onChange={(v) => set({ commissionIn: v })}
          options={[{ value: "%", label: "%" }, { value: "amount", label: "Amount" }]}
          aria-label="Commission as"
          getPopupContainer={() => document.body}
        />
        {amount(sheet.commission, (v) => set({ commission: v }), "Commission")}
      </div>
      {result("Commission taken off", commission)}
      {result("Remaining", remaining, true)}
      <div className="day-sheet__line">
        <span>Payment</span>
        {amount(sheet.payment, (v) => set({ payment: v }), "Payment")}
      </div>
      {result(balanceLabel, balance, true)}
      <div className="day-sheet__line">
        <span>Add old</span>
        <Select<Sheet["oldType"]>
          value={sheet.oldType}
          onChange={(v) => set({ oldType: v })}
          options={[{ value: "due", label: "Old due" }, { value: "payment", label: "Old payment" }]}
          aria-label="Old due or payment"
          getPopupContainer={() => document.body}
        />
        {amount(sheet.old, (v) => set({ old: v }), "Old amount")}
      </div>
      {result(finalLabel, final, true)}
      <div className="day-sheet__line">
        <Button type="primary" icon={<CopyOutlined />} onClick={copy}>
          Copy image
        </Button>
        <Button icon={<DownloadOutlined />} onClick={download}>
          Download image
        </Button>
        <Button onClick={() => setSheet(empty())}>Clear</Button>
      </div>
    </div>
  );
};

const DaySheet: React.FC = () => {
  const [date, setDate] = useState<Dayjs>(dayjs());
  return (
    <div className="sheet-tab">
      <DatePicker value={date} format="DD-MM-YYYY" allowClear={false} onChange={(d) => d && setDate(d)} />
      <Page key={date.format("YYYY-MM-DD")} date={date} />
    </div>
  );
};

export default DaySheet;
