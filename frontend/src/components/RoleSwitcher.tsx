import { ShieldCheck } from "lucide-react";
import type { Role } from "../types";

const roleDescriptions: Record<Role, string> = {
  Support_Agent: "Support SOPs",
  Billing_Manager: "Support + billing SOPs",
  Admin: "All policy clearances"
};

export default function RoleSwitcher({ role, onChange }: { role: Role; onChange: (role: Role) => void }) {
  return (
    <div className="flex flex-wrap items-center justify-end gap-3">
      <label htmlFor="role-select" className="text-xs font-medium uppercase tracking-wider text-slate-500">Operator role</label>
      <select
        id="role-select"
        value={role}
        onChange={(event) => onChange(event.target.value as Role)}
        className="rounded-lg border border-line bg-panel px-3 py-2 text-sm text-slate-100 outline-none focus:border-blue-500"
      >
        <option value="Support_Agent">Support Agent</option>
        <option value="Billing_Manager">Billing Manager</option>
        <option value="Admin">Administrator</option>
      </select>
      <span className="inline-flex items-center gap-1.5 rounded-full border border-blue-500/25 bg-blue-500/10 px-2.5 py-1 text-xs text-blue-300">
        <ShieldCheck size={14} />{roleDescriptions[role]}
      </span>
    </div>
  );
}
