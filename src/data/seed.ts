import type { Account, Receipt, Vehicle } from '../types';

/** 两台并列核对的共享车辆：押金与使用费均为确定金额，便于回执与自动化断言。 */
export const VEHICLES: Vehicle[] = [
  {
    id: 'VH-101',
    plate: '京A·E2048',
    plateAr: 'بكين A · E2048',
    name: '星航纯电轿车 A',
    nameAr: 'سيارة كهربائية ستار A',
    cabinetNo: 'L-07-12',
    deposit: 500,
    usageFee: 48,
    rateText: '0.80 元/分钟 × 60 分钟（本单预估）',
    rateTextAr: '0.80 يوان/دقيقة × 60 دقيقة (تقدير هذه العملية)',
  },
  {
    id: 'VH-202',
    plate: '京B·F3366',
    plateAr: 'بكين B · F3366',
    name: '海湾混动 SUV B',
    nameAr: 'سيارة دفع رباعي هجينة خليج B',
    cabinetNo: 'L-12-08',
    deposit: 800,
    usageFee: 64,
    rateText: '1.00 元/分钟 × 64 分钟（本单预估）',
    rateTextAr: '1.00 يوان/دقيقة × 64 دقيقة (تقدير هذه العملية)',
  },
];

export const ACCOUNTS: Account[] = [
  { username: 'staff01', password: 'staff1234', role: 'staff', displayName: '站员 · 王磊', displayNameAr: 'الموظف · وانغ لي' },
  { username: 'dispatch01', password: 'disp1234', role: 'dispatcher', displayName: '调度员 · 陈屿', displayNameAr: 'المرسل · تشين يو' },
];

export const STATION = {
  zh: '海湾共享车辆站（3 号网点）',
  ar: 'محطة الخليج للسيارات المشتركة (الفرع 3)',
};

export function money(n: number): string {
  return `¥${n.toFixed(2)}`;
}

/** 阿语界面也使用拉丁数字金额，保证跨字体宽度稳定、金额可被直接核对。 */
export function moneyForLang(n: number, _lang: 'zh' | 'ar'): string {
  return `¥${n.toFixed(2)}`;
}

function isoMinutesAgo(min: number): string {
  return new Date(Date.now() - min * 60_000).toISOString();
}

function msAgo(min: number): number {
  return Date.now() - min * 60_000;
}

/** 首次进入时写入两条演示回执：一条待站员交接、一条待调度放行。 */
export function buildSeedReceipts(): Receipt[] {
  const baseChecks = VEHICLES.flatMap((v) =>
    (['vehicle', 'cabinet', 'deposit', 'fee'] as const).map((field, i) => ({
      vehicleId: v.id,
      field,
      order: 0,
      atMs: 0,
    })),
  ).map((c, i) => ({ ...c, order: i + 1 }));

  const awaitingStaff: Receipt = {
    id: 'RCP-SEED-0001',
    createdAtIso: isoMinutesAgo(26),
    createdAtMs: msAgo(26),
    lang: 'zh',
    customerName: '顾客 · 林晓',
    customerPhone: '138****0001',
    stationName: STATION.zh,
    stationNameAr: STATION.ar,
    vehicles: VEHICLES,
    checks: baseChecks,
    entryMode: 'fallback',
    totals: { deposit: 1300, usage: 112, grand: 1412 },
    status: 'confirmed',
    seed: true,
  };

  const awaitingDispatch: Receipt = {
    id: 'RCP-SEED-0002',
    createdAtIso: isoMinutesAgo(58),
    createdAtMs: msAgo(58),
    lang: 'ar',
    customerName: 'العميل · أحمد',
    customerPhone: '139****0002',
    stationName: STATION.zh,
    stationNameAr: STATION.ar,
    vehicles: VEHICLES,
    checks: baseChecks,
    entryMode: 'detail',
    totals: { deposit: 1300, usage: 112, grand: 1412 },
    status: 'handed_over',
    seed: true,
    handover: {
      staffUsername: 'staff01',
      staffName: '站员 · 王磊',
      atMs: msAgo(52),
      atIso: isoMinutesAgo(52),
      keyCount: 2,
      vehicles: VEHICLES.map((v) => ({
        vehicleId: v.id,
        keyHanded: true,
        keyTag: `KEY-${v.cabinetNo}`,
        damageNote: v.id === 'VH-202' ? '右后保险杠有轻微旧划痕，已拍照备案。' : '车况正常。',
        condition: [
          { key: 'exterior', state: v.id === 'VH-202' ? 'issue' : 'ok', note: v.id === 'VH-202' ? '右后保险杠旧划痕' : '' },
          { key: 'tires', state: 'ok' },
          { key: 'battery', state: 'ok' },
          { key: 'interior', state: 'ok' },
          { key: 'lights', state: 'ok' },
        ],
      })),
    },
  };

  return [awaitingDispatch, awaitingStaff];
}
