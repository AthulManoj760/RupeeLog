import { useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { FiCheck, FiExternalLink, FiPlus, FiX } from "react-icons/fi";
import { formatDate } from "../lib/dates";
import { formatINR, inrToPaise } from "../lib/money";
import { buildUpiLink, computeEqualShares, simplifyGroup } from "../lib/splits";
import type { LedgerDebt, SplitGroup } from "../types";

interface SplitsPageProps {
  groups: SplitGroup[];
  debts: LedgerDebt[];
  onCreateGroup: (name: string) => void;
  onAddMember: (groupId: string, name: string, upiId: string) => void;
  onAddSplit: (
    groupId: string,
    description: string,
    totalPaise: number,
    paidById: string,
    splitType: "equal" | "custom",
    shares: Record<string, number>
  ) => void;
  onSettleTransfer: (groupId: string, fromId: string, toId: string, amountPaise: number) => void;
  onAddDebt: (debt: Omit<LedgerDebt, "id" | "settled">) => void;
  onToggleDebtSettled: (debtId: string) => void;
}

export function SplitsPage({
  groups,
  debts,
  onCreateGroup,
  onAddMember,
  onAddSplit,
  onSettleTransfer,
  onAddDebt,
  onToggleDebtSettled,
}: SplitsPageProps) {
  const [selectedId, setSelectedId] = useState(groups[0]?.id ?? "");
  const [newGroupName, setNewGroupName] = useState("");
  const [memberName, setMemberName] = useState("");
  const [memberUpi, setMemberUpi] = useState("");

  const [desc, setDesc] = useState("");
  const [totalInput, setTotalInput] = useState("");
  const [paidById, setPaidById] = useState("");
  const [splitType, setSplitType] = useState<"equal" | "custom">("equal");
  const [customShares, setCustomShares] = useState<Record<string, string>>({});
  const [qrModal, setQrModal] = useState<{ title: string; link: string; amount: number } | null>(null);

  const [debtPerson, setDebtPerson] = useState("");
  const [debtAmount, setDebtAmount] = useState("");
  const [debtDir, setDebtDir] = useState<"lent" | "borrowed">("lent");
  const [debtUpi, setDebtUpi] = useState("");

  const activeGroup = groups.find((g) => g.id === selectedId) ?? groups[0] ?? null;
  const summary = activeGroup ? simplifyGroup(activeGroup) : null;

  const handleAddSplit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeGroup) return;
    const totalPaise = inrToPaise(totalInput);
    if (!desc.trim() || totalPaise <= 0 || activeGroup.members.length === 0) return;
    const payer = paidById || activeGroup.members[0].id;
    let shares: Record<string, number>;
    if (splitType === "equal") {
      shares = computeEqualShares(totalPaise, activeGroup.members.map((m) => m.id));
    } else {
      shares = {};
      for (const m of activeGroup.members) {
        shares[m.id] = inrToPaise(customShares[m.id] || "0");
      }
      const sum = Object.values(shares).reduce((a, b) => a + b, 0);
      if (sum !== totalPaise) return;
    }
    onAddSplit(activeGroup.id, desc.trim(), totalPaise, payer, splitType, shares);
    setDesc("");
    setTotalInput("");
    setCustomShares({});
  };

  return (
    <div className="space-y-6">
      {/* Group Selector */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          {groups.map((g) => (
            <button
              key={g.id}
              type="button"
              onClick={() => setSelectedId(g.id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-medium border cursor-pointer ${
                activeGroup?.id === g.id
                  ? "bg-neutral-950 text-white border-neutral-950 dark:bg-white dark:text-neutral-950 dark:border-white"
                  : "bg-white dark:bg-[#0e0e11] border-neutral-200 dark:border-neutral-800"
              }`}
            >
              {g.name}
            </button>
          ))}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!newGroupName.trim()) return;
              onCreateGroup(newGroupName.trim());
              setNewGroupName("");
            }}
            className="flex gap-1.5"
          >
            <input
              value={newGroupName}
              onChange={(e) => setNewGroupName(e.target.value)}
              placeholder="New group..."
              className="w-32 px-3 py-1.5 rounded-xl bg-white dark:bg-[#0e0e11] border border-neutral-200 dark:border-neutral-800 text-xs"
            />
            <button
              type="submit"
              aria-label="Create group"
              className="w-8 h-8 rounded-xl border border-neutral-300 dark:border-neutral-700 flex items-center justify-center cursor-pointer"
            >
              <FiPlus className="w-3.5 h-3.5" />
            </button>
          </form>
        </div>

        {activeGroup && summary && (
          <div className="rounded-2xl bg-white dark:bg-[#0e0e11] border border-neutral-200 dark:border-neutral-800/90 p-5 space-y-5">
            <div className="flex items-center justify-between">
              <h2 className="font-serif text-lg font-semibold">{activeGroup.name}</h2>
              <span className="text-[10px] font-mono uppercase tracking-widest text-neutral-400">
                {activeGroup.members.length} members
              </span>
            </div>

            {/* Simplified Who Owes Whom */}
            <div className="space-y-2">
              <h3 className="text-[10px] uppercase tracking-[0.2em] text-neutral-500">
                Simplified — Who owes whom
              </h3>
              {summary.transfers.length === 0 ? (
                <p className="text-xs italic font-serif text-neutral-400 py-2">All settled up.</p>
              ) : (
                <div className="space-y-2">
                  {summary.transfers.map((tr, idx) => (
                    <div
                      key={idx}
                      className="rounded-xl border border-neutral-200 dark:border-neutral-800 p-3 flex flex-wrap items-center justify-between gap-2"
                    >
                      <div className="text-xs">
                        <strong>{tr.from_name}</strong> owes <strong>{tr.to_name}</strong>{" "}
                        <span className="font-serif font-semibold tabular-nums">
                          {formatINR(tr.amount_paise)}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {tr.upi_link && (
                          <button
                            type="button"
                            onClick={() =>
                              setQrModal({
                                title: `${tr.from_name} → ${tr.to_name}`,
                                link: tr.upi_link,
                                amount: tr.amount_paise,
                              })
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-neutral-200 dark:border-neutral-700 text-[10px] font-mono uppercase cursor-pointer"
                          >
                            UPI QR <FiExternalLink className="w-3 h-3" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            onSettleTransfer(activeGroup.id, tr.from_member_id, tr.to_member_id, tr.amount_paise)
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-neutral-950 dark:bg-white text-white dark:text-neutral-950 text-[10px] font-mono uppercase cursor-pointer"
                        >
                          <FiCheck className="w-3 h-3" /> Settle
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Add Split Expense */}
            <form onSubmit={handleAddSplit} className="space-y-3 pt-4 border-t border-neutral-100 dark:border-neutral-800">
              <h3 className="text-[10px] uppercase tracking-[0.2em] text-neutral-500">Add shared expense</h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  value={desc}
                  onChange={(e) => setDesc(e.target.value)}
                  placeholder="Dinner, cab..."
                  className="px-3 py-2 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 text-xs"
                />
                <input
                  value={totalInput}
                  onChange={(e) => setTotalInput(e.target.value)}
                  placeholder="Total ₹"
                  inputMode="decimal"
                  className="px-3 py-2 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 text-xs tabular-nums"
                />
                <select
                  value={paidById || activeGroup.members[0]?.id || ""}
                  onChange={(e) => setPaidById(e.target.value)}
                  className="px-3 py-2 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 text-xs"
                >
                  {activeGroup.members.map((m) => (
                    <option key={m.id} value={m.id}>Paid by {m.name}</option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-2">
                {(["equal", "custom"] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setSplitType(t)}
                    className={`px-3 py-1 rounded-lg text-[10px] font-mono uppercase border cursor-pointer ${
                      splitType === t
                        ? "bg-neutral-950 text-white border-neutral-950 dark:bg-white dark:text-neutral-950 dark:border-white"
                        : "border-neutral-200 dark:border-neutral-800 text-neutral-500"
                    }`}
                  >
                    {t} split
                  </button>
                ))}
              </div>

              {splitType === "custom" && (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {activeGroup.members.map((m) => (
                    <input
                      key={m.id}
                      value={customShares[m.id] ?? ""}
                      onChange={(e) => setCustomShares((prev) => ({ ...prev, [m.id]: e.target.value }))}
                      placeholder={`${m.name} ₹`}
                      className="px-3 py-1.5 rounded-lg bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 text-xs tabular-nums"
                    />
                  ))}
                </div>
              )}

              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-neutral-950 dark:bg-white text-white dark:text-neutral-950 text-[11px] font-semibold uppercase tracking-wider cursor-pointer"
              >
                Add Split
              </button>
            </form>

            {/* Add Member */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!memberName.trim()) return;
                onAddMember(activeGroup.id, memberName.trim(), memberUpi.trim());
                setMemberName("");
                setMemberUpi("");
              }}
              className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-4 border-t border-neutral-100 dark:border-neutral-800"
            >
              <input
                value={memberName}
                onChange={(e) => setMemberName(e.target.value)}
                placeholder="Friend name"
                className="px-3 py-2 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 text-xs"
              />
              <input
                value={memberUpi}
                onChange={(e) => setMemberUpi(e.target.value)}
                placeholder="friend@upi"
                className="px-3 py-2 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 text-xs font-mono"
              />
              <button
                type="submit"
                className="rounded-xl border border-neutral-300 dark:border-neutral-700 text-xs font-medium py-2 cursor-pointer"
              >
                + Add member
              </button>
            </form>
          </div>
        )}
      </section>

      {/* Lent & Borrowed Ledger */}
      <section className="rounded-2xl bg-white dark:bg-[#0e0e11] border border-neutral-200 dark:border-neutral-800/90 p-5 space-y-4">
        <h2 className="font-serif text-lg font-semibold">Lent & Borrowed Ledger</h2>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            const paise = inrToPaise(debtAmount);
            if (!debtPerson.trim() || paise <= 0) return;
            onAddDebt({
              person_name: debtPerson.trim(),
              direction: debtDir,
              amount_paise: paise,
              note: "",
              upi_id: debtUpi.trim(),
              due_on: null,
            });
            setDebtPerson("");
            setDebtAmount("");
            setDebtUpi("");
          }}
          className="grid grid-cols-2 sm:grid-cols-5 gap-2"
        >
          <input
            value={debtPerson}
            onChange={(e) => setDebtPerson(e.target.value)}
            placeholder="Person"
            className="px-3 py-2 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 text-xs"
          />
          <select
            value={debtDir}
            onChange={(e) => setDebtDir(e.target.value as "lent" | "borrowed")}
            className="px-2 py-2 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 text-xs"
          >
            <option value="lent">I lent</option>
            <option value="borrowed">I borrowed</option>
          </select>
          <input
            value={debtAmount}
            onChange={(e) => setDebtAmount(e.target.value)}
            placeholder="Amount ₹"
            className="px-3 py-2 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 text-xs tabular-nums"
          />
          <input
            value={debtUpi}
            onChange={(e) => setDebtUpi(e.target.value)}
            placeholder="UPI ID"
            className="px-3 py-2 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 text-xs font-mono"
          />
          <button
            type="submit"
            className="col-span-2 sm:col-span-1 rounded-xl bg-neutral-950 dark:bg-white text-white dark:text-neutral-950 text-xs font-medium py-2 cursor-pointer"
          >
            Record
          </button>
        </form>

        <div className="divide-y divide-neutral-100 dark:divide-neutral-800/70">
          {debts.map((d) => {
            const upiLink = buildUpiLink(d.upi_id, d.person_name, d.amount_paise, d.note || "RupeeLog");
            return (
              <div key={d.id} className={`py-3 flex items-center justify-between gap-2 ${d.settled ? "opacity-45 line-through" : ""}`}>
                <div>
                  <p className="text-xs font-medium">
                    {d.direction === "lent" ? `${d.person_name} owes you` : `You owe ${d.person_name}`}
                  </p>
                  <p className="text-[10px] text-neutral-400">
                    {d.note || "Personal entry"}
                    {d.due_on ? ` · Due ${formatDate(d.due_on)}` : ""}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-serif font-semibold text-sm tabular-nums">
                    {formatINR(d.amount_paise)}
                  </span>
                  {upiLink && !d.settled && (
                    <a
                      href={upiLink}
                      className="text-[10px] font-mono px-2 py-1 rounded-lg border border-neutral-200 dark:border-neutral-700"
                    >
                      UPI
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => onToggleDebtSettled(d.id)}
                    className="text-[10px] font-mono px-2 py-1 rounded-lg border border-neutral-200 dark:border-neutral-700 cursor-pointer"
                  >
                    {d.settled ? "Reopen" : "Settle"}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* UPI Link Modal */}
      {qrModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-sm rounded-3xl bg-white dark:bg-[#0e0e11] border border-neutral-200 dark:border-neutral-800 p-6 text-center space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium">{qrModal.title}</span>
              <button type="button" onClick={() => setQrModal(null)} className="cursor-pointer">
                <FiX className="w-4 h-4" />
              </button>
            </div>
            <p className="font-serif text-3xl font-semibold tabular-nums">{formatINR(qrModal.amount)}</p>
            <div className="inline-flex p-4 rounded-2xl bg-white border border-neutral-200 mx-auto">
              <QRCodeSVG value={qrModal.link} size={184} level="M" fgColor="#0a0a0c" bgColor="#ffffff" />
            </div>
            <p className="text-[10px] font-mono break-all px-3 py-2 rounded-xl bg-neutral-100 dark:bg-neutral-900">
              {qrModal.link}
            </p>
            <a
              href={qrModal.link}
              className="block w-full py-3 rounded-xl bg-neutral-950 dark:bg-white text-white dark:text-neutral-950 text-xs font-semibold uppercase tracking-widest"
            >
              Open in UPI App
            </a>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(qrModal.link);
              }}
              className="block w-full py-2.5 rounded-xl border border-neutral-200 dark:border-neutral-800 text-xs font-medium cursor-pointer"
            >
              Copy UPI link
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
