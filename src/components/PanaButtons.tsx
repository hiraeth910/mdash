import React, { useState } from "react";
import { Button, Dropdown, Input } from "antd";
import type { MenuProps } from "antd";

// The standard single/double/triple pana charts, grouped by digit (digit = the numbers' digit sum
// mod 10). Clicking a digit inserts that whole group as one "numbers=amount" line, which the parser
// above already reads as a shared-amount group.
const SP_PANA: Record<string, string> = {
  "0": "127.136.145.190.235.280.370.389.460.479.569.578",
  "1": "137.128.146.236.245.290.380.470.489.560.678.579",
  "2": "129.138.147.156.237.246.345.390.480.570.589.679",
  "3": "120.139.148.157.238.247.256.346.490.580.670.689",
  "4": "130.149.158.167.239.248.257.347.356.590.680.789",
  "5": "140.159.168.230.249.258.267.348.357.456.690.780",
  "6": "123.150.169.178.240.259.268.349.358.367.457.790",
  "7": "124.160.179.250.269.278.340.359.368.458.467.890",
  "8": "125.134.170.189.260.279.350.369.378.459.468.567",
  "9": "126.135.180.234.270.289.360.379.450.469.478.568",
};
const DP_PANA: Record<string, string> = {
  "0": "118.226.244.299.334.488.668.677.550",
  "1": "119.155.227.335.344.399.588.669.100",
  "2": "110.228.255.336.499.660.688.778.200",
  "3": "166.229.337.355.445.599.779.788.300",
  "4": "112.220.266.338.446.455.699.770.400",
  "5": "113.122.177.339.366.447.799.889.500",
  "6": "114.277.330.448.466.556.880.899.600",
  "7": "115.133.188.223.377.449.557.566.700",
  "8": "116.224.233.288.440.477.558.990.800",
  "9": "117.144.199.225.388.559.577.667.900",
};
const TP_PANA = "000.111.222.333.444.555.666.777.888.999";
// Every pana (single, double and triple) whose digits add up to the given single.
const ALL_PANA: Record<string, string> = Object.fromEntries(
  Object.keys(SP_PANA).map((digit) => {
    const triples = TP_PANA.split(".").filter((n) => (Number(n[0]) * 3) % 10 === Number(digit));
    return [digit, [SP_PANA[digit], DP_PANA[digit], ...triples].join(".")];
  })
);

// The Pana / SP / DP / TP quick-insert buttons: each hands over one "numbers=amount" line.
const PanaButtons: React.FC<{ disabled?: boolean; onInsert: (line: string) => void }> = ({ disabled = false, onInsert }) => {
  const [panaAmount, setPanaAmount] = useState("10"); // shared amount used by the buttons
  const insertPana = (numbers: string) => onInsert(`${numbers}=${panaAmount.trim() || "10"}`);

  // Each dropdown stays open after a click instead of closing, so several digits/numbers can be
  // inserted one after another without reopening it every time; it only closes on an outside
  // click, Escape, or the toggle button itself.
  const [panaOpen, setPanaOpen] = useState(false);
  const [spOpen, setSpOpen] = useState(false);
  const [dpOpen, setDpOpen] = useState(false);
  const [tpOpen, setTpOpen] = useState(false);

  // antd closes the dropdown as part of handling the same click that reaches this onClick, so
  // reopening it here runs first and gets overwritten by that close right after -- deferring to
  // a macrotask runs this once the click has fully finished closing it.
  const reopen = (setOpen: (open: boolean) => void) => setTimeout(() => setOpen(true), 0);

  const digitMenu = (chart: Record<string, string>, setOpen: (open: boolean) => void): MenuProps => ({
    items: Object.keys(chart).map((digit) => ({ key: digit, label: digit })),
    onClick: ({ key }) => {
      insertPana(chart[key]);
      reopen(setOpen);
    },
  });
  // Every individual triple-pana number is its own option, plus a bulk "insert all" at the top.
  const tpMenu: MenuProps = {
    items: [
      { key: "all", label: "000 · 111 · 222 · … · 999" },
      { type: "divider" },
      ...TP_PANA.split(".").map((num) => ({ key: num, label: num })),
    ],
    onClick: ({ key }) => {
      insertPana(key === "all" ? TP_PANA : key);
      reopen(setTpOpen);
    },
  };

  return (
    <div className="pana-quick-row">
      <Dropdown
        menu={digitMenu(ALL_PANA, setPanaOpen)}
        trigger={["click"]}
        open={panaOpen && !disabled}
        onOpenChange={setPanaOpen}
        getPopupContainer={() => document.body}
        disabled={disabled}
      >
        <Button className="btn-ghost btn-responsive" disabled={disabled}>Pana ▾</Button>
      </Dropdown>
      <Dropdown
        menu={digitMenu(SP_PANA, setSpOpen)}
        trigger={["click"]}
        open={spOpen && !disabled}
        onOpenChange={setSpOpen}
        getPopupContainer={() => document.body}
        disabled={disabled}
      >
        <Button className="btn-ghost btn-responsive" disabled={disabled}>SP ▾</Button>
      </Dropdown>
      <Dropdown
        menu={digitMenu(DP_PANA, setDpOpen)}
        trigger={["click"]}
        open={dpOpen && !disabled}
        onOpenChange={setDpOpen}
        getPopupContainer={() => document.body}
        disabled={disabled}
      >
        <Button className="btn-ghost btn-responsive" disabled={disabled}>DP ▾</Button>
      </Dropdown>
      <Dropdown menu={tpMenu} trigger={["click"]} open={tpOpen && !disabled} onOpenChange={setTpOpen} getPopupContainer={() => document.body} disabled={disabled}>
        <Button className="btn-ghost btn-responsive" disabled={disabled}>TP ▾</Button>
      </Dropdown>
      <Input
        className="pana-quick-row__amount"
        size="middle"
        value={panaAmount}
        onChange={(e) => setPanaAmount(e.target.value.replace(/\D/g, ""))}
        placeholder="Amount"
        aria-label="Amount for SP/DP/TP quick-insert"
        disabled={disabled}
      />
    </div>
  );
};

export default PanaButtons;
