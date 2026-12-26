import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { MonthlyBarPoint } from "../lib/analytics";
import { formatINR } from "../lib/money";

interface CashFlowChartProps {
  data: MonthlyBarPoint[];
  theme: "light" | "dark";
}

export function CashFlowChart({ data, theme }: CashFlowChartProps) {
  const isDark = theme === "dark";
  const gridStroke = isDark ? "#262626" : "#ececef";
  const axisColor = isDark ? "#737373" : "#737373";
  const incomeFill = isDark ? "#fafafa" : "#111113";
  const expenseFill = isDark ? "#52525b" : "#a1a1aa";

  const chartData = data.map((d) => ({
    label: d.label,
    Income: Math.round(d.income_paise / 100),
    Expense: Math.round(d.expense_paise / 100),
    incomePaise: d.income_paise,
    expensePaise: d.expense_paise,
  }));

  return (
    <div className="rounded-2xl bg-white dark:bg-[#0e0e11] border border-neutral-200 dark:border-neutral-800/90 p-5 flex flex-col">
      <div className="flex items-center justify-between mb-4">
        <div>
          <h3 className="text-sm font-bold tracking-tight text-neutral-950 dark:text-neutral-50">
            Monthly Cash Flow
          </h3>
          <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
            Discrete monthly bars (no false trend interpolation)
          </p>
        </div>
        <span className="text-[10px] font-mono uppercase tracking-widest text-neutral-400">
          BARS
        </span>
      </div>

      <div className="h-[230px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={chartData} margin={{ top: 8, right: 8, bottom: 0, left: -12 }} barGap={6}>
            <CartesianGrid strokeDasharray="2 4" stroke={gridStroke} vertical={false} />
            <XAxis
              dataKey="label"
              tick={{ fill: axisColor, fontSize: 11, fontFamily: "monospace" }}
              tickLine={false}
              axisLine={{ stroke: gridStroke }}
            />
            <YAxis
              tick={{ fill: axisColor, fontSize: 10, fontFamily: "monospace" }}
              tickLine={false}
              axisLine={false}
              tickFormatter={(v) => `₹${v >= 1000 ? `${Math.round(v / 1000)}k` : v}`}
            />
            <Tooltip
              cursor={{ fill: isDark ? "rgba(255,255,255,0.04)" : "rgba(0,0,0,0.03)" }}
              formatter={(value, name) => [formatINR(Number(value) * 100), String(name)]}
              contentStyle={{
                backgroundColor: isDark ? "#0e0e11" : "#ffffff",
                border: isDark ? "1px solid #262626" : "1px solid #e5e5e5",
                borderRadius: "12px",
                color: isDark ? "#fafafa" : "#0a0a0a",
                fontSize: "12px",
              }}
            />
            <Legend wrapperStyle={{ fontSize: "11px", fontFamily: "monospace", paddingTop: "10px" }} />
            <Bar dataKey="Income" fill={incomeFill} radius={[6, 6, 0, 0]} maxBarSize={26} />
            <Bar dataKey="Expense" fill={expenseFill} radius={[6, 6, 0, 0]} maxBarSize={26} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
