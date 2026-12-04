import React from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { FadeInUp } from './Animations';

export type FuelSummaryItem = {
  entry_date: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | string;
  quantity: number | null;
  unit?: string | null;
  foreman_name?: string | null;
  equipment_name?: string | null;
  vehicle_number?: string | null;
};

// Lower-cased haystack shared by both fuel screens' search boxes.
export const fuelSearchText = (r: { vehicle_number?: string | null; foreman_name?: string | null; job_name?: string | null; equipment_name?: string | null; supplier_name?: string | null }) =>
  [r.vehicle_number, r.foreman_name, r.job_name, r.equipment_name, r.supplier_name].filter(Boolean).join(' ').toLowerCase();

const fmtQty = (n: number) => (Math.round(n * 100) / 100).toLocaleString();

type Group = { label: string; pick: string; times: number; qty: number };

const groupBy = (list: FuelSummaryItem[], labelOf: (r: FuelSummaryItem) => string, pickOf: (r: FuelSummaryItem) => string) => {
  const map = new Map<string, Group>();
  list.forEach(r => {
    const label = labelOf(r) || 'Unknown';
    const g = map.get(label) || { label, pick: pickOf(r) || label, times: 0, qty: 0 };
    g.times += 1;
    // Rejected entries never got fuel, so they count as a time but add no liters.
    if (r.status !== 'REJECTED') g.qty += Number(r.quantity) || 0;
    map.set(label, g);
  });
  return Array.from(map.values()).sort((a, b) => b.times - a.times || b.qty - a.qty);
};

// Shown above a fuel list while a search is active: how many times the
// searched vehicle / foreman / equipment was fuelled in the date range, the
// liters approved and pending, and who/what it was spread across. Tapping a
// row in a breakdown re-searches for just that vehicle or foreman.
export default function FuelSearchSummary({
  items, query, fromDate, toDate, onPick, compact = false,
}: {
  items: FuelSummaryItem[];
  query: string;
  fromDate: string;
  toDate: string;
  onPick: (text: string) => void;
  compact?: boolean;
}) {
  if (!query.trim() || items.length === 0) return null;

  const sum = (status: string) => items.filter(r => r.status === status).reduce((t, r) => t + (Number(r.quantity) || 0), 0);
  const approvedQty = sum('APPROVED');
  const pendingQty = sum('PENDING');
  const rejected = items.filter(r => r.status === 'REJECTED').length;
  const unit = items.find(r => r.unit)?.unit || 'Liters';
  const dates = items.map(r => r.entry_date).filter(Boolean).sort();
  const byVehicle = groupBy(
    items,
    r => [r.equipment_name, r.vehicle_number].filter(Boolean).join(' · '),
    r => r.vehicle_number || r.equipment_name || '',
  );
  const byForeman = groupBy(items, r => r.foreman_name || '', r => r.foreman_name || '');

  const Stat = ({ label, value, tone }: { label: string; value: React.ReactNode; tone: 'blue' | 'green' | 'amber' | 'red' | 'slate' }) => {
    const tones = {
      blue: ['bg-blue-50 border-blue-100', 'text-blue-700', 'text-blue-900'],
      green: ['bg-green-50 border-green-100', 'text-green-700', 'text-green-900'],
      amber: ['bg-amber-50 border-amber-100', 'text-amber-700', 'text-amber-900'],
      red: ['bg-red-50 border-red-100', 'text-red-700', 'text-red-900'],
      slate: ['bg-slate-50 border-slate-100', 'text-slate-500', 'text-slate-900'],
    }[tone];
    return (
      <View className={`${tones[0]} border rounded-xl ${compact ? 'px-3 py-2' : 'px-4 py-3'}`} style={{ minWidth: compact ? 96 : 130, flexGrow: compact ? 1 : 0 }}>
        <Text className={`${tones[1]} text-[10px] font-bold uppercase`}>{label}</Text>
        <Text className={`${tones[2]} ${compact ? 'text-lg' : 'text-2xl'} font-black`}>{value}</Text>
      </View>
    );
  };

  return (
    <FadeInUp>
      <View className={`bg-white rounded-2xl border border-blue-100 shadow-sm ${compact ? 'p-4' : 'p-5'} mb-4`}>
        <Text className="text-slate-400 text-[10px] font-bold uppercase tracking-widest mb-1">Search summary · {fromDate} to {toDate}</Text>
        <Text className={`text-slate-900 ${compact ? 'text-base' : 'text-lg'} font-black mb-3`}>"{query.trim()}"</Text>

        <View className="flex-row flex-wrap mb-3" style={{ gap: compact ? 8 : 12 }}>
          <Stat label="Times fuelled" value={items.length} tone="blue" />
          <Stat label="Approved" value={<>{fmtQty(approvedQty)} <Text className="text-xs font-bold">{unit}</Text></>} tone="green" />
          {pendingQty > 0 && <Stat label="Pending" value={<>{fmtQty(pendingQty)} <Text className="text-xs font-bold">{unit}</Text></>} tone="amber" />}
          {rejected > 0 && <Stat label="Rejected" value={rejected} tone="red" />}
          {!!dates.length && (
            <Stat
              label="First → Last"
              value={<Text className="text-sm font-bold">{dates[0]}{dates.length > 1 && dates[dates.length - 1] !== dates[0] ? `\n${dates[dates.length - 1]}` : ''}</Text>}
              tone="slate"
            />
          )}
        </View>

        <View className={compact ? 'flex-col' : 'flex-row'} style={{ gap: compact ? 12 : 16 }}>
          {[
            { title: 'By equipment / vehicle', groups: byVehicle },
            { title: 'By foreman', groups: byForeman },
          ].map(section => (
            <View key={section.title} className={compact ? '' : 'flex-1'}>
              <Text className="text-slate-500 text-xs font-bold uppercase mb-1.5">{section.title} ({section.groups.length})</Text>
              {section.groups.slice(0, 8).map(g => (
                <TouchableOpacity
                  key={g.label}
                  onPress={() => onPick(g.pick)}
                  className="flex-row items-center justify-between py-2 border-b border-slate-100 active:bg-slate-50"
                >
                  <Text className="text-slate-800 font-semibold flex-1 pr-3 text-sm" numberOfLines={1}>{g.label}</Text>
                  <Text className="text-slate-500 text-xs font-bold mr-3">{g.times}×</Text>
                  <Text className="text-slate-900 text-xs font-black">{fmtQty(g.qty)} {unit}</Text>
                </TouchableOpacity>
              ))}
              {section.groups.length > 8 && <Text className="text-slate-400 text-xs mt-2">+ {section.groups.length - 8} more</Text>}
            </View>
          ))}
        </View>
      </View>
    </FadeInUp>
  );
}
