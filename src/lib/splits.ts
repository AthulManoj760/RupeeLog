import type { SplitGroup } from "../types";
import { paiseToExportStr } from "./money";

export function computeEqualShares(totalPaise: number, memberIds: string[]): Record<string, number> {
  if (memberIds.length === 0 || totalPaise <= 0) return {};
  const base = Math.floor(totalPaise / memberIds.length);
  const rem = totalPaise % memberIds.length;
  const out: Record<string, number> = {};
  memberIds.forEach((id, idx) => {
    out[id] = base + (idx < rem ? 1 : 0);
  });
  return out;
}

export function buildUpiLink(upiId: string, name: string, amountPaise: number, note = "RupeeLog settlement"): string {
  if (!upiId.trim()) return "";
  const am = paiseToExportStr(amountPaise);
  return `upi://pay?pa=${encodeURIComponent(upiId.trim())}&pn=${encodeURIComponent(name)}&am=${am}&cu=INR&tn=${encodeURIComponent(note)}`;
}

export interface SimplifiedTransfer {
  from_member_id: string;
  from_name: string;
  to_member_id: string;
  to_name: string;
  to_upi_id: string;
  amount_paise: number;
  upi_link: string;
}

export function simplifyGroup(group: SplitGroup): {
  balances: Array<{ member_id: string; name: string; upi_id: string; net_paise: number }>;
  transfers: SimplifiedTransfer[];
} {
  const net = new Map<string, number>();
  for (const m of group.members) net.set(m.id, 0);

  for (const s of group.splits) {
    net.set(s.paid_by_id, (net.get(s.paid_by_id) ?? 0) + s.total_paise);
    for (const [mid, share] of Object.entries(s.shares)) {
      net.set(mid, (net.get(mid) ?? 0) - share);
    }
  }

  for (const st of group.settlements) {
    net.set(st.from_member_id, (net.get(st.from_member_id) ?? 0) + st.amount_paise);
    net.set(st.to_member_id, (net.get(st.to_member_id) ?? 0) - st.amount_paise);
  }

  const creditors = group.members
    .map((m) => ({ m, amt: net.get(m.id) ?? 0 }))
    .filter((x) => x.amt > 0)
    .sort((a, b) => b.amt - a.amt);

  const debtors = group.members
    .map((m) => ({ m, amt: -(net.get(m.id) ?? 0) }))
    .filter((x) => x.amt > 0)
    .sort((a, b) => b.amt - a.amt);

  const transfers: SimplifiedTransfer[] = [];
  let i = 0;
  let j = 0;
  while (i < debtors.length && j < creditors.length) {
    const pay = Math.min(debtors[i].amt, creditors[j].amt);
    if (pay > 0) {
      transfers.push({
        from_member_id: debtors[i].m.id,
        from_name: debtors[i].m.name,
        to_member_id: creditors[j].m.id,
        to_name: creditors[j].m.name,
        to_upi_id: creditors[j].m.upi_id,
        amount_paise: pay,
        upi_link: buildUpiLink(
          creditors[j].m.upi_id,
          creditors[j].m.name,
          pay,
          `RupeeLog ${group.name}`
        ),
      });
    }
    debtors[i].amt -= pay;
    creditors[j].amt -= pay;
    if (debtors[i].amt === 0) i += 1;
    if (creditors[j].amt === 0) j += 1;
  }

  return {
    balances: group.members.map((m) => ({
      member_id: m.id,
      name: m.name,
      upi_id: m.upi_id,
      net_paise: net.get(m.id) ?? 0,
    })),
    transfers,
  };
}
