import React, { useEffect, useState, useRef } from 'react';
import { View, Text, ScrollView, ActivityIndicator, TouchableOpacity, StatusBar, Platform, Animated } from 'react-native';
import { supabase } from '../../lib/supabase';
import { fetchAll } from '../../lib/fetchAll';
import { Truck, Users, CheckCircle, Clock, ChevronRight, LayoutDashboard, Calendar, Filter, CloudCog, AlertTriangle } from 'lucide-react-native';
import { useRouter } from 'expo-router';
import DateTimePicker from '@react-native-community/datetimepicker';
import { getLocalDateString } from '../../lib/dateUtils';
import DatePickerModal from '../../components/DatePickerModal';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { Download } from 'lucide-react-native';
import { FadeInUp, AnimatedPressable } from '../../components/Animations';
import { useAuth } from '../../lib/auth';

// Hoisted out of AdminDashboard (was defined inline before) so it's a stable
// component type across renders -- otherwise React would remount it, and its
// own entrance/count-up state, on every unrelated parent re-render.
const StatCard = ({ title, value, icon: Icon, colorClass, bgColorClass, iconColor, onPress, index = 0 }: any) => {
  const entranceAnim = useRef(new Animated.Value(0)).current;
  const scaleAnim = useRef(new Animated.Value(1)).current;
  const countAnim = useRef(new Animated.Value(0)).current;
  const [displayValue, setDisplayValue] = useState(0);

  useEffect(() => {
    Animated.timing(entranceAnim, { toValue: 1, duration: 450, delay: index * 90, useNativeDriver: true }).start();
    Animated.timing(countAnim, { toValue: value, duration: 700, delay: index * 90, useNativeDriver: false }).start();
    const id = countAnim.addListener(({ value: v }) => setDisplayValue(Math.round(v)));
    return () => countAnim.removeListener(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handlePressIn = () => Animated.spring(scaleAnim, { toValue: 0.96, useNativeDriver: true, speed: 50 }).start();
  const handlePressOut = () => Animated.spring(scaleAnim, { toValue: 1, useNativeDriver: true, friction: 4 }).start();

  return (
    <Animated.View
      style={{
        width: '48%',
        opacity: entranceAnim,
        transform: [
          { translateY: entranceAnim.interpolate({ inputRange: [0, 1], outputRange: [20, 0] }) },
          { scale: scaleAnim },
        ],
      }}
    >
      <TouchableOpacity
        onPress={onPress}
        onPressIn={handlePressIn}
        onPressOut={handlePressOut}
        activeOpacity={0.9}
        className="bg-white p-6 rounded-2xl border border-slate-200 mb-4 justify-between shadow-sm"
      >
        <View className="flex-row justify-between items-start mb-4">
          <View className={`${bgColorClass} p-2.5 rounded-xl`}>
            <Icon size={20} color={iconColor} strokeWidth={2.5} />
          </View>
        </View>
        <View>
          <Text className={`text-5xl font-mono-bold ${colorClass} tracking-tighter mb-1`}>{displayValue}</Text>
          <Text className="text-slate-500 text-[10px] font-outfit-bold uppercase tracking-widest leading-tight">{title}</Text>
        </View>
      </TouchableOpacity>
    </Animated.View>
  );
};

// Its own component (not an inline IIFE in the parent's JSX) specifically so its
// useRef/useEffect for the progress-bar animation don't break the rules of hooks
// when cloudinaryUsage is conditionally null -- a conditionally-rendered component
// is fine; a conditionally-invoked hook inside the parent's own render isn't.
const CloudinaryUsageBar = ({ usage }: { usage: { usedPercent: number; creditsUsed: number; creditsLimit: number; plan: string } }) => {
  const pct = usage.usedPercent;
  const level = pct >= 85 ? 'danger' : pct >= 60 ? 'warning' : 'safe';
  const colors = {
    safe: { bar: 'bg-emerald-500', text: 'text-emerald-700', border: 'border-emerald-200', bg: 'bg-emerald-50', icon: '#059669' },
    warning: { bar: 'bg-amber-500', text: 'text-amber-700', border: 'border-amber-200', bg: 'bg-amber-50', icon: '#d97706' },
    danger: { bar: 'bg-red-500', text: 'text-red-700', border: 'border-red-200', bg: 'bg-red-50', icon: '#dc2626' },
  }[level];

  const barAnim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(barAnim, { toValue: Math.min(pct, 100), duration: 900, useNativeDriver: false }).start();
  }, [pct]);

  return (
    <FadeInUp delay={150} style={{ marginBottom: 24 }}>
      <View className={`p-5 rounded-2xl border ${colors.border} ${colors.bg}`}>
        <View className="flex-row items-center justify-between mb-3">
          <View className="flex-row items-center">
            <CloudCog size={18} color={colors.icon} />
            <Text className="text-slate-900 font-outfit-bold text-[15px] ml-2">Cloudinary Storage</Text>
          </View>
          <Text className={`font-mono-bold text-lg ${colors.text}`}>{pct.toFixed(1)}%</Text>
        </View>
        <View className="h-2.5 bg-white rounded-full overflow-hidden mb-2 border border-slate-200">
          <Animated.View
            style={{ height: '100%', width: barAnim.interpolate({ inputRange: [0, 100], outputRange: ['0%', '100%'] }) }}
            className={colors.bar}
          />
        </View>
        <Text className="text-slate-500 text-[11px] font-outfit-medium">
          {usage.creditsUsed.toFixed(2)} of {usage.creditsLimit} credits used this cycle ({usage.plan} plan)
        </Text>
        {level === 'danger' && (
          <View className="flex-row items-center mt-3">
            <AlertTriangle size={14} color="#dc2626" />
            <Text className="text-red-700 text-[11px] font-outfit-bold ml-1.5">
              Approaching your plan limit -- time to upgrade Cloudinary.
            </Text>
          </View>
        )}
        {level === 'warning' && (
          <View className="flex-row items-center mt-3">
            <AlertTriangle size={14} color="#d97706" />
            <Text className="text-amber-700 text-[11px] font-outfit-bold ml-1.5">
              Usage is climbing -- keep an eye on this over the next few days.
            </Text>
          </View>
        )}
      </View>
    </FadeInUp>
  );
};

export default function AdminDashboard() {
  const router = useRouter();
  const { session, initialized } = useAuth();

  const todayStr = getLocalDateString();
  const [fromDate, setFromDate] = useState(todayStr);
  const [toDate, setToDate] = useState(todayStr);
  const [showFromPicker, setShowFromPicker] = useState(false);
  const [showToPicker, setShowToPicker] = useState(false);
  const [isFilterExpanded, setIsFilterExpanded] = useState(false);

  const [stats, setStats] = useState({
    pendingEquipment: 0,
    approvedEquipment: 0,
    pendingLabour: 0,
    approvedLabour: 0,
  });
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);

  const [cloudinaryUsage, setCloudinaryUsage] = useState<{ usedPercent: number; creditsUsed: number; creditsLimit: number; plan: string } | null>(null);
  const [cloudinaryError, setCloudinaryError] = useState<string | null>(null);

  useEffect(() => {
    fetchStats();
  }, [fromDate, toDate]);

  useEffect(() => {
    // Waits for the auth context to finish restoring the session from storage
    // before firing -- calling supabase.auth.getSession() directly on mount
    // (the old approach) could race ahead of that restore on a fresh page
    // load and see no session yet, sending this request with no token even
    // though the admin really is logged in.
    if (!initialized) return;
    fetchCloudinaryUsage();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialized]);

  // Reads live account usage from Cloudinary via a small serverless function
  // (api/cloudinary-usage.js) -- the API Secret this needs can only live server-side,
  // never in the app bundle, so this can't be called directly from the client.
  // Fails quietly (no widget shown) in any environment where that endpoint doesn't
  // exist yet, e.g. local `expo start --web` without `vercel dev`.
  const fetchCloudinaryUsage = async () => {
    if (Platform.OS !== 'web' || !session?.access_token) return;
    try {
      const response = await fetch('/api/cloudinary-usage', {
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      const data = await response.json();
      if (!response.ok) {
        setCloudinaryError(data.error || 'Failed to load Cloudinary usage.');
        return;
      }
      setCloudinaryUsage({
        usedPercent: data.usedPercent ?? 0,
        creditsUsed: data.creditsUsed ?? 0,
        creditsLimit: data.creditsLimit ?? 0,
        plan: data.plan ?? 'Unknown',
      });
      setCloudinaryError(null);
    } catch (error) {
      setCloudinaryError('Cloudinary usage tracking is not available in this environment.');
    }
  };

  const fetchStats = async () => {
    setLoading(true);
    try {
      // Count on the server (head + exact count) instead of downloading rows:
      // a plain select stops at Supabase's 1000-row cap, which froze these
      // numbers at ~1000 for long date ranges.
      const countOf = async (table: string, status: string) => {
        let q = supabase.from(table).select('id', { count: 'exact', head: true }).eq('status', status);
        if (fromDate) q = q.gte('entry_date', fromDate);
        if (toDate) q = q.lte('entry_date', toDate);
        const { count, error } = await q;
        if (error) throw error;
        return count || 0;
      };

      const [pe, ae, pl, al] = await Promise.all([
        countOf('equipment_entries', 'SUBMITTED'),
        countOf('equipment_entries', 'APPROVED'),
        countOf('labour_entries', 'SUBMITTED'),
        countOf('labour_entries', 'APPROVED'),
      ]);

      setStats({
        pendingEquipment: pe,
        approvedEquipment: ae,
        pendingLabour: pl,
        approvedLabour: al,
      });
    } catch (error) {
      console.error('Error fetching stats:', error);
    } finally {
      setLoading(false);
    }
  };

  const exportDailyReport = async () => {
    setExporting(true);
    try {
      // Loaded on demand (not at module scope) so the ~400KB xlsx library only ships to
      // clients that actually click Export, instead of bloating every page's bundle.
      // Handle both possible CJS/ESM interop shapes for the dynamic import.
      const xlsxModule: any = await import('xlsx-js-style');
      const XLSX = xlsxModule.utils ? xlsxModule : xlsxModule.default;

      // Fetch both equipment and labour data for the selected date, with every related field joined in
      let equipQuery = supabase
        .from('equipment_entries')
        .select(`
          entry_date, rental_type, start_time, end_time, break_hours, working_hours, number_of_trips,
          vehicle_number, foreman_name, engineer_name, fuel_provided, fuel_quantity, fuel_unit,
          remarks, status, rejection_reason, equipment_photo_url,
          jobs:job_id(job_number, job_name, location),
          suppliers(supplier_name),
          equipment_master(equipment_name)
        `);

      let labourQuery = supabase
        .from('labour_entries')
        .select(`
          entry_date, employee_name, start_time, end_time, break_hours, total_working_hours,
          foreman_name, engineer_name, remarks, status, rejection_reason, labour_photo_url,
          jobs:job_id(job_number, job_name, location),
          suppliers(supplier_name),
          labour_designations(designation_name)
        `);

      if (fromDate) {
        equipQuery = equipQuery.gte('entry_date', fromDate);
        labourQuery = labourQuery.gte('entry_date', fromDate);
      }
      if (toDate) {
        equipQuery = equipQuery.lte('entry_date', toDate);
        labourQuery = labourQuery.lte('entry_date', toDate);
      }

      const { data: equipData, error: eErr } = await fetchAll(equipQuery);
      const { data: labourData, error: lErr } = await fetchAll(labourQuery);

      if (eErr || lErr) throw new Error('Failed to fetch data for export.');

      if ((!equipData || equipData.length === 0) && (!labourData || labourData.length === 0)) {
        alert('No data available to export for this date.');
        setExporting(false);
        return;
      }

      const headers = [
        'Type', 'Date', 'Job Number', 'Job Name', 'Location', 'Supplier',
        'Equipment Name', 'Rental Type', 'Employee Name', 'Designation',
        'Vehicle Number', 'Number of Trips', 'Start Time', 'End Time', 'Break Hours', 'Working Hours',
        'Fuel Provided', 'Fuel Quantity', 'Fuel Unit',
        'Foreman', 'Engineer', 'Remarks', 'Status', 'Rejection Reason', 'Photo URL',
      ];
      const rows: unknown[][] = [];

      equipData?.forEach((e: any) => {
        rows.push([
          'Equipment', e.entry_date, e.jobs?.job_number || '', e.jobs?.job_name || '', e.jobs?.location || '',
          e.suppliers?.supplier_name || '',
          e.equipment_master?.equipment_name || '', e.rental_type, '', '',
          e.vehicle_number || '', e.number_of_trips ?? '', e.start_time || '', e.end_time || '', e.break_hours ?? '', e.working_hours ?? '',
          e.fuel_provided ? 'Yes' : 'No', e.fuel_quantity ?? '', e.fuel_unit || '',
          e.foreman_name || '', e.engineer_name || '', e.remarks || '', e.status, e.rejection_reason || '', e.equipment_photo_url || '',
        ]);
      });

      labourData?.forEach((l: any) => {
        rows.push([
          'Labour', l.entry_date, l.jobs?.job_number || '', l.jobs?.job_name || '', l.jobs?.location || '',
          l.suppliers?.supplier_name || '',
          '', '', l.employee_name || '', l.labour_designations?.designation_name || '',
          '', '', l.start_time || '', l.end_time || '', l.break_hours ?? '', l.total_working_hours ?? '',
          '', '', '',
          l.foreman_name || '', l.engineer_name || '', l.remarks || '', l.status, l.rejection_reason || '', l.labour_photo_url || '',
        ]);
      });

      // Build a styled worksheet so APPROVED rows can be shaded green
      const statusColIndex = headers.indexOf('Status');
      const worksheet = XLSX.utils.aoa_to_sheet([headers, ...rows]);

      const columnWidths = [
        10, 12, 12, 20, 18, 22, 22, 12, 16, 14,
        14, 14, 10, 10, 11, 13, 12, 12, 10,
        14, 14, 24, 12, 20, 45,
      ];
      worksheet['!cols'] = columnWidths.map(wch => ({ wch }));

      headers.forEach((_, colIndex) => {
        const cellRef = XLSX.utils.encode_cell({ r: 0, c: colIndex });
        if (worksheet[cellRef]) {
          worksheet[cellRef].s = { font: { bold: true }, fill: { fgColor: { rgb: 'FFE2E8F0' } } };
        }
      });

      const statusRowStyles: Record<string, { fill: string; font: string }> = {
        APPROVED: { fill: 'FFC6EFCE', font: 'FF006100' },
        REJECTED: { fill: 'FFFFC7CE', font: 'FF9C0006' },
      };

      rows.forEach((row, rowIndex) => {
        const rowStyle = statusRowStyles[row[statusColIndex] as string];
        if (!rowStyle) return;
        headers.forEach((_, colIndex) => {
          const cellRef = XLSX.utils.encode_cell({ r: rowIndex + 1, c: colIndex });
          if (worksheet[cellRef]) {
            worksheet[cellRef].s = {
              fill: { fgColor: { rgb: rowStyle.fill } },
              font: { color: { rgb: rowStyle.font } },
            };
          }
        });
      });

      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, 'Report');

      if (Platform.OS === 'web') {
        const fileName = `Report_${fromDate}_to_${toDate}.xlsx`;
        const wbArray = XLSX.write(workbook, { type: 'array', bookType: 'xlsx' });
        const blob = new Blob([wbArray], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });

        const link = document.createElement('a');
        const url = URL.createObjectURL(blob);
        link.setAttribute('href', url);
        link.setAttribute('download', fileName);
        link.style.visibility = 'hidden';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
      } else {
        const fileUri = `${FileSystem.documentDirectory}Report_${fromDate}_to_${toDate}.xlsx`;
        const wbBase64 = XLSX.write(workbook, { type: 'base64', bookType: 'xlsx' });
        await FileSystem.writeAsStringAsync(fileUri, wbBase64, { encoding: FileSystem.EncodingType.Base64 });

        if (await Sharing.isAvailableAsync()) {
          await Sharing.shareAsync(fileUri, {
            mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            dialogTitle: 'Export Daily Report',
          });
        } else {
          alert('Sharing is not available on this device.');
        }
      }
    } catch (err: any) {
      alert(err.message);
    } finally {
      setExporting(false);
    }
  };

  return (
    <View className="flex-1 bg-slate-50">
      <StatusBar barStyle="light-content" />
      
      <ScrollView className="flex-1" contentContainerStyle={{ paddingBottom: 100 }} showsVerticalScrollIndicator={false} bounces={false}>
        {/* Premium Header */}
        <FadeInUp delay={0}>
          <View className="bg-slate-950 pt-16 pb-8 px-6 rounded-b-[32px] border-b border-slate-900 shadow-sm">
            <View className="flex-row items-center justify-between mb-2">
              <View>
                <Text className="text-white text-3xl font-outfit-black tracking-tight">Dashboard</Text>
                <Text className="text-indigo-400 text-xs font-outfit-bold uppercase tracking-widest mt-1">Island Tower Admin</Text>
              </View>
              <View className="bg-white/10 p-4 rounded-2xl">
                <LayoutDashboard size={28} color="#ffffff" strokeWidth={2} />
              </View>
            </View>
          </View>
        </FadeInUp>

        <View className="px-5 pt-6">
        {/* Date Range Header */}
        <FadeInUp delay={80} style={{ marginBottom: 24, marginTop: -10 }}>
        <View className="flex-row justify-between items-center bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
          <View className="flex-1 mr-3">
            <Text className="text-slate-500 text-[10px] font-outfit-bold uppercase tracking-widest mb-1">Showing Data For</Text>
            <Text className="text-slate-900 font-mono-bold text-sm flex-wrap">
              {fromDate === toDate ? (
                <Text>
                  {fromDate} <Text className="text-slate-400 text-[10px] font-outfit-bold uppercase tracking-widest ml-1">{new Date(fromDate).toLocaleDateString('en-US', { weekday: 'long' })}</Text>
                </Text>
              ) : (
                <Text>
                  {fromDate} <Text className="text-slate-400 text-[10px] font-outfit-bold uppercase tracking-widest mx-1">{new Date(fromDate).toLocaleDateString('en-US', { weekday: 'short' })}</Text>
                  <Text className="text-slate-400 mx-1">to</Text>
                  {toDate} <Text className="text-slate-400 text-[10px] font-outfit-bold uppercase tracking-widest ml-1">{new Date(toDate).toLocaleDateString('en-US', { weekday: 'short' })}</Text>
                </Text>
              )}
            </Text>
          </View>
          <AnimatedPressable onPress={() => setIsFilterExpanded(!isFilterExpanded)}>
            <View className={`flex-shrink-0 px-3 py-2 rounded-full flex-row items-center border ${isFilterExpanded ? 'bg-slate-900 border-slate-900' : 'bg-indigo-50 border-indigo-100'}`}>
              <Filter size={14} color={isFilterExpanded ? '#ffffff' : '#4f46e5'} />
              <Text className={`font-outfit-bold text-[10px] ml-1.5 tracking-wide ${isFilterExpanded ? 'text-white' : 'text-indigo-600'}`}>
                {isFilterExpanded ? 'HIDE' : 'FILTER'}
              </Text>
            </View>
          </AnimatedPressable>
        </View>
        </FadeInUp>

        {isFilterExpanded && (
          <FadeInUp delay={0} style={{ marginBottom: 24, flexDirection: 'row', gap: 12 }}>
            <AnimatedPressable onPress={() => setShowFromPicker(true)} style={{ flex: 1 }}>
              <View className="flex-row items-center bg-white border border-slate-200 rounded-2xl p-4 shadow-sm">
                <View className="bg-indigo-50 p-3 rounded-xl mr-3 border border-indigo-100">
                  <Calendar size={20} color="#4f46e5" />
                </View>
                <View className="flex-1">
                  <Text className="text-slate-400 text-[10px] font-outfit-bold uppercase tracking-widest mb-1">From Date</Text>
                  <Text className="text-slate-900 font-mono-bold text-base">{fromDate}</Text>
                </View>
              </View>
            </AnimatedPressable>

            <AnimatedPressable onPress={() => setShowToPicker(true)} style={{ flex: 1 }}>
              <View className="flex-row items-center bg-white border border-slate-200 rounded-2xl p-4 shadow-sm">
                <View className="bg-indigo-50 p-3 rounded-xl mr-3 border border-indigo-100">
                  <Calendar size={20} color="#4f46e5" />
                </View>
                <View className="flex-1">
                  <Text className="text-slate-400 text-[10px] font-outfit-bold uppercase tracking-widest mb-1">To Date</Text>
                  <Text className="text-slate-900 font-mono-bold text-base">{toDate}</Text>
                </View>
              </View>
            </AnimatedPressable>

            <DatePickerModal
              visible={showFromPicker}
              date={fromDate}
              onClose={() => setShowFromPicker(false)}
              onSelect={(d) => setFromDate(d)}
            />
            
            <DatePickerModal
              visible={showToPicker}
              date={toDate}
              onClose={() => setShowToPicker(false)}
              onSelect={(d) => setToDate(d)}
            />
          </FadeInUp>
        )}
        
        {loading ? (
          <View className="py-20 items-center justify-center">
            <ActivityIndicator size="large" color="#1e3a8a" />
            <Text className="text-slate-500 mt-4 font-medium">Loading statistics...</Text>
          </View>
        ) : (
          <>
            {/* Statistics Grid */}
            <View className="flex-row flex-wrap justify-between">
              <StatCard 
                title="Pending Equipment"
                value={stats.pendingEquipment}
                icon={Clock}
                colorClass="text-amber-600"
                bgColorClass="bg-amber-100"
                iconColor="#d97706"
                onPress={() => router.push({ pathname: '/(admin)/equipment', params: { filter: 'SUBMITTED' } })}
                index={0}
              />
              <StatCard
                title="Pending Labour"
                value={stats.pendingLabour}
                icon={Clock}
                colorClass="text-amber-600"
                bgColorClass="bg-amber-100"
                iconColor="#d97706"
                onPress={() => router.push({ pathname: '/(admin)/labour', params: { filter: 'SUBMITTED' } })}
                index={1}
              />
              <StatCard
                title="Approved Equipment"
                value={stats.approvedEquipment}
                icon={CheckCircle}
                colorClass="text-green-600"
                bgColorClass="bg-green-100"
                iconColor="#16a34a"
                onPress={() => router.push({ pathname: '/(admin)/equipment', params: { filter: 'APPROVED' } })}
                index={2}
              />
              <StatCard
                title="Approved Labour"
                value={stats.approvedLabour}
                icon={CheckCircle}
                colorClass="text-green-600"
                bgColorClass="bg-green-100"
                iconColor="#16a34a"
                onPress={() => router.push({ pathname: '/(admin)/labour', params: { filter: 'APPROVED' } })}
                index={3}
              />
            </View>

            {(!loading && stats.pendingEquipment === 0 && stats.pendingLabour === 0) && (
              <FadeInUp delay={360} style={{ marginBottom: 24 }}>
                <View className="bg-emerald-50 p-6 rounded-2xl border border-emerald-200 items-center justify-center">
                  <View className="bg-emerald-100 p-3 rounded-full mb-3">
                    <CheckCircle size={28} color="#10b981" />
                  </View>
                  <Text className="text-emerald-900 text-xl font-outfit-bold tracking-tight">All caught up!</Text>
                  <Text className="text-emerald-700 text-center mt-1 text-sm font-outfit-medium">No pending entries require approval.</Text>
                </View>
              </FadeInUp>
            )}

            {/* Cloudinary Usage */}
            {cloudinaryUsage && <CloudinaryUsageBar usage={cloudinaryUsage} />}

            {!cloudinaryUsage && cloudinaryError && (
              <View className="mb-6 p-4 rounded-2xl border border-slate-200 bg-slate-50">
                <View className="flex-row items-center">
                  <CloudCog size={16} color="#94a3b8" />
                  <Text className="text-slate-500 text-[11px] font-outfit-medium ml-2 flex-1">{cloudinaryError}</Text>
                </View>
              </View>
            )}

            {/* Quick Actions */}
            <View className="mt-2 mb-8">
              <Text className="text-slate-900 text-sm font-outfit-bold uppercase tracking-widest mb-4 px-1">Quick Actions</Text>

              <FadeInUp delay={0} style={{ marginBottom: 12 }}>
                <AnimatedPressable onPress={() => router.push('/(admin)/equipment')}>
                  <View className="bg-white flex-row items-center p-4 rounded-2xl border border-slate-200 shadow-sm">
                    <View className="bg-slate-50 p-3 rounded-xl mr-4 border border-slate-100">
                      <Truck size={20} color="#475569" />
                    </View>
                    <View className="flex-1">
                      <Text className="text-slate-900 font-outfit-bold text-[15px]">Manage Equipment</Text>
                      <Text className="text-slate-500 text-[11px] mt-0.5 font-outfit-medium">Review and approve daily entries</Text>
                    </View>
                    <ChevronRight size={18} color="#cbd5e1" />
                  </View>
                </AnimatedPressable>
              </FadeInUp>

              <FadeInUp delay={80}>
                <AnimatedPressable onPress={() => router.push('/(admin)/labour')}>
                  <View className="bg-white flex-row items-center p-4 rounded-2xl border border-slate-200 shadow-sm">
                    <View className="bg-slate-50 p-3 rounded-xl mr-4 border border-slate-100">
                      <Users size={20} color="#475569" />
                    </View>
                    <View className="flex-1">
                      <Text className="text-slate-900 font-outfit-bold text-[15px]">Manage Labour</Text>
                      <Text className="text-slate-500 text-[11px] mt-0.5 font-outfit-medium">Review and approve daily timesheets</Text>
                    </View>
                    <ChevronRight size={18} color="#cbd5e1" />
                  </View>
                </AnimatedPressable>
              </FadeInUp>

              <FadeInUp delay={160} style={{ marginTop: 12 }}>
                <AnimatedPressable onPress={exportDailyReport} disabled={exporting}>
                  <View className="bg-slate-950 flex-row items-center p-4 rounded-2xl shadow-sm">
                    <View className="bg-slate-800 p-3 rounded-xl mr-4">
                      {exporting ? <ActivityIndicator color="#fff" size="small" /> : <Download size={20} color="#ffffff" />}
                    </View>
                    <View className="flex-1">
                      <Text className="text-white font-outfit-bold text-[15px]">Export Daily CSV</Text>
                      <Text className="text-slate-400 text-[11px] mt-0.5 font-outfit-medium">Download for Google Sheets or Excel</Text>
                    </View>
                    <ChevronRight size={18} color="#475569" />
                  </View>
                </AnimatedPressable>
              </FadeInUp>
            </View>
          </>
        )}
        </View>
      </ScrollView>
    </View>
  );
}
